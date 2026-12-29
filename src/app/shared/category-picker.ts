import { Component, computed, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Category } from '../core/models';
import { PosStore } from '../core/pos-store';
import { Icon } from './icon';

/**
 * Finds a category by name, or asks for a new one or a new name. The parent shows the category
 * form, because this picker sits inside another form and forms cannot be nested.
 */
@Component({
  selector: 'app-category-picker',
  imports: [FormsModule, Icon],
  template: `
    @if (chosen(); as c) {
      <div class="chosen">
        <span>{{ c.name }}</span>
        <button
          type="button"
          class="icon-btn"
          [attr.aria-label]="'Rename ' + c.name"
          (click)="rename.emit(c)"
        >
          <app-icon name="edit" />
        </button>
        <button type="button" class="icon-btn" aria-label="Remove category" (click)="clear()">
          <app-icon name="close" />
        </button>
      </div>
    } @else {
      <div class="search" (focusout)="leave($event)">
        <input
          class="input"
          type="search"
          autocomplete="off"
          maxlength="30"
          placeholder="Search categories"
          aria-label="Find category"
          [ngModel]="query()"
          (ngModelChange)="query.set($event); open.set(true); active.set(0)"
          (focus)="open.set(true)"
          (keydown)="key($event)"
        />
        @if (open()) {
          <div class="menu">
            @for (c of matches(); track c.id; let i = $index) {
              <div class="row" [class.active]="i === active()">
                <button type="button" tabindex="-1" (click)="choose(c)">{{ c.name }}</button>
                <button
                  type="button"
                  class="icon-btn"
                  tabindex="-1"
                  [attr.aria-label]="'Rename ' + c.name"
                  (click)="open.set(false); rename.emit(c)"
                >
                  <app-icon name="edit" />
                </button>
              </div>
            } @empty {
              <p class="muted">No category matches “{{ query() }}”.</p>
            }
            <button type="button" class="add" (click)="add()">
              <app-icon name="plus" /> Add new category
            </button>
          </div>
        }
      </div>
    }
  `,
  styleUrl: './picker.scss',
  styles: `
    .chosen {
      align-items: center;
      min-height: 40px;
      padding-block: 0;
    }
    .chosen span {
      flex: 1;
    }
    .row {
      display: flex;
      align-items: center;
      border-bottom: 1px solid var(--line-soft);
    }
    .row.active {
      background: var(--brand-soft);
    }
    .row button {
      flex: 1;
      border: 0;
    }
    .row .icon-btn {
      display: grid;
      flex: none;
      width: 40px;
      padding: 0;
    }
  `,
})
export class CategoryPicker {
  private readonly store = inject(PosStore);
  readonly categoryId = model('');
  /** Carries what was typed, to start the new category's name. */
  readonly addNew = output<string>();
  readonly rename = output<Category>();
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(0);

  protected readonly chosen = computed(() => this.store.categories().get(this.categoryId()));
  protected readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store.data().categories.filter((c) => c.name.toLowerCase().includes(q));
  });

  protected choose(category: Category) {
    this.categoryId.set(category.id);
    this.query.set('');
    this.open.set(false);
  }

  protected clear() {
    this.categoryId.set('');
    this.query.set('');
    this.active.set(0);
  }

  protected add() {
    this.open.set(false);
    this.addNew.emit(this.query().trim());
  }

  protected leave(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (!(event.currentTarget as HTMLElement).contains(next)) this.open.set(false);
  }

  protected key(event: KeyboardEvent) {
    const count = this.matches().length;
    if (event.key === 'ArrowDown') this.active.update((i) => Math.min(i + 1, count - 1));
    else if (event.key === 'ArrowUp') this.active.update((i) => Math.max(i - 1, 0));
    // With the list already closed, Escape is left to close the dialog around it.
    else if (event.key === 'Escape' && this.open()) this.open.set(false);
    else if (event.key === 'Enter') {
      const match = this.matches()[this.active()];
      if (this.open() && match) this.choose(match);
      else if (this.open()) this.add();
    } else return;
    event.preventDefault();
  }
}
