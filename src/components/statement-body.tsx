import type { ReactNode } from 'react';

/**
 * A statement's rows, newest first on screen (owner decision 2026-12-08: the latest entry is the one looked for), with the
 * closing balance on top and the opening at the foot; on paper the usual order: opening, oldest to newest, closing.
 * Put it in a <table> in place of <tbody> and <tfoot>. `rows` come oldest first, each with its own key.
 */
export function StatementBody({ opening, rows, closing }: { opening?: ReactNode; rows: ReactNode[]; closing: ReactNode }) {
  return (
    <>
      <tbody className="no-print newest-first">{closing}{[...rows].reverse()}{opening}</tbody>
      <tbody className="print-only">{opening}{rows}</tbody>
      <tfoot className="print-only">{closing}</tfoot>
    </>
  );
}
