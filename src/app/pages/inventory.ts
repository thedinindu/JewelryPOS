import { DatePipe } from '@angular/common';
import {
  Component,
  OnInit,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { fmtMoney, fmtPercent, fmtQty } from '../core/calc';
import { Category, KARATS, MovementType, Product, Unit } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { CategoryPicker } from '../shared/category-picker';
import { Dialog } from '../shared/dialog';
import { Icon, KaratMark } from '../shared/icon';
import { MoneyPipe, NumInput, QtyPipe } from '../shared/numbers';

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  IN: 'Received',
  SALE: 'Sold',
  RETURN: 'Returned',
  ADJUST: 'Corrected',
};

@Component({
  selector: 'app-category-form',
  imports: [Dialog, FormsModule],
  template: `
    <app-dialog
      [title]="category() ? 'Rename category' : 'New category'"
      width="420px"
      (closed)="closed.emit()"
    >
      <form id="category-form" class="form-grid" (ngSubmit)="save()">
        <label class="field full">
          <span>Category name</span>
          <input class="input" name="name" maxlength="30" [(ngModel)]="name" />
        </label>
        @if (error()) {
          <p class="error full" role="alert">{{ error() }}</p>
        }
      </form>
      <div dialog-actions>
        <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="category-form" class="btn primary">Save category</button>
      </div>
    </app-dialog>
  `,
})
export class CategoryForm {
  private readonly store = inject(PosStore);
  /** The category to rename, or null to add one. */
  readonly category = input<Category | null>(null);
  readonly startWith = input('');
  readonly saved = output<Category>();
  readonly closed = output<void>();
  protected readonly name = linkedSignal(() => this.category()?.name ?? this.startWith());
  protected readonly error = signal('');

