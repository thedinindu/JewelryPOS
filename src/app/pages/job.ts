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
import { sumBy } from '../core/calc';
import { Cents, PAY_LABEL, Payment } from '../core/models';
import { Approval } from '../core/pos-api';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { KaratMark } from '../shared/icon';
import { GramsPipe, MoneyPipe, NumInput } from '../shared/numbers';
import { PaymentDialog, Totals, TotalsPanel } from '../shared/payment';

interface Entry {
  key: string;
  itemId: string;
  serviceId: string;
  name: string;
  needsCertificate: boolean;
  price: Cents | null;
  certificateNo: string;
  testResult: string;
}

/** One job. While it is open, this is where the paper job order is typed in and paid. */
@Component({
  selector: 'app-job',
  imports: [
    DatePipe,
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
                    <dt>Discount</dt>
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
                </dl>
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
    small {
      display: block;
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
  private discountApproval: Approval | null = null;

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

  protected async pay() {
    const approved = await this.totals.approve();
    if (!approved) return;
    this.discountApproval = approved.approval;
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
          discountApproval: this.discountApproval,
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
