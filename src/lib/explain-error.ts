import { getTranslations } from 'next-intl/server';
import { classifyError, newRef, type AnyError } from '@/lib/errors';

/**
 * A refused save in plain words, for the form or page that shows it (in place of the database's raw message). A fault
 * of ours is written to the server log (Vercel → Logs) with a reference code, and the person is told that code.
 */
export async function explainError(error: AnyError, where = ''): Promise<string> {
  const problem = classifyError(error);
  const t = await getTranslations('problems');
  switch (problem.kind) {
    case 'rule': return problem.text!;
    case 'allowed': return problem.text ? t('allowedWhy', { why: problem.text }) : t('allowed');
    case 'ours': {
      const ref = newRef();
      console.error(`[save refused ${ref}] ${where} ${typeof error === 'string' ? error : error?.message ?? ''}`.slice(0, 2000));
      return t('ours', { ref });
    }
    default: return t(problem.kind);
  }
}
