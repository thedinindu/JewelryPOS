import { beforeEach, describe, expect, it } from 'vitest';
import { ageCredit, formatScaled, parseScaled, priceLine, refundFor, sumBy } from '../core/calc';
import { CreditEntry, Payment, Product } from '../core/models';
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
const sellOne = (
  code: string,
  qty: number,
  payments: Payment[],
  customerId: string | null = null,
) =>
  engine.createSale(db, cashier, {
    customerId,
    lines: [{ productId: product(code).id, qty }],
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
      lines: [{ productId: product('BX-701').id, qty: 10 }],
      discount: 100_000,
      discountApproval: null,
      payments: [cash(250_000)],
    };
    expect(() => engine.createSale(db, cashier, sale)).toThrow(/admin must approve/);
    expect(
      engine.createSale(db, cashier, { ...sale, discountApproval: approval }).discountApprovedBy,
    ).toBe('u1');
  });

  it('refunds exactly the bill total when items come back one at a time', () => {
    const sale = engine.createSale(db, cashier, {
      customerId: null,
      lines: ['BX-701', 'BX-703', 'BX-704'].map((c) => ({ productId: product(c).id, qty: 1 })),
      discount: 1_000,
      discountApproval: null,
      payments: [cash(137_000)],
    });
    for (const line of [...sale.lines]) {
      expect(refundFor(sale, [line.id])).toBeGreaterThan(0);
      engine.returnSale(db, cashier, sale.id, [line.id], approval);
    }
    expect(sale.status).toBe('RETURNED');
    expect(sumBy(sale.refunds, (r) => r.cash)).toBe(sale.total);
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

  it('keeps data saved before categories could be edited', () => {
    const { categories, ...old } = structuredClone(db);
    const products = old.products.map(({ categoryId, ...p }) => ({
      ...p,
      category: categories.find((c) => c.id === categoryId)!.name,
    }));
    const saved = { ...old, products } as unknown as engine.MockDb;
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
