import {
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';

/** Modal window. Show it by rendering it; it reports `closed` on Escape or the close button. */
@Component({
  selector: 'app-dialog',
  imports: [Icon],
  template: `
    <dialog
      #dialog
      [style.width]="width()"
      [attr.aria-label]="title()"
      (cancel)="$event.preventDefault(); closed.emit()"
    >
      <header>
        <h2>{{ title() }}</h2>
        <button type="button" class="icon-btn" aria-label="Close" (click)="closed.emit()">
          <app-icon name="close" />
        </button>
      </header>
      <div class="content"><ng-content /></div>
      <footer><ng-content select="[dialog-actions]" /></footer>
    </dialog>
  `,
  styles: `
    dialog {
      display: flex;
      flex-direction: column;
      max-width: calc(100vw - 24px);
      max-height: calc(100dvh - 24px);
      padding: 0;
      border: 0;
      border-radius: 10px;
      color: var(--ink);
      box-shadow: var(--shadow);
      overflow: hidden;
    }
    dialog::backdrop {
      background: rgb(8 32 40 / 0.55);
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 14px 14px 20px;
      border-bottom: 1px solid var(--line-soft);
    }
    h2 {
      font-size: 1.2rem;
    }
    .content {
      flex: 1;
      min-height: 0;
      padding: 20px;
      overflow-y: auto;
    }
    footer {
      padding: 14px 20px;
      border-top: 1px solid var(--line-soft);
      background: var(--sunken);
    }
    footer:empty {
      display: none;
    }
    footer ::ng-deep [dialog-actions] {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 10px;
    }
  `,
})
export class Dialog implements OnDestroy {
  readonly title = input.required<string>();
  readonly width = input('520px');
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => {
      const el = this.dialog().nativeElement;
      el.showModal();
      const first = el.querySelector<HTMLElement>(
        '[data-focus], .content input:not([type=checkbox]), .content select, .content textarea',
      );
      first?.focus();
    });
  }

  /** Closing it properly puts focus back where it was. */
  ngOnDestroy() {
    this.dialog().nativeElement.close();
  }
}
