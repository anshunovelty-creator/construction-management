/** Lower case, accents and punctuation dropped, so "Ramesh." and "ramésh" read alike. */
export const norm = (s: string) =>
  s.toLocaleLowerCase('en-IN').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ');

/** How many slips a typed word may carry: none up to 3 letters, one up to 6, two beyond. Numbers must be exact. */
const slips = (word: string) => (/\d/.test(word) ? 0 : word.length <= 3 ? 0 : word.length <= 6 ? 1 : 2);

/** The fewest letter changes (wrong, missing, extra or swapped letter) that turn `word` into some stretch of `hay`. */
function slipsInside(word: string, hay: string): number {
  const n = word.length;
  let before: number[] = [];
  let row = Array.from({ length: n + 1 }, (_, i) => i);
  let best = n;
  for (let j = 1; j <= hay.length; j++) {
    const next = [0]; // a stretch may start anywhere in hay
    for (let i = 1; i <= n; i++) {
      let v = Math.min(row[i - 1]! + (word[i - 1] === hay[j - 1] ? 0 : 1), row[i]! + 1, next[i - 1]! + 1);
      if (i > 1 && j > 1 && word[i - 1] === hay[j - 2] && word[i - 2] === hay[j - 1]) v = Math.min(v, before[i - 2]! + 1);
      next.push(v);
    }
    best = Math.min(best, next[n]!);
    before = row;
    row = next;
  }
  return best;
}

/**
 * How well `query` finds `text`: 0 when every typed word is in it as typed, 1 when some only match with a slip or two
 * ("Rmesh", "Jayraj" for "Jairaj", "abinfra" for "AB Infra"), null when a word is not there at all. Empty query: 0.
 */
export function searchRank(query: string, text: string): 0 | 1 | null {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const hay = norm(text).replace(/\s+/g, ' ').trim();
  let rank: 0 | 1 = 0;
  for (const w of words) {
    if (hay.includes(w)) continue;
    const max = slips(w);
    if (max === 0 || slipsInside(w, hay) > max) return null;
    rank = 1;
  }
  return rank;
}

/** Whether `query` finds `text`, slips allowed. */
export const matches = (query: string, text: string) => searchRank(query, text) !== null;
