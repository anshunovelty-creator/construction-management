import { Document, Font, Page, StyleSheet, Text, View, pdf, type Styles } from '@react-pdf/renderer';
import type { LedgerPdfData, PdfCell, PdfData, PdfRow, PdfSection, TablePdfData } from '../ledger-share';

// Noto Sans cut down to Latin, punctuation and ₹ (about 21 KB each): the PDF's built-in fonts have no rupee sign.
Font.register({
  family: 'Noto Sans',
  fonts: [
    { src: new URL('./NotoSans-Regular.ttf', import.meta.url).href },
    { src: new URL('./NotoSans-Bold.ttf', import.meta.url).href, fontWeight: 700 },
  ],
});
// Long names and remarks wrap at spaces, never with hyphens.
Font.registerHyphenationCallback((word) => [word]);

const INK = '#111827';
const MUTED = '#6b7280';
const LINE = '#d1d5db';
const TONE = { plus: '#15803d', minus: '#b91c1c' } as const;

const s = StyleSheet.create({
  page: { fontFamily: 'Noto Sans', fontSize: 8.5, color: INK, paddingTop: 32, paddingBottom: 44, paddingHorizontal: 32, backgroundColor: '#ffffff' },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1.5, borderBottomColor: INK, paddingBottom: 8, marginBottom: 10 },
  firm: { fontSize: 13, fontWeight: 700 },
  title: { fontSize: 11, fontWeight: 700, marginTop: 4 },
  muted: { color: MUTED },
  summary: { flexDirection: 'row', borderWidth: 1, borderColor: LINE, marginBottom: 6 },
  cell: { flex: 1, padding: 6, borderRightWidth: 1, borderRightColor: LINE },
  label: { color: MUTED, fontSize: 7.5, marginBottom: 2 },
  value: { fontSize: 10, fontWeight: 700 },
  words: { marginBottom: 10, fontWeight: 700 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: LINE },
  th: { flexDirection: 'row', backgroundColor: '#f3f4f6', borderTopWidth: 1, borderBottomWidth: 1, borderColor: INK, fontWeight: 700 },
  total: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: INK, fontWeight: 700 },
  td: { paddingVertical: 4, paddingHorizontal: 4 },
  num: { textAlign: 'right' },
  section: { fontSize: 10.5, fontWeight: 700, marginTop: 14, marginBottom: 4 },
  group: { backgroundColor: '#f9fafb' },
  signs: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 44 },
  sign: { width: '42%', borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 4 },
  footer: { position: 'absolute', bottom: 20, left: 32, right: 32, flexDirection: 'row', justifyContent: 'space-between', color: MUTED, fontSize: 7.5 },
});

/** Column widths, in %: the bill number column only where the ledger has one, the credit column only where it has a heading. */
const widths = (withRef: boolean, withCredit = true) => {
  const credit = withCredit ? 13 : 0;
  return { date: 11, particulars: (withRef ? 30 : 47) + 13 - credit, ref: withRef ? 17 : 0, debit: 13, credit, balance: 16 };
};

function Row({ row, w, style, bold, fixed }: { row: PdfRow; w: ReturnType<typeof widths>; style: Styles[string]; bold?: boolean; fixed?: boolean }) {
  return (
    <View style={style} wrap={false} fixed={fixed}>
      <Text style={[s.td, { width: `${w.date}%` }]}>{row.date}</Text>
      <View style={[s.td, { width: `${w.particulars}%` }]}>
        <Text style={bold ? { fontWeight: 700 } : undefined}>{row.title}</Text>
        {row.detail ? <Text style={s.muted}>{row.detail}</Text> : null}
      </View>
      {w.ref > 0 && <Text style={[s.td, { width: `${w.ref}%` }]}>{row.ref ?? ''}</Text>}
      <Text style={[s.td, s.num, { width: `${w.debit}%` }]}>{row.debit}</Text>
      {w.credit > 0 && <Text style={[s.td, s.num, { width: `${w.credit}%` }]}>{row.credit}</Text>}
      <Text style={[s.td, s.num, { width: `${w.balance}%`, fontWeight: 700 }]}>{row.balance}</Text>
    </View>
  );
}

/** Firm, title, whose and when, then the main figures. */
function Heading({ data }: { data: PdfData }) {
  return (
    <>
      <View style={s.head}>
        <View style={{ maxWidth: '70%' }}>
          {data.firm ? <Text style={s.firm}>{data.firm}</Text> : null}
          <Text style={s.title}>{data.title}</Text>
          {data.details.map((d) => <Text key={d} style={s.muted}>{d}</Text>)}
          <Text style={{ marginTop: 2 }}>{data.period}</Text>
        </View>
        <Text style={s.muted}>{data.printedOn}</Text>
      </View>
      {data.summary.length > 0 && (
        <View style={s.summary}>
          {data.summary.map((item, i) => (
            <View key={item.label} style={[s.cell, i === data.summary.length - 1 ? { borderRightWidth: 0 } : {}]}>
              <Text style={s.label}>{item.label}</Text>
              <Text style={[s.value, item.tone ? { color: TONE[item.tone] } : {}]}>{item.value}</Text>
            </View>
          ))}
        </View>
      )}
      {data.words ? <Text style={[s.words, data.wordsTone ? { color: TONE[data.wordsTone] } : {}]}>{data.words}</Text> : null}
      {data.lines?.length ? <View style={{ marginBottom: 8 }}>{data.lines.map((line) => <Text key={line} style={{ marginBottom: 3 }}>{line}</Text>)}</View> : null}
    </>
  );
}

