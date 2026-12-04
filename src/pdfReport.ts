import { jsPDF } from 'jspdf';
import type { Product, Transaction } from './types';

const MONTH_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const formatRp = (n: number): string => 'Rp ' + (n || 0).toLocaleString('id-ID');

// Konversi ISO string -> tanggal WIB (UTC+7) secara deterministik
export const wibDateKey = (iso: string): string => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600e3);
  return d.toISOString().slice(0, 10);
};

const wibTime = (iso: string): string => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600e3);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}.${mm} WIB`;
};

export const buildDateLabel = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return `${d} ${MONTH_ID[m - 1]} ${y}`;
};

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '_');

type Item = Transaction['items'][number];

// undefined = barang kantin (data lama)
const isConsignment = (item: Item): boolean => item.ownerType === 'consignment';

type Cell = { text: string; x: number; align?: 'left' | 'right'; color?: string; bold?: boolean };
type SummaryItem = { label: string; value: number; display?: string; color?: string; bold?: boolean; big?: boolean };

// Header + helper layout A4 yang dipakai laporan kantin & titipan
const createLayout = (doc: jsPDF, title: string, dateLabel: string) => {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const rowH = 7;
  const lineColor = rgb('#e2e8f0');
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // Potong teks agar tidak menabrak kolom kanan
  const fitText = (text: string, maxW: number): string => {
    if (doc.getTextWidth(text) <= maxW) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1);
    return t + '…';
  };

  // ===== HEADER BLOCK =====
  doc.setFillColor(...rgb('#355872'));
  doc.roundedRect(margin, y, contentW, 16, 4, 4, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(title, margin + 5, y + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...rgb('#9CD5FF'));
  doc.text(`Kantin Ma'had Bina Tahfidz • Tanggal: ${dateLabel}`, margin + 5, y + 12.5);
  y += 24;

  const sectionTitle = (text: string) => {
    ensureSpace(24);
    doc.setFillColor(...rgb('#355872'));
    doc.rect(margin, y + 0.5, 2, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...rgb('#355872'));
    doc.text(text, margin + 5, y + 6);
    y += 13;
  };

  const tableHeader = (cols: Cell[]) => {
    ensureSpace(16);
    doc.setFillColor(...rgb('#355872'));
    doc.roundedRect(margin, y, contentW, 8, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    cols.forEach(c => doc.text(c.text, c.x, y + 5.5, { align: c.align ?? 'left' }));
    y += 8;
  };

  const tableRow = (cells: Cell[], bg = '#ffffff') => {
    ensureSpace(rowH);
    doc.setFillColor(...rgb(bg));
    doc.setDrawColor(...lineColor);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentW, rowH, 'FD');
    cells.forEach(c => {
      doc.setFont('helvetica', c.bold ? 'bold' : 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...rgb(c.color ?? '#334155'));
      doc.text(c.text, c.x, y + 4.8, { align: c.align ?? 'left' });
    });
    doc.setFont('helvetica', 'normal');
    y += rowH;
  };

  const noteText = (note: string) => {
    ensureSpace(8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...rgb('#94a3b8'));
    doc.text(note, margin, y + 2);
    y += 5;
  };

  const summaryRows = (items: SummaryItem[]) => {
    const valX = margin + contentW - 4;
    items.forEach(s => {
      const h = s.big ? 9 : rowH;
      ensureSpace(h);
      doc.setFillColor(...rgb(s.big ? '#dcfce7' : '#f8fafc'));
      doc.setDrawColor(...rgb(s.big ? '#bbf7d0' : '#e2e8f0'));
      doc.setLineWidth(0.3);
      doc.rect(margin, y, contentW, h, 'FD');
      doc.setFont('helvetica', s.bold ? 'bold' : 'normal');
      doc.setFontSize(s.big ? 10 : 9);
      doc.setTextColor(...rgb('#0f172a'));
      doc.text(s.label, margin + 4, y + h / 2 + 1.2);
      doc.setTextColor(...rgb(s.color ?? '#0f172a'));
      doc.text(s.display ?? formatRp(s.value), valX, y + h / 2 + 1.2, { align: 'right' });
      y += h;
    });
  };

  const addPageNumbers = () => {
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(...rgb('#94a3b8'));
      doc.text(`Page ${i} of ${totalPages}`, pageW / 2, pageH - 8, { align: 'center' });
    }
  };

  return {
    doc,
    pageW,
    pageH,
    margin,
    contentW,
    rowH,
    lineColor,
    get y() { return y; },
    set y(v: number) { y = v; },
    ensureSpace,
    fitText,
    sectionTitle,
    tableHeader,
    tableRow,
    noteText,
    summaryRows,
    addPageNumbers,
  };
};

