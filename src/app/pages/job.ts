import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { fmtMoney, refundText, refunded, sumBy } from '../core/calc';
import { Cents, PAY_LABEL, Payment } from '../core/models';
import { Approval } from '../core/pos-api';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { Dialog } from '../shared/dialog';
import { KaratMark } from '../shared/icon';
import { GramsPipe, MoneyPipe, NumInput } from '../shared/numbers';
import { PaymentDialog, Totals, TotalsPanel } from '../shared/payment';

interface Entry {
  key: string;
  itemId: string;
  serviceId: string;
  name: string;
  needsCertificate: boolean;
  fixedPrice: Cents | null;
  price: Cents | null;
  certificateNo: string;
  testResult: string;
}

/** One job. While it is open, this is where the paper job order is typed in and paid. */
@Component({
  selector: 'app-job',
  imports: [
    DatePipe,
    Dialog,
    FormsModule,
    GramsPipe,
    KaratMark,
    MoneyPipe,
    NumInput,
    PaymentDialog,
    RouterLink,
    TotalsPanel,
  ],
  template: `
    @if (job(); as j) {
      <div class="page">
        <div class="page-head">
          <div>
            <h1>
              {{ j.no }}
              <span
                class="tag"
                [class.warn]="j.status === 'OPEN'"
                [class.ok]="j.status === 'COMPLETED'"
                [class.bad]="j.status === 'CANCELLED'"
              >
                {{ { OPEN: 'Open', COMPLETED: 'Completed', CANCELLED: 'Cancelled' }[j.status] }}
              </span>
              @if (j.refunds.length) {
                <span class="tag warn">{{ refundable() ? 'Part refunded' : 'Refunded' }}</span>
              }
            </h1>
            <p>
              {{ store.customerName(j.customerId) }},
              {{ store.customers().get(j.customerId)?.phone }}. Received
              {{ j.at | date: 'd MMM y, h:mm a' }} by {{ store.userName(j.by) }}.
            </p>
          </div>
          <div class="actions">
            @if (j.status === 'OPEN') {
              <button type="button" class="btn danger" (click)="cancel()">Cancel job</button>
            }
            @if (refundable()) {
              <button type="button" class="btn danger" (click)="startRefund()">Refund</button>
            }
            <button type="button" class="btn" (click)="reprint()">
              Reprint {{ j.status === 'COMPLETED' ? 'invoice' : 'job order' }}
            </button>
          </div>
        </div>

        @if (j.cancelled; as c) {
          <p class="notice">
            Cancelled {{ c.at | date: 'd MMM y, h:mm a' }}, approved by
            {{ store.userName(c.approvedBy) }}. Reason: {{ c.reason }}
          </p>
        }

        <div class="layout">
          <section class="panel">
            <header>
              <h2>
                {{ j.status === 'OPEN' ? 'Copy the prices from the job order' : 'Work done' }}
              </h2>
            </header>
            @for (item of j.items; track item.id; let i = $index) {
              <div class="item">
                <div class="head">
                  <strong>{{ i + 1 }}. {{ item.description }}</strong>
                  @if (item.karat) {
                    <app-karat [karat]="item.karat" />
                  }
                  <span class="muted">{{ item.weight | grams }}</span>
                  @if (item.instructions) {
                    <p class="muted">{{ item.instructions }}</p>
                  }
                </div>
                @if (j.status === 'OPEN') {
                  @for (e of entriesOf(item.id); track e.key) {
                    <div class="service">
                      <label [for]="e.key">{{ e.name }}</label>
                      @if (e.needsCertificate) {
                        <input
                          class="input"
                          maxlength="16"
                          placeholder="Certificate no."
                          [attr.aria-label]="'Certificate number for ' + item.description"
                          [ngModel]="e.certificateNo"
                          (ngModelChange)="change(e.key, { certificateNo: $event })"
                        />
                        <input
                          class="input"
                          maxlength="10"
                          placeholder="Result (optional)"
                          [attr.aria-label]="'Test result for ' + item.description"
                          [ngModel]="e.testResult"
                          (ngModelChange)="change(e.key, { testResult: $event })"
                        />
                      }
                      <input
                        class="input num price"
                        appNum="money"
                        placeholder="Price"
                        [id]="e.key"
                        [ngModel]="e.price"
                        (ngModelChange)="change(e.key, { price: $event })"
                      />
                      @if (priceChanged(e)) {
                        <small class="changed">
                          The fixed price is Rs. {{ e.fixedPrice | money }}.
                          {{ store.can('APPROVE') ? '' : 'An admin must approve this change.' }}
                        </small>
                      }
                    </div>
                  }
                } @else {
                  @for (s of item.services; track s.serviceId) {
                    <div class="service">
                      <span>
                        {{ s.name }}
                        @if (s.certificateNo) {
                          <small class="muted">
                            Certificate {{ s.certificateNo
                            }}{{ s.testResult ? ', ' + s.testResult : '' }}
                          </small>
                        }
                        @if (s.fixedPrice !== null && s.price !== s.fixedPrice) {
                          <small class="muted">Fixed price {{ s.fixedPrice | money }}</small>
                        }
                      </span>
                      <span class="price">{{ s.price | money }}</span>
                    </div>
                  }
                }
              </div>
            }
            <div class="item">
              @if (j.status === 'OPEN') {
                <label class="field">
                  <span>Notes written on the job order (optional)</span>
                  <textarea
                    class="input"
                    rows="3"
                    maxlength="220"
                    [ngModel]="notes()"
                    (ngModelChange)="notes.set($event)"
                  ></textarea>
                </label>
              } @else {
                <h3>Notes</h3>
                <p>{{ j.notes || 'None' }}</p>
              }
            </div>
          </section>

          @if (j.status === 'OPEN') {
            <aside class="panel">
              <header><h2>Payment</h2></header>
              <div class="body">
                <app-totals [totals]="totals" />
                @if (missing()) {
                  <p class="muted">
                    {{ missing() }} {{ missing() === 1 ? 'price is' : 'prices are' }} still missing.
                  </p>
                }
                <button
                  type="button"
                  class="btn primary large wide"
                  [disabled]="!!missing() || totals.tooMuch()"
                  (click)="pay()"
                >
                  Take payment
                </button>
              </div>
            </aside>
          } @else if (j.completed) {
            <aside class="panel">
              <header><h2>Payment</h2></header>
              <div class="body">
                <dl class="sums">
                  <dt>Subtotal</dt>
                  <dd>{{ j.subtotal | money }}</dd>
                  @if (j.discount) {
                    <dt>
                      Discount
                      @if (j.discountApprovedBy) {
                        <small>
                          Approved by {{ store.userName(j.discountApprovedBy)
                          }}{{ j.discountReason ? ': ' + j.discountReason : '' }}
                        </small>
                      }
                    </dt>
                    <dd>-{{ j.discount | money }}</dd>
                  }
                  @if (j.rounding) {
                    <dt>Rounding</dt>
                    <dd>{{ j.rounding | money }}</dd>
                  }
                  <dt class="total">Total</dt>
                  <dd class="total">Rs. {{ j.total | money }}</dd>
                  @for (p of j.payments; track p.method) {
                    <dt>{{ payLabel[p.method] }}</dt>
                    <dd>{{ p.amount | money }}</dd>
                  }
                  @for (r of j.refunds; track r.id) {
                    <dt>
                      Refunded {{ r.at | date: 'd MMM' }}: {{ r.reason }}
                      <small>
                        Approved by {{ store.userName(r.approvedBy) }}
                        @if (r.credit) {
                          ({{ r.credit | money }} taken off credit)
                        }
                      </small>
                    </dt>
                    <dd class="neg">-{{ r.cash + r.credit | money }}</dd>
                  }
                </dl>
                @if (j.priceApprovedBy) {
                  <p class="muted">
                    Price change approved by {{ store.userName(j.priceApprovedBy) }}:
                    {{ j.priceReason }}
                  </p>
                }
                <p class="muted">
                  Completed {{ j.completed.at | date: 'd MMM y, h:mm a' }} by
                  {{ store.userName(j.completed.by) }}.
                </p>
              </div>
            </aside>
          }
        </div>
      </div>

      @if (paying()) {
        <app-payment-dialog
          [total]="totals.total()"
          [customerId]="j.customerId"
          [error]="error()"
          [busy]="busy()"
          confirmLabel="Complete job and print invoice"
          (paid)="complete($event)"
          (closed)="paying.set(false)"
        />
      }
      @if (refunding()) {
        <app-dialog [title]="'Refund job ' + j.no" width="460px" (closed)="refunding.set(false)">
          <form id="refund" class="stack" (ngSubmit)="refund()">
            <p>
              Up to <strong>Rs. {{ refundable() | money }}</strong> can be given back. If the price
              was too high, enter only the difference.
            </p>
            <div class="field">
              <label for="refund-amount">Amount to give back (Rs.)</label>
              <div class="amount">
                <input
                  id="refund-amount"
                  class="input num"
                  name="amount"
                  appNum="money"
                  placeholder="0.00"
                  [(ngModel)]="refundAmount"
                />
                <button type="button" class="btn" (click)="refundAmount.set(refundable())">
                  Full amount
                </button>
              </div>
            </div>
            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            }
          </form>
          <div dialog-actions>
            <button type="button" class="btn" (click)="refunding.set(false)">Go back</button>
            <button type="submit" form="refund" class="btn primary" [disabled]="busy()">
              Refund
            </button>
          </div>
        </app-dialog>
      }
    } @else {
      <div class="page">
        <h1>Job not found</h1>
        <p><a routerLink="/jobs">Go to all jobs</a></p>
      </div>
    }
  `,
  styles: `
    h1 .tag {
      vertical-align: 4px;
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 340px;
      align-items: start;
      gap: 18px;
    }
    .item {
      padding: 15px 16px;
      border-bottom: 1px solid var(--line-soft);
    }
    .item:last-child {
      border-bottom: 0;
    }
    .head {
      margin-bottom: 6px;
    }
    .head > * {
      margin-right: 8px;
    }
    .service {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 5px 0 5px 20px;
    }
    .service > :first-child {
      flex: 1 1 130px;
    }
    .service .input {
      width: 160px;
    }
    .service .input.price {
      width: 140px;
    }
    .service .changed {
      flex: 1 1 100%;
      color: var(--warn);
      text-align: right;
    }
    small {
      display: block;
    }
    .stack {
      display: grid;
      gap: 16px;
    }
    .amount {
      display: flex;
      gap: 8px;
    }
    aside .body {
      display: grid;
      gap: 14px;
    }
    @media (max-width: 1040px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class JobPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  readonly id = input.required<string>();
  protected readonly payLabel = PAY_LABEL;
  protected readonly job = computed(() => this.store.data().jobs.find((j) => j.id === this.id()));

  /** Starts from the job order each time another job is opened, and keeps edits until then. */
  protected readonly entries = linkedSignal<string, Entry[]>({
    source: this.id,
    computation: () =>
      (this.job()?.items ?? []).flatMap((item) =>
        item.services.map((s) => {
          const service = this.store.services().get(s.serviceId);
          return {
            key: `${item.id}-${s.serviceId}`,
            itemId: item.id,
            serviceId: s.serviceId,
            name: s.name,
            needsCertificate: service?.needsCertificate ?? false,
            fixedPrice: service?.defaultPrice ?? null,
            price: service?.defaultPrice ?? null,
            certificateNo: '',
            testResult: '',
          };
        }),
      ),
  });
  protected readonly notes = linkedSignal({ source: this.id, computation: () => '' });
  protected readonly totals = new Totals(
    computed(() => sumBy(this.entries(), (e) => e.price ?? 0)),
  );
  protected readonly missing = computed(
    () => this.entries().filter((e) => e.price === null).length,
  );
  protected readonly paying = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private approval: Approval | null = null;
  protected readonly refunding = signal(false);
  protected readonly refundAmount = signal<Cents | null>(null);
  protected readonly refundable = computed(() => {
    const job = this.job();
    return job?.completed ? job.total - refunded(job.refunds) : 0;
  });

  constructor() {
    // The page is reused when moving from one job straight to another.
    effect(() => {
      this.id();
      untracked(() => this.totals.clear());
    });
  }

  protected entriesOf(itemId: string) {
    return this.entries().filter((e) => e.itemId === itemId);
  }

  protected change(key: string, change: Partial<Entry>) {
    this.entries.update((list) => list.map((e) => (e.key === key ? { ...e, ...change } : e)));
  }

  protected priceChanged(entry: Entry) {
    return entry.fixedPrice !== null && entry.price !== null && entry.price !== entry.fixedPrice;
  }

  protected async pay() {
    const changes = this.store.can('APPROVE')
      ? []
      : this.entries()
          .filter((e) => this.priceChanged(e))
          .map(
            (e) =>
              `${e.name} is Rs. ${fmtMoney(e.price!)} instead of the fixed price of Rs. ${fmtMoney(e.fixedPrice!)}.`,
          );
    const approved = await this.totals.approve(changes);
    if (!approved) return;
    this.approval = approved.approval;
    this.error.set('');
    this.paying.set(true);
  }

  protected async complete(payments: Payment[]) {
    this.busy.set(true);
    this.error.set('');
    try {
      const job = await this.store.run((api) =>
        api.completeJob(this.id(), {
          services: this.entries().map((e) => ({
            itemId: e.itemId,
            serviceId: e.serviceId,
            price: e.price ?? 0,
            certificateNo: e.certificateNo,
            testResult: e.testResult,
          })),
          notes: this.notes(),
          discount: this.totals.discount(),
          discountApproval: this.approval,
          priceApproval: this.approval,
          payments,
        }),
      );
      this.paying.set(false);
      this.ui.print({ kind: 'JOB', job, reprint: false });
      this.ui.notify(`Job ${job.no} completed.`);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected reprint() {
    this.ui.print({ kind: 'JOB', job: this.job()!, reprint: true });
  }

  protected startRefund() {
    this.refundAmount.set(null);
    this.error.set('');
    this.refunding.set(true);
  }

  protected async refund() {
    const job = this.job()!;
    const amount = this.refundAmount() ?? 0;
    this.error.set('');
    if (!amount || amount > this.refundable()) {
      this.error.set(
        amount
          ? `Only Rs. ${fmtMoney(this.refundable())} can still be given back.`
          : 'Enter the amount to give back.',
      );
      return;
    }
    const approval = await this.ui.requestApproval({
      title: `Refund job ${job.no}`,
      message: `Rs. ${fmtMoney(amount)} goes back to the customer. The job stays in the records as completed.`,
      confirmLabel: 'Approve refund',
      danger: true,
    });
    if (!approval) return;
    this.busy.set(true);
    try {
      const saved = await this.store.run((api) => api.refundJob(job.id, amount, approval));
      this.refunding.set(false);
      this.ui.notify(`Refund saved. ${refundText(saved.refunds.at(-1)!)}`);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async cancel() {
    const job = this.job()!;
    const approval = await this.ui.requestApproval({
      title: `Cancel job ${job.no}`,
      message: 'The job stays in the records as cancelled. This cannot be undone.',
      confirmLabel: 'Cancel this job',
      danger: true,
    });
    if (!approval) return;
    try {
      await this.store.run((api) => api.cancelJob(job.id, approval));
      this.ui.notify(`Job ${job.no} cancelled.`);
    } catch (e) {
      this.ui.notify(errorText(e), true);
    }
  }
}
