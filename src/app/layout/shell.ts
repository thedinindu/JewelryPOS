import { DatePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { KARATS, Permission } from '../core/models';
import { PosStore } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { ApprovalDialog } from '../shared/approval-dialog';
import { PrintPreview } from '../shared/documents';
import { Icon, IconName, KaratMark } from '../shared/icon';
import { MoneyPipe } from '../shared/numbers';

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  needs?: Permission;
}

const COUNTER: NavItem[] = [
  { path: '/today', label: 'Today', icon: 'home' },
  { path: '/sale', label: 'New sale', icon: 'sale' },
  { path: '/new-job', label: 'New job order', icon: 'job' },
  { path: '/jobs', label: 'Jobs', icon: 'list' },
  { path: '/bills', label: 'Bills', icon: 'bills' },
  { path: '/customers', label: 'Customers', icon: 'people' },
  { path: '/rates', label: 'Gold rates', icon: 'rate' },
];
const OFFICE: NavItem[] = [
  { path: '/inventory', label: 'Inventory', icon: 'box', needs: 'INVENTORY_EDIT' },
  { path: '/reports', label: 'Reports', icon: 'report', needs: 'REPORT_VIEW' },
  { path: '/settings', label: 'Settings', icon: 'settings', needs: 'SETTINGS_EDIT' },
];

@Component({
  selector: 'app-shell',
  imports: [
    ApprovalDialog,
    DatePipe,
    FormsModule,
    Icon,
    KaratMark,
    MoneyPipe,
    PrintPreview,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  template: `
    <aside [class.open]="menuOpen()">
      <div class="brand">
        <span class="mark" aria-hidden="true">NJ</span>
        <span>NJSS</span>
        <button
          type="button"
          class="menu-btn"
          [attr.aria-expanded]="menuOpen()"
          aria-label="Menu"
          (click)="menuOpen.set(!menuOpen())"
        >
          <app-icon [name]="menuOpen() ? 'close' : 'menu'" />
        </button>
      </div>
      <nav aria-label="Main">
        @for (item of counter; track item.path) {
          <a [routerLink]="item.path" routerLinkActive="on" (click)="menuOpen.set(false)">
            <app-icon [name]="item.icon" />
            <span>{{ item.label }}</span>
            @if (item.path === '/jobs' && store.openJobs().length) {
              <b [attr.aria-label]="store.openJobs().length + ' open'">
                {{ store.openJobs().length }}
              </b>
            }
          </a>
        }
        @if (office().length) {
          <hr />
        }
        @for (item of office(); track item.path) {
          <a [routerLink]="item.path" routerLinkActive="on" (click)="menuOpen.set(false)">
            <app-icon [name]="item.icon" />
            <span>{{ item.label }}</span>
          </a>
        }
      </nav>
      <div class="who">
        <div>
          <strong>{{ store.user()?.name }}</strong>
          <span>{{ store.user()?.role === 'ADMIN' ? 'Admin' : 'Cashier' }}</span>
        </div>
        <button type="button" (click)="signOut()">Sign out</button>
      </div>
    </aside>

    <div class="main">
      <div class="bar">
        <form (ngSubmit)="find()" role="search">
          <app-icon name="search" />
          <input
            name="lookup"
            autocomplete="off"
            aria-label="Find a job or bill by number"
            placeholder="Job or bill no."
            [(ngModel)]="lookup"
          />
        </form>
        <a class="rates" routerLink="/rates" aria-label="Gold rates per gram">
          @if (store.ratesAreStale()) {
            <span class="stale">Rate not set today</span>
          }
          @for (k of karats; track k) {
            @if (store.rates()[k]; as r) {
              <span><app-karat [karat]="k" /> {{ r.rate | money }}</span>
            }
          }
        </a>
        <a
          class="backup"
          [class.late]="lateBackups().length"
          [routerLink]="store.can('SETTINGS_EDIT') ? '/settings' : '/today'"
          [queryParams]="store.can('SETTINGS_EDIT') ? { tab: 'backup' } : {}"
        >
          <app-icon name="backup" />
          @if (lateBackups().length) {
            Backup late: {{ lateBackups().join(', ') }}
          } @else {
            Backed up {{ lastBackup() | date: 'd MMM, h:mm a' }}
          }
        </a>
      </div>
      <main><router-outlet /></main>
    </div>

    <app-approval-dialog />
    <app-print-preview />
    <div #toasts class="toasts" popover="manual" aria-live="polite">
      @if (ui.toast(); as t) {
        <div [class.bad]="t.error">
          {{ t.text }}
          <button type="button" aria-label="Dismiss" (click)="ui.toast.set(null)">
            <app-icon name="close" />
          </button>
        </div>
      }
    </div>
  `,
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly store = inject(PosStore);
  protected readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly toasts = viewChild.required<ElementRef<HTMLElement>>('toasts');
  protected readonly karats = KARATS;
  protected readonly counter = COUNTER;
  protected readonly office = computed(() =>
    OFFICE.filter((i) => !i.needs || this.store.can(i.needs)),
  );
  protected readonly menuOpen = signal(false);
  protected readonly lookup = signal('');

  protected readonly lateBackups = computed(() =>
    this.store
      .backupStatus()
      .filter((b) => b.late)
      .map((b) => ({ LOCAL: 'computer', USB: 'pen drive', CLOUD: 'cloud' })[b.target]),
  );
  protected readonly lastBackup = computed(
    () =>
      this.store
        .backupStatus()
        .map((b) => b.last?.at ?? '')
        .sort()
        .at(-1) ?? '',
  );

  constructor() {
    // Shown again for each message so it sits above any dialog that is open.
    afterRenderEffect(() => {
      const box = this.toasts().nativeElement;
      box.hidePopover();
      if (this.ui.toast()) box.showPopover();
    });
  }

  protected find() {
    const text = this.lookup().trim().toUpperCase();
    if (!text) return;
    const number = text.split('-').at(-1)!.replace(/\D/g, '').padStart(6, '0');
    const matches = (no: string) => no === text || no.endsWith(`-${number}`);
    const { jobs, sales } = this.store.data();
    const job = text.startsWith('S') ? undefined : jobs.findLast((j) => matches(j.no));
    const sale = text.startsWith('J') ? undefined : sales.findLast((s) => matches(s.no));
    if (job) this.router.navigate(['/jobs', job.id]);
    else if (sale) this.router.navigate(['/bills'], { queryParams: { open: sale.id } });
    else {
      this.ui.notify(`No job or bill has the number ${text}.`, true);
      return;
    }
    this.lookup.set('');
  }

  protected async signOut() {
    await this.store.logout();
    this.router.navigate(['/login']);
  }
}
