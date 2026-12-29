import { Component, Signal, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fmtMoney, fmtPercent, percentOf, roundTotal, sumBy } from '../core/calc';
import { Cents, PAY_METHODS, PayMethod, Payment } from '../core/models';
import { Approval } from '../core/pos-api';
import { PosStore } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { Dialog } from './dialog';
import { MoneyPipe, NumInput } from './numbers';

/** The discount and final total for one bill or job. Create it in a field initialiser. */
export class Totals {
  private readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  readonly value = signal<number | null>(null);
  readonly percent = signal(false);

  constructor(readonly subtotal: Signal<Cents>) {}

  readonly discount = computed(() => {
    const value = this.value() ?? 0;
    return this.percent() ? percentOf(this.subtotal(), value) : value;
  });
  readonly tooMuch = computed(() => this.discount() > this.subtotal());
  readonly limitText = computed(() => fmtPercent(this.store.settings().cashierDiscountLimit));
  readonly overLimit = computed(
    () =>
      !this.store.can('APPROVE') &&
      this.discount() > percentOf(this.subtotal(), this.store.settings().cashierDiscountLimit),
  );
  readonly rounding = computed(() => {
    const net = this.subtotal() - this.discount();
    return roundTotal(net, this.store.settings().roundTo) - net;
  });
  readonly total = computed(() => this.subtotal() - this.discount() + this.rounding());

  clear() {
    this.value.set(null);
    this.percent.set(false);
  }

  /**
   * Gets one admin approval for everything that needs it: the discount, and any `priceChanges`
   * described by the caller. Resolves to false when it is refused.
   */
  async approve(priceChanges: string[] = []): Promise<{ approval: Approval | null } | false> {
    const messages = [...priceChanges];
    if (this.overLimit()) {
      messages.push(
        `A discount of Rs. ${fmtMoney(this.discount())} is over the cashier limit of ${this.limitText()}.`,
      );
    }
    if (!messages.length) return { approval: null };
    const what = !priceChanges.length
      ? 'discount'
      : this.overLimit()
        ? 'price and discount'
        : 'price change';
    const approval = await this.ui.requestApproval({
      title: `Approve ${what}`,
      message: messages.join(' '),
      confirmLabel: `Approve ${what}`,
      danger: false,
    });
    return approval ? { approval } : false;
  }
}

/** Subtotal, discount in rupees or percent, rounding and total. */
@Component({
  selector: 'app-totals',
  imports: [FormsModule, MoneyPipe, NumInput],
  template: `
    @let t = totals();
    <dl class="sums">
      <dt>Subtotal</dt>
      <dd>{{ t.subtotal() | money }}</dd>
      <dt><label for="discount">Discount</label></dt>
      <dd class="entry">
        <div class="switch" role="group" aria-label="Discount type">
          <button type="button" [attr.aria-pressed]="!t.percent()" (click)="t.percent.set(false)">
            Rs.
          </button>
          <button type="button" [attr.aria-pressed]="t.percent()" (click)="t.percent.set(true)">
            %
          </button>
        </div>
        @if (t.percent()) {
          <input
            id="discount"
            class="input num"
            appNum="percent"
            placeholder="0"
            [(ngModel)]="t.value"
          />
        } @else {
          <input
            id="discount"
            class="input num"
            appNum="money"
            placeholder="0.00"
            [(ngModel)]="t.value"
          />
        }
      </dd>
      @if (t.percent() && t.discount()) {
        <dt></dt>
        <dd>-{{ t.discount() | money }}</dd>
      }
      @if (t.rounding() && !t.tooMuch()) {
        <dt>Rounding</dt>
        <dd>{{ t.rounding() | money }}</dd>
      }
      <dt class="total">Total</dt>
      <dd class="total">
        @if (!t.tooMuch()) {
          Rs. {{ t.total() | money }}
        }
      </dd>
    </dl>
    @if (t.tooMuch()) {
      <p class="neg">The discount is more than the subtotal.</p>
    } @else if (t.overLimit()) {
      <p class="over">Over the cashier limit of {{ t.limitText() }}. An admin must approve it.</p>
    }
  `,
  styles: `
    dt {
      align-self: center;
    }
    .entry,
    .switch {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .input {
      width: 118px;
      min-height: 36px;
      padding: 5px 10px;
    }
    .switch {
      gap: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      overflow: hidden;
    }
    .switch button {
      min-width: 36px;
      height: 34px;
      border: 0;
      background: var(--surface);
      font-weight: 600;
      cursor: pointer;
    }
    .switch button[aria-pressed='true'] {
      background: var(--brand-soft);
      color: var(--brand-dark);
    }
    p {
      margin-top: 6px;
      font-size: 0.88rem;
    }
    .over {
      color: var(--warn);
    }
  `,
})
export class TotalsPanel {
  readonly totals = input.required<Totals>();
}

const NAMES: Record<PayMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  BANK: 'Bank transfer',
  CREDIT: 'Credit',
};

