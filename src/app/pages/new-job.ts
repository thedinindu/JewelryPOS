import { Component, Injectable, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { sumBy } from '../core/calc';
import { KARATS } from '../core/models';
import { NewJobItem } from '../core/pos-api';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { CustomerPicker } from '../shared/customer-picker';
import { Icon } from '../shared/icon';
import { GramsPipe, NumInput } from '../shared/numbers';

type DraftItem = NewJobItem & { key: number };
const blank = (key: number): DraftItem => ({
  key,
  description: '',
  weight: null,
  karat: '22K',
  instructions: '',
  serviceIds: [],
});

/** The unfinished job order. It outlives the page so looking something up does not lose it. */
@Injectable({ providedIn: 'root' })
export class JobDraft {
  readonly customerId = signal<string | null>(null);
  readonly items = signal<DraftItem[]>([blank(1)]);

  clear() {
    this.customerId.set(null);
    this.items.set([blank(1)]);
  }
}

@Component({
  selector: 'app-new-job',
  imports: [CustomerPicker, FormsModule, GramsPipe, Icon, NumInput],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>New job order</h1>
          <p>Prices are added later, when the customer brings the job order back.</p>
        </div>
      </div>
      <div class="layout">
        <div class="items">
          <section class="panel">
            <header><h2>Customer</h2></header>
            <div class="body"><app-customer-picker [(customerId)]="draft.customerId" /></div>
          </section>

          @for (item of draft.items(); track item.key; let i = $index) {
            <section class="panel">
              <header>
                <h2>Item {{ i + 1 }}</h2>
                @if (draft.items().length > 1) {
                  <button type="button" class="link danger" (click)="remove(item.key)">
                    Remove item
                  </button>
                }
              </header>
              <div class="body fields">
                <label class="field wide">
                  <span>Item</span>
                  <input
                    class="input"
                    maxlength="40"
                    placeholder="Such as bangle, ring or chain"
                    [ngModel]="item.description"
                    (ngModelChange)="change(item.key, { description: $event })"
                  />
                </label>
                <label class="field">
                  <span
                    >Weight (g){{ store.settings().jobWeightRequired ? '' : ', optional' }}</span
                  >
                  <input
                    class="input num"
                    appNum="grams"
                    placeholder="0.000"
                    [ngModel]="item.weight"
                    (ngModelChange)="change(item.key, { weight: $event })"
                  />
                </label>
                <label class="field">
                  <span>Karat</span>
                  <select
                    class="input"
                    [ngModel]="item.karat"
                    (ngModelChange)="change(item.key, { karat: $event })"
                  >
                    @for (k of karats; track k) {
                      <option [ngValue]="k">{{ k }}</option>
                    }
                    <option [ngValue]="null">Not known</option>
                  </select>
                </label>
                <fieldset>
                  <legend>Services needed</legend>
                  <div class="pills big">
                    @for (s of services(); track s.id) {
                      <button
                        type="button"
                        [attr.aria-pressed]="item.serviceIds.includes(s.id)"
                        (click)="toggle(item, s.id)"
                      >
                        @if (item.serviceIds.includes(s.id)) {
                          <app-icon name="check" />
                        }
                        {{ s.name }}
                      </button>
                    }
                  </div>
                </fieldset>
                <label class="field full">
                  <span>Instructions (optional)</span>
                  <input
                    class="input"
                    maxlength="80"
                    [ngModel]="item.instructions"
                    (ngModelChange)="change(item.key, { instructions: $event })"
                  />
                </label>
              </div>
            </section>
          }
          <button type="button" class="btn add" (click)="add()">
            <app-icon name="plus" /> Add another item
          </button>
        </div>

        <aside class="panel">
          <header><h2>Job order</h2></header>
          <div class="body">
            <dl class="sums">
              <dt>Customer</dt>
              <dd>
                {{ draft.customerId() ? store.customerName(draft.customerId()) : 'Not chosen' }}
              </dd>
              <dt>Items</dt>
              <dd>{{ draft.items().length }}</dd>
              <dt>Services</dt>
              <dd>{{ serviceCount() }}</dd>
              <dt>Total weight</dt>
              <dd>{{ weight() | grams }}</dd>
            </dl>
            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            }
            <button
              type="button"
              class="btn primary large wide"
              [disabled]="busy()"
              (click)="save()"
            >
              Save and print
            </button>
            <p class="muted">
              Prints two copies on one sheet: one for the customer and workshop, one for the office.
            </p>
          </div>
        </aside>
      </div>
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 310px;
      align-items: start;
      gap: 18px;
    }
    .items {
      display: grid;
      gap: 16px;
    }
    .fields {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 16px;
    }
    fieldset,
    .full {
      grid-column: 1 / -1;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 7px;
      padding: 0;
      font-size: 0.88rem;
      font-weight: 600;
    }
    .big button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 42px;
      padding: 0 17px;
      border-radius: 21px;
      font-size: 0.98rem;
    }
    .add {
      justify-self: start;
    }
    aside {
      position: sticky;
      top: 22px;
    }
    aside .body {
      display: grid;
      gap: 16px;
    }
    aside .muted {
      font-size: 0.9rem;
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
      aside {
        position: static;
      }
    }
    @media (max-width: 560px) {
      .fields {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .wide {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class NewJobPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  protected readonly draft = inject(JobDraft);
  protected readonly karats = KARATS;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly services = computed(() => this.store.data().services.filter((s) => s.active));
  protected readonly serviceCount = computed(() =>
    sumBy(this.draft.items(), (i) => i.serviceIds.length),
  );
  protected readonly weight = computed(() => sumBy(this.draft.items(), (i) => i.weight ?? 0));

  protected change(key: number, change: Partial<NewJobItem>) {
    this.error.set('');
    this.draft.items.update((items) => items.map((i) => (i.key === key ? { ...i, ...change } : i)));
  }

  protected toggle(item: DraftItem, serviceId: string) {
    const chosen = item.serviceIds.includes(serviceId)
      ? item.serviceIds.filter((id) => id !== serviceId)
      : [...item.serviceIds, serviceId];
    this.change(item.key, { serviceIds: chosen });
  }

  protected add() {
    this.draft.items.update((items) => [...items, blank(items.at(-1)!.key + 1)]);
  }

  protected remove(key: number) {
    this.draft.items.update((items) => items.filter((i) => i.key !== key));
  }

  protected async save() {
    this.error.set('');
    const customerId = this.draft.customerId();
    if (!customerId) {
      this.error.set('Choose the customer, or add a new one.');
      return;
    }
    this.busy.set(true);
    try {
      const items = this.draft.items().map(({ key, ...item }) => item);
      const job = await this.store.run((api) => api.createJob({ customerId, items }));
      this.draft.clear();
      this.ui.print({ kind: 'JOB', job, reprint: false });
      this.ui.notify(`Job order ${job.no} saved.`);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