export async function generateTransactionReportPdf(
  transactions: Transaction[],
  dateLabel: string,
  products: Product[]
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = createLayout(doc, 'LAPORAN PENJUALAN KANTIN MABIT', dateLabel);
  const { margin, contentW } = L;
  const qtyX = margin + contentW - 38; // tepi kanan kolom qty/harga
  const subX = margin + contentW - 6; // tepi kanan kolom subtotal
  const fileName = 'rekap_penjualan_kantin_' + slug(dateLabel) + '.pdf';

  // Hanya transaksi yang punya minimal satu barang kantin (data lama tanpa ownerType = kantin)
  const rows = transactions
    .map(tx => ({ tx, items: tx.items.filter(item => !isConsignment(item)) }))
    .filter(r => r.items.length > 0);

  if (rows.length === 0) {
    L.y += 6;
    L.noteText('Tidak ada penjualan barang kantin pada tanggal ini.');
    L.addPageNumbers();
    doc.save(fileName);
    return;
  }

  // ===== SECTION: RINCIAN TRANSAKSI =====
  L.sectionTitle('RINCIAN TRANSAKSI PER PEMBELI');

  rows.forEach(({ tx, items }, idx) => {
    const itemH = 5.2;
    const mixed = items.length < tx.items.length;
    const cardH = 15 + items.length * itemH + 9 + (mixed ? 4 : 0);
    L.ensureSpace(cardH + 2);
    const top = L.y;

    // Card bg
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...rgb('#e2e8f0'));
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, top, contentW, cardH, 3, 3, 'FD');

    // Nama + waktu
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...rgb('#1e293b'));
    doc.text(`${idx + 1}. ${tx.customerName}`, margin + 5, top + 7);
    const nameW = doc.getTextWidth(`${idx + 1}. ${tx.customerName}`);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...rgb('#94a3b8'));
    doc.text(`(${wibTime(tx.date)})`, margin + 5 + nameW + 2, top + 7);

    // Badge metode bayar (kanan atas)
    const isCash = tx.paymentMethod === 'cash';
    const badge = isCash ? 'CASH (TUNAI)' : 'TABUNGAN';
    doc.setFontSize(8.5);
    const badgeW = doc.getTextWidth(badge) + 6;
    const bx = margin + contentW - 4 - badgeW;
    doc.setFillColor(...(isCash ? rgb('#dcfce7') : rgb('#fef3c7')));
    doc.setDrawColor(...(isCash ? rgb('#bbf7d0') : rgb('#fde68a')));
    doc.roundedRect(bx, top + 2.5, badgeW, 5.5, 2, 2, 'FD');
    doc.setTextColor(...(isCash ? rgb('#15803d') : rgb('#b45309')));
    doc.setFont('helvetica', 'bold');
    doc.text(badge, bx + badgeW / 2, top + 6.2, { align: 'center' });

    if (mixed) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...rgb('#94a3b8'));
      doc.text('(transaksi campuran; barang titipan tidak ditampilkan)', margin + 5, top + 12.5);
    }

    // Item rows — hanya barang kantin, kolom tetap agar tidak bertumpuk
    let iy = top + (mixed ? 17 : 14);
    items.forEach(item => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...rgb('#334155'));
      doc.text(L.fitText(`• ${item.productName}`, qtyX - (margin + 5) - 4), margin + 5, iy);
      doc.setFontSize(9.5);
      doc.setTextColor(...rgb('#64748b'));
      doc.text(`${item.quantity} x ${formatRp(item.price)}`, qtyX, iy, { align: 'right' });
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...rgb('#0f172a'));
      doc.text(formatRp(item.subtotal), subX, iy, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      iy += itemH;
    });

    // Divider + subtotal barang kantin (bukan total struk transaksi campuran)
    const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
    doc.setDrawColor(...L.lineColor);
    doc.setLineWidth(0.3);
    doc.line(margin + 4, iy - 1.5, margin + contentW - 4, iy - 1.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...rgb('#0f172a'));
    doc.text(`Subtotal Kantin: ${formatRp(subtotal)}`, subX, iy + 4.5, { align: 'right' });

    L.y = top + cardH + 4;
  });

  // ===== AGGREGASI BARANG KANTIN =====
  const costByProduct = new Map<string, number>();
  products.forEach(p => costByProduct.set(p.name, p.costPrice));

  const canteenAgg = new Map<string, { qty: number; revenue: number; profit: number }>();
  rows.forEach(({ items }) => {
    items.forEach(item => {
      const cost = costByProduct.get(item.productName) ?? 0;
      const prev = canteenAgg.get(item.productName) || { qty: 0, revenue: 0, profit: 0 };
      prev.qty += item.quantity;
      prev.revenue += item.subtotal;
      prev.profit += Math.max(0, item.price - cost) * item.quantity;
      canteenAgg.set(item.productName, prev);
    });
  });

  // ===== SECTION: REKAP BARANG KANTIN =====
  L.y += 6;
  L.sectionTitle('REKAP BARANG KANTIN');

  const colName = margin + 4;
  const colQty = margin + contentW - 90;
  const colRev = margin + contentW - 48;
  const colProfit = margin + contentW - 4;

  L.tableHeader([
    { text: 'NAMA BARANG', x: colName + 2 },
    { text: 'TOTAL TERJUAL', x: colQty, align: 'right' },
    { text: 'TOTAL HARGA TERJUAL', x: colRev, align: 'right' },
    { text: 'KEUNTUNGAN', x: colProfit, align: 'right' },
  ]);

  if (canteenAgg.size === 0) {
    L.tableRow([{ text: 'Tidak ada barang kantin terjual pada tanggal ini.', x: colName + 2, color: '#94a3b8' }]);
  }

  let cQty = 0, cRev = 0, cProfit = 0, cIdx = 0;
  canteenAgg.forEach((v, name) => {
    L.tableRow([
      { text: L.fitText(`${cIdx + 1}. ${name}`, colQty - colName - 8), x: colName + 2 },
      { text: String(v.qty), x: colQty, align: 'right', color: '#64748b' },
      { text: formatRp(v.revenue), x: colRev, align: 'right', color: '#0f172a' },
      { text: formatRp(v.profit), x: colProfit, align: 'right', color: '#15803d', bold: true },
    ], cIdx % 2 === 0 ? '#f8fafc' : '#ffffff');
    cQty += v.qty; cRev += v.revenue; cProfit += v.profit; cIdx++;
  });

  L.tableRow([
    { text: 'TOTAL :', x: colName + 2, bold: true, color: '#0f172a' },
    { text: String(cQty), x: colQty, align: 'right', bold: true, color: '#0f172a' },
    { text: formatRp(cRev), x: colRev, align: 'right', bold: true, color: '#0f172a' },
    { text: formatRp(cProfit), x: colProfit, align: 'right', bold: true, color: '#15803d' },
  ], '#e2e8f0');
  L.y += 5;

  L.noteText('Catatan: Keuntungan = (Harga Jual − Harga Beli) × jumlah terjual. Produk tanpa harga beli dihitung 0.');

  // ===== SECTION: RINGKASAN =====
  L.y += 3;
  L.sectionTitle('RINGKASAN');
  L.summaryRows([
    { label: 'Pendapatan Barang Kantin', value: cRev },
    { label: 'Keuntungan Barang Kantin', value: cProfit, color: '#15803d' },
    { label: 'TOTAL KEUNTUNGAN KANTIN', value: cProfit, color: '#15803d', bold: true, big: true },
  ]);
  L.y += 4;

  L.noteText('Catatan: Laporan ini hanya memuat penjualan barang kantin. Penjualan titipan dibuat dari tab Titipan.');

  L.addPageNumbers();
  doc.save(fileName);
}

