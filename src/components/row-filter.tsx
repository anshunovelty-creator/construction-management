'use client';

import { useState } from 'react';
import { matches } from '@/lib/search';

/**
 * A search box that hides the rows of table #`table` whose data-name does not have the typed words (a slip or two
 * forgiven, `matches`). Rows marked
 * data-quiet (a party with no entries yet) stay hidden until a search finds them.
 */
export function RowFilter({ table, label, placeholder, none }: { table: string; label: string; placeholder: string; none: string }) {
  const [empty, setEmpty] = useState(false);
  function filter(text: string) {
    const want = text.trim();
    let shown = 0;
    document.querySelectorAll<HTMLTableRowElement>(`#${table} tbody tr[data-name]`).forEach((row) => {
      row.hidden = !matches(want, row.dataset.name!) || (!want && row.dataset.quiet !== undefined);
      if (!row.hidden) shown++;
    });
    setEmpty(want !== '' && shown === 0);
  }
  return (
    <div className="row-filter">
      <input type="search" aria-label={label} placeholder={placeholder} onChange={(e) => filter(e.target.value)} />
      {empty && <p className="muted" role="status">{none}</p>}
    </div>
  );
}
