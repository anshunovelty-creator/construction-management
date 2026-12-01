/**
 * A page's grey placeholder while it loads, shaped like the page so nothing jumps when it arrives (2026-12-01).
 * Parts, top to bottom: a title, a line of text, a row of buttons, a filter or picker bar, tabs, a row of cards, a table.
 */
type Part = 'title' | 'line' | 'buttons' | 'bar' | 'tabs' | 'cards' | 'table';

export function Skeleton({ parts }: { parts: Part[] }) {
  return (
    <div className="skeleton" role="status" aria-label="Loading">
      {parts.map((part, i) => {
        if (part === 'buttons') return <div key={i} className="sk-buttons">{[0, 1, 2, 3].map((b) => <span key={b} className="sk sk-button" />)}</div>;
        if (part === 'tabs') return <div key={i} className="sk-buttons">{[0, 1, 2].map((b) => <span key={b} className="sk sk-tab" />)}</div>;
        if (part === 'cards') return <div key={i} className="sk-row">{[0, 1, 2].map((c) => <span key={c} className="sk sk-card" />)}</div>;
        return <span key={i} className={`sk sk-${part}`} />;
      })}
    </div>
  );
}
