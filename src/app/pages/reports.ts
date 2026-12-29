import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ageCredit, daysBetween, sumBy } from '../core/calc';
import { BACKUP_LABEL, MovementType } from '../core/models';
import { PosStore } from '../core/pos-store';
import { KaratMark } from '../shared/icon';
import { GramsPipe, MoneyPipe, QtyPipe } from '../shared/numbers';

const REPORTS = [
  { id: 'daily', label: 'Daily summary' },
  { id: 'stock', label: 'Stock on hand' },
  { id: 'movement', label: 'Stock movement' },
  { id: 'credit', label: 'Credit owed' },
  { id: 'jobs', label: 'Open jobs' },
  { id: 'prices', label: 'Price and rate changes' },
  { id: 'reversals', label: 'Cancellations, voids and refunds' },
  { id: 'backups', label: 'Backup history' },
] as const;
type ReportId = (typeof REPORTS)[number]['id'];

@Component({
  selector: 'app-reports',
  imports: [DatePipe, FormsModule, GramsPipe, KaratMark, MoneyPipe, QtyPipe],
  template: `
    <div class="page">
      <h1>Reports</h1>
      <div class="layout">
        <nav aria-label="Reports">
          @for (r of reports; track r.id) {
            <button
              type="button"
              [attr.aria-pressed]="report() === r.id"
              (click)="report.set(r.id)"
            >
              {{ r.label }}
            </button>
          }
        </nav>
        <section class="panel">
          @switch (report()) {
            @case ('daily') {
              <header>
                <h2>Daily summary</h2>
                <input
                  class="input date"
                  type="date"
                  aria-label="Day"
                  [max]="store.today()"
                  [(ngModel)]="day"
                />
              </header>
              @let t = takings();
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Received (Rs.)</th>
                      <th class="num">Cash</th>
                      <th class="num">Card</th>
                      <th class="num">Bank</th>
                      <th class="num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of dailyRows(); track r.label) {
                      <tr>
                        <td>
                          {{ r.label }}<span class="sub">{{ r.note }}</span>
                        </td>
                        <td class="num">{{ r.cash | money }}</td>
                        <td class="num">{{ r.card | money }}</td>
                        <td class="num">{{ r.bank | money }}</td>
                        <td class="num">{{ r.cash + r.card + r.bank | money }}</td>
                      </tr>
                    }
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Received</td>
                      <td class="num">{{ dailyTotal('cash') | money }}</td>
                      <td class="num">{{ dailyTotal('card') | money }}</td>
                      <td class="num">{{ dailyTotal('bank') | money }}</td>
                      <td class="num">{{ t.received | money }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div class="body">
                <dl class="sums narrow">
                  <dt>Total of bills</dt>
                  <dd>{{ t.saleTotal | money }}</dd>
                  <dt>Total of completed jobs</dt>
                  <dd>{{ t.jobTotal | money }}</dd>
                  <dt>Of these, sold on credit</dt>
                  <dd>{{ t.sales.CREDIT + t.jobs.CREDIT | money }}</dd>
                  @if (t.reversed) {
                    <dt>Less voids, returns and refunds made this day</dt>
                    <dd class="neg">-{{ t.reversed | money }}</dd>
                  }
                  <dt class="total">Net sales and services</dt>
                  <dd class="total">{{ t.saleTotal + t.jobTotal - t.reversed | money }}</dd>
                </dl>
              </div>
            }

            @case ('stock') {
              <header><h2>Stock on hand</h2></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th class="num">Weight</th>
                      <th class="num">Pieces</th>
                    </tr>
                  </thead>
                  @for (g of stock(); track g.category.id) {
                    <tbody>
                      <tr class="group">
                        <td>{{ g.category.name }}</td>
                        <td class="num">{{ g.grams ? (g.grams | grams) : '' }}</td>
                        <td class="num">{{ g.pieces ? (g.pieces | qty: 'pcs') : '' }}</td>
                      </tr>
                      @for (p of g.products; track p.id) {
                        <tr>
                          <td>
                            {{ p.code }} {{ p.name }}
                            @if (p.karat) {
                              <app-karat [karat]="p.karat" />
                            }
                          </td>
                          <td class="num">{{ p.unit === 'g' ? (p.stock | grams) : '' }}</td>
                          <td class="num">{{ p.unit === 'pcs' ? (p.stock | qty: 'pcs') : '' }}</td>
                        </tr>
                      }
                    </tbody>
                  }
                </table>
              </div>
            }

            @case ('movement') {
              <header>
                <h2>Stock movement</h2>
                <select class="input date" aria-label="Period" [(ngModel)]="period">
                  <option [ngValue]="7">Last 7 days</option>
                  <option [ngValue]="30">Last 30 days</option>
                  <option [ngValue]="365">Last 12 months</option>
                </select>
              </header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th class="num">At start</th>
                      <th class="num">Received</th>
                      <th class="num">Sold</th>
                      <th class="num">Returned</th>
                      <th class="num">Corrected</th>
                      <th class="num">Now</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of movement(); track m.product.id) {
                      <tr>
                        <td>
                          {{ m.product.name }}<span class="sub">{{ m.product.code }}</span>
                        </td>
                        <td class="num">{{ m.start | qty: m.product.unit }}</td>
                        <td class="num">{{ m.IN ? (m.IN | qty: m.product.unit) : '' }}</td>
                        <td class="num">{{ m.SALE ? (-m.SALE | qty: m.product.unit) : '' }}</td>
                        <td class="num">{{ m.RETURN ? (m.RETURN | qty: m.product.unit) : '' }}</td>
                        <td class="num">{{ m.ADJUST ? (m.ADJUST | qty: m.product.unit) : '' }}</td>
                        <td class="num">{{ m.product.stock | qty: m.product.unit }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="7" class="empty">No stock moved in this period.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @case ('credit') {
              <header><h2>Credit owed, by age</h2></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th class="num">Up to 30 days</th>
                      <th class="num">31 to 60</th>
                      <th class="num">61 to 90</th>
                      <th class="num">Over 90</th>
                      <th class="num">Total owed</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of credit(); track c.customer.id) {
                      <tr>
                        <td>
                          {{ c.customer.name }}<span class="sub">{{ c.customer.phone }}</span>
                        </td>
                        <td class="num">{{ c.age.current | money }}</td>
                        <td class="num">{{ c.age.d31 | money }}</td>
                        <td class="num">{{ c.age.d61 | money }}</td>
                        <td class="num" [class.neg]="c.age.d90">{{ c.age.d90 | money }}</td>
                        <td class="num">{{ c.age.total | money }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="6" class="empty">Nobody owes anything.</td>
                      </tr>
                    }
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colspan="5">Total owed to the shop</td>
                      <td class="num">{{ creditTotal() | money }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            }

            @case ('jobs') {
              <header>
                <h2>Open jobs</h2>
                <label class="check">
                  <input type="checkbox" [(ngModel)]="lateOnly" />
                  <span>Only {{ store.settings().openJobWarnDays }} days or more</span>
                </label>
              </header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Job no.</th>
                      <th>Customer</th>
                      <th>Items</th>
                      <th>Received</th>
                      <th class="num">Days open</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (j of openJobs(); track j.job.id) {
                      <tr>
                        <td class="nowrap">{{ j.job.no }}</td>
                        <td>
                          {{ store.customerName(j.job.customerId) }}
                          <span class="sub">
                            {{ store.customers().get(j.job.customerId)?.phone }}
                          </span>
                        </td>
                        <td>{{ j.items }}</td>
                        <td class="nowrap">{{ j.job.at | date: 'd MMM y' }}</td>
                        <td class="num" [class.neg]="j.days >= store.settings().openJobWarnDays">
                          {{ j.days }}
                        </td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="5" class="empty">No jobs to show.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @case ('prices') {
              <header><h2>Price and gold rate changes</h2></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>What changed</th>
                      <th class="num">From</th>
                      <th class="num">To</th>
                      <th>By</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of priceChanges(); track c.id) {
                      <tr>
                        <td class="nowrap">{{ c.at | date: 'd MMM, h:mm a' }}</td>
                        <td>
                          {{ c.what }}<span class="sub">{{ c.field }}</span>
                        </td>
                        <td class="num">{{ c.from }}</td>
                        <td class="num">{{ c.to }}</td>
                        <td>{{ store.userName(c.by) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @case ('reversals') {
              <header><h2>Cancellations, voids and refunds</h2></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Number</th>
                      <th>Reason</th>
                      <th>Approved by</th>
                      <th class="num">Amount (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of reversals(); track $index) {
                      <tr>
                        <td class="nowrap">{{ r.at | date: 'd MMM, h:mm a' }}</td>
                        <td class="nowrap">{{ r.type }}</td>
                        <td class="nowrap">{{ r.no }}</td>
                        <td>{{ r.reason }}</td>
                        <td>{{ store.userName(r.approvedBy) }}</td>
                        <td class="num">{{ r.amount | money }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="6" class="empty">Nothing has been reversed.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @case ('backups') {
              <header><h2>Backup history</h2></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Saved to</th>
                      <th>File</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (b of backups(); track b.id) {
                      <tr>
                        <td class="nowrap">{{ b.at | date: 'd MMM, h:mm a' }}</td>
                        <td>{{ backupLabel[b.target] }}</td>
                        <td class="nowrap">{{ b.ok ? b.file : '' }}</td>
                        <td>
                          <span class="tag" [class.ok]="b.ok" [class.bad]="!b.ok">
                            {{ b.ok ? 'Saved' : 'Not saved' }}
                          </span>
                          {{ b.message }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        </section>
      </div>
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: 218px minmax(0, 1fr);
      align-items: start;
      gap: 20px;
    }
    nav {
      display: grid;
      gap: 2px;
    }
    nav button {
      min-height: 40px;
      padding: 8px 12px;
      border: 0;
      border-radius: var(--radius);
      background: none;
      text-align: left;
      font-weight: 550;
      cursor: pointer;
    }
    nav button:hover {
      background: #dde6e8;
    }
    nav button[aria-pressed='true'] {
      background: var(--brand);
      color: #fff;
    }
    .date {
      width: auto;
      min-height: 36px;
    }
    .narrow {
      max-width: 380px;
    }
    .group td {
      background: var(--sunken);
      border-top: 1px solid var(--line-soft);
      font-weight: 650;
    }
    @media (max-width: 960px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
      nav {
        display: flex;
        overflow-x: auto;
      }
      nav button {
        white-space: nowrap;
      }
    }
  `,
})
export class ReportsPage {
  protected readonly store = inject(PosStore);
  protected readonly reports = REPORTS;
  protected readonly backupLabel = BACKUP_LABEL;
  protected readonly report = signal<ReportId>('daily');
  protected readonly day = signal(this.store.today());
  protected readonly period = signal(30);
  protected readonly lateOnly = signal(false);

