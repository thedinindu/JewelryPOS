import {
  creditPart,
  dayKey,
  fmtMoney,
  fmtPercent,
  fmtQty,
  percentOf,
  priceLine,
  rateFor,
  refundFor,
  refunded,
  roundTotal,
  sumBy,
} from '../core/calc';
import {
  BackupTarget,
  Category,
  Cents,
  CreditEntry,
  Customer,
  Job,
  KARATS,
  Karat,
  MovementType,
  PayMethod,
  Payment,
  Permission,
  PosData,
  Product,
  Refund,
  ReturnLine,
  Sale,
  SaleLine,
  Service,
  Settings,
  User,
} from '../core/models';
import { Approval, JobCompletion, NewJob, NewSale, StockReceipt } from '../core/pos-api';

export interface MockDb extends PosData {
  pins: Record<string, string>;
  nextId: number;
  nextSale: number;
  nextJob: number;
}

/** Who is acting and when. The seed passes past dates to build a history. */
export interface Ctx {
  userId: string;
  at: Date;
}

function fail(message: string): never {
  throw new Error(message);
}

function find<T extends { id: string }>(items: T[], id: string, what: string): T {
  return items.find((i) => i.id === id) ?? fail(`${what} was not found.`);
}

const newId = (db: MockDb) => `id${db.nextId++}`;
const docNo = (prefix: string, at: Date, n: number) =>
  `${prefix}-${at.getFullYear()}-${String(n).padStart(6, '0')}`;

function requirePermission(db: MockDb, ctx: Ctx, permission: Permission): User {
  const user = find(db.users, ctx.userId, 'User');
  if (!user.active || !db.rolePermissions[user.role].includes(permission)) {
    fail('You do not have permission to do this. Ask an admin.');
  }
  return user;
}

function requireApproval(db: MockDb, approval: Approval | null): Approval {
  const approver = approval && db.users.find((u) => u.id === approval.approverId);
  if (!approval || !approver?.active || !db.rolePermissions[approver.role].includes('APPROVE')) {
    fail('An admin must approve this.');
  }
  if (!approval.reason.trim()) fail('Enter a reason.');
  return approval;
}

function balanceOf(db: MockDb, customerId: string): Cents {
  return sumBy(
    db.credit.filter((e) => e.customerId === customerId),
    (e) => e.amount,
  );
}

function moveStock(
  db: MockDb,
  ctx: Ctx,
  product: Product,
  type: MovementType,
  qty: number,
  ref: string,
  reason = '',
) {
  product.stock += qty;
  db.movements.push({
    id: newId(db),
    productId: product.id,
    type,
    qty,
    balance: product.stock,
    ref,
    reason,
    by: ctx.userId,
    at: ctx.at.toISOString(),
  });
}

export function addCredit(
  db: MockDb,
  ctx: Ctx,
  customerId: string,
  type: CreditEntry['type'],
  ref: string,
  amount: Cents,
  method: PayMethod | null = null,
  reference = '',
) {
  db.credit.push({
    id: newId(db),
    customerId,
    type,
    ref,
    amount,
    method,
    reference,
    by: ctx.userId,
    at: ctx.at.toISOString(),
  });
}

interface Settled {
  discountApprovedBy: string | null;
  discountReason: string;
  rounding: Cents;
  total: Cents;
  payments: Payment[];
  change: Cents;
}

