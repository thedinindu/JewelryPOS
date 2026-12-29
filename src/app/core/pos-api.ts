import {
  BackupTarget,
  Category,
  Cents,
  Customer,
  Job,
  Karat,
  Milligrams,
  PayMethod,
  Payment,
  PosData,
  Product,
  ReturnLine,
  Sale,
  Service,
  Settings,
  User,
} from './models';

/** An admin's sign-off. `approverId` comes from `verifyApprover`. */
export interface Approval {
  approverId: string;
  reason: string;
}

export interface NewSale {
  customerId: string | null;
  /** `amount` is the price the cashier saw. The sale is refused if it is no longer right. */
  lines: { productId: string; qty: number; amount: Cents }[];
  discount: Cents;
  discountApproval: Approval | null;
  payments: Payment[];
}

export interface NewJobItem {
  description: string;
  weight: Milligrams | null;
  karat: Karat | null;
  instructions: string;
  serviceIds: string[];
}

export interface NewJob {
  customerId: string;
  items: NewJobItem[];
}

export interface JobCompletion {
  services: {
    itemId: string;
    serviceId: string;
    price: Cents;
    certificateNo: string;
    testResult: string;
  }[];
  notes: string;
  /** Needed when a cashier charges something other than a service's fixed price. */
  priceApproval: Approval | null;
  discount: Cents;
  discountApproval: Approval | null;
  payments: Payment[];
}

export interface StockReceipt {
  supplier: string;
  lines: { productId: string; qty: number }[];
}

/**
 * The only door between the screens and the backend. `MockPosApi` answers from
 * sample data in the browser; an HTTP version for the Go server replaces it in
 * `app.config.ts` without changing any screen.
 *
 * Failed calls reject with an `Error` whose message can be shown to the user.
 */
export abstract class PosApi {
  abstract load(): Promise<PosData>;

  abstract currentUser(): Promise<User | null>;
  abstract login(userId: string, pin: string): Promise<User>;
  abstract logout(): Promise<void>;
  /** Checks an admin PIN typed at the counter and returns that admin. */
  abstract verifyApprover(pin: string): Promise<User>;

  abstract createSale(sale: NewSale): Promise<Sale>;
  abstract voidSale(saleId: string, approval: Approval): Promise<Sale>;
  abstract returnSale(saleId: string, lines: ReturnLine[], approval: Approval): Promise<Sale>;

  abstract createJob(job: NewJob): Promise<Job>;
  abstract completeJob(jobId: string, completion: JobCompletion): Promise<Job>;
  abstract cancelJob(jobId: string, approval: Approval): Promise<Job>;
  /** Gives back all or part of what a completed job was charged. */
  abstract refundJob(jobId: string, amount: Cents, approval: Approval): Promise<Job>;

  abstract saveCustomer(customer: Customer): Promise<Customer>;
  abstract receiveCredit(
    customerId: string,
    amount: Cents,
    method: PayMethod,
    reference: string,
  ): Promise<void>;

  abstract saveCategory(category: Category): Promise<Category>;
  abstract saveProduct(product: Product): Promise<Product>;
  abstract receiveStock(receipt: StockReceipt): Promise<void>;
  abstract adjustStock(productId: string, newStock: number, reason: string): Promise<void>;
  abstract saveRates(rates: Record<Karat, Cents>): Promise<void>;

  abstract saveService(service: Service): Promise<Service>;
  /** An empty `pin` keeps the user's existing PIN. */
  abstract saveUser(user: User, pin: string): Promise<User>;
  abstract saveSettings(settings: Settings): Promise<void>;
  /** Resolves with an empty string, or with the reason the backup did not run. */
  abstract runBackup(target: BackupTarget): Promise<string>;
}
