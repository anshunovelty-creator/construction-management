'use server';

/** A page that crashed in someone's browser, written to the server log (Vercel → Logs) so its cause can be found later. */
export async function reportError(where: string, message: string, digest: string | undefined): Promise<void> {
  console.error(`[page crashed] ${where.slice(0, 300)} ${digest ? `(digest ${digest.slice(0, 40)}) ` : ''}${message.slice(0, 2000)}`);
}
