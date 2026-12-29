import {
  Component,
  ElementRef,
  Injectable,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { fmtMoney, fmtPercent, sumBy } from '../core/calc';
import { Cents, Payment, Product } from '../core/models';
import { Approval } from '../core/pos-api';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { CustomerPicker } from '../shared/customer-picker';
import { Icon, KaratMark } from '../shared/icon';
import { MoneyPipe, NumInput, QtyPipe } from '../shared/numbers';
import { PaymentDialog, Totals, TotalsPanel } from '../shared/payment';

interface DraftLine {
  key: number;
  productId: string;
  qty: number;
  /** The price the cashier last saw and accepted. */
  quoted: Cents;
}

/** The unfinished bill. It outlives the page so looking something up does not lose it. */
@Injectable({ providedIn: 'root' })
export class SaleDraft {
  private readonly store = inject(PosStore);
  readonly lines = signal<DraftLine[]>([]);
  readonly customerId = signal<string | null>(null);
  readonly priced = computed(() =>
    this.lines().map((line) => {
      const product = this.store.products().get(line.productId)!;
      const price = this.store.price(product, line.qty);
      return { ...line, product, price, changed: price.amount !== line.quoted };
    }),
  );
  readonly pricesChanged = computed(() => this.priced().some((l) => l.changed));
  readonly totals = new Totals(computed(() => sumBy(this.priced(), (l) => l.price.amount)));

  acceptPrices() {
    this.lines.set(
      this.priced().map(({ key, productId, qty, price }) => ({
        key,
        productId,
        qty,
        quoted: price.amount,
      })),
    );
  }

  clear() {
    this.lines.set([]);
    this.customerId.set(null);
    this.totals.clear();
  }
}

@Component({
  selector: 'app-sale',
  imports: [
    CustomerPicker,
    FormsModule,
    Icon,
    KaratMark,
    MoneyPipe,
    NumInput,
    PaymentDialog,
    QtyPipe,
    RouterLink,
    TotalsPanel,
  ],
  host: { '(document:keydown)': 'shortcut($event)' },
  template: `
    <h1 class="sr-only">New sale</h1>
    <section class="shelf">
      @if (store.ratesAreStale()) {
        <p class="notice">
          Today’s gold rate is not set. Gold items use the last rate.
          @if (store.canSetRate()) {
            <a routerLink="/rates">Set today’s rate</a>
          }
        </p>
      }
      <div class="find">
        <input
          #search
          class="input"
          type="search"
          autocomplete="off"
          aria-label="Find a product"
          placeholder="Product name or code (F2)"
          [ngModel]="query()"
          (ngModelChange)="query.set($event); active.set(0)"
          (keydown)="searchKey($event)"
        />
        <div class="pills" role="group" aria-label="Category">
          <button
            type="button"
            [attr.aria-pressed]="category() === null"
            (click)="category.set(null)"
          >
            All
          </button>
          @for (c of store.data().categories; track c.id) {
            <button
              type="button"
              [attr.aria-pressed]="category() === c.id"
              (click)="category.set(c.id)"
            >
              {{ c.name }}
            </button>
          }
        </div>
      </div>

      <div class="list" #list>
        @for (p of products(); track p.id; let i = $index) {
          <button
            type="button"
            class="product"
            [class.active]="i === active() && !selected()"
            [class.chosen]="p.id === selected()?.id"
            [disabled]="available(p) <= 0"
            (click)="select(p)"
          >
            <span class="code">{{ p.code }}</span>
            <span class="name">
              {{ p.name }}
              @if (p.karat) {
                <app-karat [karat]="p.karat" />
              }
            </span>
            <span class="price">
              @if (p.pricing === 'GOLD_RATE') {
                {{ store.rates()[p.karat!]?.rate | money }} /g
                <small>+ {{ makingText(p) }} making</small>
              } @else {
                {{ p.price | money }} {{ p.unit === 'g' ? '/g' : 'each' }}
              }
            </span>
            <span class="stock" [class.low]="p.stock <= p.reorderLevel">
              {{ available(p) > 0 ? (available(p) | qty: p.unit) : 'Out of stock' }}
            </span>
          </button>
        } @empty {
          <p class="empty">
            @if (query()) {
              No product matches “{{ query() }}”. Try part of the name or code.
            } @else {
              No products on sale in this category yet.
            }
          </p>
        }
      </div>

      <form class="scale" (ngSubmit)="add()">
        @if (selected(); as p) {
          <div class="what">
            <strong>{{ p.name }}</strong>
            <span>
              {{ p.code }}{{ p.karat ? ', ' + p.karat : '' }}, {{ available(p) | qty: p.unit }} in
              stock
            </span>
          </div>
          <label class="readout">
            <span class="sr-only">{{ p.unit === 'g' ? 'Weight in grams' : 'Quantity' }}</span>
            @if (p.unit === 'g') {
              <input #amount name="grams" appNum="grams" placeholder="0.000" [(ngModel)]="qty" />
            } @else {
              <input #amount name="pieces" appNum="count" placeholder="0" [(ngModel)]="qty" />
            }
            <span aria-hidden="true">{{ p.unit }}</span>
          </label>
          <div class="sum">
            <strong>Rs. {{ entry()?.amount ?? 0 | money }}</strong>
            @if (qty() && qty()! > available(p)) {
              <span class="over">Only {{ available(p) | qty: p.unit }} left</span>
            } @else if (p.pricing === 'GOLD_RATE' && entry(); as e) {
              <span>{{ e.metal | money }} gold + {{ e.making | money }} making</span>
            }
          </div>
          <button type="submit" class="btn large" [disabled]="!canAdd()">Add to bill</button>
          <button type="button" class="cancel" aria-label="Cancel this product" (click)="drop()">
            <app-icon name="close" />
          </button>
        } @else {
          <p>Choose a product, then enter its weight or quantity here.</p>
        }
      </form>
    </section>

    <section class="bill" aria-label="Bill">
      <header>
        <h2>Bill</h2>
        @if (draft.lines().length) {
          <button type="button" class="link danger" (click)="clearing.set(!clearing())">
            Clear
          </button>
        }
      </header>
      @if (clearing()) {
        <div class="confirm">
          <span>Remove everything from this bill?</span>
          <button type="button" class="btn small" (click)="clearing.set(false)">Keep</button>
          <button type="button" class="btn small danger primary" (click)="clear()">Remove</button>
        </div>
      }
      <div class="customer">
        <app-customer-picker
          placeholder="Walk-in, or find a customer"
          [(customerId)]="draft.customerId"
        />
      </div>
      <ul>
        @for (l of draft.priced(); track l.key) {
          <li>
            <div>
              <strong>{{ l.product.name }}</strong>
              @if (l.product.karat) {
                <app-karat [karat]="l.product.karat" />
              }
              <small>
                {{ l.qty | qty: l.product.unit }} × {{ l.price.rate | money }}
                @if (l.price.making) {
                  + {{ l.price.making | money }} making
                }
              </small>
              @if (l.changed) {
                <small class="was">Was {{ l.quoted | money }}</small>
              }
            </div>
            <b>{{ l.price.amount | money }}</b>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-label]="'Remove ' + l.product.name"
              (click)="remove(l.key)"
            >
              <app-icon name="close" />
            </button>
          </li>
        } @empty {
          <li class="empty">Nothing on the bill yet.</li>
        }
      </ul>
      @if (draft.pricesChanged()) {
        <div class="notice" role="alert">
          <span>Prices have changed since these items were added. Tell the customer first.</span>
          <button type="button" class="btn small" (click)="draft.acceptPrices()">
            Use the new prices
          </button>
        </div>
      }
      <footer>
        <app-totals [totals]="draft.totals" />
        <button type="button" class="btn primary large wide" [disabled]="!canPay()" (click)="pay()">
          Take payment (F9)
        </button>
      </footer>
    </section>

    @if (paying()) {
      <app-payment-dialog
        [total]="draft.totals.total()"
        [customerId]="draft.customerId()"
        [error]="error()"
        [busy]="busy()"
        confirmLabel="Save and print bill"
        (paid)="save($event)"
        (closed)="paying.set(false)"
      />
    }
  `,
  styleUrl: './sale.scss',
})
export class SalePage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  protected readonly draft = inject(SaleDraft);
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly amount = viewChild<ElementRef<HTMLInputElement>>('amount');

  protected readonly query = signal('');
  protected readonly category = signal<string | null>(null);
  protected readonly active = signal(0);
  protected readonly selected = signal<Product | null>(null);
  protected readonly qty = signal<number | null>(null);
  protected readonly clearing = signal(false);
  protected readonly paying = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private discountApproval: Approval | null = null;

  protected readonly products = computed(() => {
    const words = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    return this.store
      .data()
      .products.filter(
        (p) =>
          p.active &&
          (!this.category() || p.categoryId === this.category()) &&
          words.every((w) => `${p.code} ${p.name} ${p.karat ?? ''}`.toLowerCase().includes(w)),
      );
  });
  protected readonly entry = computed(() => {
    const product = this.selected();
    const qty = this.qty();
    return product && qty ? this.store.price(product, qty) : null;
  });
  protected readonly canAdd = computed(() => {
    const product = this.selected();
    const qty = this.qty();
    return !!product && !!qty && qty <= this.available(product);
  });
  protected readonly canPay = computed(
    () =>
      this.draft.lines().length > 0 && !this.draft.totals.tooMuch() && !this.draft.pricesChanged(),
  );

  constructor() {
    afterRenderEffect(() => {
      // Ready for the next product on arrival and each time a printed bill is closed.
      if (!this.ui.printing()) this.search().nativeElement.focus();
    });
  }

  /** Stock left after what is already on this bill. */
  protected available(product: Product) {
    return (
      product.stock -
      sumBy(
        this.draft.lines().filter((l) => l.productId === product.id),
        (l) => l.qty,
      )
    );
  }

  protected makingText(p: Product) {
    if (p.makingType === 'PERCENT') return fmtPercent(p.making);
    return fmtMoney(p.making) + (p.makingType === 'PER_GRAM' ? ' /g' : ' each');
  }

  protected select(product: Product) {
    this.selected.set(product);
    this.qty.set(product.unit === 'pcs' ? 1 : null);
    setTimeout(() => {
      const box = this.amount()?.nativeElement;
      box?.focus();
      box?.select();
    });
  }

  protected drop() {
    this.selected.set(null);
    this.qty.set(null);
    this.search().nativeElement.focus();
  }

  protected add() {
    const product = this.selected();
    const qty = this.qty();
    if (!product || !qty || !this.canAdd()) return;
    this.draft.lines.update((lines) => [
      ...lines,
      {
        key: (lines.at(-1)?.key ?? 0) + 1,
        productId: product.id,
        qty,
        quoted: this.store.price(product, qty).amount,
      },
    ]);
    this.query.set('');
    this.active.set(0);
    this.drop();
  }

  protected remove(key: number) {
    this.draft.lines.update((lines) => lines.filter((l) => l.key !== key));
  }

  protected clear() {
    this.draft.clear();
    this.clearing.set(false);
  }

  protected searchKey(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      this.active.update((i) => Math.max(0, Math.min(i + step, this.products().length - 1)));
      this.list().nativeElement.children[this.active()]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      const product = this.products()[this.active()];
      if (product && this.available(product) > 0) this.select(product);
    } else return;
    event.preventDefault();
  }

  protected shortcut(event: KeyboardEvent) {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'F2') this.search().nativeElement.focus();
    else if (event.key === 'F9') this.pay();
    else if (event.key === 'Escape' && this.selected()) this.drop();
    else return;
    event.preventDefault();
  }

  protected async pay() {
    if (!this.canPay()) return;
    const approved = await this.draft.totals.approve();
    if (!approved) return;
    this.discountApproval = approved.approval;
    this.error.set('');
    this.paying.set(true);
  }

  protected async save(payments: Payment[]) {
    this.busy.set(true);
    this.error.set('');
    try {
      const sale = await this.store.run((api) =>
        api.createSale({
          customerId: this.draft.customerId(),
          lines: this.draft
            .lines()
            .map(({ productId, qty, quoted }) => ({ productId, qty, amount: quoted })),
          discount: this.draft.totals.discount(),
          discountApproval: this.discountApproval,
          payments,
        }),
      );
      this.paying.set(false);
      this.draft.clear();
      this.ui.print({ kind: 'SALE', sale, reprint: false });
      this.ui.notify(`Bill ${sale.no} saved.`);
    } catch (e) {
      this.error.set(errorText(e));
      // Another computer may have changed a price or sold the stock, so show what is true now.
      await this.store.refresh().catch(() => {});
    } finally {
      this.busy.set(false);
    }
  }
}
