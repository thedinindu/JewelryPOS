/**
 * Everything the customer uses to try the prototype without real hardware.
 * Delete this folder and its few usages once the Go backend is connected.
 */
import { Component, inject } from '@angular/core';
import { PosApi } from '../core/pos-api';
import { PosStore } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { Devices } from '../core/models';
import { MockPosApi } from './mock-pos-api';

@Component({
  selector: 'app-login-hint',
  template: `
    <p>
      Prototype with sample data. PIN for the cashier is <b>1111</b>, for the admin <b>1234</b>.
    </p>
  `,
  styles: `
    p {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
      color: var(--muted);
      font-size: 0.92rem;
    }
    b {
      color: var(--ink);
    }
  `,
})
export class LoginHint {}

@Component({
  selector: 'app-device-simulator',
  template: `
    <section class="panel">
      <header>
        <h2>Try it out <span class="tag">Prototype only</span></h2>
      </header>
      <div class="body">
        <p class="muted">
          Pretend to plug in a pen drive or lose the internet, and watch the backup history.
        </p>
        <div class="group">
          <h3>Pen drive</h3>
          <div class="pills">
            <button
              type="button"
              [attr.aria-pressed]="devices.usb === 'NONE'"
              (click)="set({ usb: 'NONE' })"
            >
              Unplugged
            </button>
            <button
              type="button"
              [attr.aria-pressed]="devices.usb === 'REGISTERED'"
              (click)="set({ usb: 'REGISTERED' })"
            >
              Plug in the registered drive
            </button>
            <button
              type="button"
              [attr.aria-pressed]="devices.usb === 'OTHER'"
              (click)="set({ usb: 'OTHER' })"
            >
              Plug in some other drive
            </button>
          </div>
        </div>
        <div class="group">
          <h3>Internet</h3>
          <div class="pills">
            <button
              type="button"
              [attr.aria-pressed]="devices.online"
              (click)="set({ online: true })"
            >
              Connected
            </button>
            <button
              type="button"
              [attr.aria-pressed]="!devices.online"
              (click)="set({ online: false })"
            >
              No internet
            </button>
          </div>
        </div>
        <div class="group">
          <h3>Sample data</h3>
          <p class="muted">Clears everything entered in this browser and starts again.</p>
          <button type="button" class="btn danger small" (click)="reset()">
            Reset sample data
          </button>
        </div>
      </div>
    </section>
  `,
  styles: `
    .group {
      display: grid;
      justify-items: start;
      gap: 8px;
      margin-top: 18px;
    }
  `,
})
export class DeviceSimulator {
  private readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  private readonly api = inject(PosApi) as MockPosApi;

  protected get devices() {
    return this.store.data().devices;
  }

  protected async set(change: Partial<Devices>) {
    await this.store.run(() => this.api.simulateDevices({ ...this.devices, ...change }));
  }

  protected async reset() {
    if (!confirm('Reset the sample data? Everything entered in this browser is cleared.')) return;
    await this.store.run(async () => this.api.reset());
    this.ui.notify('Sample data reset.');
  }
}
