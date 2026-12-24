/** Edit distance (insert, delete, replace). */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * The one of `known` that `word` was most likely meant to be, for a "did you mean", or null. A word of one or two letters is within
 * two edits of every other short one, and a long one is not worth measuring: either would be a guess about nothing.
 */
export function nearest(known: readonly string[], word: string): string | null {
  if (word.length < 3 || word.length > 40) return null;
  const near = known.map((k) => ({ k, d: distance(word, k) })).filter((c) => c.d <= Math.min(2, Math.floor(word.length / 2)));
  near.sort((a, b) => a.d - b.d);
  return near[0]?.k ?? null;
}
