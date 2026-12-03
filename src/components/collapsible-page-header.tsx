'use client';

import { ListLink as Link } from '@/components/list-link';
import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from './icons';

/**
 * A page's header that folds into its bar as the page scrolls, like a chat app's: one continuous movement tied to the
 * scroll, reversible at any point. The big title glides and shrinks into the bar's title slot, the back chevron onto
 * the bar's back button, a summary figure marked `data-cph-from="key"` (Stat's `morph`) onto the bar's
 * `data-cph-to="key"`, the buttons beside the title gather into small buttons in the bar (⋯ only for those that do
 * not fit), and everything else in the top part sinks
 * under the bar as it fades.
 *
 * The header's height never changes (it sticks at minus the top part's height), so the page never jumps. Each moving
 * piece is measured once (on resize, fonts, content changes) into CSS variables; the scroll itself drives CSS
 * keyframes through a scroll timeline, or, where there is none, one `--cph-p` (0 to 1) written once a frame. CSS at
 * `.cph` in globals.css. One per page, as its only h1.
 */
export function CollapsiblePageHeader({ back, title, short, subtitle, actions, bar, children, className }: {
  back?: { href: string; label: string };
  title: React.ReactNode;
  /** The small title in the bar, when the big one is long. */
  short?: string;
  subtitle?: React.ReactNode;
  /** Buttons beside the big title; small in the folded bar, the ones that do not fit behind ⋯. */
  actions?: React.ReactNode;
  /** Always in sight: the context (month, dates, a balance) and the main buttons. */
  bar?: React.ReactNode;
  /** The summary under the title, folded away with it (its marked figures move into the bar). */
  children?: React.ReactNode;
  /** E.g. `no-print` where the page prints a document of its own. */
  className?: string;
}) {
  const t = useTranslations();
  const menuId = useId();
  const header = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const mini = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = header.current!, upper = top.current!, small = mini.current!, line = upper.nextElementSibling as HTMLElement;
    const topbar = document.querySelector<HTMLElement>('.topbar');
    const timeline = CSS.supports('animation-timeline: scroll()');
    let offset = 0, range = 0, frame = 0, again = 0, last = -1;

    const update = () => {
      frame = 0;
      const p = range > 0 ? Math.min(Math.max((offset - el.getBoundingClientRect().top) / range, 0), 1) : 0;
      const q = Math.round(p * 1000) / 1000;
      if (q === last) return;
      last = q;
      if (!timeline) el.style.setProperty('--cph-p', String(q));
      const stuck = q >= 0.999, past = q >= 0.3;
      el.toggleAttribute('data-stuck', stuck);
      el.toggleAttribute('data-past', past);
      const miniBack = small.querySelector<HTMLElement>('.cph-mini-back');
      if (miniBack) miniBack.inert = !stuck;
      if (more.current) {
        more.current.inert = !past;
        if (!past) document.getElementById(menuId)?.hidePopover?.();
      }
      const tools = small.querySelector<HTMLElement>('.cph-tools');
      if (tools) tools.inert = !past;
    };

    // Where each moving piece starts and where it lands, measured with the movement switched off (no data-cph, no transform).
    const measure = () => {
      again = 0;
      offset = topbar && getComputedStyle(topbar).position === 'sticky' ? topbar.offsetHeight : 0;
      // A bar with nothing to show until folded (its figures land later, its buttons are the big ones above) lies over
      // the foot of the top part instead of adding an empty row; never over the title row.
      const hasSummary = !!upper.querySelector(':scope :is(.stat, .banner)');
      const lands = (n: Element) => [n, ...n.querySelectorAll('[data-cph-to]')].some((m) => m instanceof HTMLElement && m.dataset.cphTo
        && upper.querySelector(`[data-cph-from="${m.dataset.cphTo}"]`));
      const quiet = [...line.children].every((c) => c === small || c.classList.contains('cph-menu') || c.classList.contains('cph-late')
        || (c.classList.contains('cph-figure') && hasSummary) || lands(c));
      const head = upper.querySelector<HTMLElement>('.cph-head')!;
      const over = quiet ? Math.max(0, Math.min(line.offsetHeight, upper.offsetHeight - (head.offsetTop + head.offsetHeight) - 4)) : 0;
      el.style.setProperty('--cph-ov', String(over));
      el.toggleAttribute('data-quiet', over > 0);
      // The buttons beside the title stay in the folded bar while they fit; only the rest go behind ⋯.
      const tools = small.querySelector<HTMLElement>('.cph-tools'), menu = document.getElementById(menuId);
      if (tools && menu && more.current) {
        const items = [...tools.children] as HTMLElement[], copies = [...menu.children] as HTMLElement[];
        items.forEach((n) => { n.hidden = false; });
        more.current.hidden = true;
        const room = tools.clientWidth, gap = 6, widths = items.map((n) => n.offsetWidth);
        const all = widths.reduce((a, w) => a + w + gap, -gap);
        let used = 0, fit = items.length;
        if (all > room) {
          const left = room - 40 - gap;
          fit = 0;
          while (fit < items.length && used + widths[fit]! + (fit ? gap : 0) <= left) used += widths[fit]! + (fit++ ? gap : 0);
        }
        items.forEach((n, i) => { n.hidden = i >= fit; });
        copies.forEach((n, i) => { n.hidden = i < fit; });
        more.current.hidden = fit === items.length;
      }
      range = el.offsetHeight - line.offsetHeight;
      const box = el.getBoundingClientRect();
      const at = (n: Element) => { const r = n.getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }; };
      const font = (n: Element) => parseFloat(getComputedStyle(n).fontSize);
      const go = (n: HTMLElement, kind: string, x: number, y: number, k = 1, ox = 0, oy = 0) => {
        n.dataset.cph = kind;
        for (const [name, v] of [['x', x], ['y', y], ['k', k], ['ox', ox], ['oy', oy]] as const) n.style.setProperty(`--cph-${name}`, String(Math.round(v * 1000) / 1000));
      };
      upper.querySelectorAll<HTMLElement>('[data-cph]').forEach((n) => delete n.dataset.cph);
      const search = line.querySelector<HTMLElement>(':scope > .row-filter');
      if (search) delete search.dataset.cphSlide;
      line.querySelectorAll<HTMLElement>('[data-cph-paired], [data-cph-swap]').forEach((n) => { delete n.dataset.cphPaired; delete n.dataset.cphSwap; });

      // The title (its subtitle riding along, fading), into the bar's title slot; one that wraps or would not fit there
      // hands over to the slot's own shortened text as it arrives.
      const h1 = upper.querySelector<HTMLElement>('.cph-title')!, titles = h1.parentElement!, slot = small.querySelector<HTMLElement>('.cph-mini-title')!;
      const tt = at(h1), tw = at(titles), st = at(slot), k = font(slot) / font(h1);
      const lh = parseFloat(getComputedStyle(h1).lineHeight) || font(h1) * 1.25;
      el.toggleAttribute('data-long', tt.h > lh * 1.5 || tt.w * k > st.w + 1);
      go(titles, 'travel', st.x - tt.x, st.y + st.h / 2 - (tt.y + (lh * k) / 2), k, tt.x - tw.x, tt.y - tw.y);

      // The back chevron, onto the bar's back button.
      const backLink = upper.querySelector<HTMLElement>(':scope > .back'), backIcon = small.querySelector('.cph-mini-back .icon');
      if (backLink && backIcon) {
        const a = at(backLink.querySelector('.icon')!), b = at(backIcon);
        go(backLink, 'travel', b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2));
      }

      // The buttons beside the title, gathering into the ⋯ button.
      const acts = upper.querySelector<HTMLElement>('.cph-actions');
      const into = tools && [...tools.children].some((c) => !(c as HTMLElement).hidden) ? tools : more.current && !more.current.hidden ? more.current : null;
      if (acts && into) {
        const a = at(acts), m = at(into);
        const k = Math.max(0.5, Math.min(1, m.h / a.h));
        // Into the small buttons from their left edge; into ⋯ by its right edge.
        if (into === tools) go(acts, 'gather', m.x - a.x, m.y + m.h / 2 - (a.y + a.h / 2), k, 0, a.h / 2);
        else go(acts, 'gather', m.x + m.w - (a.x + a.w), m.y + m.h / 2 - (a.y + a.h / 2), k, a.w, a.h / 2);
      }

      // Marked figures, onto their place in the bar (one hidden there, say on a phone, folds away instead).
      const paired: HTMLElement[] = [];
      upper.querySelectorAll<HTMLElement>('[data-cph-from]').forEach((src) => {
        const to = line.querySelector<HTMLElement>(`[data-cph-to="${src.dataset.cphFrom}"]`);
        if (!to || !to.getClientRects().length) return;
        const anchor = src.querySelector<HTMLElement>('.stat-value') ?? src;
        const s = at(src), a = at(anchor), b = at(to);
        if (anchor === src) {
          // A button: shrinks to fit inside its twin in the bar and hands over to it as it arrives.
          const kk = Math.min(b.h / a.h, b.w / a.w);
          go(src, 'swap', b.x + b.w / 2 - (a.x + (a.w * kk) / 2), b.y + b.h / 2 - (a.y + (a.h * kk) / 2), kk);
          to.dataset.cphSwap = '';
        } else {
          const kk = font(to) / font(anchor);
          go(src, 'pair', b.x - a.x, b.y + b.h / 2 - (a.y + (a.h * kk) / 2), kk, a.x - s.x, a.y - s.y);
          to.dataset.cphPaired = '';
        }
        paired.push(src);
      });

      // A search in the bar sits right after the big title while the header is open (or, without room there, at the
      // bar's left edge) and travels down with it to its place after the small title.
      if (search) {
        const r = at(search), m = at(small), hd = at(head), ab = acts ? at(acts) : null;
        const end = ab && ab.y < tt.y + tt.h && ab.y + ab.h > tt.y ? ab.x : hd.x + hd.w;
        const to = r.w <= end - (tt.x + tt.w + 16) ? { x: tt.x + tt.w + 16, y: tt.y + tt.h / 2 - r.h / 2 }
          : Math.abs(r.y - m.y) < m.h && r.x > m.x + 1 ? { x: m.x, y: r.y } : null;
        if (to) {
          search.dataset.cphSlide = '';
          search.style.setProperty('--cph-sx', String(Math.round(r.x - to.x)));
          search.style.setProperty('--cph-sy', String(Math.round(r.y - to.y)));
        }
      }

      // Everything else sinks under the bar as it fades, keeping its order: nothing crosses the title on the way.
      const special = [titles, backLink, acts, ...paired].filter(Boolean) as HTMLElement[];
      const sink = (n: HTMLElement) => {
        if (special.includes(n)) return;
        if (special.some((s) => n.contains(s))) { for (const c of n.children) sink(c as HTMLElement); return; }
        const r = at(n);
        if (r.w || r.h) go(n, 'ride', 0, range - r.y, 0.9, r.w / 2, 0);
      };
      for (const c of upper.children) sink(c as HTMLElement);

      el.style.setProperty('--cph-top', `${offset}px`);
      el.style.setProperty('--cph-r', String(range));
      // The scroll at which folding starts and ends, for the scroll timeline. Until fully folded the header sits where
      // it would anyway; once stuck, that place is worked out from what follows it.
      const next = el.nextElementSibling;
      const natural = box.top > offset - range + 0.5 || !next ? box.top
        : next.getBoundingClientRect().top - el.offsetHeight
          - Math.max(parseFloat(getComputedStyle(el).marginBottom), parseFloat(getComputedStyle(next).marginTop));
      const start = natural + scrollY - offset;
      el.style.setProperty('--cph-a', String(Math.round(start)));
      el.style.setProperty('--cph-b', String(Math.round(start + range)));
      // A page too short to fold the header all the way gets just enough room at its foot to do so, so it never rests
      // half folded (nor, unable to scroll at all, without its scroll timeline).
      const root = document.documentElement, room = parseFloat(root.style.getPropertyValue('--cph-room')) || 0;
      const need = Math.max(0, Math.ceil(start + range - (root.scrollHeight - innerHeight - room)));
      if (need !== room) root.style.setProperty('--cph-room', `${need}px`);
      // Anchored headings (#money…) land below the stuck bar: the top strip plus the bar's own height.
      document.documentElement.style.setProperty('--cph-stuck', `${offset + line.offsetHeight}px`);
      last = -1;
      update();
    };
    const later = () => { if (!again) again = requestAnimationFrame(measure); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };

    const sizes = new ResizeObserver(later);
    sizes.observe(el);
    sizes.observe(upper);
    sizes.observe(line);
    if (topbar) sizes.observe(topbar);
    if (el.parentElement) sizes.observe(el.parentElement);
    // New figures after a save change widths without changing the header's size.
    const changes = new MutationObserver(later);
    changes.observe(el, { childList: true, subtree: true, characterData: true });
    document.fonts?.ready.then(later);
    addEventListener('scroll', onScroll, { passive: true });
    return () => {
      sizes.disconnect();
      changes.disconnect();
      removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(again);
      document.documentElement.style.removeProperty('--cph-stuck');
      document.documentElement.style.removeProperty('--cph-room');
    };
  }, [menuId]);

  return (
    <header ref={header} className={className ? `cph ${className}` : 'cph'}>
      <div ref={top} className="cph-top">
        {back && <Link href={back.href} className="back no-print"><Icon name="chevronLeft" size={16} /> <span className="cph-back-label">{back.label}</span></Link>}
        <div className="cph-head">
          <div className="cph-titles">
            <h1 className="cph-title">{title}</h1>
            {subtitle && <p className="muted cph-sub">{subtitle}</p>}
          </div>
          {actions && <div className="day-picker cph-actions no-print">{actions}</div>}
        </div>
        {children}
      </div>
      <div className="cph-bar">
        <div ref={mini} className="cph-mini">
          {back && <Link href={back.href} className="cph-mini-back no-print" aria-label={back.label} inert><Icon name="chevronLeft" size={16} /></Link>}
          <span className="cph-mini-title" aria-hidden="true">{short ?? title}</span>
          {actions && <div className="cph-tools no-print" inert>{actions}</div>}
          {actions && (
            <button ref={more} type="button" className="btn ghost cph-more no-print" popoverTarget={menuId} aria-label={t('nav.more')} inert>
              <Icon name="more" size={18} />
            </button>
          )}
        </div>
        {bar}
        {actions && <div id={menuId} popover="auto" className="cph-menu no-print">{actions}</div>}
      </div>
    </header>
  );
}
