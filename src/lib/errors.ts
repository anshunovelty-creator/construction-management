/**
 * Plain words for anything that goes wrong (owner decision 2026-12-10: every error handled gracefully, saying why, so
 * nobody is left with a technical message or a blank page). One place decides what kind of problem an error is; the
 * words are in messages/en.json under `problems`, worded by `explainError` (src/lib/explain-error.ts) on the server and
 * by `Crash` (src/components/crash.tsx) in the browser.
 */

/**
 * - rule: the books refused it for a reason a person can act on; `text` is the database's own sentence.
 * - allowed: this login may not do it (`text`, when the database said which rule).
 * - duplicate / in_use / gone / too_big: the usual database refusals, worded once.
 * - connection: the internet or the server was too slow or dropped.
 * - signed_out: the login expired or was switched off.
 * - ours: a fault in the app, never the person's; logged with a reference code.
 */
export type ProblemKind = 'rule' | 'allowed' | 'duplicate' | 'in_use' | 'gone' | 'too_big' | 'connection' | 'signed_out' | 'ours';
export type Problem = { kind: ProblemKind; text?: string };

/** What Supabase, the auth client, fetch or plain code throw: a code (Postgres SQLSTATE or PostgREST) and a message. */
export type AnyError = { code?: string | number; message?: string; status?: number } | Error | string | null | undefined;

const SIGNED_OUT = /JWT|not signed in|this account is deactivated|refresh token|session (missing|expired)|Auth session missing/i;
const CONNECTION = /fetch failed|Failed to fetch|Load failed|NetworkError|network|ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket|timed? ?out|upstream|Bad Gateway|Service Unavailable|Gateway Timeout|statement timeout|aborted/i;
/** JavaScript faults: always ours. */
const CODE_FAULT = /Cannot read|is not a function|is not defined|is not iterable|Unexpected token|JSON|Maximum call stack/i;
/** The database's own checks that only the app can trip (a person cannot cause them by typing): ours. */
const TECHNICAL = /does not balance|actor is required|entry id|entry date is required|at least two lines|unknown (firm|line)|use reverse_entry|do not match the entry|do not say the same|only bills have|lock date is required|count id|invalid input|violates|syntax|relation |column |function |operator /i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NOT_ALLOWED = /^(you (are not|cannot|can only)|only (the|a) (owner|super-admin)|supervisors? |office staff )|not assigned/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2026-12-05 → 5 Dec 2026, so a refusal reads like the rest of the app. */
const tidy = (text: string) =>
  text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y: string, m: string, d: string) => `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`);

/**
 * The refusals people meet most, said with what to do next ($1… are the parts of the database's sentence). The rest
 * are shown as the database says them, which are already written for people (supabase/migrations).
 */
const REWORD: [RegExp, string][] = [
  [/^books are locked through ([^;]+)(?:;.*)?$/i, 'The books are closed up to $1 (Close a month), so nothing can be dated on or before it. Pick a later date, or ask the owner.'],
  [/^not enough cash: "(.+)" would go below zero on (.+)$/i, 'Not enough money in "$1" on $2: cash can never go below zero. Enter the money that came in first, or pay from a bank.'],
  [/^"(.+)" opens on (.+?), and nothing can be dated before that.*$/i, '"$1" starts on $2 (its opening balance), so nothing can be dated before that. Pick a later date.'],
  [/^"(.+)" already has an opening balance$/i, '"$1" already has an opening balance. Change that one instead of adding another.'],
  [/^this cost is already paid or removed$/i, 'This was already paid or removed, perhaps from another phone. Reload the page to see it.'],
];
const reword = (text: string) => {
  for (const [re, words] of REWORD) if (re.test(text)) return text.replace(re, words);
  return text;
};

export function classifyError(error: AnyError): Problem {
  // An entry named by its id reads "this entry", so a refusal about it (already cancelled, verified, in closed books,
  // only the super-admin may change it) still says its reason; an id left over after that marks a fault of ours.
  const message = (typeof error === 'string' ? error : error?.message ?? '').trim().replace(/\bentry [0-9a-f]{8}-[0-9a-f-]{27}\b/gi, 'this entry');
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code ?? '') : '';
  const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 0;
  if (!message && !code) return { kind: 'ours' };
  if (SIGNED_OUT.test(message) || code === 'PGRST301' || code === 'PGRST303' || status === 401) return { kind: 'signed_out' };
  if (code === '57014' || status >= 502 || CONNECTION.test(message)) return { kind: 'connection' };
  // A save tried again whose id another login already used (the same login's retry is taken as already saved).
  if (/\b(entry|count) id \S+ is already in use/i.test(message)) return { kind: 'rule', text: 'This was already saved. Reload the page to see it.' };
  if (error instanceof Error && /^(TypeError|RangeError|ReferenceError|SyntaxError)$/.test(error.name)) return { kind: 'ours' };
  if (code === '23505' || /duplicate key/i.test(message)) return { kind: 'duplicate' };
  if (code === '23503' || /foreign key/i.test(message)) return { kind: 'in_use' };
  if (code === '42501' || /row-level security|permission denied/i.test(message)) return { kind: 'allowed' };
  if (code === '22003' || /out of range/i.test(message)) return { kind: 'too_big' };
  if (code.startsWith('22') || code.startsWith('23') || code.startsWith('42') || code.startsWith('PGRST')) return { kind: 'ours' };
  if (CODE_FAULT.test(message) || TECHNICAL.test(message) || UUID.test(message)) return { kind: 'ours' };
  if (message === 'not_allowed') return { kind: 'allowed' };
  if (message === 'not_found' || /\bnot found\b/i.test(message)) return { kind: 'gone' };
  if (/^[a-z_]+$/.test(message)) return { kind: 'ours' };
  if (NOT_ALLOWED.test(message)) return { kind: 'allowed', text: tidy(message) };
  return { kind: 'rule', text: reword(tidy(message)) };
}

/** A short code to quote back to us, the same one written to the server log (Vercel → Logs). */
export const newRef = () => Math.random().toString(36).slice(2, 8).toUpperCase();

/**
 * Throws a page's failed read with its kind and reference in the digest. Next keeps a digest it is given and drops
 * the message in production, so the crash card can still say what kind of problem it was (`problem:<kind>:<ref>`).
 */
export function loadFailed(error: AnyError, where = ''): never {
  const { kind } = classifyError(error);
  const ref = newRef();
  console.error(`[load failed ${ref}] ${where} ${typeof error === 'string' ? error : error?.message ?? ''}`.slice(0, 2000));
  throw Object.assign(new Error(`${kind}: could not load ${where}`.trim()), { digest: `problem:${kind}:${ref}` });
}

/** The kind and reference from a digest made by `loadFailed`, else null. */
export function fromDigest(digest: string | undefined): { kind: ProblemKind; ref: string } | null {
  const m = /^problem:([a-z_]+):([A-Z0-9]+)$/.exec(digest ?? '');
  return m ? { kind: m[1] as ProblemKind, ref: m[2]! } : null;
}