/** Shared by bills and jobs: checks the discount and payments and works out the change. */
function settle(
  db: MockDb,
  user: User,
  customerId: string | null,
  subtotal: Cents,
  discount: Cents,
  approval: Approval | null,
  payments: Payment[],
): Settled {
  if (discount < 0 || discount > subtotal) fail('The discount cannot be more than the subtotal.');
  let discountApprovedBy: string | null = null;
  let discountReason = '';
  const limit = percentOf(subtotal, db.settings.cashierDiscountLimit);
  if (discount > limit && !db.rolePermissions[user.role].includes('APPROVE')) {
    const ok = requireApproval(db, approval);
    discountApprovedBy = ok.approverId;
    discountReason = ok.reason.trim();
  }
  const net = subtotal - discount;
  const total = roundTotal(net, db.settings.roundTo);

  const used = payments.filter((p) => p.amount > 0).map((p) => ({ ...p }));
  const cashRows = used.filter((p) => p.method === 'CASH');
  if (cashRows.length > 1) fail('Enter cash only once.');
  const cash = cashRows[0]?.amount ?? 0;
  const nonCash = sumBy(used, (p) => p.amount) - cash;
  if (nonCash > total) fail('Card, bank and credit amounts are more than the total.');
  if (nonCash + cash < total) fail(`Rs. ${fmtMoney(total - nonCash - cash)} is still to be paid.`);
  const change = nonCash + cash - total;
  if (cashRows[0]) cashRows[0].amount -= change;

  const onCredit = creditPart(used);
  if (onCredit > 0) {
    if (!customerId) fail('Choose a customer before selling on credit.');
    const customer = find(db.customers, customerId, 'Customer');
    if (!customer.creditAllowed) fail(`${customer.name} is not approved for credit.`);
    const available = customer.creditLimit - balanceOf(db, customerId);
    if (onCredit > available) {
      fail(`${customer.name} has only Rs. ${fmtMoney(Math.max(available, 0))} of credit left.`);
    }
  }
  return {
    discountApprovedBy,
    discountReason,
    rounding: total - net,
    total,
    payments: used.filter((p) => p.amount > 0),
    change,
  };
}

/** Takes a refund off what the customer still owes for this bill or job, then the rest in cash. */
function payBack(
  db: MockDb,
  ctx: Ctx,
  doc: { no: string; customerId: string | null; payments: Payment[]; refunds: Refund[] },
  amount: Cents,
  approval: Approval,
): Refund {
  const creditLeft = creditPart(doc.payments) - sumBy(doc.refunds, (r) => r.credit);
  const owed = doc.customerId ? Math.max(balanceOf(db, doc.customerId), 0) : 0;
  const credit = Math.min(amount, creditLeft, owed);
  if (credit > 0) addCredit(db, ctx, doc.customerId!, 'REVERSAL', doc.no, -credit);
  return {
    id: newId(db),
    at: ctx.at.toISOString(),
    by: ctx.userId,
    approvedBy: approval.approverId,
    reason: approval.reason,
    cash: amount - credit,
    credit,
  };
}

export function createSale(db: MockDb, ctx: Ctx, req: NewSale): Sale {
  const user = requirePermission(db, ctx, 'SALE_CREATE');
  if (!req.lines.length) fail('Add at least one product to the bill.');
  const no = docNo('S', ctx.at, db.nextSale);

  const lines = req.lines.map<SaleLine>((l) => {
    const product = find(db.products, l.productId, 'Product');
    if (!product.active) fail(`${product.name} is no longer sold.`);
    if (!Number.isInteger(l.qty) || l.qty <= 0) {
      fail(`Enter a weight or quantity for ${product.name}.`);
    }
    if (l.qty > product.stock) {
      fail(`Only ${fmtQty(product.stock, product.unit)} of ${product.name} left in stock.`);
    }
    let goldRate = 0;
    if (product.pricing === 'GOLD_RATE') {
      const found = product.karat && rateFor(db.goldRates, product.karat, dayKey(ctx.at));
      goldRate = found ? found.rate : fail(`No gold rate has been set for ${product.karat}.`);
    }
    const price = priceLine(product, l.qty, goldRate);
    if (price.amount !== l.amount) {
      fail(`The price of ${product.name} has changed. Go back and check the bill.`);
    }
    moveStock(db, ctx, product, 'SALE', -l.qty, no);
    return {
      id: newId(db),
      productId: product.id,
      code: product.code,
      name: product.name,
      karat: product.karat,
      unit: product.unit,
      qty: l.qty,
      rate: price.rate,
      making: price.making,
      amount: price.amount,
      returned: 0,
    };
  });

  const subtotal = sumBy(lines, (l) => l.amount);
  const settled = settle(
    db,
    user,
    req.customerId,
    subtotal,
    req.discount,
    req.discountApproval,
    req.payments,
  );
  const sale: Sale = {
    id: newId(db),
    no,
    at: ctx.at.toISOString(),
    by: ctx.userId,
    customerId: req.customerId,
    lines,
    subtotal,
    discount: req.discount,
    ...settled,
    status: 'COMPLETED',
    voided: null,
    refunds: [],
  };
  db.nextSale++;
  db.sales.push(sale);
  const onCredit = creditPart(sale.payments);
  if (onCredit > 0) addCredit(db, ctx, sale.customerId!, 'BILL', no, onCredit);
  return sale;
}

