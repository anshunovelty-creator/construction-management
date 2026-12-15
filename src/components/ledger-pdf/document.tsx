import { Document, Font, Page, StyleSheet, Text, View, pdf, type Styles } from '@react-pdf/renderer';
import type { LedgerPdfData, PdfRow } from '../ledger-share';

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

/**
 * One ledger, statement style: heading, summary, then every row with its running balance. A row never splits across
 * pages, and each page carries the firm, the title and its page number.
 */
export function LedgerDocument({ data }: { data: LedgerPdfData }) {
  const w = widths(data.head.ref !== undefined, data.head.credit !== '');
  const head: PdfRow = { date: data.head.date, title: data.head.particulars, ref: data.head.ref, debit: data.head.debit, credit: data.head.credit, balance: data.head.balance };
  return (
    <Document title={data.title} author={data.firm || undefined} subject={data.period} creator={data.firm || undefined} producer={data.firm || undefined}>
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <View style={{ maxWidth: '70%' }}>
            {data.firm ? <Text style={s.firm}>{data.firm}</Text> : null}
            <Text style={s.title}>{data.title}</Text>
            {data.details.map((d) => <Text key={d} style={s.muted}>{d}</Text>)}
            <Text style={{ marginTop: 2 }}>{data.period}</Text>
          </View>
          <Text style={s.muted}>{data.printedOn}</Text>
        </View>

        <View style={s.summary}>
          {data.summary.map((item, i) => (
            <View key={item.label} style={[s.cell, i === data.summary.length - 1 ? { borderRightWidth: 0 } : {}]}>
              <Text style={s.label}>{item.label}</Text>
              <Text style={[s.value, item.tone ? { color: TONE[item.tone] } : {}]}>{item.value}</Text>
            </View>
          ))}
        </View>
        <Text style={[s.words, data.wordsTone ? { color: TONE[data.wordsTone] } : {}]}>{data.words}</Text>

        <Row row={head} w={w} style={s.th} fixed />
        <Row row={data.opening} w={w} style={s.row} bold />
        {data.rows.length === 0 && <Text style={[s.td, s.muted, s.row]}>{data.empty}</Text>}
        {data.rows.map((row, i) => <Row key={i} row={row} w={w} style={s.row} />)}
        <Row row={data.closing} w={w} style={s.total} bold />

        <View style={s.footer} fixed>
          <Text>{[data.firm, data.title].filter(Boolean).join(' · ')}</Text>
          <Text render={({ pageNumber, totalPages }) => data.pageLabel.replace('{page}', String(pageNumber)).replace('{pages}', String(totalPages))} />
        </View>
      </Page>
    </Document>
  );
}

/** Both fonts, ahead of the first PDF. */
export const loadFonts = () => Promise.all([400, 700].map((fontWeight) => Font.load({ fontFamily: 'Noto Sans', fontWeight })));

/** The ledger as a PDF file in memory. */
export const makePdf = (data: LedgerPdfData): Promise<Blob> => pdf(<LedgerDocument data={data} />).toBlob();