  protected readonly takings = computed(() => this.store.takings(this.day()));
  protected readonly dailyRows = computed(() => {
    const t = this.takings();
    const row = (label: string, note: string, v: typeof t.sales, sign = 1) => ({
      label,
      note,
      cash: v.CASH * sign,
      card: v.CARD * sign,
      bank: v.BANK * sign,
    });
    return [
      row('Sales', t.saleCount === 1 ? '1 bill' : `${t.saleCount} bills`, t.sales),
      row(
        'Services',
        t.jobCount === 1 ? '1 job completed' : `${t.jobCount} jobs completed`,
        t.jobs,
      ),
      row('Credit payments', 'Paid by credit customers', t.settlements),
      row('Refunds', 'For returns, voids and jobs', t.refunds, -1),
    ];
  });
  protected dailyTotal(method: 'cash' | 'card' | 'bank') {
    return sumBy(this.dailyRows(), (r) => r[method]);
  }

  protected readonly stock = computed(() =>
    this.store
      .data()
      .categories.map((category) => {
        const products = this.store.data().products.filter((p) => p.categoryId === category.id);
        const total = (unit: string) =>
          sumBy(
            products.filter((p) => p.unit === unit),
            (p) => p.stock,
          );
        return { category, products, grams: total('g'), pieces: total('pcs') };
      })
      .filter((g) => g.products.length),
  );

