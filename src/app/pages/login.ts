import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { PosStore, errorText } from '../core/pos-store';
import { LoginHint } from '../mock/prototype-tools';

@Component({
  selector: 'app-login',
  imports: [FormsModule, LoginHint],
  template: `
    <main>
      <h1>{{ store.settings().shopName }}</h1>
      <p>Who is using the till?</p>
      <form (ngSubmit)="signIn()">
        <div class="people" role="group" aria-label="User">
          @for (u of users(); track u.id) {
            <button
              type="button"
              [attr.aria-pressed]="u.id === userId()"
              (click)="choose(u.id, pinBox)"
            >
              <strong>{{ u.name }}</strong>
              <span>{{ u.role === 'ADMIN' ? 'Admin' : 'Cashier' }}</span>
            </button>
          }
        </div>
        <label class="field">
          <span>PIN</span>
          <input
            #pinBox
            class="input pin"
            name="pin"
            type="password"
            inputmode="numeric"
            autocomplete="off"
            maxlength="6"
            [(ngModel)]="pin"
          />
        </label>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <button type="submit" class="btn primary large wide">Sign in</button>
      </form>
      <app-login-hint />
    </main>
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      min-height: 100dvh;
      padding: 24px;
      background: var(--night);
    }
    main {
      width: min(440px, 100%);
      padding: 30px;
      border-top: 5px solid #e0b040;
      border-radius: 8px;
      background: var(--surface);
    }
    h1 + p {
      margin: 6px 0 20px;
      color: var(--muted);
    }
    form {
      display: grid;
      gap: 16px;
    }
    .people {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
    }
    .people button {
      display: flex;
      flex-direction: column;
      padding: 12px 14px;
      border: 2px solid var(--line);
      border-radius: 8px;
      background: var(--surface);
      text-align: left;
      cursor: pointer;
    }
    .people button:hover {
      border-color: var(--brand);
    }
    .people button[aria-pressed='true'] {
      border-color: var(--brand);
      background: var(--brand-soft);
    }
    .people span {
      color: var(--muted);
      font-size: 0.9rem;
    }
    .pin {
      min-height: 50px;
      font-size: 1.4rem;
      letter-spacing: 0.3em;
    }
  `,
})
export class Login {
  protected readonly store = inject(PosStore);
  private readonly router = inject(Router);
  protected readonly users = computed(() => this.store.data().users.filter((u) => u.active));
  protected readonly userId = signal(
    this.users().find((u) => u.role === 'CASHIER')?.id ?? this.users()[0]?.id ?? '',
  );
  protected readonly pin = signal('');
  protected readonly error = signal('');

  protected choose(id: string, pinBox: HTMLInputElement) {
    this.userId.set(id);
    this.pin.set('');
    this.error.set('');
    pinBox.focus();
  }

  protected async signIn() {
    try {
      await this.store.login(this.userId(), this.pin());
      this.router.navigate(['/today']);
    } catch (e) {
      this.pin.set('');
      this.error.set(errorText(e));
    }
  }
}
