import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  Boxes,
  Check,
  ChevronDown,
  CreditCard,
  Edit3,
  FileText,
  Download,
  HandCoins,
  Info,
  Package,
  PackagePlus,
  Percent,
  Phone,
  Plus,
  Receipt,
  Search,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ConsignmentProductInput,
  Consignor,
  ConsignorInput,
  Product,
  Transaction,
  TransactionItem,
  TitipanTabProps,
} from './types';
import { generateConsignmentReportPdf, buildDateLabel } from './pdfReport';

// --- Aggregates -------------------------------------------------------------

interface Agg {
  qty: number;
  revenue: number;
  commission: number;
  share: number;
}

interface ProductRow extends Agg {
  product: Product;
}

interface PayoutRow {
  id: string;
  date: string;
  displayDate: string;
  amount: number;
  note?: string;
}

interface ConsignorRow {
  consignor: Consignor;
  products: ProductRow[];
  productCount: number;
  stockUnits: number;
  stockValue: number;
  qty: number;
  revenue: number;
  commission: number;
  share: number;
  paid: number;
  remaining: number;
  payoutList: PayoutRow[];
}

interface TransactionRow {
  tx: Transaction;
  items: Array<{ item: TransactionItem; consignorName: string }>;
  share: number;
  commission: number;
  hasCanteenItem: boolean;
}

const ZERO_AGG: Agg = { qty: 0, revenue: 0, commission: 0, share: 0 };

const inputClass =
  'w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7AAACE] focus:border-[#7AAACE]';
const labelClass = 'block text-xs font-semibold text-slate-700 mb-1';

/** Tanggal WIB (UTC+7) dalam format YYYY-MM-DD. */
const wibDateKey = (iso: string): string => {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  return new Date(time + 7 * 3600e3).toISOString().slice(0, 10);
};

const initialsOf = (name: string): string => name.trim().charAt(0).toUpperCase() || '?';

// --- Small presentational pieces -------------------------------------------