function Cells({ cells, head, style, bold }: { cells: PdfCell[]; head: { width: number; num?: boolean }[]; style: Styles[string][]; bold?: boolean }) {
  const whole = head.reduce((sum, c) => sum + c.width, 0);
  let at = 0;
  return (
    <View style={style} wrap={false}>
      {cells.map((cell, i) => {
        const c = typeof cell === 'string' ? { text: cell } : cell;
        const over = head.slice(at, at += c.span ?? 1);
        return (
          <View key={i} style={[s.td, { width: `${(over.reduce((sum, x) => sum + x.width, 0) / whole) * 100}%` }]}>
            <Text style={[over.length === 1 && over[0]!.num ? s.num : {}, bold || c.bold ? { fontWeight: 700 } : {}, c.tone ? { color: TONE[c.tone] } : {}]}>{c.text}</Text>
            {c.sub ? <Text style={s.muted}>{c.sub}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

/** One table (or note) under its heading. The column heads sit inside it, so they repeat only on the pages it runs over. */
function Section({ section }: { section: PdfSection }) {
  if ('text' in section) return <View><Text style={s.section} minPresenceAhead={30}>{section.title}</Text><Text>{section.text}</Text></View>;
  const { head } = section;
  return (
    // A short table stays in one piece on the next page rather than leaving its total behind.
    <View wrap={section.rows.length > 8}>
      <Text style={s.section} minPresenceAhead={60}>{section.title}</Text>
      <View>
        <View fixed><Cells cells={head.map((c) => c.label)} head={head} style={[s.th]} bold /></View>
        {section.rows.length === 0 && <Text style={[s.td, s.muted, s.row]}>{section.empty}</Text>}
        {section.rows.map((row, i) => (
          <Cells key={i} cells={row.cells} head={head} style={[s.row, row.look === 'group' ? s.group : {}, row.look === 'faint' ? s.muted : {}]} bold={row.look === 'group'} />
        ))}
        {section.foot?.map((cells, i) => <Cells key={i} cells={cells} head={head} style={[s.total, i > 0 ? { borderTopWidth: 0 } : {}]} bold />)}
      </View>
    </View>
  );
}

/** Where to sign, and the foot of every page. */
function Ending({ data }: { data: PdfData }) {
  return (
    <>
      {data.signs && (
        <View style={s.signs} wrap={false}>
          {data.signs.map((sign) => (
            <View key={sign.role} style={s.sign}>
              <Text style={{ fontWeight: 700, minHeight: 12 }}>{sign.name ?? ''}</Text>
              <Text style={s.muted}>{sign.role}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={s.footer} fixed>
        <Text style={{ flex: 1, marginRight: 16 }}>{[data.firm, data.title].filter(Boolean).join(' · ')}</Text>
        <Text render={({ pageNumber, totalPages }) => data.pageLabel.replace('{page}', String(pageNumber)).replace('{pages}', String(totalPages))} />
      </View>
    </>
  );
}

const about = (data: PdfData) => ({ title: data.title, author: data.firm || undefined, subject: data.period, creator: data.firm || undefined, producer: data.firm || undefined });

/** A document of tables: heading, figures, then each section. */
export function TableDocument({ data }: { data: TablePdfData }) {
  return (
    <Document {...about(data)}>
      <Page size="A4" style={s.page}>
        <Heading data={data} />
        {data.sections.map((section, i) => <Section key={i} section={section} />)}
        <Ending data={data} />
      </Page>
    </Document>
  );
}

/**
 * One ledger, statement style: heading, summary, then every row with its running balance. A row never splits across
 * pages, and each page carries the firm, the title and its page number.
 */
export function LedgerDocument({ data }: { data: LedgerPdfData }) {
  const w = widths(data.head.ref !== undefined, data.head.credit !== '');
  const head: PdfRow = { date: data.head.date, title: data.head.particulars, ref: data.head.ref, debit: data.head.debit, credit: data.head.credit, balance: data.head.balance };
  return (
    <Document {...about(data)}>
      <Page size="A4" style={s.page}>
        <Heading data={data} />
        {/* Its own block, so its column heads do not repeat over the sections after it. */}
        <View>
          <Row row={head} w={w} style={s.th} fixed />
          {data.opening && <Row row={data.opening} w={w} style={s.row} bold />}
          {data.rows.length === 0 && <Text style={[s.td, s.muted, s.row]}>{data.empty}</Text>}
          {data.rows.map((row, i) => <Row key={i} row={row} w={w} style={s.row} />)}
          <Row row={data.closing} w={w} style={s.total} bold />
        </View>
        {data.sections?.map((section, i) => <Section key={i} section={section} />)}
        <Ending data={data} />
      </Page>
    </Document>
  );
}

/** Both fonts, ahead of the first PDF. */
export const loadFonts = () => Promise.all([400, 700].map((fontWeight) => Font.load({ fontFamily: 'Noto Sans', fontWeight })));

/** What the cut-down font can draw; anything else (another script, an emoji) would print as an empty box. */
const CANNOT_DRAW = /[^\n\x20-\x7e\xa0-\xff\u2010-\u2027\u2030-\u203a₹™−]+/gu;
export const drawable = (text: string) => text.normalize('NFC').replace(/[\t\u2000-\u200a\u202f]/g, ' ').replace(/→/g, 'to').replace(CANNOT_DRAW, '?');

/** The ledger or the tables as a PDF file in memory. */
export const makePdf = (asked: PdfData): Promise<Blob> => {
  const data = JSON.parse(JSON.stringify(asked), (_, v) => (typeof v === 'string' ? drawable(v) : v)) as PdfData;
  return pdf(data.head ? <LedgerDocument data={data} /> : <TableDocument data={data} />).toBlob();
};
