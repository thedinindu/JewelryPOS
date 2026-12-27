import { Injectable } from '@angular/core';
import {
  BackupTarget,
  Category,
  Cents,
  Customer,
  Devices,
  Karat,
  PayMethod,
  PosData,
  Product,
  Service,
  Settings,
  User,
} from '../core/models';
import { Approval, JobCompletion, NewJob, NewSale, PosApi, StockReceipt } from '../core/pos-api';
import * as engine from './engine';
import { SEED_CATEGORIES, createSeed } from './seed';

const DB_KEY = 'njss-prototype-v1';
const SESSION_KEY = 'njss-prototype-user';

/** Brings data saved in the browser before categories could be edited up to date. */
export function upgrade(db: engine.MockDb): engine.MockDb {
  if (db.categories) return db;
  db.categories = structuredClone(SEED_CATEGORIES);
  for (const product of db.products as (Product & { category?: string })[]) {
    const match = db.categories.find((c) => c.name === product.category);
    product.categoryId = (match ?? db.categories[0]).id;
    delete product.category;
  }
  return db;
}

/** Stands in for the Go backend. Data lives in this browser's local storage. */
@Injectable()
export class MockPosApi extends PosApi {
  private db = this.read();
  private userId = sessionStorage.getItem(SESSION_KEY);

  private read(): engine.MockDb {
    try {
      const saved = localStorage.getItem(DB_KEY);
      if (saved) return upgrade(JSON.parse(saved));
    } catch {
      localStorage.removeItem(DB_KEY);
    }
    return createSeed();
  }

  /** Runs a change on a copy, so a rejected change leaves no trace. */
  private async change<T>(work: (db: engine.MockDb, ctx: engine.Ctx) => T): Promise<T> {
    if (!this.userId) throw new Error('Sign in first.');
    const draft = structuredClone(this.db);
    const result = work(draft, { userId: this.userId, at: new Date() });
    localStorage.setItem(DB_KEY, JSON.stringify(draft));
    this.db = draft;
    return structuredClone(result);
  }

  async load(): Promise<PosData> {
    const { pins, nextId, nextSale, nextJob, ...data } = this.db;
    return structuredClone(data);
  }

  async currentUser() {
    return this.db.users.find((u) => u.id === this.userId && u.active) ?? null;
  }

  async login(userId: string, pin: string) {
    const user = this.db.users.find((u) => u.id === userId && u.active);
    if (!user || this.db.pins[user.id] !== pin)
      throw new Error('That PIN is not right. Try again.');
    this.userId = user.id;
    sessionStorage.setItem(SESSION_KEY, user.id);
    return user;
  }

  async logout() {
    this.userId = null;
    sessionStorage.removeItem(SESSION_KEY);
  }

  async verifyApprover(pin: string) {
    const user = this.db.users.find(
      (u) =>
        u.active &&
        this.db.pins[u.id] === pin &&
        this.db.rolePermissions[u.role].includes('APPROVE'),
    );
    if (!user) throw new Error('That is not an admin PIN.');
    return user;
  }

  createSale = (sale: NewSale) => this.change((db, ctx) => engine.createSale(db, ctx, sale));
  voidSale = (id: string, approval: Approval) =>
    this.change((db, ctx) => engine.voidSale(db, ctx, id, approval));
  returnSale = (id: string, lineIds: string[], approval: Approval) =>
    this.change((db, ctx) => engine.returnSale(db, ctx, id, lineIds, approval));

  createJob = (job: NewJob) => this.change((db, ctx) => engine.createJob(db, ctx, job));
  completeJob = (id: string, completion: JobCompletion) =>
    this.change((db, ctx) => engine.completeJob(db, ctx, id, completion));
  cancelJob = (id: string, approval: Approval) =>
    this.change((db, ctx) => engine.cancelJob(db, ctx, id, approval));

  saveCustomer = (customer: Customer) =>
    this.change((db, ctx) => engine.saveCustomer(db, ctx, customer));
  receiveCredit = (id: string, amount: Cents, method: PayMethod, reference: string) =>
    this.change((db, ctx) => engine.receiveCredit(db, ctx, id, amount, method, reference));

  saveCategory = (category: Category) =>
    this.change((db, ctx) => engine.saveCategory(db, ctx, category));
  saveProduct = (product: Product) =>
    this.change((db, ctx) => engine.saveProduct(db, ctx, product));
  receiveStock = (receipt: StockReceipt) =>
    this.change((db, ctx) => engine.receiveStock(db, ctx, receipt));
  adjustStock = (id: string, newStock: number, reason: string) =>
    this.change((db, ctx) => engine.adjustStock(db, ctx, id, newStock, reason));
  saveRates = (rates: Record<Karat, Cents>) =>
    this.change((db, ctx) => engine.saveRates(db, ctx, rates));

  saveService = (service: Service) =>
    this.change((db, ctx) => engine.saveService(db, ctx, service));
  saveUser = (user: User, pin: string) =>
    this.change((db, ctx) => engine.saveUser(db, ctx, user, pin));
  saveSettings = (settings: Settings) =>
    this.change((db, ctx) => engine.saveSettings(db, ctx, settings));
  runBackup = (target: BackupTarget) => this.change((db, ctx) => engine.runBackup(db, ctx, target));

  /** Prototype only: pretends a pen drive was plugged in or the internet came or went. */
  simulateDevices(devices: Devices): Promise<void> {
    return this.change((db, ctx) => {
      const before = db.devices;
      db.devices = devices;
      if (devices.usb !== before.usb && devices.usb !== 'NONE') engine.runBackup(db, ctx, 'USB');
      if (devices.online && !before.online) engine.runBackup(db, ctx, 'CLOUD');
    });
  }

  /** Prototype only: puts the sample data back to how it started. */
  reset() {
    localStorage.removeItem(DB_KEY);
    this.db = createSeed();
  }
}
