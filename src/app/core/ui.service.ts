import { Injectable, inject, signal } from '@angular/core';
import { Approval } from './pos-api';
import { PosStore } from './pos-store';
import { Job, Sale } from './models';

export interface ApprovalRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (approval: Approval | null) => void;
}

export type PrintDoc =
  { kind: 'SALE'; sale: Sale; reprint: boolean } | { kind: 'JOB'; job: Job; reprint: boolean };

/** Dialogs and messages that any screen can raise. They are drawn by the shell. */
@Injectable({ providedIn: 'root' })
export class UiService {
  private store = inject(PosStore);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  readonly toast = signal<{ text: string; error: boolean } | null>(null);
  readonly approval = signal<ApprovalRequest | null>(null);
  readonly printing = signal<PrintDoc | null>(null);

  notify(text: string, error = false) {
    clearTimeout(this.toastTimer);
    this.toast.set({ text, error });
    this.toastTimer = setTimeout(() => this.toast.set(null), error ? 7000 : 4000);
  }

  /** Asks for a reason, plus an admin PIN when the signed-in user cannot approve. */
  requestApproval(request: Omit<ApprovalRequest, 'resolve'>): Promise<Approval | null> {
    return new Promise((resolve) => {
      this.approval.set({
        ...request,
        resolve: (value) => {
          this.approval.set(null);
          resolve(value);
        },
      });
    });
  }

  /** Shows the document and, when the shop has it switched on, opens the print dialog. */
  print(doc: PrintDoc) {
    this.printing.set(doc);
    if (this.store.settings().autoPrint && !doc.reprint) {
      setTimeout(() => window.print(), 350);
    }
  }
}