export function voidSale(db: MockDb, ctx: Ctx, saleId: string, approval: Approval): Sale {
  const sale = find(db.sales, saleId, 'Bill');
  const ok = requireApproval(db, approval);
  if (sale.status !== 'COMPLETED') fail(`Bill ${sale.no} has already been voided or returned.`);
  for (const line of sale.lines) {
    const product = find(db.products, line.productId, 'Product');
    moveStock(db, ctx, product, 'RETURN', line.qty, sale.no, `Void: ${ok.reason}`);
  }
  const onCredit = creditPart(sale.payments);
  if (onCredit > 0) addCredit(db, ctx, sale.customerId!, 'REVERSAL', sale.no, -onCredit);
  sale.status = 'VOID';
  sale.voided = {
    at: ctx.at.toISOString(),
    by: ctx.userId,
    approvedBy: ok.approverId,
    reason: ok.reason,
  };
  return sale;
}

export function returnSale(
  db: MockDb,
  ctx: Ctx,
  saleId: string,
  returns: ReturnLine[],
  approval: Approval,
): Sale {
  const sale = find(db.sales, saleId, 'Bill');
  const ok = requireApproval(db, approval);
  if (sale.status === 'VOID') fail(`Bill ${sale.no} has been voided.`);
  if (!returns.length) fail('Choose at least one item to return.');
  if (new Set(returns.map((r) => r.lineId)).size < returns.length) {
    fail('Enter each item only once.');
  }
  for (const { lineId, qty } of returns) {
    const line = find(sale.lines, lineId, 'Item');
    const left = line.qty - line.returned;
    if (!left) fail(`${line.name} has already been returned.`);
    if (!Number.isInteger(qty) || qty <= 0) fail(`Enter how much ${line.name} is coming back.`);
    if (qty > left) fail(`Only ${fmtQty(left, line.unit)} of ${line.name} can still be returned.`);
  }

  const refund = payBack(db, ctx, sale, refundFor(sale, returns), ok);
  for (const { lineId, qty } of returns) {
    const line = find(sale.lines, lineId, 'Item');
    line.returned += qty;
    const product = find(db.products, line.productId, 'Product');
    moveStock(db, ctx, product, 'RETURN', qty, sale.no, `Return: ${ok.reason}`);
  }
  sale.refunds.push({ ...refund, lines: returns.map((r) => ({ ...r })) });
  sale.status = sale.lines.every((l) => l.returned === l.qty) ? 'RETURNED' : 'PART_RETURNED';
  return sale;
}

export function createJob(db: MockDb, ctx: Ctx, req: NewJob): Job {
  requirePermission(db, ctx, 'JOB_CREATE');
  find(db.customers, req.customerId, 'Customer');
  if (!req.items.length) fail('Add at least one item to the job.');
  const job: Job = {
    id: newId(db),
    no: docNo('J', ctx.at, db.nextJob++),
    customerId: req.customerId,
    status: 'OPEN',
    at: ctx.at.toISOString(),
    by: ctx.userId,
    items: req.items.map((item, i) => {
      if (!item.description.trim()) fail(`Describe item ${i + 1}.`);
      if (db.settings.jobWeightRequired && !item.weight) fail(`Enter the weight of item ${i + 1}.`);
      if (!item.serviceIds.length) fail(`Choose at least one service for item ${i + 1}.`);
      return {
        id: newId(db),
        description: item.description.trim(),
        weight: item.weight,
        karat: item.karat,
        instructions: item.instructions.trim(),
        services: item.serviceIds.map((id) => ({
          serviceId: id,
          name: find(db.services, id, 'Service').name,
          price: null,
          fixedPrice: null,
          certificateNo: '',
          testResult: '',
        })),
      };
    }),
    notes: '',
    subtotal: 0,
    discount: 0,
    discountApprovedBy: null,
    discountReason: '',
    priceApprovedBy: null,
    priceReason: '',
    rounding: 0,
    total: 0,
    payments: [],
    change: 0,
    completed: null,
    cancelled: null,
    refunds: [],
  };
  db.jobs.push(job);
  return job;
}

