import { beforeEach, describe, expect, it } from 'vitest';
import {
  ageCredit,
  dayKey,
  formatScaled,
  parseScaled,
  priceLine,
  refundFor,
  sumBy,
  takingsOn,
} from '../core/calc';
import { CreditEntry, Payment, Product } from '../core/models';
import { JobCompletion } from '../core/pos-api';
import * as engine from './engine';
import { upgrade } from './mock-pos-api';
import { createSeed } from './seed';

const NOW = new Date(2026, 5, 15, 14, 0);
const cashier = { userId: 'u2', at: NOW };
const approval = { approverId: 'u1', reason: 'Test' };
const cash = (amount: number): Payment => ({ method: 'CASH', amount, reference: '' });

let db: engine.MockDb;
beforeEach(() => {
  db = createSeed(NOW);
});

const product = (code: string) => db.products.find((p) => p.code === code)!;
/** A bill line for a product with a fixed price. */
const line = (code: string, qty: number) => ({
  productId: product(code).id,
  qty,
  amount: qty * product(code).price,
});
const sellOne = (
  code: string,
  qty: number,
  payments: Payment[],
  customerId: string | null = null,
) =>
  engine.createSale(db, cashier, {
    customerId,
    lines: [line(code, qty)],
    discount: 0,
    discountApproval: null,
    payments,
  });

describe('pricing', () => {
  const chain = {
    pricing: 'GOLD_RATE',
    unit: 'g',
    karat: '22K',
    making: 250_000,
    makingType: 'PER_GRAM',
  } as Product;

  it('prices gold by weight x rate plus each kind of making charge', () => {
    expect(priceLine(chain, 3_250, 3_850_000)).toMatchObject({
      metal: 12_512_500,
      making: 812_500,
      amount: 13_325_000,
    });
    expect(priceLine({ ...chain, makingType: 'FIXED' }, 3_250, 3_850_000).making).toBe(250_000);
    expect(
      priceLine({ ...chain, makingType: 'PERCENT', making: 650 }, 3_250, 3_850_000).making,
    ).toBe(813_313);
  });

  it('reads and shows typed amounts without losing precision', () => {
    expect(parseScaled('1,234.5', 2)).toBe(123_450);
    expect(parseScaled('0.001', 3)).toBe(1);
    expect(parseScaled('.', 2)).toBeNull();
    expect(formatScaled(-1_234_567, 2)).toBe('-12,345.67');
    expect(formatScaled(5, 3)).toBe('0.005');
  });
});