/** Takes payment by any mix of methods and works out the change. */
@Component({
  selector: 'app-payment-dialog',
  imports: [Dialog, FormsModule, MoneyPipe, NumInput],
  template: `
    <app-dialog title="Take payment" width="580px" (closed)="closed.emit()">
      <div class="due">
        <span>To pay</span>
        <strong>Rs. {{ total() | money }}</strong>
      </div>
      <form id="payment" (ngSubmit)="confirm()">
        @for (m of methods; track m) {
          <div class="method" [class.off]="m === 'CREDIT' && !!creditProblem()">
            <label [for]="'pay-' + m">{{ names[m] }}</label>
            <input
              class="input num"
              appNum="money"
              placeholder="0.00"
              [id]="'pay-' + m"
              [name]="m"
              [attr.data-focus]="m === 'CASH' ? '' : null"
              [disabled]="m === 'CREDIT' && !!creditProblem()"
              [ngModel]="amounts()[m]"
              (ngModelChange)="set(m, $event)"
            />
            <button
              type="button"
              class="btn small"
              [disabled]="restFor(m) <= 0 || (m === 'CREDIT' && !!creditProblem())"
              (click)="fill(m)"
              [attr.aria-label]="'Pay the rest by ' + names[m]"
            >
              {{ entered() ? 'Rest' : 'Full amount' }}
            </button>
            @if ((m === 'CARD' || m === 'BANK') && amounts()[m]) {
              <input
                class="input ref"
                maxlength="40"
                [name]="'ref-' + m"
                [placeholder]="
                  m === 'CARD' ? 'Card slip no. (optional)' : 'Transfer reference (optional)'
                "
                [attr.aria-label]="names[m] + ' reference'"
                [ngModel]="references()[m]"
                (ngModelChange)="setReference(m, $event)"
              />
            }
            @if (m === 'CREDIT') {
              <small class="muted">
                @if (creditProblem()) {
                  {{ creditProblem() }}
                } @else {
                  {{ store.customerName(customerId()) }} has Rs. {{ creditLeft() | money }} of
                  credit left.
                }
              </small>
            }
          </div>
        }
      </form>
      <div class="result" [class.done]="!problem()" aria-live="polite">
        @if (left() > 0) {
          <span>Still to pay</span>
          <strong>Rs. {{ left() | money }}</strong>
        } @else {
          <span>Change to give</span>
          <strong>Rs. {{ -left() | money }}</strong>
        }
      </div>
      @if (left() <= 0 && problem()) {
        <p class="error" role="alert">{{ problem() }}</p>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <div dialog-actions>
        <button type="button" class="btn" (click)="closed.emit()">Go back</button>
        <button type="submit" form="payment" class="btn primary" [disabled]="!!problem() || busy()">
          {{ confirmLabel() }}
        </button>
      </div>
    </app-dialog>
  `,
  styles: `
    .due,
    .result {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    .due {
      margin-bottom: 8px;
    }
    .due strong {
      font-size: 1.9rem;
      letter-spacing: -0.02em;
    }
    .method {
      display: grid;
      grid-template-columns: 128px 1fr 116px;
      align-items: center;
      gap: 6px 10px;
      padding: 10px 0;
      border-top: 1px solid var(--line-soft);
    }
    .method label {
      font-weight: 600;
    }
    .method.off label {
      color: var(--muted);
    }
    .method .input.num {
      font-size: 1.1rem;
    }
    .ref {
      grid-column: 2 / -1;
    }
    small {
      grid-column: 2 / -1;
    }
    .result {
      margin-top: 8px;
      padding: 12px 14px;
      border-radius: var(--radius);
      background: var(--warn-soft);
    }
    .result strong {
      font-size: 1.35rem;
    }
    .result.done {
      background: var(--ok-soft);
    }
    .error {
      margin-top: 12px;
    }
    @media (max-width: 520px) {
      .method {
        grid-template-columns: 1fr 108px;
      }
      .method label,
      .ref,
      small {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class PaymentDialog {
  protected readonly store = inject(PosStore);
  readonly total = input.required<Cents>();
  readonly customerId = input<string | null>(null);
  readonly confirmLabel = input('Save and print');
  readonly error = input('');
  readonly busy = input(false);
  readonly paid = output<Payment[]>();
  readonly closed = output<void>();

  protected readonly methods = PAY_METHODS;
  protected readonly names = NAMES;
  protected readonly amounts = signal<Partial<Record<PayMethod, number | null>>>({});
  protected readonly references = signal<Partial<Record<PayMethod, string>>>({});

  protected readonly creditLeft = computed(() => this.store.creditLeft(this.customerId()));
  protected readonly creditProblem = computed(() => {
    const id = this.customerId();
    if (!id) return 'Choose a customer first to sell on credit.';
    const customer = this.store.customers().get(id);
    if (!customer?.creditAllowed) return `${customer?.name} is not approved for credit.`;
    return this.creditLeft() > 0 ? '' : `${customer.name} has no credit left.`;
  });
  protected readonly entered = computed(() => sumBy(PAY_METHODS, (m) => this.amounts()[m] ?? 0));
  protected readonly left = computed(() => this.total() - this.entered());
  protected readonly problem = computed(() => {
    const a = this.amounts();
    if (this.left() > 0) return 'More to pay.';
    if ((a.CARD ?? 0) + (a.BANK ?? 0) + (a.CREDIT ?? 0) > this.total()) {
      return 'Card, bank and credit cannot add up to more than the total. Only cash gives change.';
    }
    if ((a.CREDIT ?? 0) > this.creditLeft()) return 'This is more than the credit left.';
    return '';
  });

  protected set(method: PayMethod, amount: number | null) {
    this.amounts.update((a) => ({ ...a, [method]: amount }));
  }
  protected setReference(method: PayMethod, text: string) {
    this.references.update((r) => ({ ...r, [method]: text }));
  }
  protected restFor(method: PayMethod) {
    const rest = this.left() + (this.amounts()[method] ?? 0);
    return method === 'CREDIT' ? Math.min(rest, this.creditLeft()) : rest;
  }
  protected fill(method: PayMethod) {
    this.set(method, this.restFor(method));
  }

  protected confirm() {
    if (this.problem() || this.busy()) return;
    this.paid.emit(
      PAY_METHODS.filter((m) => this.amounts()[m]).map((method) => ({
        method,
        amount: this.amounts()[method]!,
        reference: (this.references()[method] ?? '').trim(),
      })),
    );
  }
}
