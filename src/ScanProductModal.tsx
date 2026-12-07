import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Info,
  Loader2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { auth } from './firebase';
import type { CartItem, Product } from './types';

type ScanProductModalProps = {
  open: boolean;
  products: Product[];
  cart: CartItem[];
  formatRupiah: (value: number) => string;
  onClose: () => void;
  onAdd: (product: Product, quantity: number) => void;
  showToast: (message: string) => void;
};

type ScanStatus = 'idle' | 'scanning' | 'result' | 'unrecognized' | 'error';

type ScanResponse = {
  productId?: string | null;
  confidence?: number;
  error?: string;
};

function ScanMessage({
  icon,
  title,
  message,
  actionLabel,
  onAction,
  onClose,
}: {
  icon: ReactNode;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-6">
      <div className="bg-white rounded-2xl max-w-sm w-full p-5 text-center space-y-3 shadow-2xl">
        <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          {icon}
        </div>
        <div>
          <p className="font-bold text-sm text-slate-800">{title}</p>
          <p className="text-xs text-slate-500 mt-1">{message}</p>
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="w-full py-2.5 rounded-lg bg-[#355872] hover:bg-[#284357] text-white text-xs font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            {actionLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer transition-colors"
        >
          Tutup
        </button>
      </div>
    </div>
  );
}

