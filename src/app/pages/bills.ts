import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { daysBetween, fmtMoney, refundFor } from '../core/calc';
import { PAY_LABEL, Sale, SaleStatus } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { Dialog } from '../shared/dialog';
import { KaratMark } from '../shared/icon';
import { MoneyPipe, QtyPipe } from '../shared/numbers';

export const SALE_STATUS: Record<SaleStatus, string> = {
  COMPLETED: 'Paid',
  PART_RETURNED: 'Part returned',
  RETURNED: 'Returned',
  VOID: 'Void',
};

@Component({
  selector: 'app-bills',
  imports: [DatePipe, Dialog, FormsModule, KaratMark, MoneyPipe, QtyPipe, RouterLink],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Bills</h1>
          <p>Reprint a bill, take back items or void a mistake.</p>
        </div>
        <a class="btn primary" routerLink="/sale">New sale</a>
      </div>
      <section class="panel">
        <div class="toolbar body">
          <div class="pills" role="group" aria-label="Period">
            @for (p of periods; track p.days) {
              <button
                type="button"
                [attr.aria-pressed]="days() === p.days"
                (click)="days.set(p.days)"
              >
                {{ p.label }}
              </button>
            }
          </div>
          <input
            class="input grow"
            type="search"
            placeholder="Bill no., customer or product"
            aria-label="Find bills"
            [(ngModel)]="query"
          />
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Bill no.</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Items</th>
                <th>Paid by</th>
                <th class="num">Total (Rs.)</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (s of bills(); track s.id) {
                <tr class="clickable" (click)="openId.set(s.id)">
                  <td class="nowrap">
                    <button type="button" class="link">{{ s.no }}</button>
                  </td>
                  <td class="nowrap">{{ s.at | date: 'd MMM, h:mm a' }}</td>
                  <td>{{ store.customerName(s.customerId) }}</td>
                  <td>{{ itemsOf(s) }}</td>
                  <td>{{ methodsOf(s) }}</td>
                  <td class="num">{{ s.total | money }}</td>
                  <td>
                    <span
                      class="tag"
                      [class.bad]="s.status === 'VOID'"
                      [class.warn]="s.status === 'RETURNED' || s.status === 'PART_RETURNED'"
                      [class.ok]="s.status === 'COMPLETED' && !onCredit(s)"
                    >
                      {{ s.status === 'COMPLETED' && onCredit(s) ? 'On credit' : labels[s.status] }}
                    </span>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty">No bills found. Try a longer period.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>

    @if (bill(); as s) {
      <app-dialog [title]="'Bill ' + s.no" width="700px" (closed)="close()">
        <p class="muted">
          {{ s.at | date: 'd MMM y, h:mm a' }}, {{ store.customerName(s.customerId) }}. Billed by
          {{ store.userName(s.by) }}.
        </p>
        @if (s.voided; as v) {
          <p class="notice">
            Voided {{ v.at | date: 'd MMM, h:mm a' }}, approved by
            {{ store.userName(v.approvedBy) }}. Reason: {{ v.reason }}
          </p>
        }
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                @if (returning()) {
                  <th><span class="sr-only">Return</span></th>
                }
                <th>Item</th>
                <th class="num">Weight / qty</th>
                <th class="num">Rate</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              @for (l of s.lines; track l.id) {
                <tr [class.off]="l.returned">
                  @if (returning()) {
                    <td>
                      <input
                        type="checkbox"
                        [attr.aria-label]="'Return ' + l.name"
                        [disabled]="l.returned"
                        [checked]="chosen().includes(l.id)"
                        (change)="toggle(l.id)"
                      />
                    </td>
                  }
                  <td>
                    {{ l.name }}
                    @if (l.karat) {
                      <app-karat [karat]="l.karat" />
                    }
                    @if (l.returned) {
                      <span class="tag warn">Returned</span>
                    }
                  </td>
                  <td class="num">{{ l.qty | qty: l.unit }}</td>
                  <td class="num">
                    {{ l.rate | money }}
                    @if (l.making) {
                      <span class="sub">+ {{ l.making | money }} making</span>
                    }
                  </td>
                  <td class="num">{{ l.amount | money }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <dl class="sums">
          @if (s.discount) {
            <dt>
              Discount
              @if (s.discountApprovedBy) {
                (approved by {{ store.userName(s.discountApprovedBy) }})
              }
            </dt>
            <dd>-{{ s.discount | money }}</dd>
          }
          @if (s.rounding) {
            <dt>Rounding</dt>
            <dd>{{ s.rounding | money }}</dd>
          }
          <dt class="total">Total</dt>
          <dd class="total">Rs. {{ s.total | money }}</dd>
          @for (p of s.payments; track p.method) {
            <dt>{{ payLabel[p.method] }}{{ p.reference ? ', ' + p.reference : '' }}</dt>
            <dd>{{ p.amount | money }}</dd>
          }
          @for (r of s.refunds; track r.id) {
            <dt>
              Returned {{ r.at | date: 'd MMM' }}: {{ r.reason }}
              @if (r.credit) {
                ({{ r.credit | money }} taken off credit)
              }
            </dt>
            <dd class="neg">-{{ r.cash + r.credit | money }}</dd>
          }
        </dl>
        <div dialog-actions>
          @if (returning()) {
            <span class="refund">
              {{
                chosen().length ? 'Give back Rs. ' + money(refund()) : 'Tick the items coming back'
              }}
            </span>
            <button type="button" class="btn" (click)="returning.set(false)">Go back</button>
            <button
              type="button"
              class="btn primary"
              [disabled]="!chosen().length"
              (click)="giveBack(s)"
            >
              Return items
            </button>
          } @else {
            @if (s.status === 'COMPLETED') {
              <button type="button" class="btn danger" (click)="voidBill(s)">Void bill</button>
            }
            @if (s.status === 'COMPLETED' || s.status === 'PART_RETURNED') {
              <button type="button" class="btn" (click)="startReturn(s)">Return items</button>
            }
            <button type="button" class="btn primary" (click)="reprint(s)">Reprint</button>
          }
        </div>
      </app-dialog>
    }
  `,
  styles: `
    app-dialog .table-wrap {
      margin: 12px 0;
    }
    .notice {
      margin-top: 10px;
    }
    .refund {
      margin-right: auto;
      align-self: center;
      font-weight: 650;
    }
    input[type='checkbox'] {
      width: 19px;
      height: 19px;
      accent-color: var(--brand);
    }
  `,
})
export class BillsPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  /** Bill to show straight away, set by the number search at the top of the screen. */
  readonly open = input<string>();
  protected readonly openId = linkedSignal<string | null>(() => this.open() ?? null);

  protected readonly labels = SALE_STATUS;
  protected readonly payLabel = PAY_LABEL;
  protected readonly money = fmtMoney;
  protected readonly periods = [
    { days: 1, label: 'Today' },
    { days: 7, label: 'Last 7 days' },
    { days: 30, label: 'Last 30 days' },
    { days: Infinity, label: 'All' },
  ];
  protected readonly days = signal(7);
  protected readonly query = signal('');
  protected readonly returning = signal(false);
  protected readonly chosen = signal<string[]>([]);

  protected readonly bills = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store
      .data()
      .sales.filter(
        (s) =>
          daysBetween(s.at, this.store.now()) < this.days() &&
          `${s.no} ${this.store.customerName(s.customerId)} ${this.itemsOf(s)}`
            .toLowerCase()
            .includes(q),
      )
      .reverse();
  });
  protected readonly bill = computed(() =>
    this.store.data().sales.find((s) => s.id === this.openId()),
  );
  protected readonly refund = computed(() => {
    const bill = this.bill();
    return bill ? refundFor(bill, this.chosen()) : 0;
  });

  protected itemsOf = (s: Sale) => s.lines.map((l) => l.name).join(', ');
  protected methodsOf = (s: Sale) =>
    s.payments.map((p) => (p.method === 'CREDIT' ? 'Credit' : PAY_LABEL[p.method])).join(' + ');
  protected onCredit = (s: Sale) => s.payments.some((p) => p.method === 'CREDIT');

  protected close() {
    this.openId.set(null);
    this.returning.set(false);
    if (this.open()) this.router.navigate(['/bills']);
  }

  protected startReturn(sale: Sale) {
    const left = sale.lines.filter((l) => !l.returned);
    this.chosen.set(left.length === 1 ? [left[0].id] : []);
    this.returning.set(true);
  }

  protected toggle(id: string) {
    this.chosen.update((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  protected reprint(sale: Sale) {
    this.close();
    this.ui.print({ kind: 'SALE', sale, reprint: true });
  }

  protected async giveBack(sale: Sale) {
    const approval = await this.ui.requestApproval({
      title: `Return items on ${sale.no}`,
      message: `Rs. ${fmtMoney(this.refund())} goes back to the customer and the items go back into stock.`,
      confirmLabel: 'Approve return',
      danger: false,
    });
    if (!approval) return;
    try {
      const saved = await this.store.run((api) => api.returnSale(sale.id, this.chosen(), approval));
      const { cash, credit } = saved.refunds.at(-1)!;
      const parts = [
        cash && `Give Rs. ${fmtMoney(cash)} back.`,
        credit && `Rs. ${fmtMoney(credit)} taken off the customer’s credit.`,
      ];
      this.ui.notify(`Items returned. ${parts.filter(Boolean).join(' ')}`);
      this.returning.set(false);
    } catch (e) {
      this.ui.notify(errorText(e), true);
    }
  }

  protected async voidBill(sale: Sale) {
    const approval = await this.ui.requestApproval({
      title: `Void bill ${sale.no}`,
      message:
        'Give the customer back what they paid. The items go back into stock and the bill stays in the records as void.',
      confirmLabel: 'Void this bill',
      danger: true,
    });
    if (!approval) return;
    try {
      await this.store.run((api) => api.voidSale(sale.id, approval));
      this.ui.notify(`Bill ${sale.no} voided.`);
    } catch (e) {
      this.ui.notify(errorText(e), true);
    }
  }
}
