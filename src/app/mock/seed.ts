import { dayKey, priceLine, rateFor, roundTotal, sumBy } from '../core/calc';
import { Category, Job, KARATS, Karat, PayMethod, Product, Sale, Settings } from '../core/models';
import {
  Ctx,
  MockDb,
  addCredit,
  adjustStock,
  cancelJob,
  completeJob,
  createJob,
  createSale,
  receiveCredit,
  receiveStock,
  returnSale,
  runBackup,
  saveProduct,
  saveRates,
  voidSale,
} from './engine';

const rs = (rupees: number) => rupees * 100;
const g = (grams: number) => Math.round(grams * 1000);

const READY = 'cat1';
const CASTING = 'cat2';
const TOOLS = 'cat3';
const BOXES = 'cat4';
export const SEED_CATEGORIES: Category[] = [
  { id: READY, name: 'Ready-made jewelry' },
  { id: CASTING, name: 'Casting products' },
  { id: TOOLS, name: 'Tools & equipment' },
  { id: BOXES, name: 'Jewelry boxes' },
];

const SETTINGS: Settings = {
  shopName: 'NJSS Jewelry Services & Shop',
  shopAddress: 'Shop address, Street, City',
  shopPhone: '000 000 0000',
  billFooter: 'Thank you. Please keep this bill for returns.',
  roundTo: rs(1),
  cashierDiscountLimit: 200,
  cashierCanSetRate: false,
  jobWeightRequired: true,
  openJobWarnDays: 7,
  autoPrint: true,
  saleOfficeCopy: false,
  backupWarnDays: 2,
  usbLabel: 'NJSS-BACKUP',
  cloudProvider: 'Google Drive',
  cloudAccount: '',
};

type Seed = Omit<Product, 'id' | 'stock' | 'active' | 'reorderLevel'> & {
  opening: number;
  reorder: number;
};

const gold = (
  code: string,
  name: string,
  karat: Karat,
  making: number,
  opening: number,
  reorder: number,
  categoryId = READY,
  makingType: Product['makingType'] = 'PER_GRAM',
): Seed => ({
  code,
  name,
  categoryId,
  unit: 'g',
  karat,
  pricing: 'GOLD_RATE',
  price: 0,
  makingType,
  making,
  opening: g(opening),
  reorder: g(reorder),
});

const byGram = (
  code: string,
  name: string,
  categoryId: string,
  price: number,
  opening: number,
  reorder: number,
): Seed => ({
  code,
  name,
  categoryId,
  unit: 'g',
  karat: null,
  pricing: 'PER_GRAM',
  price: rs(price),
  makingType: 'FIXED',
  making: 0,
  opening: g(opening),
  reorder: g(reorder),
});

const piece = (
  code: string,
  name: string,
  categoryId: string,
  price: number,
  opening: number,
  reorder: number,
  karat: Karat | null = null,
): Seed => ({
  code,
  name,
  categoryId,
  unit: 'pcs',
  karat,
  pricing: 'FIXED',
  price: rs(price),
  makingType: 'FIXED',
  making: 0,
  opening,
  reorder,
});

