import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fmtMoney } from '../core/calc';
import { CreditEntryType, Customer, PAY_LABEL, PayMethod } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { CustomerForm } from '../shared/customer-picker';
import { Dialog } from '../shared/dialog';
import { MoneyPipe, NumInput } from '../shared/numbers';

const ENTRY: Record<CreditEntryType, string> = {
  OPENING: 'Opening balance',
  BILL: 'Bill',
  JOB: 'Job',
  PAYMENT: 'Payment received',
  REVERSAL: 'Return, void or refund',
};

@Component({
  selector: 'app-customers',
  imports: [CustomerForm, DatePipe, Dialog, FormsModule, MoneyPipe, NumInput],
  template: `
    <div class="page">
      <div class="page-head">
        <h1>Customers</h1>
        <button type="button" class="btn primary" (click)="form.set({ customer: null })">
          New customer
        </button>
      </div>
      <div class="layout">
        <section class="panel people">
          <div class="body">
            <input
              class="input"
              type="search"
              placeholder="Name, business or phone"
              aria-label="Find customers"
              [(ngModel)]="query"
            />
            <label class="check">
              <input type="checkbox" [(ngModel)]="owing" />
              <span>Only customers who owe money</span>
            </label>
          </div>
          <div class="list">
            @for (c of customers(); track c.id) {
              <button
                type="button"
                [attr.aria-pressed]="c.id === selected()?.id"
                (click)="selectedId.set(c.id)"
              >
                <span>
                  <strong>{{ c.name }}</strong>
                  <small>{{ c.business || c.phone }}</small>
                </span>
                @if (store.balance(c.id); as owed) {
                  <span class="num">Rs. {{ owed | money }}</span>
                }
              </button>
            } @empty {
              <p class="empty">No customer matches.</p>
            }
          </div>
        </section>

        @if (selected(); as c) {
          <section class="panel">
            <header>
              <div>
                <h2>{{ c.name }}</h2>
                <span class="muted">
                  {{ c.business ? c.business + ', ' : '' }}{{ c.phone
                  }}{{ c.address ? ', ' + c.address : '' }}
                </span>
              </div>
              <div class="actions">
                <button type="button" class="btn small" (click)="form.set({ customer: c })">
                  Edit
                </button>
                @if (store.balance(c.id) > 0) {
                  <button type="button" class="btn small primary" (click)="startPayment(c)">
                    Receive payment
                  </button>
                }
              </div>
            </header>
            <div class="facts">
              @if (c.creditAllowed) {
                <div>
                  <span>Owes</span><strong>Rs. {{ store.balance(c.id) | money }}</strong>
                </div>
                <div>
                  <span>Credit left</span><strong>Rs. {{ store.creditLeft(c.id) | money }}</strong>
                </div>
                <div>
                  <span>Credit limit</span><strong>Rs. {{ c.creditLimit | money }}</strong>
                </div>
              } @else {
                <p class="muted">Not approved for credit. This customer pays in full each time.</p>
              }
            </div>
            @if (statement().length) {
              <header class="sub-head"><h3>Credit statement</h3></header>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Details</th>
                      <th class="num">Added</th>
                      <th class="num">Paid</th>
                      <th class="num">Owes</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of statement(); track e.id) {
                      <tr>
                        <td class="nowrap">{{ e.at | date: 'd MMM y' }}</td>
                        <td>
                          {{ entry[e.type] }} {{ e.type === 'OPENING' ? '' : e.ref }}
                          @if (e.method) {
                            <span class="sub">
                              {{ payLabel[e.method] }}{{ e.reference ? ', ' + e.reference : '' }}
                            </span>
                          }
                        </td>
                        <td class="num">{{ e.amount > 0 ? (e.amount | money) : '' }}</td>
                        <td class="num">{{ e.amount < 0 ? (-e.amount | money) : '' }}</td>
                        <td class="num">{{ e.balance | money }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <header class="sub-head"><h3>Recent bills and jobs</h3></header>
            <div class="table-wrap">
              <table class="table">
                <tbody>
                  @for (h of history(); track h.no) {
                    <tr>
                      <td class="nowrap">{{ h.at | date: 'd MMM y' }}</td>
                      <td class="nowrap">{{ h.no }}</td>
                      <td>{{ h.text }}</td>
                      <td class="num">{{ h.total === null ? 'Open' : (h.total | money) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td class="empty">Nothing yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        } @else {
          <section class="panel">
            <p class="empty">Choose a customer to see their details and what they owe.</p>
          </section>
        }
      </div>
    </div>

    @if (form(); as f) {
      <app-customer-form
        [customer]="f.customer"
        (saved)="saved($event)"
        (closed)="form.set(null)"
      />
    }
    @if (paying(); as c) {
      <app-dialog title="Receive payment" width="460px" (closed)="paying.set(null)">
        <form id="receive" class="stack" (ngSubmit)="receive(c)">
          <p>
            {{ c.name }} owes <strong>Rs. {{ store.balance(c.id) | money }}</strong
            >.
          </p>
          <label class="field">
            <span>Amount received (Rs.)</span>
            <input class="input num" name="amount" appNum="money" [(ngModel)]="amount" />
          </label>
          <label class="field">
            <span>Paid by</span>
            <select class="input" name="method" [(ngModel)]="method">
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="BANK">Bank transfer</option>
            </select>
          </label>
          @if (method() !== 'CASH') {
            <label class="field">
              <span>Reference (optional)</span>
              <input class="input" name="reference" maxlength="40" [(ngModel)]="reference" />
            </label>
          }
          @if (amount() && amount()! <= store.balance(c.id)) {
            <p class="muted">
              Still owes Rs. {{ store.balance(c.id) - amount()! | money }} after this.
            </p>
          }
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="paying.set(null)">Cancel</button>
          <button type="submit" form="receive" class="btn primary">Save payment</button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: 330px minmax(0, 1fr);
      align-items: start;
      gap: 18px;
    }
    .people .body {
      display: grid;
      gap: 12px;
    }
    .list {
      border-top: 1px solid var(--line-soft);
    }
    .list button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      padding: 9px 16px;
      border: 0;
      border-bottom: 1px solid var(--line-soft);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .list button:last-child {
      border-bottom: 0;
    }
    .list button:hover {
      background: #f1f7f8;
    }
    .list button:focus-visible {
      outline-offset: -3px;
    }
    .list button[aria-pressed='true'] {
      background: var(--brand-soft);
    }
    small {
      display: block;
      color: var(--muted);
    }
    .num {
      white-space: nowrap;
    }
    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: 14px 40px;
      padding: 16px;
    }
    .facts span {
      display: block;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .facts strong {
      font-size: 1.25rem;
    }
    .sub-head {
      border-top: 1px solid var(--line-soft);
    }
    .stack {
      display: grid;
      gap: 16px;
    }
    @media (max-width: 960px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
      .list {
        max-height: 300px;
        overflow-y: auto;
      }
    }
  `,
})
export class CustomersPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  protected readonly entry = ENTRY;
  protected readonly payLabel = PAY_LABEL;
  protected readonly query = signal('');
  protected readonly owing = signal(false);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly form = signal<{ customer: Customer | null } | null>(null);
  protected readonly paying = signal<Customer | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly method = signal<PayMethod>('CASH');
  protected readonly reference = signal('');
  protected readonly error = signal('');

  protected readonly customers = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store
      .data()
      .customers.filter(
        (c) =>
          `${c.name} ${c.business} ${c.phone}`.toLowerCase().includes(q) &&
          (!this.owing() || this.store.balance(c.id) > 0),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id ? this.store.customers().get(id) : undefined;
  });
  protected readonly statement = computed(() => {
    let balance = 0;
    return this.store
      .data()
      .credit.filter((e) => e.customerId === this.selectedId())
      .map((e) => ({ ...e, balance: (balance += e.amount) }))
      .reverse();
  });
  protected readonly history = computed(() => {
    const id = this.selectedId();
    const { sales, jobs } = this.store.data();
    return [
      ...sales
        .filter((s) => s.customerId === id && s.status !== 'VOID')
        .map((s) => ({
          at: s.at,
          no: s.no,
          text: s.lines.map((l) => l.name).join(', '),
          total: s.total as number | null,
        })),
      ...jobs
        .filter((j) => j.customerId === id && j.status !== 'CANCELLED')
        .map((j) => ({
          at: j.at,
          no: j.no,
          text: j.items.map((i) => i.description).join(', '),
          total: j.completed ? j.total : null,
        })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 10);
  });

  protected saved(customer: Customer) {
    this.form.set(null);
    this.selectedId.set(customer.id);
    this.ui.notify(`${customer.name} saved.`);
  }

  protected startPayment(customer: Customer) {
    this.amount.set(null);
    this.method.set('CASH');
    this.reference.set('');
    this.error.set('');
    this.paying.set(customer);
  }

  protected async receive(customer: Customer) {
    const amount = this.amount() ?? 0;
    try {
      await this.store.run((api) =>
        api.receiveCredit(customer.id, amount, this.method(), this.reference()),
      );
      this.paying.set(null);
      this.ui.notify(`Rs. ${fmtMoney(amount)} received from ${customer.name}.`);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