function Modal({
  titleId,
  title,
  icon,
  onClose,
  children,
}: {
  titleId: string;
  title: string;
  icon: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        <div className="bg-[#355872] px-4 py-3.5 text-white flex items-center justify-between shrink-0">
          <h3 id={titleId} className="font-bold text-sm sm:text-base flex items-center gap-2">
            <span className="text-[#9CD5FF]">{icon}</span>
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1 -mr-1 text-white/80 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormActions({
  onCancel,
  saving,
  label,
}: {
  onCancel: () => void;
  saving: boolean;
  label: string;
}) {
  return (
    <div className="pt-3 mt-1 border-t border-slate-200 flex justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        disabled={saving}
        className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50 transition-colors"
      >
        Batal
      </button>
      <button
        type="submit"
        disabled={saving}
        className="px-4 py-2 text-xs font-semibold text-white bg-[#355872] hover:bg-[#284357] rounded-lg cursor-pointer disabled:opacity-50 flex items-center gap-1.5 transition-colors"
      >
        {saving ? null : <Check className="w-3.5 h-3.5" />}
        {saving ? 'Menyimpan...' : label}
      </button>
    </div>
  );
}

function MiniStat({ label, value, tone = 'text-[#355872]' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-1.5 min-w-0">
      <p className="text-[10px] text-slate-500 leading-tight truncate">{label}</p>
      <p className={`text-xs font-bold font-roboto truncate ${tone}`}>{value}</p>
    </div>
  );
}

// --- Component --------------------------------------------------------------

type ConsignorForm = {
  id: string | null;
  name: string;
  phone: string;
  commissionPercent: number | '';
  note: string;
};

type ProductForm = {
  id: string | null;
  consignorId: string;
  name: string;
  category: string;
  price: number | '';
  stock: number | '';
  unit: string;
};

type DeleteTarget = { kind: 'consignor' | 'product'; id: string; name: string };

export default function TitipanTab({
  consignors,
  products,
  transactions,
  payouts,
  formatRupiah,
  showToast,
  onSaveConsignor,
  onDeleteConsignor,
  onSaveConsignmentProduct,
  onDeleteConsignmentProduct,
  onRecordPayout,
  onDeleteTransaction,
}: TitipanTabProps) {
  const [consignorForm, setConsignorForm] = useState<ConsignorForm | null>(null);
  const [productForm, setProductForm] = useState<ProductForm | null>(null);
  const [payoutTarget, setPayoutTarget] = useState<string | null>(null);
  const [payoutAmount, setPayoutAmount] = useState<number | ''>('');
  const [payoutNote, setPayoutNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportDate, setReportDate] = useState('');
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  // --- Derived data ---------------------------------------------------------

  const totals = useMemo(() => {
    const productAgg = new Map<string, Agg>();
    const consignorAgg = new Map<string, Agg>();
    const consignorByProduct = new Map<string, string>();
    const grand: Agg = { ...ZERO_AGG };

    for (const product of products) {
      if (product.ownerType === 'consignment' && product.consignorId) {
        consignorByProduct.set(product.id, product.consignorId);
      }
    }

    const addTo = (map: Map<string, Agg>, key: string, value: Agg) => {
      const current = map.get(key) ?? { ...ZERO_AGG };
      map.set(key, {
        qty: current.qty + value.qty,
        revenue: current.revenue + value.revenue,
        commission: current.commission + value.commission,
        share: current.share + value.share,
      });
    };

    for (const tx of transactions) {
      for (const item of tx.items) {
        if (item.ownerType !== 'consignment') continue;
        const value: Agg = {
          qty: item.quantity || 0,
          revenue: item.subtotal || 0,
          commission: item.canteenCommission || 0,
          share: item.consignorShare || 0,
        };
        addTo(productAgg, item.productId, value);
        const consignorId = item.consignorId ?? consignorByProduct.get(item.productId);
        if (consignorId) addTo(consignorAgg, consignorId, value);
        grand.qty += value.qty;
        grand.revenue += value.revenue;
        grand.commission += value.commission;
        grand.share += value.share;
      }
    }

    return { productAgg, consignorAgg, consignorByProduct, grand };
  }, [transactions, products]);

  const consignorRows = useMemo<ConsignorRow[]>(() => {
    return consignors.map((consignor) => {
      const ownProducts = products.filter(
        (p) => p.ownerType === 'consignment' && p.consignorId === consignor.id
      );
      const productRows: ProductRow[] = ownProducts.map((product) => ({
        product,
        ...(totals.productAgg.get(product.id) ?? ZERO_AGG),
      }));
      const agg = totals.consignorAgg.get(consignor.id) ?? ZERO_AGG;

      const payoutList = payouts
        .filter((p) => p.consignorId === consignor.id)
        .slice()
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const paid = payoutList.reduce((sum, p) => sum + (p.amount || 0), 0);

      return {
        consignor,
        products: productRows,
        productCount: ownProducts.length,
        stockUnits: ownProducts.reduce((sum, p) => sum + p.stock, 0),
        stockValue: ownProducts.reduce((sum, p) => sum + p.price * p.stock, 0),
        qty: agg.qty,
        revenue: agg.revenue,
        commission: agg.commission,
        share: agg.share,
        paid,
        remaining: agg.share - paid,
        payoutList,
      };
    });
  }, [consignors, products, payouts, totals]);

  const summary = useMemo(() => {
    const consignmentProducts = products.filter((p) => p.ownerType === 'consignment');
    return {
      consignorCount: consignors.length,
      productCount: consignmentProducts.length,
      stockUnits: consignmentProducts.reduce((sum, p) => sum + p.stock, 0),
      stockValue: consignmentProducts.reduce((sum, p) => sum + p.price * p.stock, 0),
      soldQty: totals.grand.qty,
      revenue: totals.grand.revenue,
      commission: totals.grand.commission,
      unpaid: consignorRows.reduce((sum, row) => sum + Math.max(0, row.remaining), 0),
      unpaidCount: consignorRows.filter((row) => row.remaining > 0).length,
    };
  }, [consignors.length, products, consignorRows, totals]);

  const consignorIdSet = useMemo(() => new Set(consignors.map((c) => c.id)), [consignors]);

  // Produk titipan yang consignorId-nya tidak cocok dengan penitip mana pun (data lama).
  const orphanProducts = useMemo(
    () =>
      products.filter(
        (p) => p.ownerType === 'consignment' && (!p.consignorId || !consignorIdSet.has(p.consignorId))
      ),
    [products, consignorIdSet]
  );

  const transactionRows = useMemo(() => {
    const consignorNameById = new Map(consignors.map((c) => [c.id, c.name]));
    const query = searchQuery.trim().toLowerCase();
    const rows: TransactionRow[] = [];
    let share = 0;
    let commission = 0;

    for (const tx of transactions) {
      const items = tx.items
        .filter((item) => item.ownerType === 'consignment')
        .map((item) => {
          const consignorId = item.consignorId ?? totals.consignorByProduct.get(item.productId);
          return {
            item,
            consignorName: item.consignorName ?? (consignorId ? consignorNameById.get(consignorId) : undefined) ?? 'Penitip',
          };
        });
      if (items.length === 0) continue;

      if (query) {
        const matches =
          tx.customerName.toLowerCase().includes(query) ||
          tx.id.toLowerCase().includes(query) ||
          items.some(
            ({ item, consignorName }) =>
              item.productName.toLowerCase().includes(query) || consignorName.toLowerCase().includes(query)
          );
        if (!matches) continue;
      }

      const rowShare = items.reduce((sum, entry) => sum + (entry.item.consignorShare || 0), 0);
      const rowCommission = items.reduce((sum, entry) => sum + (entry.item.canteenCommission || 0), 0);

      rows.push({
        tx,
        items: items.map(({ item, consignorName }) => ({ item, consignorName })),
        share: rowShare,
        commission: rowCommission,
        hasCanteenItem: tx.items.some((item) => item.ownerType !== 'consignment'),
      });
      share += rowShare;
      commission += rowCommission;
    }

    rows.sort((a, b) => (b.tx.date || '').localeCompare(a.tx.date || ''));
    return { rows, share, commission };
  }, [transactions, consignors, totals.consignorByProduct, searchQuery]);

  const reportDateKey = reportDate || wibDateKey(new Date().toISOString());

  const reportTransactionCount = useMemo(
    () =>
      transactions.filter(
        (tx) => wibDateKey(tx.date) === reportDateKey && tx.items.some((item) => item.ownerType === 'consignment')
      ).length,
    [transactions, reportDateKey]
  );

  const categoryOptions = useMemo(() => {
    const base = ['Makanan', 'Minuman', 'Snack', 'Alat Tulis', 'Herbal'];
    const existing = products.map((p) => p.category).filter(Boolean);
    return Array.from(new Set([...base, ...existing]));
  }, [products]);

  const payoutRow = payoutTarget ? consignorRows.find((row) => row.consignor.id === payoutTarget) : undefined;
  const selectedProductConsignor = productForm
    ? consignors.find((c) => c.id === productForm.consignorId)
    : undefined;
  const remainingAfterPayout = payoutRow
    ? payoutRow.remaining - (Number(payoutAmount) || 0)
    : 0;
  const orphanStockUnits = orphanProducts.reduce((sum, p) => sum + p.stock, 0);
  const orphanStockValue = orphanProducts.reduce((sum, p) => sum + p.price * p.stock, 0);

  // --- Actions --------------------------------------------------------------

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openNewConsignor = () => {
    setConsignorForm({ id: null, name: '', phone: '', commissionPercent: 10, note: '' });
  };

  const openEditConsignor = (consignor: Consignor) => {
    setConsignorForm({
      id: consignor.id,
      name: consignor.name,
      phone: consignor.phone ?? '',
      commissionPercent: consignor.commissionPercent,
      note: consignor.note ?? '',
    });
  };

  const openNewProduct = (consignorId?: string) => {
    if (consignors.length === 0) {
      showToast('Tambahkan penitip dulu sebelum menitipkan barang.');
      return;
    }
    setProductForm({
      id: null,
      consignorId: consignorId ?? consignors[0].id,
      name: '',
      category: 'Makanan',
      price: '',
      stock: '',
      unit: 'pcs',
    });
  };

  const openEditProduct = (product: Product) => {
    setProductForm({
      id: product.id,
      consignorId: product.consignorId ?? consignors[0]?.id ?? '',
      name: product.name,
      category: product.category,
      price: product.price,
      stock: product.stock,
      unit: product.unit,
    });
  };

  // Produk yatim: prefill modal produk dengan penitip kosong agar user memilih pemiliknya.
  const openAssignOrphan = (product: Product) => {
    if (consignors.length === 0) {
      showToast('Tambahkan penitip dulu sebelum menugaskan barang ini.');
      return;
    }
    setProductForm({
      id: product.id,
      consignorId: '',
      name: product.name,
      category: product.category,
      price: product.price,
      stock: product.stock,
      unit: product.unit,
    });
  };

  const openPayout = (consignor: Consignor) => {
    const row = consignorRows.find((r) => r.consignor.id === consignor.id);
    if (!row || row.remaining <= 0) {
      showToast('Tidak ada kewajiban yang perlu dibayar untuk penitip ini.');
      return;
    }
    setPayoutTarget(consignor.id);
    setPayoutAmount('');
    setPayoutNote('');
  };

  const handleSaveConsignor = async (event: FormEvent) => {
    event.preventDefault();
    if (!consignorForm || isSaving) return;

    const name = consignorForm.name.trim();
    if (!name) {
      showToast('Nama penitip wajib diisi.');
      return;
    }
    const percent = Number(consignorForm.commissionPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      showToast('Komisi harus berada di antara 0 sampai 100 persen.');
      return;
    }

    const data: ConsignorInput = {
      name,
      phone: consignorForm.phone.trim(),
      commissionPercent: percent,
      note: consignorForm.note.trim(),
    };

    setIsSaving(true);
    try {
      const ok = await onSaveConsignor(data, consignorForm.id ?? undefined);
      if (ok) {
        showToast(consignorForm.id ? 'Data penitip berhasil diperbarui.' : 'Penitip baru berhasil ditambahkan.');
        setConsignorForm(null);
      }
    } catch (error) {
      console.error('[Titipan] Gagal menyimpan penitip:', error);
      showToast('Gagal menyimpan data penitip. Coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveProduct = async (event: FormEvent) => {
    event.preventDefault();
    if (!productForm || isSaving) return;

    if (!productForm.consignorId) {
      showToast('Pilih penitip pemilik barang.');
      return;
    }
    const name = productForm.name.trim();
    if (!name) {
      showToast('Nama barang wajib diisi.');
      return;
    }
    const price = Number(productForm.price);
    if (!Number.isFinite(price) || price <= 0) {
      showToast('Harga jual harus lebih dari 0.');
      return;
    }
    const stock = Number(productForm.stock);
    if (!Number.isFinite(stock) || stock < 0) {
      showToast('Stok tidak boleh negatif.');
      return;
    }

    const data: ConsignmentProductInput = {
      name,
      category: productForm.category.trim() || 'Lainnya',
      price: Math.round(price),
      stock: Math.floor(stock),
      unit: productForm.unit.trim() || 'pcs',
      consignorId: productForm.consignorId,
    };

    setIsSaving(true);
    try {
      const ok = await onSaveConsignmentProduct(data, productForm.id ?? undefined);
      if (ok) {
        showToast(productForm.id ? 'Barang titipan berhasil diperbarui.' : 'Barang titipan berhasil ditambahkan.');
        setProductForm(null);
      }
    } catch (error) {
      console.error('[Titipan] Gagal menyimpan barang titipan:', error);
      showToast('Gagal menyimpan barang titipan. Coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSavePayout = async (event: FormEvent) => {
    event.preventDefault();
    if (!payoutRow || isSaving) return;

    const amount = Number(payoutAmount);
    if (!Number.isFinite(amount) || amount < 1) {
      showToast('Nominal pembayaran minimal Rp 1.');
      return;
    }
    if (amount > payoutRow.remaining) {
      showToast(`Nominal melebihi kewajiban ${formatRupiah(payoutRow.remaining)}.`);
      return;
    }

    setIsSaving(true);
    try {
      const ok = await onRecordPayout(payoutRow.consignor.id, Math.round(amount), payoutNote.trim());
      if (ok) {
        showToast(`Pembayaran ${formatRupiah(Math.round(amount))} untuk ${payoutRow.consignor.name} tercatat.`);
        setPayoutTarget(null);
      }
    } catch (error) {
      console.error('[Titipan] Gagal mencatat pembayaran:', error);
      showToast('Gagal mencatat pembayaran penitip. Coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isSaving) return;
    const target = deleteTarget;

    setIsSaving(true);
    try {
      const ok =
        target.kind === 'consignor'
          ? await onDeleteConsignor(target.id)
          : await onDeleteConsignmentProduct(target.id);
      if (ok) {
        showToast(
          target.kind === 'consignor'
            ? `Penitip "${target.name}" berhasil dihapus.`
            : `Barang "${target.name}" berhasil dihapus.`
        );
        setDeleteTarget(null);
      }
    } catch (error) {
      console.error('[Titipan] Gagal menghapus data:', error);
      showToast('Gagal menghapus data. Coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateReport = async (event: FormEvent) => {
    event.preventDefault();
    if (isGeneratingReport) return;

    const filtered = transactions.filter(
      (tx) => wibDateKey(tx.date) === reportDateKey && tx.items.some((item) => item.ownerType === 'consignment')
    );
    if (filtered.length === 0) {
      showToast('Tidak ada transaksi titipan pada tanggal tersebut.');
      return;
    }

    setIsGeneratingReport(true);
    try {
      await generateConsignmentReportPdf(filtered, buildDateLabel(reportDateKey));
      setIsReportModalOpen(false);
      showToast('Laporan titipan berhasil dibuat.');
    } catch (error) {
      console.error('[Titipan] Gagal membuat laporan PDF:', error);
      showToast('Gagal membuat laporan titipan. Coba lagi.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  // --- Render ---------------------------------------------------------------

  const summaryCards = [
    {
      label: 'Jumlah Penitip',
      value: `${summary.consignorCount}`,
      hint: `${summary.productCount} barang titipan`,
      icon: <Users className="w-5 h-5" />,
      tone: 'bg-[#355872]/10 text-[#355872]',
      valueTone: 'text-[#355872]',
    },
    {
      label: 'Unit Stok Titipan',
      value: `${summary.stockUnits}`,
      hint: 'Siap dijual di kantin',
      icon: <Boxes className="w-5 h-5" />,
      tone: 'bg-[#7AAACE]/15 text-[#355872]',
      valueTone: 'text-[#355872]',
    },
    {
      label: 'Nilai Stok',
      value: formatRupiah(summary.stockValue),
      hint: 'Harga jual × stok tersisa',
      icon: <Package className="w-5 h-5" />,
      tone: 'bg-[#9CD5FF]/25 text-[#355872]',
      valueTone: 'text-[#355872]',
    },
    {
      label: 'Total Terjual',
      value: formatRupiah(summary.revenue),
      hint: `${summary.soldQty} unit terjual`,
      icon: <TrendingUp className="w-5 h-5" />,
      tone: 'bg-emerald-500/10 text-emerald-700',
      valueTone: 'text-emerald-700',
    },
    {
      label: 'Komisi Kantin',
      value: formatRupiah(summary.commission),
      hint: 'Dari transaksi titipan',
      icon: <Percent className="w-5 h-5" />,
      tone: 'bg-amber-500/10 text-amber-700',
      valueTone: 'text-amber-700',
    },
    {
      label: 'Kewajiban Belum Dibayar',
      value: formatRupiah(summary.unpaid),
      hint: summary.unpaidCount > 0 ? `${summary.unpaidCount} penitip belum lunas` : 'Semua penitip sudah lunas',
      icon: <HandCoins className="w-5 h-5" />,
      tone: 'bg-rose-500/10 text-rose-600',
      valueTone: summary.unpaid > 0 ? 'text-rose-600' : 'text-emerald-700',
    },
  ];

  return (
    <div className="space-y-6">
      {/* A. Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-start gap-3 min-w-0"
          >
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${card.tone}`}>
              {card.icon}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 leading-tight">{card.label}</p>
              <p className={`text-sm sm:text-base font-bold font-roboto mt-0.5 truncate ${card.valueTone}`}>
                {card.value}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">{card.hint}</p>
            </div>
          </div>
        ))}
      </div>

      {/* B. Action bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-base text-[#355872]">Manajemen Barang Titipan</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola penitip, stok titipan, komisi kantin, dan pembayaran hak penitip.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <button
            type="button"
            onClick={openNewConsignor}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg bg-[#355872] hover:bg-[#284357] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            Tambah Penitip
          </button>
          <button
            type="button"
            onClick={() => openNewProduct()}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg bg-[#9CD5FF]/25 hover:bg-[#9CD5FF]/40 border border-[#7AAACE]/60 text-[#355872] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <PackagePlus className="w-4 h-4" />
            Titip Barang
          </button>
        </div>
      </div>

      {/* B2. Peringatan produk titipan tanpa penitip */}
      {orphanProducts.length > 0 && (
        <section className="bg-white rounded-xl border border-amber-200 shadow-xs overflow-hidden">
          <div className="p-4 flex items-start gap-3 bg-amber-50/60 border-b border-amber-100">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm text-amber-900">Barang Titipan Tanpa Penitip</h2>
              <p className="text-[11px] text-amber-800/80 mt-0.5">
                {orphanProducts.length} barang · {orphanStockUnits} unit · nilai stok{' '}
                <span className="font-roboto font-semibold">{formatRupiah(orphanStockValue)}</span>. Barang
                tersimpan tapi penitipnya tidak ditemukan. Tugaskan ke penitip atau hapus.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-slate-100">
            {orphanProducts.map((product) => (
              <li
                key={product.id}
                className="p-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 truncate">{product.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {product.category} · stok {product.stock} {product.unit}
                  </p>
                </div>
                <span className="text-xs font-roboto font-semibold text-[#355872] sm:w-28 sm:text-right shrink-0">
                  {formatRupiah(product.price)}
                </span>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openAssignOrphan(product)}
                    aria-label={`Tugaskan ${product.name} ke penitip`}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Tugaskan
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({ kind: 'product', id: product.id, name: product.name })
                    }
                    aria-label={`Hapus ${product.name}`}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* C. Daftar penitip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-base text-[#355872]">Daftar Penitip</h2>
          <span className="text-[11px] text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md font-roboto">
            {consignors.length} penitip
          </span>
        </div>

        {consignors.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center">
            <Users className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 mt-2">Belum ada penitip</p>
            <p className="text-xs text-slate-500 mt-1 mb-3">
              Tambahkan penitip dulu, lalu catat barang yang mereka titipkan di kantin.
            </p>
            <button
              type="button"
              onClick={openNewConsignor}
              className="px-4 py-2 rounded-lg bg-[#355872] hover:bg-[#284357] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Tambah Penitip
            </button>
          </div>
        ) : (
          consignorRows.map((row) => {
            const isOpen = expandedIds.includes(row.consignor.id);
            const panelId = `titipan-panel-${row.consignor.id}`;
            const isOverpaid = row.remaining < 0;
            const isPaidOff = row.remaining === 0;

            return (
              <article
                key={row.consignor.id}
                className={`bg-white rounded-xl border shadow-xs transition-colors ${
                  isOpen ? 'border-[#7AAACE]' : 'border-slate-200'
                }`}
              >
                <div className="p-4">
                  <div className="flex flex-col lg:flex-row lg:items-start gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#7AAACE] to-[#355872] text-white flex items-center justify-center font-bold text-sm shrink-0">
                        {initialsOf(row.consignor.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="font-bold text-sm text-slate-800 truncate">{row.consignor.name}</h3>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#9CD5FF]/30 text-[#355872] border border-[#9CD5FF]/50">
                            Komisi {row.consignor.commissionPercent}%
                          </span>
                          {row.remaining > 0 ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                              Belum lunas
                            </span>
                          ) : isOverpaid ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                              Lebih bayar
                            </span>
                          ) : isPaidOff ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                              <BadgeCheck className="w-3 h-3" />
                              Lunas
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-1">
                          <Phone className="w-3 h-3 shrink-0" />
                          {row.consignor.phone?.trim() || 'Nomor telepon belum diisi'}
                        </p>
                        {row.consignor.note?.trim() && (
                          <p className="text-[11px] text-slate-400 mt-0.5 truncate">{row.consignor.note}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap lg:justify-end shrink-0">
                      <button
                        type="button"
                        onClick={() => openNewProduct(row.consignor.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#7AAACE]/60 bg-[#9CD5FF]/20 hover:bg-[#9CD5FF]/40 text-[#355872] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        Titip Barang
                      </button>
                      <button
                        type="button"
                        onClick={() => openPayout(row.consignor)}
                        disabled={row.remaining <= 0}
                        title={row.remaining <= 0 ? 'Tidak ada kewajiban yang perlu dibayar' : 'Catat pembayaran hak penitip'}
                        className="px-2.5 py-1.5 rounded-lg bg-[#355872] hover:bg-[#284357] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <HandCoins className="w-3.5 h-3.5" />
                        Bayar Penitip
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditConsignor(row.consignor)}
                        aria-label={`Edit penitip ${row.consignor.name}`}
                        title="Edit penitip"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#355872] hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({ kind: 'consignor', id: row.consignor.id, name: row.consignor.name })
                        }
                        aria-label={`Hapus penitip ${row.consignor.name}`}
                        title="Hapus penitip"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(row.consignor.id)}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        aria-label={isOpen ? 'Sembunyikan detail penitip' : 'Tampilkan detail penitip'}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#355872] hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2 mt-3 pt-3 border-t border-slate-100">
                    <MiniStat label="Produk" value={`${row.productCount}`} />
                    <MiniStat label="Unit Stok" value={`${row.stockUnits}`} />
                    <MiniStat label="Terjual" value={`${row.qty} unit`} />
                    <MiniStat label="Omzet" value={formatRupiah(row.revenue)} />
                    <MiniStat label="Hak Penitip" value={formatRupiah(row.share)} />
                    <MiniStat label="Sudah Dibayar" value={formatRupiah(row.paid)} tone="text-emerald-700" />
                    <MiniStat
                      label="Sisa Kewajiban"
                      value={formatRupiah(Math.max(0, row.remaining))}
                      tone={row.remaining > 0 ? 'text-rose-600' : 'text-emerald-700'}
                    />
                  </div>
                </div>

                {isOpen && (
                  <div id={panelId} className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-4">
                    {/* Produk titipan */}
                    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                      <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-100">
                        <h4 className="text-xs font-bold text-[#355872] flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5" />
                          Barang Titipan ({row.productCount})
                        </h4>
                        <span className="text-[10px] text-slate-500 font-roboto">
                          Nilai stok {formatRupiah(row.stockValue)}
                        </span>
                      </div>

                      {row.products.length === 0 ? (
                        <p className="p-3 text-[11px] text-slate-500">
                          Belum ada barang titipan untuk penitip ini.
                        </p>
                      ) : (
                        <>
                          <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="bg-slate-50 text-slate-500">
                                <tr>
                                  <th className="text-left font-semibold px-3 py-2">Nama Barang</th>
                                  <th className="text-right font-semibold px-3 py-2">Harga Jual</th>
                                  <th className="text-right font-semibold px-3 py-2">Stok</th>
                                  <th className="text-right font-semibold px-3 py-2">Terjual</th>
                                  <th className="text-right font-semibold px-3 py-2">Omzet</th>
                                  <th className="text-right font-semibold px-3 py-2">Komisi Kantin</th>
                                  <th className="text-right font-semibold px-3 py-2">Hak Penitip</th>
                                  <th className="text-right font-semibold px-3 py-2">Aksi</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {row.products.map((entry) => (
                                  <tr key={entry.product.id} className="hover:bg-slate-50/60">
                                    <td className="px-3 py-2">
                                      <p className="font-semibold text-slate-800">{entry.product.name}</p>
                                      <p className="text-[10px] text-slate-500">{entry.product.category}</p>
                                    </td>
                                    <td className="px-3 py-2 text-right font-roboto text-slate-700">
                                      {formatRupiah(entry.product.price)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-roboto text-slate-700">
                                      {entry.product.stock} {entry.product.unit}
                                    </td>
                                    <td className="px-3 py-2 text-right font-roboto text-slate-700">{entry.qty}</td>
                                    <td className="px-3 py-2 text-right font-roboto text-slate-700">
                                      {formatRupiah(entry.revenue)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-roboto text-amber-700">
                                      {formatRupiah(entry.commission)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-roboto font-semibold text-[#355872]">
                                      {formatRupiah(entry.share)}
                                    </td>
                                    <td className="px-3 py-2">
                                      <div className="flex items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openEditProduct(entry.product)}
                                          aria-label={`Edit barang ${entry.product.name}`}
                                          title="Edit barang"
                                          className="p-1.5 rounded-md text-slate-500 hover:text-[#355872] hover:bg-slate-100 cursor-pointer transition-colors"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setDeleteTarget({
                                              kind: 'product',
                                              id: entry.product.id,
                                              name: entry.product.name,
                                            })
                                          }
                                          aria-label={`Hapus barang ${entry.product.name}`}
                                          title="Hapus barang"
                                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="md:hidden divide-y divide-slate-100">
                            {row.products.map((entry) => (
                              <div key={entry.product.id} className="p-3 space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-800">{entry.product.name}</p>
                                    <p className="text-[10px] text-slate-500">{entry.product.category}</p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openEditProduct(entry.product)}
                                      aria-label={`Edit barang ${entry.product.name}`}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-[#355872] hover:bg-slate-100 cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDeleteTarget({
                                          kind: 'product',
                                          id: entry.product.id,
                                          name: entry.product.name,
                                        })
                                      }
                                      aria-label={`Hapus barang ${entry.product.name}`}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                                  <div>
                                    <span className="text-slate-500">Harga jual: </span>
                                    <span className="font-roboto text-slate-800">
                                      {formatRupiah(entry.product.price)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Stok: </span>
                                    <span className="font-roboto text-slate-800">
                                      {entry.product.stock} {entry.product.unit}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Terjual: </span>
                                    <span className="font-roboto text-slate-800">{entry.qty} unit</span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Omzet: </span>
                                    <span className="font-roboto text-slate-800">{formatRupiah(entry.revenue)}</span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Komisi: </span>
                                    <span className="font-roboto text-amber-700">
                                      {formatRupiah(entry.commission)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Hak penitip: </span>
                                    <span className="font-roboto font-semibold text-[#355872]">
                                      {formatRupiah(entry.share)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Riwayat pembayaran */}
                    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                      <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-100">
                        <h4 className="text-xs font-bold text-[#355872] flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" />
                          Riwayat Pembayaran ({row.payoutList.length})
                        </h4>
                        <span className="text-[10px] text-slate-500">
                          Total dibayar{' '}
                          <strong className="font-roboto text-emerald-700">{formatRupiah(row.paid)}</strong>
                        </span>
                      </div>

                      {row.payoutList.length === 0 ? (
                        <p className="p-3 text-[11px] text-slate-500">
                          Belum ada pembayaran untuk penitip ini.
                        </p>
                      ) : (
                        <ul className="divide-y divide-slate-100">
                          {row.payoutList.map((payout) => (
                            <li key={payout.id} className="px-3 py-2 flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-slate-700">
                                  {payout.displayDate || wibDateKey(payout.date) || '-'}
                                </p>
                                {payout.note?.trim() && (
                                  <p className="text-[10px] text-slate-500 truncate">{payout.note}</p>
                                )}
                              </div>
                              <span className="text-xs font-bold font-roboto text-emerald-700 shrink-0">
                                {formatRupiah(payout.amount)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      {/* D. Riwayat transaksi titipan */}
      <section className="space-y-3">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base text-[#355872] flex items-center gap-2">
              <Receipt className="w-4 h-4" />
              Riwayat Transaksi Titipan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {transactionRows.rows.length} transaksi · hak penitip{' '}
              <span className="font-roboto font-semibold text-[#355872]">{formatRupiah(transactionRows.share)}</span>{' '}
              · komisi kantin{' '}
              <span className="font-roboto font-semibold text-amber-700">
                {formatRupiah(transactionRows.commission)}
              </span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center lg:justify-end">
            <div className="relative w-full sm:w-64">
              <label htmlFor="titipan-search" className="sr-only">
                Cari transaksi titipan
              </label>
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                id="titipan-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pembeli, kode transaksi, barang, atau penitip..."
                className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7AAACE]"
              />
              {searchQuery !== '' && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="px-3 py-2 rounded-lg border border-[#7AAACE]/60 bg-[#9CD5FF]/20 hover:bg-[#9CD5FF]/40 text-[#355872] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh PDF
            </button>
          </div>
        </div>

        {transactionRows.rows.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center">
            <Receipt className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 mt-2">Tidak ada transaksi titipan</p>
            <p className="text-xs text-slate-500 mt-1">
              {searchQuery.trim() !== ''
                ? 'Tidak ada transaksi yang cocok dengan pencarian.'
                : 'Transaksi yang memuat barang titipan akan muncul di sini.'}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-3 py-2.5">Tanggal</th>
                    <th className="text-left font-semibold px-3 py-2.5">Pembeli</th>
                    <th className="text-left font-semibold px-3 py-2.5">Item Titipan</th>
                    <th className="text-right font-semibold px-3 py-2.5">Total Belanja</th>
                    <th className="text-right font-semibold px-3 py-2.5">Hak Penitip</th>
                    <th className="text-right font-semibold px-3 py-2.5">Komisi Kantin</th>
                    <th className="text-left font-semibold px-3 py-2.5">Metode</th>
                    <th className="text-right font-semibold px-3 py-2.5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transactionRows.rows.map((row) => {
                    const isCash = row.tx.paymentMethod === 'cash';
                    return (
                      <tr key={row.tx.id} className="hover:bg-slate-50/60 align-top">
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <p className="text-slate-700">{row.tx.displayDate || '-'}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{row.tx.id}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-slate-800">{row.tx.customerName}</p>
                        </td>
                        <td className="px-3 py-2.5 max-w-[240px]">
                          <div className="space-y-1">
                            {row.items.map(({ item, consignorName }, index) => (
                              <div key={`${item.productId}-${index}`} className="leading-tight">
                                <span className="text-slate-700 font-medium">{item.productName}</span>
                                <span className="text-[11px] text-slate-400 font-roboto"> ×{item.quantity}</span>
                                <p className="text-[10px] text-slate-400">{consignorName}</p>
                              </div>
                            ))}
                            {row.hasCanteenItem && (
                              <span className="inline-block text-[10px] text-amber-700 bg-amber-50 border border-amber-100 rounded px-1.5 py-0.5">
                                termasuk barang kantin
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-roboto font-semibold text-slate-800 whitespace-nowrap">
                          {formatRupiah(row.tx.totalAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-roboto text-[#355872] whitespace-nowrap">
                          {formatRupiah(row.share)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-roboto text-amber-700 whitespace-nowrap">
                          {formatRupiah(row.commission)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                              isCash
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-[#9CD5FF]/30 text-[#355872] border border-[#7AAACE]/40'
                            }`}
                          >
                            {isCash ? <Banknote className="w-3 h-3" /> : <CreditCard className="w-3 h-3" />}
                            {isCash ? 'Tunai' : 'Tabungan'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteTransaction(row.tx)}
                            aria-label={`Hapus transaksi ${row.tx.id}`}
                            title="Hapus transaksi"
                            className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer transition-colors inline-flex"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile */}
            <ul className="md:hidden divide-y divide-slate-100">
              {transactionRows.rows.map((row) => {
                const isCash = row.tx.paymentMethod === 'cash';
                return (
                  <li key={row.tx.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate">{row.tx.customerName}</p>
                        <p className="text-[10px] text-slate-400 font-roboto">
                          {row.tx.displayDate || '-'} · {row.tx.id}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            isCash
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-[#9CD5FF]/30 text-[#355872] border border-[#7AAACE]/40'
                          }`}
                        >
                          {isCash ? <Banknote className="w-3 h-3" /> : <CreditCard className="w-3 h-3" />}
                          {isCash ? 'Tunai' : 'Tabungan'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(row.tx)}
                          aria-label={`Hapus transaksi ${row.tx.id}`}
                          title="Hapus transaksi"
                          className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="rounded-lg bg-slate-50 border border-slate-100 p-2 space-y-1">
                      {row.items.map(({ item, consignorName }, index) => (
                        <div key={`${item.productId}-${index}`} className="leading-tight">
                          <span className="text-[11px] text-slate-700 font-medium">{item.productName}</span>
                          <span className="text-[11px] text-slate-400 font-roboto"> ×{item.quantity}</span>
                          <p className="text-[10px] text-slate-400">{consignorName}</p>
                        </div>
                      ))}
                      {row.hasCanteenItem && (
                        <p className="text-[10px] text-amber-700">termasuk barang kantin</p>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <p className="text-slate-500">Total belanja</p>
                        <p className="font-roboto font-semibold text-slate-800">
                          {formatRupiah(row.tx.totalAmount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Hak penitip</p>
                        <p className="font-roboto text-[#355872]">{formatRupiah(row.share)}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Komisi</p>
                        <p className="font-roboto text-amber-700">{formatRupiah(row.commission)}</p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {/* E1. Modal penitip */}
      {consignorForm && (
        <Modal
          titleId="titipan-consignor-title"
          title={consignorForm.id ? 'Edit Penitip' : 'Tambah Penitip'}
          icon={<Users className="w-5 h-5" />}
          onClose={() => {
            if (!isSaving) setConsignorForm(null);
          }}
        >
          <form onSubmit={handleSaveConsignor} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
            <div>
              <label htmlFor="titipan-consignor-name" className={labelClass}>
                Nama Penitip <span className="text-rose-500">*</span>
              </label>
              <input
                id="titipan-consignor-name"
                type="text"
                required
                autoFocus
                placeholder="Contoh: Ustadzah Aisyah"
                value={consignorForm.name}
                onChange={(e) => setConsignorForm({ ...consignorForm, name: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="titipan-consignor-phone" className={labelClass}>
                Nomor Telepon
              </label>
              <input
                id="titipan-consignor-phone"
                type="tel"
                placeholder="08xxxxxxxxxx"
                value={consignorForm.phone}
                onChange={(e) => setConsignorForm({ ...consignorForm, phone: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="titipan-consignor-commission" className={labelClass}>
                Komisi Kantin (%)
              </label>
              <input
                id="titipan-consignor-commission"
                type="number"
                min="0"
                max="100"
                step="1"
                value={consignorForm.commissionPercent}
                onChange={(e) =>
                  setConsignorForm({
                    ...consignorForm,
                    commissionPercent: e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
                className={`${inputClass} font-roboto`}
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Persentase bagian kantin dari harga jual. Sisanya menjadi hak penitip.
              </p>
            </div>

            <div>
              <label htmlFor="titipan-consignor-note" className={labelClass}>
                Catatan
              </label>
              <textarea
                id="titipan-consignor-note"
                rows={2}
                placeholder="Catatan tambahan (opsional)"
                value={consignorForm.note}
                onChange={(e) => setConsignorForm({ ...consignorForm, note: e.target.value })}
                className={`${inputClass} resize-none`}
              />
            </div>

            <FormActions
              onCancel={() => setConsignorForm(null)}
              saving={isSaving}
              label={consignorForm.id ? 'Simpan Perubahan' : 'Simpan Penitip'}
            />
          </form>
        </Modal>
      )}

      {/* E2. Modal produk titipan */}
      {productForm && (
        <Modal
          titleId="titipan-product-title"
          title={productForm.id ? 'Edit Barang Titipan' : 'Titip Barang Baru'}
          icon={<PackagePlus className="w-5 h-5" />}
          onClose={() => {
            if (!isSaving) setProductForm(null);
          }}
        >
          <form onSubmit={handleSaveProduct} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
            <div>
              <label htmlFor="titipan-product-consignor" className={labelClass}>
                Penitip <span className="text-rose-500">*</span>
              </label>
              <select
                id="titipan-product-consignor"
                required
                value={productForm.consignorId}
                onChange={(e) => setProductForm({ ...productForm, consignorId: e.target.value })}
                className={inputClass}
              >
                <option value="">Pilih penitip</option>
                {consignors.map((consignor) => (
                  <option key={consignor.id} value={consignor.id}>
                    {consignor.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedProductConsignor && (
              <div className="flex items-start gap-2 p-2.5 bg-[#9CD5FF]/15 border border-[#7AAACE]/30 rounded-lg text-[11px] text-[#355872]">
                <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  Komisi kantin untuk {selectedProductConsignor.name}:{' '}
                  <strong className="font-roboto">{selectedProductConsignor.commissionPercent}%</strong>. Bagian
                  penitip dihitung dari harga jual saat transaksi.
                </span>
              </div>
            )}

            <div>
              <label htmlFor="titipan-product-name" className={labelClass}>
                Nama Barang <span className="text-rose-500">*</span>
              </label>
              <input
                id="titipan-product-name"
                type="text"
                required
                placeholder="Contoh: Pisang Goreng Madu"
                value={productForm.name}
                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="titipan-product-category" className={labelClass}>
                Kategori
              </label>
              <input
                id="titipan-product-category"
                type="text"
                list="titipan-category-options"
                placeholder="Makanan, Minuman, Snack..."
                value={productForm.category}
                onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                className={inputClass}
              />
              <datalist id="titipan-category-options">
                {categoryOptions.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="titipan-product-price" className={labelClass}>
                  Harga Jual (Rp) <span className="text-rose-500">*</span>
                </label>
                <input
                  id="titipan-product-price"
                  type="number"
                  min="1"
                  required
                  placeholder="5000"
                  value={productForm.price}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      price: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  className={`${inputClass} font-roboto`}
                />
              </div>

              <div>
                <label htmlFor="titipan-product-stock" className={labelClass}>
                  Stok <span className="text-rose-500">*</span>
                </label>
                <input
                  id="titipan-product-stock"
                  type="number"
                  min="0"
                  required
                  placeholder="0"
                  value={productForm.stock}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      stock: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  className={`${inputClass} font-roboto`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="titipan-product-unit" className={labelClass}>
                Satuan
              </label>
              <input
                id="titipan-product-unit"
                type="text"
                placeholder="pcs, botol, porsi, bks..."
                value={productForm.unit}
                onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                className={inputClass}
              />
            </div>

            <FormActions
              onCancel={() => setProductForm(null)}
              saving={isSaving}
              label={productForm.id ? 'Simpan Perubahan' : 'Simpan Barang'}
            />
          </form>
        </Modal>
      )}

      {/* E3. Modal bayar penitip */}
      {payoutTarget && payoutRow && (
        <Modal
          titleId="titipan-payout-title"
          title="Bayar Hak Penitip"
          icon={<HandCoins className="w-5 h-5" />}
          onClose={() => {
            if (!isSaving) setPayoutTarget(null);
          }}
        >
          <form onSubmit={handleSavePayout} className="overflow-y-auto">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-100">
              <p className="text-[11px] text-slate-500">Sisa kewajiban untuk</p>
              <p className="text-sm font-semibold text-slate-800">{payoutRow.consignor.name}</p>
              <p className="text-lg font-bold font-roboto text-[#355872] mt-0.5">
                {formatRupiah(payoutRow.remaining)}
              </p>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              <div>
                <label htmlFor="titipan-payout-amount" className={labelClass}>
                  Nominal Pembayaran (Rp) <span className="text-rose-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="titipan-payout-amount"
                    type="number"
                    required
                    min="1"
                    max={payoutRow.remaining}
                    placeholder="0"
                    value={payoutAmount}
                    onChange={(e) =>
                      setPayoutAmount(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    className={`${inputClass} font-roboto font-bold`}
                  />
                  <button
                    type="button"
                    onClick={() => setPayoutAmount(payoutRow.remaining)}
                    className="px-3 py-2 rounded-lg bg-[#9CD5FF]/25 hover:bg-[#9CD5FF]/40 border border-[#7AAACE]/60 text-[#355872] text-[11px] font-semibold shrink-0 cursor-pointer transition-colors"
                  >
                    Lunasi
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Minimal Rp 1, maksimal {formatRupiah(payoutRow.remaining)}.
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-[#9CD5FF]/15 border border-[#7AAACE]/30 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#355872]">Sisa setelah pembayaran</span>
                <span className="font-roboto font-bold text-[#355872]">
                  {formatRupiah(Math.max(0, remainingAfterPayout))}
                </span>
              </div>

              <div>
                <label htmlFor="titipan-payout-note" className={labelClass}>
                  Catatan
                </label>
                <textarea
                  id="titipan-payout-note"
                  rows={2}
                  placeholder="Contoh: Pembayaran tunai minggu pertama"
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  className={`${inputClass} resize-none`}
                />
              </div>

              <FormActions onCancel={() => setPayoutTarget(null)} saving={isSaving} label="Simpan Pembayaran" />
            </div>
          </form>
        </Modal>
      )}

      {/* E4. Modal laporan PDF titipan */}
      {isReportModalOpen && (
        <Modal
          titleId="titipan-report-title"
          title="Buat Laporan PDF"
          icon={<FileText className="w-5 h-5" />}
          onClose={() => {
            if (!isGeneratingReport) setIsReportModalOpen(false);
          }}
        >
          <form onSubmit={handleGenerateReport} className="overflow-y-auto">
            <div className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">Pilih Tanggal Laporan:</label>
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all has-checked:border-[#355872] has-checked:bg-[#355872]/5 border-slate-200 hover:border-slate-300">
                    <input
                      type="radio"
                      name="titipan-report-date-mode"
                      checked={reportDate === ''}
                      onChange={() => setReportDate('')}
                      className="accent-[#355872]"
                    />
                    <span className="text-xs font-semibold text-slate-800">Hari Ini</span>
                  </label>
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all has-checked:border-[#355872] has-checked:bg-[#355872]/5 border-slate-200 hover:border-slate-300">
                    <input
                      type="radio"
                      name="titipan-report-date-mode"
                      checked={reportDate !== ''}
                      onChange={() => setReportDate(reportDate || wibDateKey(new Date().toISOString()))}
                      className="accent-[#355872]"
                    />
                    <span className="text-xs font-semibold text-slate-800">Pilih Tanggal</span>
                  </label>
                  {reportDate !== '' && (
                    <input
                      type="date"
                      aria-label="Tanggal laporan"
                      value={reportDate}
                      onChange={(e) => setReportDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7AAACE] font-roboto"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#7AAACE]" />
                {reportTransactionCount > 0
                  ? `Ada ${reportTransactionCount} transaksi titipan pada tanggal ini. Laporan berisi rincian barang titipan, hak penitip, dan komisi kantin.`
                  : 'Belum ada transaksi titipan pada tanggal ini. Pilih tanggal lain.'}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsReportModalOpen(false)}
                disabled={isGeneratingReport}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50 transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isGeneratingReport}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#355872] hover:bg-[#284357] disabled:opacity-40 rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-4 h-4" />
                {isGeneratingReport ? 'Membuat...' : 'Buat Laporan'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* E5. Konfirmasi hapus */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => {
            if (!isSaving) setDeleteTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="titipan-delete-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 p-5 space-y-4"
          >
            <div className="w-12 h-12 bg-rose-100 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center">
              <h3 id="titipan-delete-title" className="font-bold text-base text-slate-800">
                {deleteTarget.kind === 'consignor' ? 'Hapus Penitip Ini?' : 'Hapus Barang Titipan Ini?'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Apakah Anda yakin ingin menghapus{' '}
                <strong>&quot;{deleteTarget.name}&quot;</strong>? Tindakan ini tidak dapat dibatalkan.
              </p>
              <p className="text-[11px] text-rose-600 bg-rose-50 p-2 rounded-lg border border-rose-100 mt-2">
                {deleteTarget.kind === 'consignor'
                  ? 'Barang titipan milik penitip ini juga akan dihapus dari daftar.'
                  : 'Riwayat transaksi yang sudah tercatat tidak berubah.'}
              </p>
            </div>

            <div className="flex gap-2 justify-center pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isSaving}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer disabled:opacity-50 shadow-xs flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isSaving ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