export const generateConsignmentReportPdf = async (
  transactions: Transaction[],
  dateLabel: string
): Promise<void> => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = createLayout(doc, 'LAPORAN PENJUALAN TITIPAN', dateLabel);
  const { margin, contentW } = L;
  const subX = margin + contentW - 6; // tepi kanan kolom subtotal
  const fileName = 'laporan_titipan_' + slug(dateLabel) + '.pdf';

  // Hanya transaksi yang punya item titipan; hanya item titipan yang dihitung
  const rows = transactions
    .map(tx => ({ tx, items: tx.items.filter(isConsignment) }))
    .filter(r => r.items.length > 0);

  if (rows.length === 0) {
    L.y += 6;
    L.noteText('Tidak ada penjualan titipan pada tanggal ini.');
    L.addPageNumbers();
    doc.save(fileName);
    return;
  }

  // ===== AGGREGASI (pakai snapshot uang, bukan persen) =====
  let units = 0, revenue = 0, commission = 0, share = 0;
  const consignorAgg = new Map<string, { name: string; qty: number; revenue: number; commission: number; share: number }>();

  rows.forEach(({ items }) => {
    items.forEach(item => {
      units += item.quantity;
      revenue += item.subtotal;
      commission += item.canteenCommission ?? 0;
      share += item.consignorShare ?? 0;

      const key = item.consignorId || item.consignorName || 'Tanpa Penitip';
      const prev = consignorAgg.get(key) || { name: item.consignorName || 'Tanpa Penitip', qty: 0, revenue: 0, commission: 0, share: 0 };
      prev.qty += item.quantity;
      prev.revenue += item.subtotal;
      prev.commission += item.canteenCommission ?? 0;
      prev.share += item.consignorShare ?? 0;
      consignorAgg.set(key, prev);
    });
  });

  // ===== SECTION: RINGKASAN =====
  L.sectionTitle('RINGKASAN');
  L.summaryRows([
    { label: 'Jumlah Transaksi Titipan', value: rows.length, display: String(rows.length) },
    { label: 'Total Unit Terjual', value: units, display: String(units) },
    { label: 'Omzet Titipan', value: revenue },
    { label: 'Komisi Kantin', value: commission, color: '#15803d' },
    { label: 'Hak Penitip (kewajiban bayar)', value: share, color: '#b45309', bold: true },
  ]);
  L.y += 4;

  L.noteText('Catatan: Hak penitip BUKAN pendapatan kantin dan wajib dibayarkan ke penitip.');

  // ===== SECTION: RINCIAN TRANSAKSI =====
  L.y += 3;
  L.sectionTitle('RINCIAN TRANSAKSI PER PEMBELI');

  rows.forEach(({ tx, items }, idx) => {
    const itemH = 5.2;
    const cardH = 15 + items.length * itemH + 9;
    L.ensureSpace(cardH + 2);
    const top = L.y;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...rgb('#e2e8f0'));
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, top, contentW, cardH, 3, 3, 'FD');

    // Nama + waktu
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...rgb('#1e293b'));
    doc.text(`${idx + 1}. ${tx.customerName}`, margin + 5, top + 7);
    const nameW = doc.getTextWidth(`${idx + 1}. ${tx.customerName}`);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...rgb('#94a3b8'));
    doc.text(`(${wibTime(tx.date)})`, margin + 5 + nameW + 2, top + 7);

    let iy = top + 14;
    items.forEach(item => {
      const label = `• ${item.productName} (Titipan: ${item.consignorName || 'Tanpa Penitip'}) × ${item.quantity}`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...rgb('#334155'));
      doc.text(L.fitText(label, subX - (margin + 5) - 26), margin + 5, iy);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...rgb('#0f172a'));
      doc.text(formatRp(item.subtotal), subX, iy, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      iy += itemH;
    });

    const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
    doc.setDrawColor(...L.lineColor);
    doc.setLineWidth(0.3);
    doc.line(margin + 4, iy - 1.5, margin + contentW - 4, iy - 1.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...rgb('#0f172a'));
    doc.text(`Subtotal Titipan: ${formatRp(subtotal)}`, subX, iy + 4.5, { align: 'right' });

    L.y = top + cardH + 4;
  });

  // ===== SECTION: REKAP PER PENITIP =====
  L.y += 6;
  L.sectionTitle('REKAP PER PENITIP');

  const tName = margin + 4;
  const tQty = margin + contentW - 104;
  const tSales = margin + contentW - 72;
  const tComm = margin + contentW - 36;
  const tShare = margin + contentW - 4;

  L.tableHeader([
    { text: 'NAMA PENITIP', x: tName + 2 },
    { text: 'QTY', x: tQty, align: 'right' },
    { text: 'OMZET', x: tSales, align: 'right' },
    { text: 'KOMISI KANTIN', x: tComm, align: 'right' },
    { text: 'HAK PENITIP', x: tShare, align: 'right' },
  ]);

  let tQtySum = 0, tSalesSum = 0, tCommSum = 0, tShareSum = 0, tIdx = 0;
  consignorAgg.forEach(v => {
    L.tableRow([
      { text: L.fitText(`${tIdx + 1}. ${v.name}`, tQty - tName - 8), x: tName + 2 },
      { text: String(v.qty), x: tQty, align: 'right', color: '#64748b' },
      { text: formatRp(v.revenue), x: tSales, align: 'right', color: '#0f172a' },
      { text: formatRp(v.commission), x: tComm, align: 'right', color: '#15803d' },
      { text: formatRp(v.share), x: tShare, align: 'right', color: '#b45309', bold: true },
    ], tIdx % 2 === 0 ? '#f8fafc' : '#ffffff');
    tQtySum += v.qty; tSalesSum += v.revenue; tCommSum += v.commission; tShareSum += v.share; tIdx++;
  });

  L.tableRow([
    { text: 'TOTAL :', x: tName + 2, bold: true, color: '#0f172a' },
    { text: String(tQtySum), x: tQty, align: 'right', bold: true, color: '#0f172a' },
    { text: formatRp(tSalesSum), x: tSales, align: 'right', bold: true, color: '#0f172a' },
    { text: formatRp(tCommSum), x: tComm, align: 'right', bold: true, color: '#15803d' },
    { text: formatRp(tShareSum), x: tShare, align: 'right', bold: true, color: '#b45309' },
  ], '#e2e8f0');
  L.y += 5;

  L.noteText('Catatan: Hak penitip bukan pendapatan kantin. Kantin hanya menerima komisi; sisanya menjadi hak penitip.');

  L.addPageNumbers();
  doc.save(fileName);
};
