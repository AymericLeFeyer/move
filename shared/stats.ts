// Statistiques simples : moyenne, corrélation de Pearson, régression linéaire.

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function numbers(xs: (number | null | undefined)[]): number[] {
  return xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
}

/** Paires (x, y) où les deux valeurs existent. */
export function pairs(xs: (number | null | undefined)[], ys: (number | null | undefined)[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    const x = xs[i], y = ys[i];
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

/** Coefficient de corrélation de Pearson, ou null si moins de 3 paires ou variance nulle. */
export function pearson(ps: [number, number][]): number | null {
  const n = ps.length;
  if (n < 3) return null;
  const mx = ps.reduce((a, p) => a + p[0], 0) / n;
  const my = ps.reduce((a, p) => a + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of ps) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/** Droite des moindres carrés y = a + b·x. */
export function regression(ps: [number, number][]): { a: number; b: number } | null {
  const n = ps.length;
  if (n < 2) return null;
  const mx = ps.reduce((s, p) => s + p[0], 0) / n;
  const my = ps.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const [x, y] of ps) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  if (sxx === 0) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b };
}

/** Force d'une corrélation, en mots. */
export function strength(r: number | null): string {
  if (r === null) return 'pas assez de données';
  const a = Math.abs(r);
  const s = a >= 0.7 ? 'forte' : a >= 0.4 ? 'modérée' : a >= 0.2 ? 'faible' : 'négligeable';
  return a < 0.2 ? s : `${s} ${r > 0 ? 'positive' : 'négative'}`;
}

/** Moyenne glissante sur `w` points (null si aucune valeur dans la fenêtre). */
export function rolling(xs: (number | null)[], w: number): (number | null)[] {
  return xs.map((_, i) => mean(numbers(xs.slice(Math.max(0, i - w + 1), i + 1))));
}
