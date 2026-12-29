import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { BACKUP_LABEL, BackupTarget, Service, Settings, User } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { DeviceSimulator } from '../mock/prototype-tools';
import { Dialog } from '../shared/dialog';
import { MoneyPipe, NumInput } from '../shared/numbers';

const TABS = [
  { id: 'shop', label: 'Shop and printing' },
  { id: 'rules', label: 'Shop rules' },
  { id: 'services', label: 'Services' },
  { id: 'users', label: 'Users' },
  { id: 'backup', label: 'Backup' },
] as const;
type Tab = (typeof TABS)[number]['id'];

@Component({
  selector: 'app-settings',
  imports: [DatePipe, DeviceSimulator, Dialog, FormsModule, MoneyPipe, NumInput],
  template: `
    <div class="page">
      <h1>Settings</h1>
      <div class="tabs">
        @for (t of tabs; track t.id) {
          <button type="button" [attr.aria-pressed]="current() === t.id" (click)="show(t.id)">
            {{ t.label }}
          </button>
        }
      </div>

      @switch (current()) {
        @case ('shop') {
          <section class="panel narrow">
            <form class="body form-grid" (ngSubmit)="save()">
              <label class="field full">
                <span>Shop name</span>
                <input class="input" name="name" maxlength="48" [(ngModel)]="d.shopName" />
              </label>
              <label class="field">
                <span>Address</span>
                <input class="input" name="address" maxlength="70" [(ngModel)]="d.shopAddress" />
              </label>
              <label class="field">
                <span>Phone</span>
                <input class="input" name="phone" maxlength="40" [(ngModel)]="d.shopPhone" />
              </label>
              <label class="field full">
                <span>Message at the bottom of sales bills</span>
                <input class="input" name="footer" maxlength="110" [(ngModel)]="d.billFooter" />
              </label>
              <label class="check full">
                <input type="checkbox" name="auto" [(ngModel)]="d.autoPrint" />
                <span>
                  Open the print window as soon as something is saved
                  <small>Untick to check the document on screen first</small>
                </span>
              </label>
              <label class="check full">
                <input type="checkbox" name="copy" [(ngModel)]="d.saleOfficeCopy" />
                <span>
                  Print an office copy of sales bills
                  <small>
                    It goes on the other half of the sheet. Job orders and invoices always print two
                    copies.
                  </small>
                </span>
              </label>
              <div class="full"><button class="btn primary">Save</button></div>
            </form>
          </section>
        }

        @case ('rules') {
          <section class="panel narrow">
            <form class="body form-grid" (ngSubmit)="save()">
              <label class="field">
                <span>Round bill totals to the nearest</span>
                <select class="input" name="round" [(ngModel)]="d.roundTo">
                  <option [ngValue]="1">Do not round</option>
                  <option [ngValue]="100">Rs. 1</option>
                  <option [ngValue]="1000">Rs. 10</option>
                  <option [ngValue]="10000">Rs. 100</option>
                </select>
              </label>
              <label class="field">
                <span>Largest discount a cashier can give (%)</span>
                <input
                  class="input num"
                  name="discount"
                  appNum="percent"
                  [(ngModel)]="d.cashierDiscountLimit"
                />
                <small>Anything above this needs an admin PIN.</small>
              </label>
              <label class="field">
                <span>Flag a job when it has been open for (days)</span>
                <input
                  class="input num"
                  name="jobDays"
                  appNum="count"
                  [(ngModel)]="d.openJobWarnDays"
                />
              </label>
              <label class="field">
                <span>Warn when a backup is older than (days)</span>
                <input
                  class="input num"
                  name="backupDays"
                  appNum="count"
                  [(ngModel)]="d.backupWarnDays"
                />
              </label>
              <label class="check full">
                <input type="checkbox" name="rate" [(ngModel)]="d.cashierCanSetRate" />
                <span>
                  The cashier can set the daily gold rate
                  <small>Every change is recorded with their name</small>
                </span>
              </label>
              <label class="check full">
                <input type="checkbox" name="weight" [(ngModel)]="d.jobWeightRequired" />
                <span>Every item on a job order must have a weight</span>
              </label>
              <p class="muted full">
                The making charge is chosen for each product: per gram, fixed or a percentage.
              </p>
              <div class="full"><button class="btn primary">Save</button></div>
            </form>
          </section>
        }

        @case ('services') {
          <section class="panel narrow">
            <header>
              <h2>Services offered</h2>
              <button type="button" class="btn small" (click)="editService(null)">
                New service
              </button>
            </header>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Price</th>
                    <th>Certificate no.</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of store.data().services; track s.id) {
                    <tr [class.off]="!s.active">
                      <td>{{ s.name }}{{ s.active ? '' : ' (not offered)' }}</td>
                      <td>
                        {{
                          s.defaultPrice === null
                            ? 'Entered for each job'
                            : 'Rs. ' + (s.defaultPrice | money)
                        }}
                      </td>
                      <td>{{ s.needsCertificate ? 'Recorded' : '' }}</td>
                      <td class="num">
                        <button type="button" class="btn small" (click)="editService(s)">
                          Edit
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        @case ('users') {
          <section class="panel narrow">
            <header>
              <h2>Users</h2>
              <button type="button" class="btn small" (click)="editUser(null)">New user</button>
            </header>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (u of store.data().users; track u.id) {
                    <tr [class.off]="!u.active">
                      <td>{{ u.name }}{{ u.active ? '' : ' (switched off)' }}</td>
                      <td>{{ u.role === 'ADMIN' ? 'Admin' : 'Cashier' }}</td>
                      <td class="num">
                        <button type="button" class="btn small" (click)="editUser(u)">Edit</button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        @case ('backup') {
          <div class="columns">
            <div class="stack">
              <section class="panel">
                <header><h2>Backups</h2></header>
                <div class="table-wrap">
                  <table class="table">
                    <tbody>
                      @for (b of store.backupStatus(); track b.target) {
                        <tr>
                          <td>
                            <strong>{{ backupLabel[b.target] }}</strong>
                            <span class="sub">
                              {{
                                b.last
                                  ? 'Last backup ' + (b.last.at | date: 'd MMM, h:mm a')
                                  : 'Never backed up'
                              }}
                            </span>
                          </td>
                          <td>
                            <span class="tag" [class.warn]="b.late" [class.ok]="!b.late">
                              {{ b.late ? 'Late' : 'Up to date' }}
                            </span>
                          </td>
                          <td class="num">
                            <button type="button" class="btn small" (click)="backup(b.target)">
                              Back up now
                            </button>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                <div class="body muted">
                  Backups also run on their own: every evening on this computer, when the registered
                  pen drive is plugged in, and to the cloud when there is internet.
                </div>
              </section>

              <section class="panel">
                <header><h2>Backup settings</h2></header>
                <form class="body form-grid" (ngSubmit)="save()">
                  <label class="field full">
                    <span>Registered pen drive name</span>
                    <input class="input" name="usb" maxlength="32" [(ngModel)]="d.usbLabel" />
                    <small>Any other pen drive is ignored.</small>
                  </label>
                  <label class="field">
                    <span>Cloud service</span>
                    <select class="input" name="cloud" [(ngModel)]="d.cloudProvider">
                      <option>Google Drive</option>
                      <option>OneDrive</option>
                      <option>Other</option>
                    </select>
                  </label>
                  <label class="field">
                    <span>Cloud account</span>
                    <input
                      class="input"
                      name="account"
                      type="email"
                      placeholder="Not connected yet"
                      [(ngModel)]="d.cloudAccount"
                    />
                  </label>
                  <div class="full"><button class="btn primary">Save</button></div>
                </form>
              </section>
            </div>
            <div class="stack">
              <app-device-simulator />

              <section class="panel">
                <header><h2>Restore from a backup</h2></header>
                <div class="body stack">
                  <p>
                    Replaces everything in the system with an earlier backup. Only an admin with the
                    backup password can do this.
                  </p>
                  <div>
                    <button type="button" class="btn danger" (click)="startRestore()">
                      Restore a backup
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        }
      }
    </div>

    @if (service(); as s) {
      <app-dialog
        [title]="s.id ? 'Edit service' : 'New service'"
        width="460px"
        (closed)="service.set(null)"
      >
        <form id="service" class="stack" (ngSubmit)="saveService(s)">
          <label class="field">
            <span>Name</span>
            <input class="input" name="name" maxlength="24" [(ngModel)]="s.name" />
          </label>
          <label class="field">
            <span>Fixed price (Rs.)</span>
            <input class="input num" name="price" appNum="money" [(ngModel)]="s.defaultPrice" />
            <small>
              Filled in when the job is completed. A cashier needs an admin to change it. Leave
              empty to enter the price each time.
            </small>
          </label>
          <label class="check">
            <input type="checkbox" name="cert" [(ngModel)]="s.needsCertificate" />
            <span>Record a certificate number</span>
          </label>
          <label class="check">
            <input type="checkbox" name="active" [(ngModel)]="s.active" />
            <span>Offered to customers</span>
          </label>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="service.set(null)">Cancel</button>
          <button type="submit" form="service" class="btn primary">Save service</button>
        </div>
      </app-dialog>
    }

    @if (user(); as u) {
      <app-dialog [title]="u.id ? 'Edit user' : 'New user'" width="460px" (closed)="user.set(null)">
        <form id="user" class="stack" (ngSubmit)="saveUser(u)">
          <label class="field">
            <span>Name</span>
            <input class="input" name="name" maxlength="30" [(ngModel)]="u.name" />
          </label>
          <label class="field">
            <span>Role</span>
            <select class="input" name="role" [(ngModel)]="u.role">
              <option value="CASHIER">Cashier</option>
              <option value="ADMIN">Admin</option>
            </select>
          </label>
          <label class="field">
            <span>{{ u.id ? 'New PIN (leave empty to keep the current one)' : 'PIN' }}</span>
            <input
              class="input"
              name="pin"
              type="password"
              inputmode="numeric"
              autocomplete="new-password"
              maxlength="6"
              [(ngModel)]="pin"
            />
            <small>4 to 6 digits</small>
          </label>
          <label class="check">
            <input type="checkbox" name="active" [(ngModel)]="u.active" />
            <span>Can sign in</span>
          </label>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="user.set(null)">Cancel</button>
          <button type="submit" form="user" class="btn primary">Save user</button>
        </div>
      </app-dialog>
    }

    @if (restoring()) {
      <app-dialog title="Restore a backup" width="500px" (closed)="restoring.set(false)">
        <form id="restore" class="stack" (ngSubmit)="restore()">
          <label class="field">
            <span>Backup</span>
            <select class="input" name="file" [(ngModel)]="restoreFile">
              @for (b of restorable(); track b.id) {
                <option [value]="b.id">
                  {{ b.at | date: 'd MMM y, h:mm a' }} ({{ backupLabel[b.target] }})
                </option>
              }
            </select>
          </label>
          <label class="field">
            <span>Backup password</span>
            <input
              class="input"
              name="password"
              type="password"
              autocomplete="off"
              [(ngModel)]="restorePassword"
            />
          </label>
          <p class="notice">Everything entered after this backup would be lost.</p>
        </form>
        <div dialog-actions>
          <button type="button" class="btn" (click)="restoring.set(false)">Cancel</button>
          <button
            type="submit"
            form="restore"
            class="btn primary danger"
            [disabled]="!restorePassword()"
          >
            Replace everything
          </button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .narrow {
      max-width: 780px;
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: 18px;
    }
    .stack {
      display: grid;
      gap: 16px;
    }
    @media (max-width: 1100px) {
      .columns {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class SettingsPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  readonly tab = input<string>();
  protected readonly tabs = TABS;
  protected readonly backupLabel = BACKUP_LABEL;
  protected readonly current = computed(() => TABS.find((t) => t.id === this.tab())?.id ?? 'shop');

  protected d: Settings = { ...this.store.settings() };
  protected readonly service = signal<Service | null>(null);
  protected readonly user = signal<User | null>(null);
  protected readonly pin = signal('');
  protected readonly error = signal('');
  protected readonly restoring = signal(false);
  protected readonly restoreFile = signal('');
  protected readonly restorePassword = signal('');
  protected readonly restorable = computed(() =>
    this.store
      .data()
      .backups.filter((b) => b.ok)
      .slice(-20)
      .reverse(),
  );

  protected show(tab: Tab) {
    this.d = { ...this.store.settings() };
    this.router.navigate(['/settings'], { queryParams: { tab } });
  }

  protected async save() {
    const settings = {
      ...this.d,
      cashierDiscountLimit: this.d.cashierDiscountLimit ?? 0,
      openJobWarnDays: this.d.openJobWarnDays || 1,
      backupWarnDays: this.d.backupWarnDays || 1,
    };
    try {
      await this.store.run((api) => api.saveSettings(settings));
      this.d = { ...settings };
      this.ui.notify('Settings saved.');
    } catch (e) {
      this.ui.notify(errorText(e), true);
    }
  }

  protected editService(service: Service | null) {
    this.error.set('');
    this.service.set(
      service
        ? { ...service }
        : { id: '', name: '', defaultPrice: null, needsCertificate: false, active: true },
    );
  }

  protected async saveService(service: Service) {
    try {
      await this.store.run((api) => api.saveService(service));
      this.service.set(null);
      this.ui.notify(`${service.name} saved.`);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected editUser(user: User | null) {
    this.error.set('');
    this.pin.set('');
    this.user.set(user ? { ...user } : { id: '', name: '', role: 'CASHIER', active: true });
  }

  protected async saveUser(user: User) {
    try {
      await this.store.run((api) => api.saveUser(user, this.pin()));
      this.user.set(null);
      this.ui.notify(`${user.name} saved.`);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async backup(target: BackupTarget) {
    const problem = await this.store.run((api) => api.runBackup(target));
    this.ui.notify(problem || `Backed up: ${BACKUP_LABEL[target].toLowerCase()}.`, !!problem);
  }

  protected startRestore() {
    this.restoreFile.set(this.restorable()[0]?.id ?? '');
    this.restorePassword.set('');
    this.restoring.set(true);
  }

  protected restore() {
    this.restoring.set(false);
    this.ui.notify('Nothing was changed. Restoring works once the real system is connected.');
  }
}