export function completeJob(db: MockDb, ctx: Ctx, jobId: string, req: JobCompletion): Job {
  const user = requirePermission(db, ctx, 'JOB_COMPLETE');
  const job = find(db.jobs, jobId, 'Job');
  if (job.status !== 'OPEN') fail(`Job ${job.no} is already closed.`);
  let priceChanged = false;
  for (const item of job.items) {
    for (const s of item.services) {
      const entered = req.services.find((e) => e.itemId === item.id && e.serviceId === s.serviceId);
      if (!entered || !Number.isInteger(entered.price) || entered.price < 0) {
        fail(`Enter a price for ${s.name} on ${item.description}.`);
      }
      s.price = entered.price;
      s.fixedPrice = db.services.find((x) => x.id === s.serviceId)?.defaultPrice ?? null;
      if (s.fixedPrice !== null && s.price !== s.fixedPrice) priceChanged = true;
      s.certificateNo = entered.certificateNo.trim();
      s.testResult = entered.testResult.trim();
    }
  }
  if (priceChanged && !db.rolePermissions[user.role].includes('APPROVE')) {
    const ok = requireApproval(db, req.priceApproval);
    job.priceApprovedBy = ok.approverId;
    job.priceReason = ok.reason.trim();
  }
  const subtotal = sumBy(job.items, (i) => sumBy(i.services, (s) => s.price ?? 0));
  const settled = settle(
    db,
    user,
    job.customerId,
    subtotal,
    req.discount,
    req.discountApproval,
    req.payments,
  );
  Object.assign(job, settled, {
    subtotal,
    discount: req.discount,
    notes: req.notes.trim(),
    status: 'COMPLETED',
    completed: { at: ctx.at.toISOString(), by: ctx.userId },
  } satisfies Partial<Job>);
  const onCredit = creditPart(job.payments);
  if (onCredit > 0) addCredit(db, ctx, job.customerId, 'JOB', job.no, onCredit);
  return job;
}

export function cancelJob(db: MockDb, ctx: Ctx, jobId: string, approval: Approval): Job {
  const job = find(db.jobs, jobId, 'Job');
  const ok = requireApproval(db, approval);
  if (job.status !== 'OPEN') fail(`Job ${job.no} is already closed.`);
  job.status = 'CANCELLED';
  job.cancelled = {
    at: ctx.at.toISOString(),
    by: ctx.userId,
    approvedBy: ok.approverId,
    reason: ok.reason,
  };
  return job;
}

/** The job stays completed. The refund is recorded next to it, like a return on a bill. */
export function refundJob(
  db: MockDb,
  ctx: Ctx,
  jobId: string,
  amount: Cents,
  approval: Approval,
): Job {
  const job = find(db.jobs, jobId, 'Job');
  const ok = requireApproval(db, approval);
  if (job.status !== 'COMPLETED') fail(`Job ${job.no} is not completed.`);
  const left = job.total - refunded(job.refunds);
  if (!Number.isInteger(amount) || amount <= 0) fail('Enter the amount to give back.');
  if (amount > left) fail(`Only Rs. ${fmtMoney(left)} of this job can still be refunded.`);
  job.refunds.push(payBack(db, ctx, job, amount, ok));
  return job;
}

/** Adds the record when it is new (empty id), otherwise replaces it. */
function upsert<T extends { id: string }>(db: MockDb, items: T[], value: T): T {
  if (!value.id) {
    const created = { ...value, id: newId(db) };
    items.push(created);
    return created;
  }
  const i = items.findIndex((x) => x.id === value.id);
  if (i < 0) fail('This record no longer exists.');
  items[i] = { ...value };
  return items[i];
}