describe('bills', () => {
  it('reduces stock, gives change and keeps only the cash that was owed', () => {
    const before = product('BX-701').stock;
    const sale = sellOne('BX-701', 2, [cash(100_000)]);
    expect(sale.total).toBe(70_000);
    expect(sale.change).toBe(30_000);
    expect(sale.payments).toEqual([cash(70_000)]);
    expect(product('BX-701').stock).toBe(before - 2);
  });

  it('refuses short payment, too little stock and unapproved credit', () => {
    expect(() => sellOne('BX-701', 1, [cash(100)])).toThrow(/still to be paid/);
    expect(() => sellOne('TL-604', 99, [cash(1)])).toThrow(/left in stock/);
    const credit: Payment = { method: 'CREDIT', amount: 35_000, reference: '' };
    expect(() => sellOne('BX-701', 1, [credit])).toThrow(/Choose a customer/);
    expect(() => sellOne('BX-701', 1, [credit], 'c4')).toThrow(/not approved/);
  });

  it('needs an admin for a discount over the cashier limit', () => {
    const sale = {
      customerId: null,
      lines: [line('BX-701', 10)],
      discount: 100_000,
      discountApproval: null,
      payments: [cash(250_000)],
    };
    expect(() => engine.createSale(db, cashier, sale)).toThrow(/admin must approve/);
    expect(engine.createSale(db, cashier, { ...sale, discountApproval: approval })).toMatchObject({
      discountApprovedBy: 'u1',
      discountReason: 'Test',
    });
  });

  it('refuses a price that changed after the cashier saw it', () => {
    const stock = product('BX-701').stock;
    const stale = { ...line('BX-701', 1), amount: 34_000 };
    const sale = {
      customerId: null,
      lines: [stale],
      discount: 0,
      discountApproval: null,
      payments: [cash(35_000)],
    };
    expect(() => engine.createSale(structuredClone(db), cashier, sale)).toThrow(/has changed/);
    expect(product('BX-701').stock).toBe(stock);
  });

  it('takes back part of a line, and refunds exactly the bill total in the end', () => {
    const stock = product('BX-701').stock;
    const sale = engine.createSale(db, cashier, {
      customerId: null,
      lines: [line('BX-701', 10), line('BX-703', 1)],
      discount: 1_000,
      discountApproval: null,
      payments: [cash(444_000)],
    });
    const [boxes, bangleBox] = sale.lines;
    const giveBack = (lineId: string, qty: number) =>
      engine.returnSale(db, cashier, sale.id, [{ lineId, qty }], approval);

    expect(refundFor(sale, [{ lineId: boxes.id, qty: 2 }])).toBe(69_842);
    giveBack(boxes.id, 2);
    expect(sale.status).toBe('PART_RETURNED');
    expect(product('BX-701').stock).toBe(stock - 8);
    expect(() => giveBack(boxes.id, 9)).toThrow(/Only 8 pcs/);
    expect(() => giveBack(boxes.id, 0)).toThrow(/how much/);

    giveBack(boxes.id, 7);
    giveBack(bangleBox.id, 1);
    giveBack(boxes.id, 1);
    expect(sale.status).toBe('RETURNED');
    expect(product('BX-701').stock).toBe(stock);
    expect(sumBy(sale.refunds, (r) => r.cash)).toBe(sale.total);
    expect(() => giveBack(boxes.id, 1)).toThrow(/already been returned/);
  });

  it('puts stock and credit back when a credit bill is voided', () => {
    const stock = product('BX-701').stock;
    const owed = () =>
      sumBy(
        db.credit.filter((e) => e.customerId === 'c1'),
        (e) => e.amount,
      );
    const before = owed();
    const sale = sellOne('BX-701', 1, [{ method: 'CREDIT', amount: 35_000, reference: '' }], 'c1');
    expect(owed()).toBe(before + 35_000);
    engine.voidSale(db, cashier, sale.id, approval);
    expect(owed()).toBe(before);
    expect(product('BX-701').stock).toBe(stock);
  });

  it('counts a void on the day it is made and leaves the day of the sale alone', () => {
    const today = dayKey(NOW);
    const tomorrow = new Date(NOW.getTime() + 86_400_000);
    const card: Payment = { method: 'CARD', amount: 20_000, reference: '' };
    const sale = sellOne('BX-701', 1, [card, cash(15_000)]);
    const before = takingsOn(db, today);
    engine.voidSale(db, { ...cashier, at: tomorrow }, sale.id, approval);
    expect(takingsOn(db, today)).toEqual(before);
    expect(takingsOn(db, dayKey(tomorrow))).toMatchObject({
      refunds: { CASH: 15_000, CARD: 20_000, BANK: 0, CREDIT: 0 },
      reversed: 35_000,
      received: -35_000,
    });
  });
});

describe('jobs', () => {
  it('completes only when every service has a price, and only once', () => {
    const job = engine.createJob(db, cashier, {
      customerId: 'c4',
      items: [
        {
          description: 'Ring',
          weight: 4_000,
          karat: '22K',
          instructions: '',
          serviceIds: ['s1', 's2'],
        },
      ],
    });
    const priced = (ids: string[]) => ({
      services: ids.map((serviceId) => ({
        itemId: job.items[0].id,
        serviceId,
        price: 150_000,
        certificateNo: '',
        testResult: '',
      })),
      notes: '',
      priceApproval: null,
      discount: 0,
      discountApproval: null,
      payments: [cash(300_000)],
    });
    expect(() => engine.completeJob(db, cashier, job.id, priced(['s1']))).toThrow(
      /price for Laser/,
    );
    expect(engine.completeJob(db, cashier, job.id, priced(['s1', 's2'])).status).toBe('COMPLETED');
    expect(() => engine.completeJob(db, cashier, job.id, priced(['s1', 's2']))).toThrow(/closed/);
  });

  const testedRing = (price: number, payments: Payment[]) => {
    const job = engine.createJob(db, cashier, {
      customerId: 'c1',
      items: [
        { description: 'Ring', weight: 4_000, karat: '22K', instructions: '', serviceIds: ['s1'] },
      ],
    });
    const completion: JobCompletion = {
      services: [
        {
          itemId: job.items[0].id,
          serviceId: 's1',
          price,
          certificateNo: '',
          testResult: '',
        },
      ],
      notes: '',
      priceApproval: null,
      discount: 0,
      discountApproval: null,
      payments,
    };
    return { job, completion };
  };

  it('needs an admin when a cashier changes a fixed price', () => {
    const { job, completion } = testedRing(100_000, [cash(100_000)]);
    expect(() => engine.completeJob(db, cashier, job.id, completion)).toThrow(/admin must approve/);
    engine.completeJob(db, cashier, job.id, { ...completion, priceApproval: approval });
    expect(job).toMatchObject({ priceApprovedBy: 'u1', priceReason: 'Test' });
    expect(job.items[0].services[0]).toMatchObject({ price: 100_000, fixedPrice: 150_000 });
  });

  it('refunds a completed job, credit first, and never more than it was charged', () => {
    const { job, completion } = testedRing(150_000, [
      cash(50_000),
      { method: 'CREDIT', amount: 100_000, reference: '' },
    ]);
    expect(() => engine.refundJob(db, cashier, job.id, 1, approval)).toThrow(/not completed/);
    engine.completeJob(db, cashier, job.id, completion);
    engine.refundJob(db, cashier, job.id, 120_000, approval);
    expect(job.refunds[0]).toMatchObject({ credit: 100_000, cash: 20_000, approvedBy: 'u1' });
    expect(() => engine.refundJob(db, cashier, job.id, 30_001, approval)).toThrow(
      /Only Rs. 300.00/,
    );
    engine.refundJob(db, cashier, job.id, 30_000, approval);
    expect(job.status).toBe('COMPLETED');
    expect(takingsOn(db, dayKey(NOW)).refunds).toMatchObject({ CASH: 50_000, CREDIT: 100_000 });
  });
});

