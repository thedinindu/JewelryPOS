import {
  BasisPoints,
  Cents,
  CreditEntry,
  GoldRate,
  Karat,
  PayMethod,
  Payment,
  PosData,
  Product,
  Refund,
  ReturnLine,
  Sale,
  Unit,
} from './models';

export interface LinePrice {
  rate: Cents;
  metal: Cents;
  making: Cents;
  amount: Cents;
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(at: string | Date): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole calendar days between two moments. */
export function daysBetween(from: string | Date, to: string | Date): number {
  const midnight = (v: string | Date) => {
    const d = new Date(v);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((midnight(to) - midnight(from)) / 86_400_000);
}

/** The latest rate for a karat dated on or before the given day. */
export function rateFor(rates: GoldRate[], karat: Karat, day: string): GoldRate | null {
  let best: GoldRate | null = null;
  for (const r of rates) {
    if (r.karat !== karat || r.date > day) continue;
    if (!best || r.date > best.date || (r.date === best.date && r.at >= best.at)) best = r;
  }
  return best;
}

/**
 * Prices one line. `qty` is milligrams for gram products and a count for pieces.
 * `goldRate` is the per-gram rate for the product's karat, ignored for other products.
 */
export function priceLine(product: Product, qty: number, goldRate: Cents): LinePrice {
  if (product.pricing === 'FIXED') {
    const amount = qty * product.price;
    return { rate: product.price, metal: amount, making: 0, amount };
  }
  const perGram = (cents: Cents) => Math.round((qty * cents) / 1000);
  if (product.pricing === 'PER_GRAM') {
    const amount = perGram(product.price);
    return { rate: product.price, metal: amount, making: 0, amount };
  }
  const metal = perGram(goldRate);
  let making = product.making;
  if (product.makingType === 'PER_GRAM') making = perGram(product.making);
  if (product.makingType === 'PERCENT') making = percentOf(metal, product.making);
  return { rate: goldRate, metal, making, amount: metal + making };
}

export function percentOf(amount: Cents, bp: BasisPoints): Cents {
  return Math.round((amount * bp) / 10_000);
}

export function roundTotal(net: Cents, roundTo: Cents): Cents {
  return roundTo > 1 ? Math.round(net / roundTo) * roundTo : net;
}

export function sumBy<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((sum, item) => sum + value(item), 0);
}

export function creditPart(payments: Payment[]): Cents {
  return sumBy(
    payments.filter((p) => p.method === 'CREDIT'),
    (p) => p.amount,
  );
}

export const refunded = (refunds: Refund[]): Cents => sumBy(refunds, (r) => r.cash + r.credit);

/** `value` x `part` / `whole`, rounded down. The product can be too big for a plain number. */
function share(value: number, part: number, whole: number): number {
  return whole ? Number((BigInt(value) * BigInt(part)) / BigInt(whole)) : 0;
}

/**
 * What returning these quantities gives back, sharing the bill's discount fairly between lines.
 * It is worked out from everything returned so far, so small returns always add up to the total.
 */
export function refundFor(sale: Sale, lines: ReturnLine[]): Cents {
  const already = refunded(sale.refunds);
  const back = sale.lines.map((l) => ({
    ...l,
    returned: l.returned + sumBy(lines, (r) => (r.lineId === l.id ? r.qty : 0)),
  }));
  if (back.every((l) => l.returned === l.qty)) return sale.total - already;
  const gross = sumBy(back, (l) => share(l.amount, l.returned, l.qty));
  return Math.max(share(gross, sale.total, sale.subtotal) - already, 0);
}

/**
 * Money taken on one day, split by payment method, less what was given back that day.
 * A bill counts on the day it was made even if it is voided later, so past days never change.
 */
export function takingsOn({ sales, jobs, credit }: PosData, day: string) {
  const blank = (): Record<PayMethod, Cents> => ({ CASH: 0, CARD: 0, BANK: 0, CREDIT: 0 });
  const on = (at: string | undefined) => !!at && dayKey(at) === day;
  const out = {
    sales: blank(),
    jobs: blank(),
    settlements: blank(),
    refunds: blank(),
    saleCount: 0,
    jobCount: 0,
    saleTotal: 0,
    jobTotal: 0,
    /** Total value of the voids, returns and job refunds made on this day. */
    reversed: 0,
  };
  const giveBack = (refunds: Refund[]) => {
    for (const r of refunds.filter((r) => on(r.at))) {
      out.refunds.CASH += r.cash;
      out.refunds.CREDIT += r.credit;
      out.reversed += r.cash + r.credit;
    }
  };
  for (const s of sales) {
    if (on(s.at)) {
      out.saleCount++;
      out.saleTotal += s.total;
      for (const p of s.payments) out.sales[p.method] += p.amount;
    }
    if (on(s.voided?.at)) {
      out.reversed += s.total;
      for (const p of s.payments) out.refunds[p.method] += p.amount;
    }
    giveBack(s.refunds);
  }
  for (const j of jobs) {
    if (on(j.completed?.at)) {
      out.jobCount++;
      out.jobTotal += j.total;
      for (const p of j.payments) out.jobs[p.method] += p.amount;
    }
    giveBack(j.refunds);
  }
  for (const e of credit) {
    if (e.type === 'PAYMENT' && e.method && on(e.at)) out.settlements[e.method] -= e.amount;
  }
  const received = sumBy(
    ['CASH', 'CARD', 'BANK'] as const,
    (m) => out.sales[m] + out.jobs[m] + out.settlements[m] - out.refunds[m],
  );
  return { ...out, received };
}

export interface Aging {
  current: Cents;
  d31: Cents;
  d61: Cents;
  d90: Cents;
  total: Cents;
}

/** Splits what is owed by age, treating payments as settling the oldest charges first. */
export function ageCredit(entries: CreditEntry[], now: Date): Aging {
  const charges = entries
    .filter((e) => e.amount > 0)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((e) => ({ at: e.at, left: e.amount }));
  let settled = -sumBy(
    entries.filter((e) => e.amount < 0),
    (e) => e.amount,
  );
  const out: Aging = { current: 0, d31: 0, d61: 0, d90: 0, total: 0 };
  for (const c of charges) {
    const used = Math.min(settled, c.left);
    settled -= used;
    c.left -= used;
    const age = daysBetween(c.at, now);
    if (age > 90) out.d90 += c.left;
    else if (age > 60) out.d61 += c.left;
    else if (age > 30) out.d31 += c.left;
    else out.current += c.left;
    out.total += c.left;
  }
  return out;
}

/** Turns typed text into a whole number of base units, or null when it is not a number. */
export function parseScaled(text: string, decimals: number): number | null {
  const clean = text.replace(/[,\s]/g, '');
  const m = /^(\d*)(?:\.(\d*))?$/.exec(clean);
  if (!m || (!m[1] && !m[2])) return null;
  const fraction = (m[2] ?? '').slice(0, decimals).padEnd(decimals, '0');
  const value = Number((m[1] || '0') + fraction);
  return Number.isSafeInteger(value) ? value : null;
}

export function formatScaled(value: number, decimals: number, minDecimals = decimals): string {
  const sign = value < 0 ? '-' : '';
  const digits = String(Math.abs(value)).padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let fraction = decimals ? digits.slice(-decimals) : '';
  while (fraction.length > minDecimals && fraction.endsWith('0')) fraction = fraction.slice(0, -1);
  return sign + whole + (fraction ? `.${fraction}` : '');
}

export const fmtMoney = (c: Cents) => formatScaled(c, 2);
/** Tells the cashier what to do about a refund that was just saved. */
export const refundText = ({ cash, credit }: Refund) =>
  [
    cash && `Give Rs. ${fmtMoney(cash)} back.`,
    credit && `Rs. ${fmtMoney(credit)} taken off the customer’s credit.`,
  ]
    .filter(Boolean)
    .join(' ');
export const fmtGrams = (mg: number) => formatScaled(mg, 3);
export const fmtPercent = (bp: BasisPoints) => `${formatScaled(bp, 2, 0)}%`;
export const fmtQty = (qty: number, unit: Unit) =>
  unit === 'g' ? `${fmtGrams(qty)} g` : `${formatScaled(qty, 0)} pcs`;