  protected readonly movement = computed(() => {
    const { products, movements } = this.store.data();
    const recent = movements.filter((m) => daysBetween(m.at, this.store.now()) < this.period());
    return products
      .map((product) => {
        const own = recent.filter((m) => m.productId === product.id);
        const of = (type: MovementType) =>
          sumBy(
            own.filter((m) => m.type === type),
            (m) => m.qty,
          );
        return {
          product,
          count: own.length,
          start: product.stock - sumBy(own, (m) => m.qty),
          IN: of('IN'),
          SALE: of('SALE'),
          RETURN: of('RETURN'),
          ADJUST: of('ADJUST'),
        };
      })
      .filter((m) => m.count);
  });

  protected readonly credit = computed(() => {
    const { customers, credit } = this.store.data();
    return customers
      .map((customer) => ({
        customer,
        age: ageCredit(
          credit.filter((e) => e.customerId === customer.id),
          this.store.now(),
        ),
      }))
      .filter((c) => c.age.total)
      .sort((a, b) => b.age.total - a.age.total);
  });
  protected readonly creditTotal = computed(() => sumBy(this.credit(), (c) => c.age.total));

  protected readonly openJobs = computed(() =>
    this.store
      .openJobs()
      .map((job) => ({
        job,
        days: daysBetween(job.at, this.store.now()),
        items: job.items.map((i) => i.description).join(', '),
      }))
      .filter((j) => !this.lateOnly() || j.days >= this.store.settings().openJobWarnDays),
  );

