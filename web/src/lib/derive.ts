// Calculs dérivés côté interface : séries, séries de jours, IMC.
import type { Day } from '@shared/metrics';
import { mean, numbers } from '@shared/stats';

export const series = (days: Day[], key: string): (number | null)[] =>
  days.map((d) => { const v = (d as unknown as Record<string, unknown>)[key]; return typeof v === 'number' ? v : null; });

export const avgOf = (days: Day[], key: string): number | null => mean(numbers(series(days, key)));

/** Dernière valeur connue d'une mesure, avec sa date. */
export function latest(days: Day[], key: string): { value: number; date: string } | null {
  for (let i = days.length - 1; i >= 0; i--) {
    const v = (days[i] as unknown as Record<string, unknown>)[key];
    if (typeof v === 'number') return { value: v, date: days[i].date };
  }
  return null;
}

/** Plus longue série (et série en cours) de jours satisfaisant un critère, parmi les jours connus. */
export function streaks(days: Day[], test: (d: Day) => boolean | null): { current: number; best: number } {
  let cur = 0, best = 0;
  for (const d of days) {
    const t = test(d);
    if (t === null) continue;
    cur = t ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return { current: cur, best };
}

export const bmi = (kg: number | null | undefined, cm: number | null | undefined) => (kg && cm ? kg / (cm / 100) ** 2 : null);
export function bmiLabel(v: number | null): { text: string; tone: string } {
  if (v === null) return { text: '—', tone: 'var(--muted)' };
  if (v < 18.5) return { text: 'insuffisance pondérale', tone: 'var(--warn)' };
  if (v < 25) return { text: 'corpulence normale', tone: 'var(--good)' };
  if (v < 30) return { text: 'surpoids', tone: 'var(--warn)' };
  return { text: 'obésité', tone: 'var(--bad)' };
}