export function saveCustomer(db: MockDb, ctx: Ctx, customer: Customer): Customer {
  const user = requirePermission(db, ctx, 'CUSTOMER_EDIT');
  if (!customer.name.trim()) fail('Enter the customer name.');
  const digits = (s: string) => s.replace(/\D/g, '');
  if (!digits(customer.phone)) fail('Enter a phone number.');
  const same = db.customers.find(
    (c) => c.id !== customer.id && digits(c.phone) === digits(customer.phone),
  );
  if (same) fail(`${same.name} already uses this phone number.`);
  const before = db.customers.find((c) => c.id === customer.id);
  const creditChanged =
    customer.creditAllowed !== (before?.creditAllowed ?? false) ||
    customer.creditLimit !== (before?.creditLimit ?? 0);
  if (creditChanged && !db.rolePermissions[user.role].includes('CREDIT_APPROVE')) {
    fail('Only an admin can approve credit.');
  }
  return upsert(db, db.customers, customer);
}

export function receiveCredit(
  db: MockDb,
  ctx: Ctx,
  customerId: string,
  amount: Cents,
  method: PayMethod,
  reference: string,
) {
  requirePermission(db, ctx, 'CREDIT_RECEIVE');
  const customer = find(db.customers, customerId, 'Customer');
  const owed = balanceOf(db, customerId);
  if (!amount || amount <= 0) fail('Enter the amount received.');
  if (amount > owed) fail(`${customer.name} owes only Rs. ${fmtMoney(owed)}.`);
  addCredit(db, ctx, customerId, 'PAYMENT', '', -amount, method, reference.trim());
}

const PRICING_TEXT = { GOLD_RATE: 'Daily gold rate', PER_GRAM: 'Price per gram', FIXED: 'Fixed' };
const makingText = (p: Product) =>
  p.makingType === 'PERCENT'
    ? fmtPercent(p.making)
    : `Rs. ${fmtMoney(p.making)} ${p.makingType === 'PER_GRAM' ? 'per gram' : 'per item'}`;

export function saveCategory(db: MockDb, ctx: Ctx, category: Category): Category {
  requirePermission(db, ctx, 'INVENTORY_EDIT');
  const name = category.name.trim();
  if (!name) fail('Enter the category name.');
  const same = db.categories.find(
    (c) => c.id !== category.id && c.name.toLowerCase() === name.toLowerCase(),
  );
  if (same) fail(`There is already a category called ${same.name}.`);
  return upsert(db, db.categories, { ...category, name });
}

export function saveProduct(db: MockDb, ctx: Ctx, product: Product): Product {
  requirePermission(db, ctx, 'INVENTORY_EDIT');
  if (!product.code.trim() || !product.name.trim()) fail('Enter a product code and name.');
  if (db.products.some((p) => p.id !== product.id && p.code === product.code)) {
    fail(`Product code ${product.code} is already used.`);
  }
  if (!db.categories.some((c) => c.id === product.categoryId)) fail('Choose a category.');
  if (product.pricing === 'GOLD_RATE' && (product.unit !== 'g' || !product.karat)) {
    fail('Gold rate products must be sold in grams and have a karat.');
  }
  if (product.pricing !== 'GOLD_RATE' && product.price <= 0) fail('Enter a price.');
  const before = db.products.find((p) => p.id === product.id);
  if (before && before.unit !== product.unit) fail('The unit cannot change once a product exists.');
  if (before) {
    const log = (field: string, oldValue: string, newValue: string) => {
      if (oldValue === newValue) return;
      db.priceChanges.push({
        id: newId(db),
        productId: product.id,
        field,
        oldValue,
        newValue,
        by: ctx.userId,
        at: ctx.at.toISOString(),
      });
    };
    log('Pricing', PRICING_TEXT[before.pricing], PRICING_TEXT[product.pricing]);
    if (product.pricing !== 'GOLD_RATE') {
      log('Price', `Rs. ${fmtMoney(before.price)}`, `Rs. ${fmtMoney(product.price)}`);
    } else {
      log('Making charge', makingText(before), makingText(product));
    }
  }
  return upsert(db, db.products, { ...product, stock: before?.stock ?? 0 });
}

