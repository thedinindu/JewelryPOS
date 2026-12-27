import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PosApi } from '../core/pos-api';
import { PosStore, errorText } from '../core/pos-store';
import { ApprovalRequest, UiService } from '../core/ui.service';
import { Dialog } from './dialog';

/** Collects a reason, and an admin PIN when a cashier is signed in. */
@Component({
  selector: 'app-approval-dialog',
  imports: [Dialog, FormsModule],
  template: `
    @if (ui.approval(); as r) {
      <app-dialog [title]="r.title" width="460px" (closed)="finish(r, false)">
        <form id="approval" class="stack" (ngSubmit)="finish(r, true)">
          <p>{{ r.message }}</p>
          <label class="field">
            <span>Reason</span>
            <input class="input" name="reason" maxlength="120" [(ngModel)]="reason" />
          </label>
          @if (needsPin()) {
            <label class="field">
              <span>Admin PIN</span>
              <input
                class="input"
                name="pin"
                type="password"
                inputmode="numeric"
                autocomplete="off"
                [(ngModel)]="pin"
              />
              <small>An admin enters this to approve.</small>
            </label>
          }
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="finish(r, false)">Go back</button>
          <button type="submit" form="approval" class="btn primary" [class.danger]="r.danger">
            {{ r.confirmLabel }}
          </button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .stack {
      display: grid;
      gap: 16px;
    }
  `,
})
export class ApprovalDialog {
  protected readonly ui = inject(UiService);
  private readonly store = inject(PosStore);
  private readonly api = inject(PosApi);
  protected readonly reason = signal('');
  protected readonly pin = signal('');
  protected readonly error = signal('');
  protected readonly needsPin = computed(() => !this.store.can('APPROVE'));

  protected async finish(request: ApprovalRequest, approved: boolean) {
    this.error.set('');
    if (approved && !this.reason().trim()) {
      this.error.set('Enter a reason.');
      return;
    }
    try {
      const approver = !approved
        ? null
        : this.needsPin()
          ? await this.api.verifyApprover(this.pin())
          : this.store.user();
      const reason = this.reason().trim();
      this.reason.set('');
      this.pin.set('');
      request.resolve(approver && { approverId: approver.id, reason });
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
