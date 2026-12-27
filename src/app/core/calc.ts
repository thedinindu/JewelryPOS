import {
  BasisPoints,
  Cents,
  CreditEntry,
  GoldRate,
  Karat,
  Payment,
  Product,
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

/** What returning these lines gives back, sharing the bill's discount fairly between lines. */
export function refundFor(sale: Sale, lineIds: string[]): Cents {
  const already = sumBy(sale.refunds, (r) => r.cash + r.credit);
  const remaining = sale.lines.filter((l) => !l.returned && !lineIds.includes(l.id));
  if (!remaining.length) return sale.total - already;
  const gross = sumBy(
    sale.lines.filter((l) => lineIds.includes(l.id)),
    (l) => l.amount,
  );
  return sale.subtotal ? Math.floor((gross * sale.total) / sale.subtotal) : 0;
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
export const fmtGrams = (mg: number) => formatScaled(mg, 3);
export const fmtPercent = (bp: BasisPoints) => `${formatScaled(bp, 2, 0)}%`;
export const fmtQty = (qty: number, unit: Unit) =>
  unit === 'g' ? `${fmtGrams(qty)} g` : `${formatScaled(qty, 0)} pcs`;
