// Home Assistant : historique de présence d'une entité `person`, et notifications.
import { all, get, getSetting, logSync, run, setSetting, tx } from './db.ts';
import { HttpError } from './http.ts';
import { settings, type Settings } from './settings.ts';
import { normalizeFixes, type Fix, type HomeZone, type Transition } from '../shared/presence.ts';

/** Erreur renvoyée telle quelle au client ; un refus ou une panne du service distant devient 502. */
export class HaError extends HttpError {
  constructor(status: number, msg: string) { super(status === 401 || status === 403 ? 502 : status >= 500 || status < 400 ? 502 : status, msg); }
}

/** Historique conservé par Home Assistant (souvent 10 jours) : on remonte au plus loin la première fois. */
const FIRST_LOOKBACK_MS = 60 * 864e5;

async function ha<T>(s: Pick<Settings, 'ha_url' | 'ha_token'>, path: string, init: RequestInit = {}): Promise<T> {
  if (!s.ha_url || !s.ha_token) throw new HaError(400, 'Home Assistant non configuré');
  let r: Response;
  try {
    r = await fetch(s.ha_url + path, {
      ...init,
      headers: { Authorization: `Bearer ${s.ha_token}`, 'content-type': 'application/json', ...(init.headers || {}) },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new HaError(502, `Home Assistant injoignable (${(e as Error).message})`);
  }
  if (r.status === 401) throw new HaError(401, 'Jeton Home Assistant refusé');
  if (!r.ok) throw new HaError(r.status, `Home Assistant : erreur ${r.status}`);
  return (await r.json()) as T;
}

interface HaState { entity_id: string; state: string; last_changed: string; attributes?: Record<string, unknown> }

/** Personnes et services de notification disponibles, pour aider à remplir les réglages. */
export async function discover(s: Pick<Settings, 'ha_url' | 'ha_token'> = settings()) {
  const states = await ha<HaState[]>(s, '/api/states');
  const services = await ha<{ domain: string; services: Record<string, unknown> }[]>(s, '/api/services').catch(() => []);
  return {
    persons: states.filter((x) => x.entity_id.startsWith('person.')).map((x) => ({ id: x.entity_id, name: String(x.attributes?.friendly_name || x.entity_id), state: x.state })),
    notify: (services.find((x) => x.domain === 'notify')?.services ? Object.keys(services.find((x) => x.domain === 'notify')!.services) : [])
      .filter((k) => k !== 'send_message' && k !== 'persistent_notification')
      .map((k) => `notify.${k}`),
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Lit tous les relevés de l'entité entre deux instants, avec la position GPS quand elle existe. */
export async function fetchHistory(s: Settings, startMs: number, endMs: number): Promise<Fix[]> {
  const q = new URLSearchParams({ filter_entity_id: s.ha_person, end_time: new Date(endMs).toISOString(), significant_changes_only: '0' });
  const rows = await ha<HaState[][]>(s, `/api/history/period/${encodeURIComponent(new Date(startMs).toISOString())}?${q}`);
  return (rows[0] || []).map((x) => ({
    at: Date.parse((x as HaState & { last_updated?: string }).last_updated || x.last_changed),
    state: x.state,
    lat: num(x.attributes?.latitude), lon: num(x.attributes?.longitude), acc: num(x.attributes?.gps_accuracy),
  })).filter((x) => Number.isFinite(x.at));
}

/** Zone maison (centre, rayon) ; null si absente. */
export async function homeZone(s: Settings): Promise<HomeZone | null> {
  const z = await ha<HaState>(s, '/api/states/zone.home').catch(() => null);
  const lat = num(z?.attributes?.latitude), lon = num(z?.attributes?.longitude);
  return lat !== null && lon !== null ? { lat, lon, radius: num(z?.attributes?.radius) ?? 100 } : null;
}

/** Version de la règle de normalisation : la changer (ou changer la marge) relit tout l'historique encore disponible. */
const NORM_REV = 2;

let running: Promise<{ transitions: number }> | null = null;

export function syncPresence(): Promise<{ transitions: number }> {
  if (running) return running;
  running = (async () => {
    const s = settings();
    if (!s.ha_url || !s.ha_token || !s.ha_person) throw new HaError(400, 'Home Assistant non configuré');
    try {
      // si l'entité suivie change, on repart de zéro
      if (getSetting('ha_person_synced') !== s.ha_person) {
        tx(() => { run('DELETE FROM presence'); setSetting('ha_synced_until', null); setSetting('ha_covered_from', null); });
        setSetting('ha_person_synced', s.ha_person);
      }
      const now = Date.now();
      const normKey = `${NORM_REV}:${s.presence_home_margin}`;
      const rebuild = getSetting('ha_norm') !== normKey;
      const until = getSetting<number>('ha_synced_until');
      const start = until && !rebuild ? until - 3600e3 : now - FIRST_LOOKBACK_MS;
      const fixes = await fetchHistory(s, start, now);
      const list = normalizeFixes(fixes, await homeZone(s), s.presence_home_margin);
      let added = 0;
      tx(() => {
        // la fenêtre relue remplace ce qui était stocké (les états y sont recalculés)
        if (list.length) run('DELETE FROM presence WHERE at >= ?', Math.max(start, list[0].at));
        for (const t of list) added += Number(run('INSERT OR IGNORE INTO presence(at,state) VALUES(?,?)', t.at, t.state).changes);
      });
      setSetting('ha_norm', normKey);
      if (!getSetting('ha_covered_from') && list.length) setSetting('ha_covered_from', Math.max(list[0].at, start));
      setSetting('ha_synced_until', now);
      logSync('home_assistant', true, `${added} changement(s) d'état${rebuild ? ' (historique recalculé)' : ''}`);
      return { transitions: added };
    } catch (e) {
      logSync('home_assistant', false, (e as Error).message);
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

export function transitions(): Transition[] {
  return all<{ at: number; state: string }>('SELECT at, state FROM presence ORDER BY at');
}
export const coveredFrom = (): number | null => getSetting<number>('ha_covered_from');
export const currentState = (): string | null => get<{ state: string }>('SELECT state FROM presence ORDER BY at DESC LIMIT 1')?.state ?? null;

/** Envoie une notification via un service notify de Home Assistant. */
export async function notify(service: string, title: string, message: string, s: Settings = settings()): Promise<void> {
  const [domain, name] = service.split('.');
  if (domain !== 'notify' || !name) throw new HaError(400, 'Service de notification invalide');
  await ha(s, `/api/services/notify/${name}`, { method: 'POST', body: JSON.stringify({ title, message }) });
}
