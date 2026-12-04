export type OwnerType = 'canteen' | 'consignment';

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  costPrice: number; // harga beli per unit (0 untuk barang titipan)
  stock: number;
  unit: string;
  ownerType?: OwnerType; // undefined = canteen (data lama)
  consignorId?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface StudentLog {
  id: string;
  date: string;
  type: 'deposit' | 'purchase' | 'withdrawal';
  amount: number;
  description: string;
  balanceAfter: number;
}

export interface Student {
  id: string;
  fullName: string;
  classGroup?: string;
  balance: number;
  lastUpdated: string;
  history: StudentLog[];
}

export interface TransactionItem {
  productId: string;
  productName: string;
  price: number;
  quantity: number;
  subtotal: number;
  ownerType?: OwnerType;
  consignorId?: string;
  consignorName?: string;
  commissionPercent?: number;
  consignorShare?: number; // total bagian penitip untuk item ini
  canteenCommission?: number; // total komisi kantin untuk item ini
}

export interface Transaction {
  id: string;
  date: string; // ISO string
  displayDate: string;
  customerName: string;
  items: TransactionItem[];
  totalAmount: number;
  paymentMethod: 'cash' | 'saved_money';
  cashReceived?: number;
  change?: number;
  studentBalanceBefore?: number;
  studentBalanceAfter?: number;
}

export interface Consignor {
  id: string;
  name: string;
  phone?: string;
  commissionPercent: number;
  note?: string;
  createdAt: string;
}

export interface ConsignorPayout {
  id: string;
  consignorId: string;
  date: string; // ISO string
  displayDate: string;
  amount: number;
  note?: string;
}

export type AppTab = 'dashboard' | 'inventory' | 'consignment' | 'saved_money' | 'database';

export interface ConsignorInput {
  name: string;
  phone: string;
  commissionPercent: number;
  note: string;
}

export interface ConsignmentProductInput {
  name: string;
  category: string;
  price: number;
  stock: number;
  unit: string;
  consignorId: string;
}

export interface TitipanTabProps {
  consignors: Consignor[];
  products: Product[];
  transactions: Transaction[];
  payouts: ConsignorPayout[];
  formatRupiah: (value: number) => string;
  showToast: (message: string) => void;
  onSaveConsignor: (data: ConsignorInput, existingId?: string) => Promise<boolean>;
  onDeleteConsignor: (consignorId: string) => Promise<boolean>;
  onSaveConsignmentProduct: (data: ConsignmentProductInput, existingId?: string) => Promise<boolean>;
  onDeleteConsignmentProduct: (productId: string) => Promise<boolean>;
  onRecordPayout: (consignorId: string, amount: number, note: string) => Promise<boolean>;
  onDeleteTransaction: (transaction: Transaction) => void;
}
