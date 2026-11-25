// "Did you mean": names that look like what was typed (a typo, a missing letter), best first.
// An exact match is not "similar" (it is the match itself). Case does not count.
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

export function similar<T extends { name: string }>(typed: string, items: T[], max = 3): T[] {
  const q = typed.trim().toLowerCase();
  if (q.length < 2) return [];
  const allowed = q.length <= 3 ? 1 : Math.floor(q.length / 3) + 1; // longer words forgive more
  return items
    .map((it) => ({ it, d: distance(q, it.name.toLowerCase()) }))
    .filter(({ d }) => d > 0 && d <= allowed)
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map(({ it }) => it);
}
