// Calcul des sorties (hors de la maison) à partir des changements d'état d'une entité `person` Home Assistant.
import { addDays, dateRange, dayStart } from './time.ts';

/** Changement d'état : instant (ms) et nouvel état (« home », « not_home », nom de zone…). */
export interface Transition { at: number; state: string }
/** Période passée dehors. */
export interface Outing { start: number; end: number; zone: string | null; ongoing?: boolean }

export interface PresenceOptions {
  /** Une sortie plus courte est ignorée (GPS qui saute, poubelles…). Minutes. */
  minOutingMin: number;
  /** Un retour plus court entre deux sorties les fusionne (passage éclair à la maison). Minutes. */
  mergeGapMin: number;
}
export const DEFAULT_PRESENCE: PresenceOptions = { minOutingMin: 5, mergeGapMin: 5 };

const IGNORED = new Set(['unknown', 'unavailable', '']);

/** Relevé brut : état et, si le traceur GPS les fournit, position et précision (m). */
export interface Fix { at: number; state: string; lat?: number | null; lon?: number | null; acc?: number | null }
/** Zone « maison » de Home Assistant : centre et rayon (m). */
export interface HomeZone { lat: number; lon: number; radius: number }

/** Distance en mètres entre deux points (haversine). */
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371e3 * Math.asin(Math.sqrt(a));
}

/**
 * Corrige les sorties fantômes : un relevé « not_home » situé à moins de `marginM` mètres du bord
 * de la zone maison (GPS qui dérive, téléphone qui ne remonte plus rien pendant la nuit) compte comme « home ».
 * Renvoie uniquement les changements d'état.
 */
export function normalizeFixes(fixes: Fix[], home: HomeZone | null, marginM: number): Transition[] {
  const out: Transition[] = [];
  for (const f of [...fixes].sort((a, b) => a.at - b.at)) {
    let state = f.state;
    if (state === 'not_home' && home && marginM > 0 && f.lat != null && f.lon != null
      && distanceM(f.lat, f.lon, home.lat, home.lon) <= home.radius + marginM) state = 'home';
    if (out.length && out[out.length - 1].state === state) continue;
    out.push({ at: f.at, state });
  }
  return out;
}

/**
 * Transforme la suite d'états en périodes « dehors ».
 * Un état inconnu prolonge l'état précédent. Tout état autre que « home » compte comme dehors.
 */
export function outingsFrom(transitions: Transition[], now: number, opts: PresenceOptions = DEFAULT_PRESENCE): Outing[] {
  const sorted = [...transitions].sort((a, b) => a.at - b.at);
  const raw: Outing[] = [];
  let cur: Outing | null = null;
  for (const t of sorted) {
    if (IGNORED.has(t.state)) continue;
    const away = t.state !== 'home';
    if (away) {
      const zone = t.state === 'not_home' ? null : t.state;
      if (!cur) cur = { start: t.at, end: now, zone };
      else if (zone && !cur.zone) cur.zone = zone; // on garde la première zone nommée croisée
    } else if (cur) {
      cur.end = t.at;
      raw.push(cur);
      cur = null;
    }
  }
  if (cur) raw.push({ ...cur, end: now, ongoing: true });

  // fusion des retours éclair, puis suppression des sorties trop courtes
  const merged: Outing[] = [];
  for (const o of raw) {
    const last = merged[merged.length - 1];
    if (last && o.start - last.end < opts.mergeGapMin * 60_000) {
      last.end = o.end;
      last.ongoing = o.ongoing;
      if (!last.zone && o.zone) last.zone = o.zone;
    } else merged.push({ ...o });
  }
  return merged.filter((o) => o.end - o.start >= opts.minOutingMin * 60_000 || o.ongoing);
}

export interface DayPresence {
  date: string;
  /** Minutes dehors ce jour-là (les sorties à cheval sur minuit sont coupées). */
  outsideMin: number;
  /** Nombre de sorties commencées ou en cours ce jour-là. */
  outings: number;
  /** Morceaux de sorties tombant dans la journée, en heures locales décimales [début, fin]. */
  segments: { start: number; end: number; zone: string | null }[];
  /** false si on n'a aucune donnée de présence couvrant ce jour. */
  known: boolean;
}

/** Répartit les sorties par jour local. `coveredFrom` = premier instant pour lequel l'état est connu. */
export function presenceByDay(outings: Outing[], from: string, to: string, tz: string, coveredFrom: number | null, now: number): DayPresence[] {
  return dateRange(from, to).map((date) => {
    const s = dayStart(date, tz);
    const e = dayStart(addDays(date, 1), tz);
    const known = coveredFrom !== null && coveredFrom < e && s <= now;
    const segments: DayPresence['segments'] = [];
    let ms = 0, count = 0;
    for (const o of outings) {
      const a = Math.max(o.start, s), b = Math.min(o.end, e);
      if (b <= a) continue;
      ms += b - a;
      if (o.start >= s) count++;
      segments.push({ start: (a - s) / 3600e3, end: (b - s) / 3600e3, zone: o.zone });
    }
    // une sortie commencée la veille et toujours en cours compte aussi pour ce jour
    if (!count && segments.length) count = 1;
    return { date, outsideMin: Math.round(ms / 60_000), outings: count, segments, known };
  });
}
