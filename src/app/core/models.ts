/**
 * Money is held as whole cents and weight as whole milligrams, so no
 * floating-point value ever represents a price or a weight.
 */
export type Cents = number;
export type Milligrams = number;
/** Percentages are held in hundredths of a percent: 2.5% = 250. */
export type BasisPoints = number;

export type Karat = '24K' | '22K' | '21K' | '18K';
export const KARATS: readonly Karat[] = ['24K', '22K', '21K', '18K'];

export type RoleId = 'ADMIN' | 'CASHIER';
export type Permission =
  | 'SALE_CREATE'
  | 'JOB_CREATE'
  | 'JOB_COMPLETE'
  | 'CREDIT_RECEIVE'
  | 'CUSTOMER_EDIT'
  | 'CREDIT_APPROVE'
  | 'APPROVE'
  | 'INVENTORY_EDIT'
  | 'RATE_EDIT'
  | 'REPORT_VIEW'
  | 'SETTINGS_EDIT';

export interface User {
  id: string;
  name: string;
  role: RoleId;
  active: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  business: string;
  address: string;
  creditAllowed: boolean;
  creditLimit: Cents;
}

export interface Category {
  id: string;
  name: string;
}

export type Unit = 'g' | 'pcs';
export type PricingMethod = 'GOLD_RATE' | 'PER_GRAM' | 'FIXED';
export type MakingType = 'PER_GRAM' | 'FIXED' | 'PERCENT';

export interface Product {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  unit: Unit;
  karat: Karat | null;
  pricing: PricingMethod;
  /** Price per gram or per piece. Unused for GOLD_RATE products. */
  price: Cents;
  makingType: MakingType;
  /** Cents, or basis points when makingType is PERCENT. */
  making: number;
  /** Milligrams for gram products, a count for piece products. */
  stock: number;
  reorderLevel: number;
  active: boolean;
}

export interface GoldRate {
  id: string;
  karat: Karat;
  date: string;
  rate: Cents;
  by: string;
  at: string;
}

export interface PriceChange {
  id: string;
  productId: string;
  field: string;
  oldValue: string;
  newValue: string;
  by: string;
  at: string;
}

export type MovementType = 'IN' | 'SALE' | 'RETURN' | 'ADJUST';
export interface StockMovement {
  id: string;
  productId: string;
  type: MovementType;
  /** Signed, in the product's base unit. */
  qty: number;
  balance: number;
  ref: string;
  reason: string;
  by: string;
  at: string;
}

export type PayMethod = 'CASH' | 'CARD' | 'BANK' | 'CREDIT';
export const PAY_METHODS: readonly PayMethod[] = ['CASH', 'CARD', 'BANK', 'CREDIT'];
export const PAY_LABEL: Record<PayMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  BANK: 'Bank transfer',
  CREDIT: 'Credit (pay later)',
};

export interface Payment {
  method: PayMethod;
  amount: Cents;
  reference: string;
}

export interface SaleLine {
  id: string;
  productId: string;
  code: string;
  name: string;
  karat: Karat | null;
  unit: Unit;
  qty: number;
  /** Price per gram or piece on the day of the sale. */
  rate: Cents;
  making: Cents;
  amount: Cents;
  /** How much of `qty` has come back so far. */
  returned: number;
}

export type SaleStatus = 'COMPLETED' | 'PART_RETURNED' | 'RETURNED' | 'VOID';
export interface Refund {
  id: string;
  at: string;
  by: string;
  approvedBy: string;
  reason: string;
  cash: Cents;
  credit: Cents;
}
export interface ReturnLine {
  lineId: string;
  /** In the line's base unit. */
  qty: number;
}
export interface SaleReturn extends Refund {
  lines: ReturnLine[];
}

export interface Sale {
  id: string;
  no: string;
  at: string;
  by: string;
  customerId: string | null;
  lines: SaleLine[];
  subtotal: Cents;
  discount: Cents;
  discountApprovedBy: string | null;
  discountReason: string;
  rounding: Cents;
  total: Cents;
  payments: Payment[];
  change: Cents;
  status: SaleStatus;
  voided: { at: string; by: string; approvedBy: string; reason: string } | null;
  refunds: SaleReturn[];
}

export interface Service {
  id: string;
  name: string;
  /** The fixed price. Changing it on a job needs an admin. Null means priced per job. */
  defaultPrice: Cents | null;
  needsCertificate: boolean;
  active: boolean;
}

export interface JobService {
  serviceId: string;
  name: string;
  price: Cents | null;
  /** The service's fixed price when the job was completed, kept to show any change from it. */
  fixedPrice: Cents | null;
  certificateNo: string;
  testResult: string;
}

export interface JobItem {
  id: string;
  description: string;
  weight: Milligrams | null;
  karat: Karat | null;
  instructions: string;
  services: JobService[];
}

export type JobStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED';
export interface Job {
  id: string;
  no: string;
  customerId: string;
  status: JobStatus;
  at: string;
  by: string;
  items: JobItem[];
  notes: string;
  subtotal: Cents;
  discount: Cents;
  discountApprovedBy: string | null;
  discountReason: string;
  /** Who let a cashier charge something other than a fixed price, and why. */
  priceApprovedBy: string | null;
  priceReason: string;
  rounding: Cents;
  total: Cents;
  payments: Payment[];
  change: Cents;
  completed: { at: string; by: string } | null;
  cancelled: { at: string; by: string; approvedBy: string; reason: string } | null;
  refunds: Refund[];
}

export type CreditEntryType = 'OPENING' | 'BILL' | 'JOB' | 'PAYMENT' | 'REVERSAL';
export interface CreditEntry {
  id: string;
  customerId: string;
  type: CreditEntryType;
  ref: string;
  /** Positive increases what the customer owes, negative reduces it. */
  amount: Cents;
  method: PayMethod | null;
  reference: string;
  by: string;
  at: string;
}

export type BackupTarget = 'LOCAL' | 'USB' | 'CLOUD';
export const BACKUP_TARGETS: readonly BackupTarget[] = ['LOCAL', 'USB', 'CLOUD'];
export const BACKUP_LABEL: Record<BackupTarget, string> = {
  LOCAL: 'This computer',
  USB: 'Pen drive',
  CLOUD: 'Cloud',
};
export interface BackupRun {
  id: string;
  target: BackupTarget;
  file: string;
  ok: boolean;
  message: string;
  at: string;
}

export interface Settings {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  billFooter: string;
  roundTo: Cents;
  cashierDiscountLimit: BasisPoints;
  cashierCanSetRate: boolean;
  jobWeightRequired: boolean;
  openJobWarnDays: number;
  autoPrint: boolean;
  saleOfficeCopy: boolean;
  backupWarnDays: number;
  usbLabel: string;
  cloudProvider: string;
  cloudAccount: string;
}

export interface Devices {
  usb: 'NONE' | 'REGISTERED' | 'OTHER';
  online: boolean;
}

/** Everything the screens read. The backend decides what each user may see. */
export interface PosData {
  users: User[];
  rolePermissions: Record<RoleId, Permission[]>;
  customers: Customer[];
  categories: Category[];
  products: Product[];
  goldRates: GoldRate[];
  priceChanges: PriceChange[];
  movements: StockMovement[];
  sales: Sale[];
  services: Service[];
  jobs: Job[];
  credit: CreditEntry[];
  backups: BackupRun[];
  settings: Settings;
  devices: Devices;
}
