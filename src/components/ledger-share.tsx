'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/icons';

/** One row of a ledger PDF, already worded and in rupees, as the page shows it. */
export interface PdfRow { date: string; title: string; detail?: string; ref?: string; debit: string; credit: string; balance: string }

/** A ledger as the shared PDF lays it out (src/components/ledger-pdf/document.tsx): every figure is the page's own. */
export interface LedgerPdfData {
  firm: string;
  title: string;
  details: string[];
  period: string;
  printedOn: string;
  summary: { label: string; value: string; tone?: 'plus' | 'minus' }[];
  words: string;
  wordsTone?: 'plus' | 'minus';
  head: { date: string; particulars: string; ref?: string; debit: string; credit: string; balance: string };
  opening: PdfRow;
  rows: PdfRow[];
  empty: string;
  closing: PdfRow;
  /** "Page {page} of {pages}" */
  pageLabel: string;
}

/** A name a phone and WhatsApp accept as a file name: no slashes, colons or the like. */
const safeName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Ledger'}.pdf`;

/** Hands the PDF to the browser to save; the memory is let go once the download has started. */
function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const named = (e: unknown, name: string) => e instanceof DOMException && e.name === name;

/**
 * Share ledger and Download PDF. The PDF is made in the browser when asked for and never kept anywhere: Share opens
 * the phone's share sheet with the file (the person picks WhatsApp and whom to send it to); where files cannot be
 * shared (most computers), it is downloaded to attach by hand. Cancelling the share sheet says nothing.
 * The PDF maker (about half a MB, kept on the phone after the first time) loads a second after the page opens: loaded on
 * the tap, a weak signal outlasted the few seconds a tap counts for, and the share sheet was refused (2026-12-15).
 */
export function LedgerShare({ data, fileName }: { data: LedgerPdfData; fileName: string }) {
  const t = useTranslations('pdf');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // A PDF made but not yet shared, when making it took longer than the phone lets a tap count for.
  const [ready, setReady] = useState<{ file: File; data: LedgerPdfData } | null>(null);

  useEffect(() => {
    // Not loaded (no internet, say): the tap loads it again.
    const timer = setTimeout(() => { import('./ledger-pdf/document').then((m) => m.loadFonts()).catch(() => {}); }, 1000);
    return () => clearTimeout(timer);
  }, []);

  const make = async () => {
    const { makePdf } = await import('./ledger-pdf/document');
    return new File([await makePdf(data)], safeName(fileName), { type: 'application/pdf' });
  };

  const share = async () => {
    setNote('');
    setBusy(true);
    let file: File | null = null;
    try {
      file = ready?.data === data ? ready.file : await make();
      setReady(null);
      if (!navigator.canShare?.({ files: [file] })) {
        download(file);
        setNote(t('saved'));
        return;
      }
      // Only the file and a title: some apps drop the file when text comes with it.
      await navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, '') });
    } catch (e) {
      if (named(e, 'AbortError')) return;
      if (file && named(e, 'NotAllowedError')) {
        setReady({ file, data });
        setNote(t('tapAgain'));
      } else if (file) {
        download(file);
        setNote(t('saved'));
      } else setNote(t('failed'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setNote('');
    setBusy(true);
    try {
      download(await make());
    } catch {
      setNote(t('failed'));
    } finally {
      setBusy(false);
    }
  };

  const waiting = ready?.data === data;
  return (
    <span className="ledger-share no-print">
      <button type="button" className={`btn small${waiting ? '' : ' ghost'}`} onClick={share} disabled={busy} aria-busy={busy}>
        <span className="icon-wa"><Icon name="whatsapp" size={16} /></span> {busy ? t('making') : waiting ? t('shareNow') : t('share')}
      </button>
      <button type="button" className="btn ghost small" onClick={save} disabled={busy}>
        <Icon name="download" size={16} /> {t('download')}
      </button>
      {note && <span role="status" className="muted ledger-share-note">{note}</span>}
    </span>
  );
}