const PRODUCTS: Seed[] = [
  gold('CH-101', 'Rope chain', '22K', rs(2500), 285.4, 100),
  gold('CH-102', 'Box chain', '22K', rs(2200), 214.75, 100),
  gold('CH-103', 'Curb chain', '21K', rs(2100), 156.2, 60),
  gold('CH-104', 'Figaro chain', '18K', rs(1900), 122.6, 60),
  gold('BR-201', 'Bismark bracelet', '22K', 650, 178.35, 60, READY, 'PERCENT'),
  gold('BR-202', 'Link bracelet', '18K', rs(2000), 96.8, 50),
  byGram('CH-110', 'Silver chain 925', READY, 620, 640, 200),
  piece('EC-301', 'Earring clip, push back (pair)', READY, 7800, 60, 20, '22K'),
  piece('EC-302', 'Earring clip, screw back (pair)', READY, 11200, 42, 15, '22K'),
  piece('CL-401', 'Lobster lock 9 mm', READY, 24500, 24, 10, '22K'),
  gold('CL-402', 'S-hook lock', '22K', rs(1500), 38.5, 30, READY, 'FIXED'),
  gold('CS-501', 'Ring casting, solitaire', '22K', rs(900), 420, 150, CASTING),
  gold('CS-502', 'Pendant casting, oval', '18K', rs(850), 310, 120, CASTING),
  byGram('CS-503', 'Silver ring casting', CASTING, 540, 1250, 400),
  byGram('CS-504', 'Brass casting, assorted', CASTING, 48, 5200, 1500),
  piece('TL-601', 'Ring mandrel, steel', TOOLS, 6500, 9, 3),
  piece('TL-602', 'Needle file set (10)', TOOLS, 4200, 14, 5),
  piece('TL-603', 'Jeweller’s loupe 10x', TOOLS, 3800, 11, 4),
  piece('TL-604', 'Digital scale 0.001 g', TOOLS, 28500, 4, 3),
  byGram('TL-605', 'Silver solder wire', TOOLS, 780, 180, 60),
  byGram('TL-606', 'Borax flux powder', TOOLS, 6, 4200, 1000),
  piece('BX-701', 'Ring box, velvet', BOXES, 350, 160, 50),
  piece('BX-702', 'Necklace box, large', BOXES, 1450, 38, 20),
  piece('BX-703', 'Bangle box', BOXES, 950, 45, 20),
  piece('BX-704', 'Organza pouch', BOXES, 80, 300, 100),
];

const CUSTOMERS: [string, string, string, boolean, number][] = [
  ['Nimal Perera', '070 000 0101', 'Perera Gold House', true, 500_000],
  ['Fathima Rizwan', '070 000 0102', 'Rizwan Jewellers', true, 750_000],
  ['Suresh Kumar', '070 000 0103', 'Kumar Gold Works', true, 300_000],
  ['Anoma Silva', '070 000 0104', 'Silva & Daughters', false, 0],
  ['Mohamed Irfan', '070 000 0105', 'Irfan Casting', false, 0],
  ['Chamari Fernando', '070 000 0106', '', false, 0],
  ['Ravi Shankar', '070 000 0107', 'Shankar Jewellery Mart', true, 400_000],
  ['Dilani Jayasuriya', '070 000 0108', 'DJ Bridal Jewellery', false, 0],
];

