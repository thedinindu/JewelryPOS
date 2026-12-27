import { Component, OnInit, computed, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Customer } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { Dialog } from './dialog';
import { Icon } from './icon';
import { MoneyPipe, NumInput } from './numbers';

@Component({
  selector: 'app-customer-form',
  imports: [Dialog, FormsModule, NumInput],
  template: `
    <app-dialog
      [title]="customer() ? 'Edit customer' : 'New customer'"
      width="600px"
      (closed)="closed.emit()"
    >
      <form id="customer" class="form-grid" (ngSubmit)="save()">
        <label class="field">
          <span>Name</span>
          <input class="input" name="name" maxlength="60" [(ngModel)]="draft.name" />
        </label>
        <label class="field">
          <span>Phone</span>
          <input class="input" name="phone" type="tel" maxlength="20" [(ngModel)]="draft.phone" />
        </label>
        <label class="field">
          <span>Business name (optional)</span>
          <input class="input" name="business" maxlength="60" [(ngModel)]="draft.business" />
        </label>
        <label class="field">
          <span>Address (optional)</span>
          <input class="input" name="address" maxlength="120" [(ngModel)]="draft.address" />
        </label>
        @if (store.can('CREDIT_APPROVE')) {
          <label class="check full">
            <input type="checkbox" name="credit" [(ngModel)]="draft.creditAllowed" />
            <span>Can buy on credit<small>Pay later, up to the limit you set</small></span>
          </label>
          @if (draft.creditAllowed) {
            <label class="field">
              <span>Credit limit (Rs.)</span>
              <input
                class="input num"
                name="limit"
                appNum="money"
                [(ngModel)]="draft.creditLimit"
              />
            </label>
          }
        } @else {
          <p class="muted full">Only an admin can approve credit for a customer.</p>
        }
        @if (error()) {
          <p class="error full" role="alert">{{ error() }}</p>
        }
      </form>
      <div dialog-actions>
        <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="customer" class="btn primary">Save customer</button>
      </div>
    </app-dialog>
  `,
})
export class CustomerForm implements OnInit {
  protected readonly store = inject(PosStore);
  readonly customer = input<Customer | null>(null);
  readonly startWith = input('');
  readonly saved = output<Customer>();
  readonly closed = output<void>();
  protected readonly error = signal('');
  protected draft: Customer = {
    id: '',
    name: '',
    phone: '',
    business: '',
    address: '',
    creditAllowed: false,
    creditLimit: 0,
  };

  ngOnInit() {
    const existing = this.customer();
    if (existing) this.draft = { ...existing };
    else if (/^[\d\s+-]+$/.test(this.startWith())) this.draft.phone = this.startWith().trim();
    else this.draft.name = this.startWith().trim();
  }

  protected async save() {
    const customer = {
      ...this.draft,
      name: this.draft.name.trim(),
      phone: this.draft.phone.trim(),
      creditLimit: this.draft.creditAllowed ? (this.draft.creditLimit ?? 0) : 0,
    };
    if (customer.creditAllowed && !customer.creditLimit) {
      this.error.set('Enter a credit limit.');
      return;
    }
    try {
      this.saved.emit(await this.store.run((api) => api.saveCustomer(customer)));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

/** Finds a customer by name, business or phone, or adds one on the spot. */
@Component({
  selector: 'app-customer-picker',
  imports: [CustomerForm, FormsModule, Icon, MoneyPipe],
  template: `
    @if (chosen(); as c) {
      <div class="chosen">
        <div>
          <strong>{{ c.name }}</strong>
          <span class="muted">{{ c.business ? c.business + ', ' : '' }}{{ c.phone }}</span>
          @if (c.creditAllowed) {
            <span class="muted">
              Owes Rs. {{ store.balance(c.id) | money }}, credit left Rs.
              {{ store.creditLeft(c.id) | money }}
            </span>
          }
        </div>
        <button
          type="button"
          class="icon-btn"
          aria-label="Remove customer"
          (click)="customerId.set(null)"
        >
          <app-icon name="close" />
        </button>
      </div>
    } @else {
      <div class="search" (focusout)="leave($event)">
        <input
          class="input"
          type="search"
          autocomplete="off"
          [placeholder]="placeholder()"
          aria-label="Find customer"
          [ngModel]="query()"
          (ngModelChange)="query.set($event); open.set(true); active.set(0)"
          (focus)="open.set(true)"
          (keydown)="key($event)"
        />
        @if (open()) {
          <div class="menu">
            @for (c of matches(); track c.id; let i = $index) {
              <button
                type="button"
                tabindex="-1"
                [class.active]="i === active()"
                (click)="choose(c)"
              >
                <strong>{{ c.name }}</strong>
                <span class="muted">{{ c.business ? c.business + ', ' : '' }}{{ c.phone }}</span>
              </button>
            } @empty {
              <p class="muted">No customer matches “{{ query() }}”.</p>
            }
            <button type="button" class="add" (click)="adding.set(true)">
              <app-icon name="plus" /> Add new customer
            </button>
          </div>
        }
      </div>
    }
    @if (adding()) {
      <app-customer-form
        [startWith]="query()"
        (saved)="choose($event)"
        (closed)="adding.set(false)"
      />
    }
  `,
  styles: `
    .search {
      position: relative;
    }
    .menu {
      position: absolute;
      z-index: 20;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      max-height: 330px;
      overflow-y: auto;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--surface);
      box-shadow: var(--shadow);
    }
    .menu button {
      display: flex;
      flex-direction: column;
      width: 100%;
      padding: 9px 12px;
      border: 0;
      border-bottom: 1px solid var(--line-soft);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .menu button:hover,
    .menu button.active {
      background: var(--brand-soft);
    }
    .menu .add {
      flex-direction: row;
      align-items: center;
      gap: 8px;
      border: 0;
      color: var(--brand);
      font-weight: 600;
    }
    .menu p {
      padding: 10px 12px;
    }
    .menu span,
    .chosen span {
      font-size: 0.89rem;
    }
    .chosen {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      padding: 9px 6px 9px 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--sunken);
    }
    .chosen div {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
  `,
})
export class CustomerPicker {
  protected readonly store = inject(PosStore);
  readonly customerId = model<string | null>(null);
  readonly placeholder = input('Name, business or phone');
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly adding = signal(false);
  protected readonly active = signal(0);

  protected readonly chosen = computed(() => {
    const id = this.customerId();
    return id ? this.store.customers().get(id) : undefined;
  });
  protected readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return this.store
      .data()
      .customers.filter(
        (c) =>
          !q ||
          `${c.name} ${c.business}`.toLowerCase().includes(q) ||
          (!!digits && c.phone.replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
  });

  protected choose(customer: Customer) {
    this.customerId.set(customer.id);
    this.query.set('');
    this.open.set(false);
    this.adding.set(false);
  }

  protected leave(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (!(event.currentTarget as HTMLElement).contains(next)) this.open.set(false);
  }

  protected key(event: KeyboardEvent) {
    const count = this.matches().length;
    if (event.key === 'ArrowDown') this.active.update((i) => Math.min(i + 1, count - 1));
    else if (event.key === 'ArrowUp') this.active.update((i) => Math.max(i - 1, 0));
    else if (event.key === 'Escape') this.open.set(false);
    else if (event.key === 'Enter') {
      const match = this.matches()[this.active()];
      if (this.open() && match) this.choose(match);
      else if (this.open()) this.adding.set(true);
    } else return;
    event.preventDefault();
  }
}