describe('categories', () => {
  const admin = { userId: 'u1', at: NOW };

  it('adds and renames a category, but never makes two with the same name', () => {
    const added = engine.saveCategory(db, admin, { id: '', name: ' Watches ' });
    expect(added.name).toBe('Watches');
    engine.saveProduct(db, admin, { ...product('BX-701'), categoryId: added.id });
    engine.saveCategory(db, admin, { ...added, name: 'watches' });
    expect(db.categories.filter((c) => c.name === 'watches')).toHaveLength(1);
    expect(product('BX-701').categoryId).toBe(added.id);
    expect(() => engine.saveCategory(db, admin, { id: '', name: 'WATCHES' })).toThrow(/already/);
    expect(() => engine.saveCategory(db, admin, { id: '', name: ' ' })).toThrow(/Enter/);
    expect(() => engine.saveCategory(db, cashier, { id: '', name: 'X' })).toThrow(/permission/);
  });

  it('keeps data saved by an earlier version of the prototype', () => {
    const { categories, ...old } = structuredClone(db);
    const products = old.products.map(({ categoryId, ...p }) => ({
      ...p,
      category: categories.find((c) => c.id === categoryId)!.name,
    }));
    const sales = old.sales.map(({ discountReason, ...s }) => ({
      ...s,
      lines: s.lines.map((l) => ({ ...l, returned: l.returned > 0 })),
      refunds: s.refunds.map(({ lines, ...r }) => ({ ...r, lineIds: lines.map((l) => l.lineId) })),
    }));
    const jobs = old.jobs.map(
      ({ discountReason, priceApprovedBy, priceReason, refunds, ...j }) => ({
        ...j,
        items: j.items.map((i) => ({
          ...i,
          services: i.services.map(({ fixedPrice, ...s }) => s),
        })),
      }),
    );
    // Fixed prices were not kept before, so there is nothing to bring back.
    for (const s of db.jobs.flatMap((j) => j.items.flatMap((i) => i.services))) s.fixedPrice = null;
    const saved = { ...old, products, sales, jobs } as unknown as engine.MockDb;
    expect(upgrade(saved)).toEqual(db);
  });
});

describe('permissions', () => {
  it('keeps inventory, prices and rates away from the cashier', () => {
    expect(() => engine.saveProduct(db, cashier, product('BX-701'))).toThrow(/permission/);
    expect(() => engine.adjustStock(db, cashier, 'p1', 1, 'x')).toThrow(/permission/);
    const rates = { '24K': 1, '22K': 1, '21K': 1, '18K': 1 };
    expect(() => engine.saveRates(db, cashier, rates)).toThrow(/Only an admin/);
    db.settings = { ...db.settings, cashierCanSetRate: true };
    expect(() => engine.saveRates(db, cashier, rates)).not.toThrow();
  });
});

describe('credit aging', () => {
  it('settles the oldest charges first', () => {
    const entry = (daysAgo: number, amount: number) =>
      ({ at: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(), amount }) as CreditEntry;
    expect(ageCredit([entry(100, 500), entry(40, 300), entry(1, -600)], NOW)).toEqual({
      current: 0,
      d31: 200,
      d61: 0,
      d90: 0,
      total: 200,
    });
  });
});

describe('sample data', () => {
  it('is consistent at any time of day', () => {
    for (const hour of [0, 9, 23]) {
      const seed = createSeed(new Date(2026, 0, 1, hour, 5));
      for (const p of seed.products) {
        const moves = seed.movements.filter((m) => m.productId === p.id);
        expect(sumBy(moves, (m) => m.qty)).toBe(p.stock);
        expect(p.stock).toBeGreaterThanOrEqual(0);
      }
      const numbers = seed.sales.map((s) => s.no.slice(-6));
      expect([...numbers].sort()).toEqual(numbers);
    }
  });
});
