import { Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { daysBetween, rateFor } from '../core/calc';
import { BACKUP_LABEL, KARATS } from '../core/models';
import { PosStore } from '../core/pos-store';
import { MoneyPipe, QtyPipe } from '../shared/numbers';

@Component({
  selector: 'app-home',
  imports: [DatePipe, MoneyPipe, QtyPipe, RouterLink],
  template: `
    <div class="page">
      <div class="page-head">
        <h1>{{ store.now() | date: 'EEEE, d MMMM' }}</h1>
        <div class="actions">
          <a class="btn" routerLink="/new-job">New job order</a>
          <a class="btn primary" routerLink="/sale">New sale</a>
        </div>
      </div>

      <section class="board" aria-label="Gold rates per gram">
        @for (r of board(); track r.karat) {
          <div>
            <span class="karat">{{ r.karat }}</span>
            <strong>{{ r.rate | money }}</strong>
            <span class="change">
              @if (r.change === null) {
                No earlier rate
              } @else if (r.change === 0) {
                Same as before
              } @else {
                {{ r.change > 0 ? 'Up' : 'Down' }} {{ abs(r.change) | money }}
              }
            </span>
          </div>
        }
        <p>
          Rs. per gram.
          @if (store.ratesAreStale()) {
            <b>Today’s rate is not set. Sales use the last rate.</b>
          } @else {
            Set today at {{ setAt() | date: 'h:mm a' }}.
          }
          @if (store.canSetRate()) {
            <a routerLink="/rates">{{ store.ratesAreStale() ? 'Set today’s rate' : 'Change' }}</a>
          }
        </p>
      </section>

      <div class="grid">
        <div class="column">
          <section class="panel">
            <header>
              <h2>Money received today</h2>
              <strong class="sum">Rs. {{ takings().received | money }}</strong>
            </header>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th></th>
                    <th class="num">Cash</th>
                    <th class="num">Card</th>
                    <th class="num">Bank</th>
                    <th class="num">On credit</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of rows(); track row.label) {
                    <tr>
                      <td>
                        {{ row.label }}<span class="sub">{{ row.note }}</span>
                      </td>
                      <td class="num">{{ row.values.CASH | money }}</td>
                      <td class="num">{{ row.values.CARD | money }}</td>
                      <td class="num">{{ row.values.BANK | money }}</td>
                      <td class="num">{{ row.values.CREDIT | money }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel">
            <header>
              <h2>Low stock</h2>
              @if (store.can('INVENTORY_EDIT')) {
                <a routerLink="/inventory" [queryParams]="{ tab: 'receive' }">Receive stock</a>
              }
            </header>
            @for (p of store.lowStock(); track p.id) {
              <div class="row">
                <span>
                  <strong>{{ p.name }}</strong>
                  <small>Reorder at {{ p.reorderLevel | qty: p.unit }}</small>
                </span>
                <span class="tag" [class.bad]="p.stock === 0" [class.warn]="p.stock > 0">
                  {{ p.stock | qty: p.unit }} left
                </span>
              </div>
            } @empty {
              <p class="empty">Everything is above its reorder level.</p>
            }
          </section>
        </div>
        <div class="column">
          <section class="panel">
            <header>
              <h2>Open jobs</h2>
              <a routerLink="/jobs">See all {{ store.openJobs().length }}</a>
            </header>
            @for (j of jobs(); track j.id) {
              <a class="row" [routerLink]="['/jobs', j.id]">
                <span>
                  <strong>{{ store.customerName(j.customerId) }}</strong>
                  <small>{{ j.no }}</small>
                </span>
                <span class="tag" [class.warn]="j.late">
                  {{ j.days === 0 ? 'Today' : j.days === 1 ? '1 day' : j.days + ' days' }}
                </span>
              </a>
            } @empty {
              <p class="empty">No open jobs. New job orders appear here until they are paid.</p>
            }
          </section>

          <section class="panel">
            <header>
              <h2>Backups</h2>
              @if (store.can('SETTINGS_EDIT')) {
                <a routerLink="/settings" [queryParams]="{ tab: 'backup' }">Back up now</a>
              }
            </header>
            @for (b of store.backupStatus(); track b.target) {
              <div class="row">
                <span>
                  <strong>{{ label[b.target] }}</strong>
                  <small>
                    {{
                      b.last
                        ? 'Last backup ' + (b.last.at | date: 'd MMM, h:mm a')
                        : 'Never backed up'
                    }}
                  </small>
                </span>
                <span class="tag" [class.warn]="b.late" [class.ok]="!b.late">
                  {{ b.late ? 'Late' : 'Up to date' }}
                </span>
              </div>
            }
          </section>
        </div>
      </div>
    </div>
  `,
  styles: `
    .board {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border-radius: 8px;
      background: var(--night);
      color: var(--night-text);
      overflow: hidden;
    }
    .board div {
      display: flex;
      flex-direction: column;
      padding: 18px 22px 14px;
      border-left: 1px solid rgb(255 255 255 / 0.12);
    }
    .board div:first-child {
      border-left: 0;
    }
    .karat {
      color: #fff;
      font-weight: 700;
    }
    .board strong {
      font-variant-numeric: tabular-nums;
      color: var(--glow);
      font-size: clamp(1.4rem, 2.5vw, 2.15rem);
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
    .change {
      font-size: 0.88rem;
    }
    .board p {
      grid-column: 1 / -1;
      padding: 10px 22px;
      border-top: 1px solid rgb(255 255 255 / 0.12);
      font-size: 0.9rem;
    }
    .board a,
    .board b {
      margin-left: 6px;
      color: var(--glow);
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      align-items: start;
      gap: 18px;
    }
    .column {
      display: grid;
      gap: 18px;
      min-width: 0;
    }
    .sum {
      font-size: 1.2rem;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 16px;
      border-bottom: 1px solid var(--line-soft);
      color: inherit;
      text-decoration: none;
    }
    .row:last-child {
      border-bottom: 0;
    }
    a.row:hover {
      background: #f1f7f8;
    }
    small {
      display: block;
      color: var(--muted);
      font-size: 0.88rem;
    }
    @media (max-width: 960px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 640px) {
      .board {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .board div:nth-child(odd) {
        border-left: 0;
      }
      .board div {
        padding: 12px 16px 8px;
      }
    }
  `,
})
export class HomePage {
  protected readonly store = inject(PosStore);
  protected readonly label = BACKUP_LABEL;
  protected readonly abs = Math.abs;

  protected readonly board = computed(() =>
    KARATS.map((karat) => {
      const now = this.store.rates()[karat];
      const before = now
        ? rateFor(
            this.store.data().goldRates.filter((r) => r.date < now.date),
            karat,
            now.date,
          )
        : null;
      return { karat, rate: now?.rate ?? 0, change: now && before ? now.rate - before.rate : null };
    }),
  );
  protected readonly setAt = computed(() => this.store.rates()['24K']?.at);
  protected readonly takings = computed(() => this.store.takings(this.store.today()));
  protected readonly rows = computed(() => {
    const t = this.takings();
    const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
    const rows = [
      { label: 'Sales', note: count(t.saleCount, 'bill'), values: t.sales },
      { label: 'Services', note: count(t.jobCount, 'job') + ' completed', values: t.jobs },
      { label: 'Credit payments', note: 'Paid by credit customers', values: t.settlements },
    ];
    if (t.refunds.CASH || t.refunds.CREDIT) {
      const { CASH, CARD, BANK, CREDIT } = t.refunds;
      const values = { CASH: -CASH, CARD: -CARD, BANK: -BANK, CREDIT: -CREDIT };
      rows.push({ label: 'Refunds', note: 'Given back for returns', values });
    }
    return rows;
  });
  protected readonly jobs = computed(() =>
    this.store
      .openJobs()
      .map((j) => {
        const days = daysBetween(j.at, this.store.now());
        return { ...j, days, late: days >= this.store.settings().openJobWarnDays };
      })
      .sort((a, b) => b.days - a.days)
      .slice(0, 5),
  );
}