  protected readonly priceChanges = computed(() => {
    const { priceChanges, goldRates } = this.store.data();
    const money = new MoneyPipe();
    const last = new Map<string, number>();
    const rates = goldRates.map((r) => {
      const from = last.get(r.karat);
      last.set(r.karat, r.rate);
      return {
        id: r.id,
        at: r.at,
        what: `${r.karat} gold rate`,
        field: 'Rs. per gram',
        from: money.transform(from),
        to: money.transform(r.rate),
        by: r.by,
      };
    });
    const prices = priceChanges.map((c) => ({
      id: c.id,
      at: c.at,
      what: this.store.products().get(c.productId)?.name ?? '',
      field: c.field,
      from: c.oldValue,
      to: c.newValue,
      by: c.by,
    }));
    return [...rates, ...prices].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 120);
  });

  protected readonly reversals = computed(() => {
    const { sales, jobs } = this.store.data();
    return [
      ...sales.flatMap((s) => [
        ...(s.voided ? [{ ...s.voided, type: 'Bill voided', no: s.no, amount: s.total }] : []),
        ...s.refunds.map((r) => ({
          ...r,
          type: 'Items returned',
          no: s.no,
          amount: r.cash + r.credit,
        })),
      ]),
      ...jobs.flatMap((j) =>
        j.cancelled
          ? [{ ...j.cancelled, type: 'Job cancelled', no: j.no, amount: null as number | null }]
          : j.refunds.map((r) => ({
              ...r,
              type: 'Job refunded',
              no: j.no,
              amount: r.cash + r.credit,
            })),
      ),
    ].sort((a, b) => b.at.localeCompare(a.at));
  });

  protected readonly backups = computed(() =>
    [...this.store.data().backups].reverse().slice(0, 100),
  );
}
