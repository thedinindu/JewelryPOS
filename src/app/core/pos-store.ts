import { Injectable, computed, inject, signal } from '@angular/core';
import { dayKey, priceLine, rateFor, takingsOn } from './calc';
import {
  BACKUP_TARGETS,
  Cents,
  GoldRate,
  KARATS,
  Karat,
  Permission,
  PosData,
  Product,
  User,
} from './models';
import { PosApi } from './pos-api';

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));

/** Holds the data the screens show and reloads it after every change. */
@Injectable({ providedIn: 'root' })
export class PosStore {
  private api = inject(PosApi);
  private state = signal<PosData | null>(null);

  readonly data = computed(() => {
    const data = this.state();
    if (!data) throw new Error('PosStore.init() must finish before the app starts.');
    return data;
  });
  readonly user = signal<User | null>(null);
  readonly now = signal(new Date());

  readonly settings = computed(() => this.data().settings);
  readonly categories = computed(() => byId(this.data().categories));
  readonly products = computed(() => byId(this.data().products));
  readonly customers = computed(() => byId(this.data().customers));
  readonly users = computed(() => byId(this.data().users));
  readonly services = computed(() => byId(this.data().services));

  readonly today = computed(() => dayKey(this.now()));
  readonly rates = computed(() => {
    const today = this.today();
    const all = this.data().goldRates;
    return Object.fromEntries(KARATS.map((k) => [k, rateFor(all, k, today)])) as Record<
      Karat,
      GoldRate | null
    >;
  });
  readonly ratesAreStale = computed(() =>
    KARATS.some((k) => this.rates()[k]?.date !== this.today()),
  );

  readonly balances = computed(() => {
    const out = new Map<string, Cents>();
    for (const e of this.data().credit) {
      out.set(e.customerId, (out.get(e.customerId) ?? 0) + e.amount);
    }
    return out;
  });

  readonly openJobs = computed(() => this.data().jobs.filter((j) => j.status === 'OPEN'));
  readonly lowStock = computed(() =>
    this.data().products.filter((p) => p.active && p.stock <= p.reorderLevel),
  );

  readonly backupStatus = computed(() => {
    const { backups, settings } = this.data();
    return BACKUP_TARGETS.map((target) => {
      const last = backups.filter((b) => b.target === target && b.ok).at(-1) ?? null;
      const ageMs = last ? this.now().getTime() - new Date(last.at).getTime() : Infinity;
      return { target, last, late: ageMs > settings.backupWarnDays * 86_400_000 };
    });
  });

  constructor() {
    setInterval(() => this.now.set(new Date()), 30_000);
  }

  async init() {
    this.state.set(await this.api.load());
    this.user.set(await this.api.currentUser());
  }

  /** Makes a change through the API, then refreshes what the screens show. */
  async run<T>(operation: (api: PosApi) => Promise<T>): Promise<T> {
    const result = await operation(this.api);
    await this.refresh();
    return result;
  }

  async refresh() {
    this.state.set(await this.api.load());
    this.now.set(new Date());
    const user = this.user();
    if (user) this.user.set(this.users().get(user.id) ?? user);
  }

  async login(userId: string, pin: string) {
    const user = await this.api.login(userId, pin);
    this.now.set(new Date());
    this.user.set(user);
  }

  async logout() {
    await this.api.logout();
    this.user.set(null);
  }

  can(permission: Permission): boolean {
    const user = this.user();
    return !!user && this.data().rolePermissions[user.role].includes(permission);
  }

  readonly canSetRate = computed(
    () => this.can('RATE_EDIT') || (!!this.user() && this.settings().cashierCanSetRate),
  );

  price(product: Product, qty: number) {
    const rate = product.karat ? (this.rates()[product.karat]?.rate ?? 0) : 0;
    return priceLine(product, qty, rate);
  }

  balance(customerId: string | null): Cents {
    return customerId ? (this.balances().get(customerId) ?? 0) : 0;
  }

  creditLeft(customerId: string | null): Cents {
    const customer = customerId ? this.customers().get(customerId) : null;
    if (!customer?.creditAllowed) return 0;
    return Math.max(customer.creditLimit - this.balance(customer.id), 0);
  }

  userName(id: string | null): string {
    return (id && this.users().get(id)?.name) || '';
  }

  customerName(id: string | null): string {
    return (id && this.customers().get(id)?.name) || 'Walk-in customer';
  }

  takings(day: string) {
    return takingsOn(this.data(), day);
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