export default function ScanProductModal({
  open,
  products,
  cart,
  formatRupiah,
  onClose,
  onAdd,
  showToast,
}: ScanProductModalProps) {
  const [status, setStatus] = useState<ScanStatus>('idle');
  const [result, setResult] = useState<Product | null>(null);
  const [message, setMessage] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [isCooldown, setIsCooldown] = useState(false);
  const [quantity, setQuantity] = useState(1);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);
  const cooldownTimerRef = useRef<number | null>(null);

  // Kamera: nyalakan saat modal dibuka, matikan total saat ditutup/unmount.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    setStatus('idle');
    setResult(null);
    setMessage('');
    setCameraError('');
    setIsCooldown(false);
    setQuantity(1);

    const start = async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Kamera hanya bisa dipakai lewat HTTPS.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      } catch (error) {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setCameraError('Izin kamera ditolak. Aktifkan izin kamera di browser.');
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setCameraError('Kamera tidak ditemukan.');
        } else {
          setCameraError('Kamera tidak dapat dibuka.');
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  useEffect(
    () => () => {
      if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
    },
    []
  );

  if (!open) return null;

  const capturedResult = status === 'result' ? result : null;
  const inCartQty = capturedResult
    ? cart.find((item) => item.product.id === capturedResult.id)?.quantity ?? 0
    : 0;
  const maxQuantity = capturedResult
    ? Math.max(0, capturedResult.stock - inCartQty)
    : 0;
  const isBusy = status === 'scanning';

  const close = () => {
    requestIdRef.current += 1;
    onClose();
  };

  const captureFrame = (): string | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;

    const maxSide = 800;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const base64 = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
    return base64 || null;
  };

  const handleScan = async () => {
    if (isBusy || isCooldown) return;

    const imageBase64 = captureFrame();
    if (!imageBase64) {
      showToast('Kamera belum siap. Coba lagi sebentar.');
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setStatus('scanning');
    setResult(null);
    setMessage('');

    try {
      const token = await auth.currentUser?.getIdToken();
      if (requestId !== requestIdRef.current) return;
      if (!token) {
        setStatus('error');
        setMessage('Sesi login tidak valid. Silakan masuk ulang.');
        return;
      }

      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          products: products.map((product) => ({
            id: product.id,
            name: product.name,
            category: product.category,
          })),
        }),
      });

      const data = (await response.json().catch(() => null)) as ScanResponse | null;
      if (requestId !== requestIdRef.current) return;

      if (!response.ok) {
        setStatus('error');
        setMessage(data?.error || 'Gagal mengenali produk. Periksa koneksi lalu coba lagi.');
        return;
      }

      const found = data?.productId
        ? products.find((product) => product.id === data.productId) ?? null
        : null;

      if (!found) {
        setStatus('unrecognized');
        return;
      }
      if (found.stock <= 0) showToast('Stok produk habis.');
      setQuantity(1);
      setResult(found);
      setStatus('result');
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      console.error('[Scan] Gagal mengenali produk:', error);
      setStatus('error');
      setMessage('Gagal mengenali produk. Periksa koneksi lalu coba lagi.');
    }
  };

  const retry = () => {
    requestIdRef.current += 1;
    setResult(null);
    setStatus('idle');
    setMessage('');
    setQuantity(1);
    setIsCooldown(true);
    if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = window.setTimeout(() => setIsCooldown(false), 800);
  };

  const confirmAdd = () => {
    if (!capturedResult) return;
    const remainingStock = Math.max(0, capturedResult.stock - inCartQty);
    if (remainingStock <= 0) {
      showToast(
        capturedResult.stock <= 0
          ? 'Stok produk habis.'
          : 'Jumlah di keranjang sudah mencapai batas stok.',
      );
      return;
    }
    const quantityToAdd = Math.min(quantity, remainingStock);
    onAdd(capturedResult, quantityToAdd);
    // Lanjut scan berikutnya; kamera hanya ditutup lewat tombol X.
    retry();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan produk dengan kamera"
      className="fixed inset-0 z-[70] bg-black"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="absolute inset-0 w-full h-full object-cover"
      />

      {/* Header */}
      <div className="absolute top-0 inset-x-0 z-10 p-4 pt-[calc(1rem_+_env(safe-area-inset-top))] flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent">
        <div className="flex items-center gap-2 text-white">
          <Camera className="w-5 h-5 text-[#9CD5FF]" />
          <p className="text-sm font-semibold">Scan Produk</p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Tutup kamera"
          className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white cursor-pointer transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Frame pemindaian */}
      {!capturedResult && status !== 'unrecognized' && status !== 'error' && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6">
          <div className="relative w-[78%] max-w-sm aspect-square">
            <span className="absolute top-0 left-0 w-10 h-10 border-t-4 border-l-4 border-[#9CD5FF] rounded-tl-lg" />
            <span className="absolute top-0 right-0 w-10 h-10 border-t-4 border-r-4 border-[#9CD5FF] rounded-tr-lg" />
            <span className="absolute bottom-0 left-0 w-10 h-10 border-b-4 border-l-4 border-[#9CD5FF] rounded-bl-lg" />
            <span className="absolute bottom-0 right-0 w-10 h-10 border-b-4 border-r-4 border-[#9CD5FF] rounded-br-lg" />
          </div>
          <p className="mt-4 text-xs font-medium text-white/90 bg-black/40 px-3 py-1.5 rounded-full">
            Arahkan kamera ke produk
          </p>
        </div>
      )}

      {/* Overlay proses */}
      {isBusy && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/60 gap-3" role="status" aria-live="polite">
          <Loader2 className="w-10 h-10 text-[#9CD5FF] animate-spin" />
          <p className="text-sm font-semibold text-white">Mengenali produk...</p>
        </div>
      )}

      {/* Shutter */}
      {!capturedResult && status !== 'unrecognized' && status !== 'error' && !cameraError && (
        <div className="absolute bottom-0 inset-x-0 z-10 pb-[calc(1.5rem_+_env(safe-area-inset-bottom))] flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleScan}
            disabled={isBusy || isCooldown}
            aria-label="Ambil foto dan kenali produk"
            className="w-20 h-20 rounded-full bg-white border-4 border-white/40 ring-4 ring-white/20 flex items-center justify-center shadow-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 transition-all"
          >
            <Camera className="w-8 h-8 text-[#355872]" />
          </button>
          <p className="text-[11px] text-white/80">Ketuk untuk memotret</p>
        </div>
      )}

      {/* Error kamera */}
      {cameraError && (
        <ScanMessage
          icon={<AlertCircle className="w-6 h-6" />}
          title="Kamera tidak tersedia"
          message={cameraError}
          onClose={close}
        />
      )}

      {/* Produk tidak dikenali */}
      {status === 'unrecognized' && (
        <ScanMessage
          icon={<Package className="w-6 h-6" />}
          title="Produk tidak dikenali"
          message="Produk tidak dikenali. Coba dekatkan kamera dan pastikan produk terlihat jelas."
          actionLabel="Scan Ulang"
          onAction={retry}
          onClose={close}
        />
      )}

      {/* Error jaringan / server */}
      {status === 'error' && (
        <ScanMessage
          icon={<AlertCircle className="w-6 h-6" />}
          title="Gagal memindai"
          message={message || 'Gagal mengenali produk. Periksa koneksi lalu coba lagi.'}
          actionLabel="Coba Lagi"
          onAction={retry}
          onClose={close}
        />
      )}

      {/* Bottom sheet hasil */}
      {capturedResult && (
        <div className="absolute inset-x-0 bottom-0 z-20 bg-white rounded-t-2xl shadow-2xl border-t border-slate-200 pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-bottom duration-200">
          <div className="p-4 sm:p-5 space-y-3 max-h-[85vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" />

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#7AAACE] flex items-center gap-1">
                  <Info className="w-3 h-3" />
                  Tebakan AI
                </p>
                <h3 className="font-bold text-base text-slate-800 mt-0.5 truncate">
                  {capturedResult.name}
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                  <span className="text-[10px] font-semibold text-[#355872] bg-[#9CD5FF]/25 px-2 py-0.5 rounded border border-[#9CD5FF]/40">
                    {capturedResult.category}
                  </span>
                  {capturedResult.ownerType === 'consignment' && (
                    <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      Barang Titipan
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Tutup hasil scan"
                className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
              <div>
                <p className="text-[10px] text-slate-500">Harga Jual</p>
                <p className="text-lg font-bold font-roboto text-[#355872]">
                  {formatRupiah(capturedResult.price)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-slate-500">Stok</p>
                <p
                  className={`text-sm font-bold font-roboto ${
                    capturedResult.stock <= 0 ? 'text-rose-600' : 'text-slate-700'
                  }`}
                >
                  Stok: {capturedResult.stock} {capturedResult.unit}
                </p>
              </div>
            </div>

            {inCartQty > 0 && (
              <p className="text-[11px] text-slate-500 font-roboto">
                Sudah di keranjang: {inCartQty} {capturedResult.unit}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
              <div>
                <p className="text-[10px] text-slate-500">Jumlah</p>
                <p className="text-[11px] text-slate-400">
                  Maks. {maxQuantity} {capturedResult.unit}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQuantity((current) => Math.max(1, current - 1))}
                  disabled={quantity <= 1}
                  aria-label="Kurangi jumlah"
                  className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="min-w-14 text-center text-sm font-bold font-roboto text-[#355872]">
                  {quantity} {capturedResult.unit}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((current) => Math.min(maxQuantity, current + 1))}
                  disabled={quantity >= maxQuantity}
                  aria-label="Tambah jumlah"
                  className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Subtotal</span>
              <span className="font-bold font-roboto text-[#355872]">
                {formatRupiah(capturedResult.price * quantity)}
              </span>
            </div>

            {maxQuantity <= 0 && (
              <p className="text-[11px] text-rose-600">
                {capturedResult.stock <= 0
                  ? 'Stok produk habis.'
                  : 'Stok di keranjang sudah penuh.'}
              </p>
            )}

            <button
              type="button"
              onClick={confirmAdd}
              disabled={capturedResult.stock <= 0 || maxQuantity <= 0}
              className="w-full py-3 rounded-xl bg-[#355872] hover:bg-[#284357] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
            >
              <Check className="w-4 h-4" />
              {maxQuantity <= 0
                ? capturedResult.stock <= 0
                  ? 'Stok Habis'
                  : 'Stok Penuh'
                : `Masukkan ${quantity} ke Keranjang`}
            </button>
            <button
              type="button"
              onClick={retry}
              className="w-full py-2.5 rounded-xl border border-[#7AAACE]/60 bg-[#9CD5FF]/20 hover:bg-[#9CD5FF]/40 text-[#355872] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Salah, Scan Ulang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