export function receiveStock(db: MockDb, ctx: Ctx, req: StockReceipt) {
  requirePermission(db, ctx, 'INVENTORY_EDIT');
  if (!req.supplier.trim()) fail('Enter the supplier.');
  if (!req.lines.length) fail('Add at least one product.');
  for (const l of req.lines) {
    const product = find(db.products, l.productId, 'Product');
    if (!Number.isInteger(l.qty) || l.qty <= 0) {
      fail(`Enter how much ${product.name} was received.`);
    }
    moveStock(db, ctx, product, 'IN', l.qty, req.supplier.trim());
  }
}

export function adjustStock(
  db: MockDb,
  ctx: Ctx,
  productId: string,
  newStock: number,
  reason: string,
) {
  requirePermission(db, ctx, 'INVENTORY_EDIT');
  const product = find(db.products, productId, 'Product');
  if (!Number.isInteger(newStock) || newStock < 0) fail('Enter the counted stock.');
  if (newStock === product.stock) fail('The counted stock is the same as the system stock.');
  if (!reason.trim()) fail('Enter a reason for the correction.');
  moveStock(db, ctx, product, 'ADJUST', newStock - product.stock, '', reason.trim());
}

export function saveRates(db: MockDb, ctx: Ctx, rates: Record<Karat, Cents>) {
  const user = find(db.users, ctx.userId, 'User');
  const allowed =
    db.rolePermissions[user.role].includes('RATE_EDIT') ||
    (user.role === 'CASHIER' && db.settings.cashierCanSetRate);
  if (!allowed) fail('Only an admin can set the gold rate.');
  const date = dayKey(ctx.at);
  for (const karat of KARATS) {
    if (!rates[karat] || rates[karat] <= 0) fail(`Enter a rate for ${karat}.`);
    const current = rateFor(db.goldRates, karat, date);
    if (current?.date === date && current.rate === rates[karat]) continue;
    db.goldRates.push({
      id: newId(db),
      karat,
      date,
      rate: rates[karat],
      by: ctx.userId,
      at: ctx.at.toISOString(),
    });
  }
}

export function saveService(db: MockDb, ctx: Ctx, service: Service): Service {
  requirePermission(db, ctx, 'SETTINGS_EDIT');
  if (!service.name.trim()) fail('Enter the service name.');
  return upsert(db, db.services, service);
}

export function saveUser(db: MockDb, ctx: Ctx, user: User, pin: string): User {
  requirePermission(db, ctx, 'SETTINGS_EDIT');
  if (!user.name.trim()) fail('Enter the user name.');
  if (!user.id && !pin) fail('Enter a PIN for the new user.');
  if (pin && !/^\d{4,6}$/.test(pin)) fail('The PIN must be 4 to 6 digits.');
  if (pin && Object.entries(db.pins).some(([id, p]) => p === pin && id !== user.id)) {
    fail('Choose a different PIN.');
  }
  if (user.id === ctx.userId && (!user.active || user.role !== 'ADMIN')) {
    fail('You cannot remove your own admin access.');
  }
  const saved = upsert(db, db.users, user);
  if (pin) db.pins[saved.id] = pin;
  return saved;
}

export function saveSettings(db: MockDb, ctx: Ctx, settings: Settings) {
  requirePermission(db, ctx, 'SETTINGS_EDIT');
  if (!settings.shopName.trim()) fail('Enter the shop name.');
  db.settings = { ...settings };
}

export function runBackup(db: MockDb, ctx: Ctx, target: BackupTarget): string {
  let message = '';
  if (target === 'USB') {
    if (db.devices.usb === 'NONE') message = 'No pen drive is plugged in.';
    if (db.devices.usb === 'OTHER')
      message = 'This pen drive is not registered, so it was ignored.';
  }
  if (target === 'CLOUD' && !db.devices.online) message = 'No internet connection.';
  const pad = (n: number) => String(n).padStart(2, '0');
  db.backups.push({
    id: newId(db),
    target,
    file: `njss-${dayKey(ctx.at)}-${pad(ctx.at.getHours())}${pad(ctx.at.getMinutes())}.backup`,
    ok: !message,
    message,
    at: ctx.at.toISOString(),
  });
  return message;
}