  protected async save() {
    const category = { id: this.category()?.id ?? '', name: this.name() };
    try {
      this.saved.emit(await this.store.run((api) => api.saveCategory(category)));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

@Component({
  selector: 'app-product-form',
  imports: [CategoryForm, CategoryPicker, Dialog, FormsModule, MoneyPipe, NumInput],
  template: `
    <app-dialog
      [title]="product() ? 'Edit product' : 'New product'"
      width="660px"
      (closed)="closed.emit()"
    >
      <form id="product" class="form-grid" (ngSubmit)="save()">
        <label class="field">
          <span>Code</span>
          <input class="input" name="code" maxlength="16" [(ngModel)]="d.code" />
        </label>
        <label class="field">
          <span>Name</span>
          <input class="input" name="name" maxlength="42" [(ngModel)]="d.name" />
        </label>
        <div class="field">
          <span>Category</span>
          <app-category-picker
            [(categoryId)]="d.categoryId"
            (addNew)="categoryForm.set({ category: null, name: $event })"
            (rename)="categoryForm.set({ category: $event, name: '' })"
          />
        </div>
        <label class="field">
          <span>Karat</span>
          <select class="input" name="karat" [(ngModel)]="d.karat">
            <option [ngValue]="null">Not gold</option>
            @for (k of karats; track k) {
              <option [ngValue]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label class="field full">
          <span>How is it priced?</span>
          <select class="input" name="pricing" [(ngModel)]="d.pricing" (ngModelChange)="fixUnit()">
            <option value="GOLD_RATE" [disabled]="locked('g')">
              By weight, using the daily gold rate
            </option>
            <option value="PER_GRAM" [disabled]="locked('g')">By weight, at its own price</option>
            <option value="FIXED" [disabled]="locked('pcs')">Fixed price for each piece</option>
          </select>
        </label>
        @if (d.pricing === 'GOLD_RATE') {
          <label class="field">
            <span>Making charge</span>
            <select
              class="input"
              name="makingType"
              [(ngModel)]="d.makingType"
              (ngModelChange)="d.making = 0"
            >
              <option value="PER_GRAM">Per gram</option>
              <option value="FIXED">Fixed for each item</option>
              <option value="PERCENT">Percentage of the gold price</option>
            </select>
          </label>
          <label class="field">
            @if (d.makingType === 'PERCENT') {
              <span>Making charge (%)</span>
              <input class="input num" name="makingPct" appNum="percent" [(ngModel)]="d.making" />
            } @else {
              <span>Making charge (Rs.)</span>
              <input class="input num" name="makingRs" appNum="money" [(ngModel)]="d.making" />
            }
          </label>
          @if (example(); as amount) {
            <p class="muted full">10 g today would sell for Rs. {{ amount | money }}.</p>
          }
        } @else {
          <label class="field">
            <span>{{ d.pricing === 'PER_GRAM' ? 'Price per gram' : 'Price each' }} (Rs.)</span>
            <input class="input num" name="price" appNum="money" [(ngModel)]="d.price" />
          </label>
        }
        <label class="field">
          <span>Warn when stock falls to ({{ d.unit === 'g' ? 'g' : 'pieces' }})</span>
          @if (d.unit === 'g') {
            <input class="input num" name="reorderG" appNum="grams" [(ngModel)]="d.reorderLevel" />
          } @else {
            <input class="input num" name="reorderP" appNum="count" [(ngModel)]="d.reorderLevel" />
          }
        </label>
        <label class="check full">
          <input type="checkbox" name="active" [(ngModel)]="d.active" />
          <span>On sale<small>Untick to hide it from the sales screen</small></span>
        </label>
        @if (error()) {
          <p class="error full" role="alert">{{ error() }}</p>
        }
      </form>
      <div dialog-actions>
        <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="product" class="btn primary">Save product</button>
      </div>
    </app-dialog>
    @if (categoryForm(); as c) {
      <app-category-form
        [category]="c.category"
        [startWith]="c.name"
        (saved)="categorySaved($event)"
        (closed)="categoryForm.set(null)"
      />
    }
  `,
})
export class ProductForm implements OnInit {
  protected readonly store = inject(PosStore);
  readonly product = input<Product | null>(null);
  readonly saved = output<Product>();
  readonly closed = output<void>();
  protected readonly categoryForm = signal<{ category: Category | null; name: string } | null>(
    null,
  );
  protected readonly karats = KARATS;
  protected readonly error = signal('');
  protected d: Product = {
    id: '',
    code: '',
    name: '',
    categoryId: '',
    unit: 'g',
    karat: '22K',
    pricing: 'GOLD_RATE',
    price: 0,
    makingType: 'PER_GRAM',
    making: 0,
    stock: 0,
    reorderLevel: 0,
    active: true,
  };

  ngOnInit() {
    const existing = this.product();
    if (existing) this.d = { ...existing };
  }

  /** A new category is chosen straight away. Renaming one leaves the choice as it was. */
  protected categorySaved(category: Category) {
    if (!this.categoryForm()?.category) this.d.categoryId = category.id;
    this.categoryForm.set(null);
  }

  /** An existing product keeps its unit, because its stock is counted in it. */
  protected locked(needs: Unit) {
    return !!this.product() && this.product()!.unit !== needs;
  }

  protected fixUnit() {
    const unit = this.d.pricing === 'FIXED' ? 'pcs' : 'g';
    if (unit !== this.d.unit) this.d.reorderLevel = 0;
    this.d.unit = unit;
  }

  protected example() {
    return this.d.karat ? this.store.price(this.d, 10_000).amount : 0;
  }

  protected async save() {
    const product = {
      ...this.d,
      code: this.d.code.trim().toUpperCase(),
      name: this.d.name.trim(),
      price: this.d.price ?? 0,
      making: this.d.making ?? 0,
      reorderLevel: this.d.reorderLevel ?? 0,
    };
    try {
      this.saved.emit(await this.store.run((api) => api.saveProduct(product)));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

interface ReceiptLine {
  key: number;
  productId: string;
  qty: number | null;
}
type Tab = 'products' | 'receive' | 'ledger';

@Component({
  selector: 'app-inventory',
  imports: [DatePipe, Dialog, FormsModule, Icon, KaratMark, NumInput, ProductForm, QtyPipe],
  template: `
    <div class="page">
      <div class="page-head">
        <h1>Inventory</h1>
        <div class="actions">
          <button type="button" class="btn" (click)="show('receive')">Receive stock</button>
          <button type="button" class="btn primary" (click)="editing.set({ product: null })">
            New product
          </button>
        </div>
      </div>
      <section class="panel">
        <div class="tabs">
          @for (t of tabs; track t.id) {
            <button type="button" [attr.aria-pressed]="current() === t.id" (click)="show(t.id)">
              {{ t.label }}
            </button>
          }
        </div>

        @switch (current()) {
          @case ('products') {
            <div class="toolbar body">
              <input
                class="input grow"
                type="search"
                placeholder="Product name or code"
                aria-label="Find products"
                [(ngModel)]="query"
              />
              <select class="input" aria-label="Category" [(ngModel)]="category">
                <option [ngValue]="null">All categories</option>
                @for (c of store.data().categories; track c.id) {
                  <option [ngValue]="c.id">{{ c.name }}</option>
                }
              </select>
              <label class="check">
                <input type="checkbox" [(ngModel)]="lowOnly" />
                <span>Low stock only ({{ store.lowStock().length }})</span>
              </label>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Product</th>
                    <th>Price</th>
                    <th class="num">In stock</th>
                    <th class="num">Reorder at</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of products(); track p.id) {
                    <tr [class.off]="!p.active">
                      <td class="nowrap">{{ p.code }}</td>
                      <td>
                        {{ p.name }}
                        @if (p.karat) {
                          <app-karat [karat]="p.karat" />
                        }
                        <span class="sub">
                          {{ store.categories().get(p.categoryId)?.name
                          }}{{ p.active ? '' : ', not on sale' }}
                        </span>
                      </td>
                      <td>{{ priceText(p) }}</td>
                      <td class="num">
                        @if (p.active && p.stock <= p.reorderLevel) {
                          <span class="tag" [class.bad]="!p.stock" [class.warn]="p.stock">Low</span>
                        }
                        {{ p.stock | qty: p.unit }}
                      </td>
                      <td class="num">{{ p.reorderLevel | qty: p.unit }}</td>
                      <td class="num">
                        <button type="button" class="btn small" (click)="startAdjust(p)">
                          Correct stock
                        </button>
                        <button
                          type="button"
                          class="btn small"
                          (click)="editing.set({ product: p })"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6" class="empty">No product matches.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @case ('receive') {
            <form class="body receive" (ngSubmit)="receive()">
              <label class="field supplier">
                <span>Supplier</span>
                <input class="input" name="supplier" maxlength="60" [(ngModel)]="supplier" />
              </label>
              @for (l of lines(); track l.key; let i = $index) {
                <div class="line">
                  <label class="field">
                    <span>Product</span>
                    <select
                      class="input"
                      [name]="'product' + l.key"
                      [ngModel]="l.productId"
                      (ngModelChange)="changeLine(l.key, { productId: $event, qty: null })"
                    >
                      <option value="" disabled>Choose a product</option>
                      @for (p of store.data().products; track p.id) {
                        <option [value]="p.id">{{ p.code }} {{ p.name }}</option>
                      }
                    </select>
                  </label>
                  <label class="field">
                    @if (unitOf(l.productId) === 'pcs') {
                      <span>Pieces</span>
                      <input
                        class="input num"
                        appNum="count"
                        [name]="'pcs' + l.key"
                        [ngModel]="l.qty"
                        (ngModelChange)="changeLine(l.key, { qty: $event })"
                      />
                    } @else {
                      <span>Weight (g)</span>
                      <input
                        class="input num"
                        appNum="grams"
                        placeholder="0.000"
                        [name]="'g' + l.key"
                        [ngModel]="l.qty"
                        (ngModelChange)="changeLine(l.key, { qty: $event })"
                      />
                    }
                  </label>
                  <button
                    type="button"
                    class="icon-btn"
                    [attr.aria-label]="'Remove line ' + (i + 1)"
                    [disabled]="lines().length === 1"
                    (click)="removeLine(l.key)"
                  >
                    <app-icon name="trash" />
                  </button>
                </div>
              }
              @if (error()) {
                <p class="error" role="alert">{{ error() }}</p>
              }
              <div class="actions">
                <button type="button" class="btn" (click)="addLine()">
                  <app-icon name="plus" /> Add another product
                </button>
                <button type="submit" class="btn primary">Add to stock</button>
              </div>
            </form>
          }

          @case ('ledger') {
            <div class="toolbar body">
              <select class="input" aria-label="Product" [(ngModel)]="ledgerProduct">
                <option value="">All products</option>
                @for (p of store.data().products; track p.id) {
                  <option [value]="p.id">{{ p.code }} {{ p.name }}</option>
                }
              </select>
              <select class="input" aria-label="Type of change" [(ngModel)]="ledgerType">
                <option value="">All changes</option>
                @for (t of movementTypes; track t) {
                  <option [value]="t">{{ movement[t] }}</option>
                }
              </select>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Product</th>
                    <th>Change</th>
                    <th class="num">Quantity</th>
                    <th class="num">Balance</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of ledger(); track m.id) {
                    <tr>
                      <td class="nowrap">{{ m.at | date: 'd MMM, h:mm a' }}</td>
                      <td>
                        {{ m.product.name }}<span class="sub">{{ m.product.code }}</span>
                      </td>
                      <td>
                        {{ movement[m.type] }} {{ m.ref }}
                        @if (m.reason) {
                          <span class="sub">{{ m.reason }}</span>
                        }
                      </td>
                      <td class="num" [class.neg]="m.qty < 0" [class.pos]="m.qty > 0">
                        {{ m.qty > 0 ? '+' : '' }}{{ m.qty | qty: m.product.unit }}
                      </td>
                      <td class="num">{{ m.balance | qty: m.product.unit }}</td>
                      <td>{{ store.userName(m.by) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6" class="empty">No changes match.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </section>
    </div>

    @if (editing(); as e) {
      <app-product-form
        [product]="e.product"
        (saved)="saved($event)"
        (closed)="editing.set(null)"
      />
    }
    @if (adjusting(); as p) {
      <app-dialog title="Correct stock" width="460px" (closed)="adjusting.set(null)">
        <form id="adjust" class="receive" (ngSubmit)="adjust(p)">
          <p>
            {{ p.name }}. The system shows <strong>{{ p.stock | qty: p.unit }}</strong>.
          </p>
          <label class="field">
            <span>Counted stock ({{ p.unit === 'g' ? 'g' : 'pieces' }})</span>
            @if (p.unit === 'g') {
              <input class="input num" name="countG" appNum="grams" [(ngModel)]="counted" />
            } @else {
              <input class="input num" name="countP" appNum="count" [(ngModel)]="counted" />
            }
          </label>
          <label class="field">
            <span>Reason</span>
            <input
              class="input"
              name="reason"
              maxlength="80"
              placeholder="Such as damaged or stock count"
              [(ngModel)]="reason"
            />
          </label>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="adjusting.set(null)">Cancel</button>
          <button type="submit" form="adjust" class="btn primary">Correct stock</button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .receive {
      display: grid;
      gap: 16px;
    }
    .supplier {
      max-width: 420px;
    }
    .line {
      display: grid;
      grid-template-columns: minmax(0, 420px) 160px 36px;
      align-items: end;
      gap: 12px;
    }
    .line .icon-btn {
      margin-bottom: 2px;
    }
    .line .icon-btn:disabled {
      opacity: 0.35;
    }
    td .btn + .btn {
      margin-left: 6px;
    }
    .toolbar select.input {
      max-width: 300px;
    }
    @media (max-width: 560px) {
      .line {
        grid-template-columns: minmax(0, 1fr) 110px 36px;
      }
    }
  `,
})
export class InventoryPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  readonly tab = input<string>();

  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'products', label: 'Products' },
    { id: 'receive', label: 'Receive stock' },
    { id: 'ledger', label: 'Stock history' },
  ];
  protected readonly movement = MOVEMENT_LABEL;
  protected readonly movementTypes = Object.keys(MOVEMENT_LABEL) as MovementType[];
  protected readonly current = computed(
    () => this.tabs.find((t) => t.id === this.tab())?.id ?? 'products',
  );

  protected readonly query = signal('');
  protected readonly category = signal<string | null>(null);
  protected readonly lowOnly = signal(false);
  protected readonly editing = signal<{ product: Product | null } | null>(null);
  protected readonly adjusting = signal<Product | null>(null);
  protected readonly counted = signal<number | null>(null);
  protected readonly reason = signal('');
  protected readonly error = signal('');
  protected readonly supplier = signal('');
  protected readonly lines = signal<ReceiptLine[]>([{ key: 1, productId: '', qty: null }]);
  protected readonly ledgerProduct = signal('');
  protected readonly ledgerType = signal('');

  protected readonly products = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store
      .data()
      .products.filter(
        (p) =>
          `${p.code} ${p.name}`.toLowerCase().includes(q) &&
          (!this.category() || p.categoryId === this.category()) &&
          (!this.lowOnly() || this.store.lowStock().includes(p)),
      );
  });
  protected readonly ledger = computed(() =>
    this.store
      .data()
      .movements.filter(
        (m) =>
          (!this.ledgerProduct() || m.productId === this.ledgerProduct()) &&
          (!this.ledgerType() || m.type === this.ledgerType()),
      )
      .slice(-150)
      .reverse()
      .map((m) => ({ ...m, product: this.store.products().get(m.productId)! })),
  );

  protected show(tab: Tab) {
    this.error.set('');
    this.router.navigate(['/inventory'], { queryParams: { tab } });
  }

  protected unitOf(productId: string) {
    return this.store.products().get(productId)?.unit;
  }

  protected priceText(p: Product) {
    if (p.pricing === 'FIXED') return `Rs. ${fmtMoney(p.price)} each`;
    if (p.pricing === 'PER_GRAM') return `Rs. ${fmtMoney(p.price)} per gram`;
    if (p.makingType === 'PERCENT') return `Gold rate + ${fmtPercent(p.making)} making`;
    return `Gold rate + Rs. ${fmtMoney(p.making)} ${p.makingType === 'PER_GRAM' ? 'per gram' : 'per item'}`;
  }

  protected saved(product: Product) {
    this.editing.set(null);
    this.ui.notify(`${product.name} saved.`);
  }

  protected startAdjust(product: Product) {
    this.counted.set(null);
    this.reason.set('');
    this.error.set('');
    this.adjusting.set(product);
  }

  protected async adjust(product: Product) {
    try {
      await this.store.run((api) =>
        api.adjustStock(product.id, this.counted() ?? -1, this.reason()),
      );
      this.adjusting.set(null);
      this.ui.notify(`${product.name} is now ${fmtQty(this.counted()!, product.unit)}.`);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected addLine() {
    this.lines.update((l) => [...l, { key: l.at(-1)!.key + 1, productId: '', qty: null }]);
  }
  protected removeLine(key: number) {
    this.lines.update((lines) => lines.filter((l) => l.key !== key));
  }
  protected changeLine(key: number, change: Partial<ReceiptLine>) {
    this.lines.update((lines) => lines.map((l) => (l.key === key ? { ...l, ...change } : l)));
  }

  protected async receive() {
    this.error.set('');
    if (this.lines().some((l) => !l.productId)) {
      this.error.set('Choose a product on every line.');
      return;
    }
    try {
      await this.store.run((api) =>
        api.receiveStock({
          supplier: this.supplier(),
          lines: this.lines().map((l) => ({ productId: l.productId, qty: l.qty ?? 0 })),
        }),
      );
      this.supplier.set('');
      this.lines.set([{ key: 1, productId: '', qty: null }]);
      this.ui.notify('Stock received.');
      this.show('ledger');
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
