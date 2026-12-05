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