/** Small repeatable random generator so every reset gives the same sample data. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSeed(now = new Date()): MockDb {
  const db: MockDb = {
    users: [
      { id: 'u1', name: 'Kamal', role: 'ADMIN', active: true },
      { id: 'u2', name: 'Dinusha', role: 'CASHIER', active: true },
    ],
    pins: { u1: '1234', u2: '1111' },
    rolePermissions: {
      ADMIN: [
        'SALE_CREATE',
        'JOB_CREATE',
        'JOB_COMPLETE',
        'CREDIT_RECEIVE',
        'CUSTOMER_EDIT',
        'CREDIT_APPROVE',
        'APPROVE',
        'INVENTORY_EDIT',
        'RATE_EDIT',
        'REPORT_VIEW',
        'SETTINGS_EDIT',
      ],
      CASHIER: ['SALE_CREATE', 'JOB_CREATE', 'JOB_COMPLETE', 'CREDIT_RECEIVE', 'CUSTOMER_EDIT'],
    },
    customers: CUSTOMERS.map(([name, phone, business, creditAllowed, limit], i) => ({
      id: `c${i + 1}`,
      name,
      phone,
      business,
      address: '',
      creditAllowed,
      creditLimit: rs(limit),
    })),
    categories: structuredClone(SEED_CATEGORIES),
    products: PRODUCTS.map(({ opening: _, reorder, ...p }, i) => ({
      ...p,
      id: `p${i + 1}`,
      stock: 0,
      reorderLevel: reorder,
      active: true,
    })),
    goldRates: [],
    priceChanges: [],
    movements: [],
    sales: [],
    services: [
      {
        id: 's1',
        name: 'Gold testing',
        defaultPrice: rs(1500),
        needsCertificate: true,
        active: true,
      },
      { id: 's2', name: 'Laser', defaultPrice: null, needsCertificate: false, active: true },
      { id: 's3', name: 'Engraving', defaultPrice: null, needsCertificate: false, active: true },
      {
        id: 's4',
        name: 'Electroplating',
        defaultPrice: null,
        needsCertificate: false,
        active: true,
      },
    ],
    jobs: [],
    credit: [],
    backups: [],
    settings: SETTINGS,
    devices: { usb: 'NONE', online: true },
    nextId: 1,
    nextSale: 1041,
    nextJob: 312,
  };

  const rnd = random(22);
  const pick = <T>(items: readonly T[]) => items[Math.floor(rnd() * items.length)];
  /** A moment in shop hours `days` ago. */
  const when = (days: number): Date => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(9 + Math.floor(rnd() * 8), Math.floor(rnd() * 60), 0, 0);
    return d;
  };
  const atTime = (days: number, hour: number, minute: number): Date => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(hour, minute, 0, 0);
    return d;
  };
  /** Earlier today, never later than now and never yesterday. */
  const earlier = (minutes: number): Date =>
    new Date(Math.max(atTime(0, 0, 1).getTime(), now.getTime() - minutes * 60_000));
  const after = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);

  // Events are queued and then run in date order so running balances read correctly.
  const events: { date: Date; run: () => void }[] = [];
  const plan = (date: Date, run: () => void) => events.push({ date, run });
  const by = (date: Date, userId = 'u2'): Ctx => ({ userId, at: date });
  const product = (code: string) => db.products.find((p) => p.code === code)!;
  const approval = (reason: string) => ({ approverId: 'u1', reason });

  const opening = atTime(110, 9, 0);
  plan(opening, () =>
    receiveStock(db, by(opening, 'u1'), {
      supplier: 'Opening stock',
      lines: PRODUCTS.map((p, i) => ({ productId: `p${i + 1}`, qty: p.opening })),
    }),
  );
  const owed: [number, string, number][] = [
    [100, 'c1', 86_500],
    [72, 'c3', 142_000],
    [45, 'c2', 95_000],
  ];
  for (const [days, customerId, amount] of owed) {
    const date = when(days);
    plan(date, () =>
      addCredit(db, by(date, 'u1'), customerId, 'OPENING', 'Balance brought forward', rs(amount)),
    );
  }

  let base = 41_200;
  for (let day = 24; day >= 0; day--) {
    base += Math.round((rnd() - 0.42) * 12) * 25;
    const rates = Object.fromEntries(
      KARATS.map((k) => [k, rs(Math.round((base * parseInt(k, 10)) / 24 / 10) * 10)]),
    ) as Record<Karat, number>;
    let date = atTime(day, 8, 40);
    if (date > now) date = atTime(0, 0, 1);
    plan(date, () => saveRates(db, by(date, 'u1'), rates));
  }

  const sell = (
    date: Date,
    items: [string, number][],
    pay: PayMethod[] = ['CASH'],
    customerId: string | null = null,
    discountPct = 0,
    then?: (sale: Sale) => void,
  ) =>
    plan(date, () => {
      const lines = items.map(([code, qty]) => {
        const p = product(code);
        const base = p.unit === 'g' ? g(qty) : qty;
        const rate = p.karat ? rateFor(db.goldRates, p.karat, dayKey(date))!.rate : 0;
        return { productId: p.id, qty: base, amount: priceLine(p, base, rate).amount };
      });
      const subtotal = sumBy(lines, (l) => l.amount);
      const discount = Math.floor((subtotal * discountPct) / 100 / 100) * 100;
      const total = roundTotal(subtotal - discount, db.settings.roundTo);
      const first = pay.length > 1 ? Math.floor(total / 2 / 100_000) * 100_000 : total;
      const sale = createSale(db, by(date), {
        customerId,
        lines,
        discount,
        discountApproval: null,
        payments: pay.map((method, i) => ({
          method,
          amount: i === 0 ? first : total - first,
          reference: method === 'CARD' || method === 'BANK' ? `REF${1000 + db.nextSale}` : '',
        })),
      });
      then?.(sale);
    });

  const baskets: [string, number][][] = [
    [
      ['CH-101', 8.12],
      ['BX-702', 1],
    ],
    [
      ['EC-301', 2],
      ['BX-701', 2],
    ],
    [['CS-503', 46.3]],
    [
      ['TL-602', 1],
      ['TL-605', 12.5],
    ],
    [
      ['CH-110', 24.85],
      ['BX-704', 5],
    ],
    [['CS-501', 14.62]],
    [
      ['CL-401', 1],
      ['EC-302', 1],
    ],
    [
      ['CH-104', 5.41],
      ['BX-701', 1],
    ],
    [['CS-504', 310]],
    [['BR-202', 7.205]],
    [
      ['BX-701', 12],
      ['BX-703', 4],
    ],
    [
      ['TL-603', 1],
      ['TL-606', 250],
    ],
    [['CH-103', 6.94]],
    [['CS-502', 9.318]],
  ];
  for (let day = 20; day >= 1; day--) {
    const count = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < count; i++) {
      sell(
        when(day),
        pick(baskets),
        pick<PayMethod[]>([['CASH'], ['CASH'], ['CARD'], ['BANK'], ['CARD', 'CASH']]),
        rnd() > 0.7 ? pick(['c4', 'c5', 'c6', 'c8']) : null,
        rnd() > 0.8 ? 1 : 0,
      );
    }
  }
  sell(atTime(14, 17, 5), [['CS-501', 6.4]], ['CREDIT'], 'c2');
  sell(atTime(9, 17, 10), [['BR-201', 2.84]], ['CREDIT'], 'c7');
  sell(
    atTime(6, 17, 5),
    [
      ['EC-302', 1],
      ['BX-701', 3],
    ],
    ['CASH'],
    null,
    0,
    ({ id, lines: [, boxes] }) =>
      returnSale(
        db,
        by(atTime(6, 17, 50)),
        id,
        [{ lineId: boxes.id, qty: boxes.qty }],
        approval('Wrong box size'),
      ),
  );
  sell(atTime(3, 17, 5), [['CH-110', 18.2]], ['CASH'], null, 0, (s) =>
    voidSale(db, by(atTime(3, 17, 12)), s.id, approval('Wrong product entered')),
  );
  sell(
    earlier(165),
    [
      ['CH-102', 9.348],
      ['BX-702', 1],
    ],
    ['CARD', 'CASH'],
    'c6',
    1,
  );
  sell(earlier(120), [['EC-301', 1]]);
  sell(
    earlier(74),
    [
      ['CS-503', 82.15],
      ['CS-504', 140],
    ],
    ['BANK'],
    'c5',
  );
  sell(earlier(28), [
    ['TL-601', 1],
    ['TL-602', 1],
  ]);

  const paid1 = when(5);
  plan(paid1, () => receiveCredit(db, by(paid1), 'c1', rs(40_000), 'CASH', ''));
  const paid2 = when(4);
  plan(paid2, () => receiveCredit(db, by(paid2), 'c2', rs(150_000), 'BANK', 'TRF 88213'));

  const reprice = (code: string, days: number, change: Partial<Product>) => {
    const date = atTime(days, 8, 50);
    plan(date, () => saveProduct(db, by(date, 'u1'), { ...product(code), ...change }));
  };
  reprice('BX-702', 12, { price: rs(1550) });
  reprice('CH-101', 8, { making: rs(2650) });
  reprice('TL-605', 5, { price: rs(810) });

  const delivery = atTime(7, 11, 20);
  plan(delivery, () =>
    receiveStock(db, by(delivery, 'u1'), {
      supplier: 'Sample Packaging Supplier',
      lines: [
        { productId: product('BX-701').id, qty: 60 },
        { productId: product('BX-703').id, qty: 12 },
      ],
    }),
  );
  const count1 = atTime(4, 18, 5);
  plan(count1, () =>
    adjustStock(db, by(count1, 'u1'), product('TL-604').id, 2, 'Damaged in display'),
  );
  const count2 = atTime(2, 18, 5);
  plan(count2, () =>
    adjustStock(db, by(count2, 'u1'), product('CL-402').id, g(26.4), 'Stock count correction'),
  );

  type Item = [string, number, Karat | null, string[], string?];
  const job = (
    date: Date,
    customerId: string,
    items: Item[],
    closedAt?: Date,
    close?: (job: Job, at: Date) => void,
  ) => {
    let made: Job;
    plan(date, () => {
      made = createJob(db, by(date), {
        customerId,
        items: items.map(([description, weight, karat, serviceIds, instructions]) => ({
          description,
          weight: g(weight),
          karat,
          serviceIds,
          instructions: instructions ?? '',
        })),
      });
    });
    if (closedAt && close) plan(closedAt, () => close(made, closedAt));
  };
  const paidWith =
    (prices: number[], method: PayMethod, notes = '') =>
    (done: Job, date: Date) => {
      let i = 0;
      const services = done.items.flatMap((item) =>
        item.services.map((s) => ({
          itemId: item.id,
          serviceId: s.serviceId,
          price: rs(prices[i++]),
          certificateNo: s.serviceId === 's1' ? `GT-${4100 + Number(done.no.slice(-3))}` : '',
          testResult: s.serviceId === 's1' ? '91.6%' : '',
        })),
      );
      completeJob(db, by(date), done.id, {
        services,
        notes,
        priceApproval: null,
        discount: 0,
        discountApproval: null,
        payments: [{ method, amount: sumBy(services, (s) => s.price), reference: '' }],
      });
    };

  const d16 = when(16);
  job(
    d16,
    'c1',
    [['Bangle, plain', 12.44, '22K', ['s1']]],
    after(d16, 50),
    paidWith([1500], 'CASH'),
  );
  job(when(12), 'c5', [['Cast rings, 6 pcs', 21.6, '22K', ['s2'], 'Close pinholes on shank']]);
  job(
    when(11),
    'c2',
    [
      ['Bridal necklace', 48.215, '22K', ['s2', 's4'], 'Rhodium on white parts only'],
      ['Matching earrings', 11.9, '22K', ['s4']],
    ],
    when(9),
    paidWith([4500, 6800, 2200], 'CREDIT', 'Extra laser weld on clasp.'),
  );
  job(
    when(8),
    'c8',
    [['Wedding rings, pair', 9.72, '18K', ['s3'], 'Names inside']],
    when(7),
    paidWith([3600], 'CARD'),
  );
  job(when(5), 'c3', [['Chain, broken link', 15.02, '22K', ['s2']]]);
  job(
    when(4),
    'c4',
    [['Pendant', 6.31, '22K', ['s1', 's3'], 'Initial A on back']],
    when(3),
    (made, date) => cancelJob(db, by(date), made.id, approval('Customer changed their mind')),
  );
  job(when(2), 'c1', [
    ['Bracelet', 18.7, '22K', ['s1']],
    ['Ring', 4.105, '22K', ['s1', 's2'], 'Resize joint, laser only'],
  ]);
  job(
    when(1),
    'c7',
    [['Gold bar piece', 20, '24K', ['s1']]],
    earlier(95),
    paidWith([1500], 'CASH'),
  );
  job(earlier(80), 'c8', [
    ['Bangles, set of 4', 41.36, '22K', ['s4'], 'Two-tone, rose gold edges'],
    ['Locket', 7.88, '21K', ['s3'], 'Date 14.02.2020 on the back'],
  ]);
  job(earlier(35), 'c6', [['Chain', 10.25, '22K', ['s1']]]);

  for (let day = 9; day >= 1; day--) {
    const evening = atTime(day, 18, 30);
    plan(evening, () => {
      db.devices = { usb: day >= 4 ? 'REGISTERED' : 'NONE', online: day !== 2 };
      runBackup(db, by(evening, 'u1'), 'LOCAL');
      if (day >= 4) runBackup(db, by(evening, 'u1'), 'USB');
      runBackup(db, by(after(evening, 12), 'u1'), 'CLOUD');
    });
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime()).forEach((e) => e.run());
  db.devices = { usb: 'NONE', online: true };
  return db;
}
