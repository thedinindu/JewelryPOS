import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { rateFor } from '../core/calc';
import { Cents, KARATS, Karat } from '../core/models';
import { PosStore, errorText } from '../core/pos-store';
import { UiService } from '../core/ui.service';
import { KaratMark } from '../shared/icon';
import { MoneyPipe, NumInput } from '../shared/numbers';

@Component({
  selector: 'app-rates',
  imports: [DatePipe, FormsModule, KaratMark, MoneyPipe, NumInput],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Gold rates</h1>
          <p>
            Price per gram. A new rate applies to new bills only, never to bills already printed.
          </p>
        </div>
      </div>
      @if (store.ratesAreStale()) {
        <p class="notice">Today’s rate is not set yet. Sales use the last rate until it is.</p>
      }
      <section class="panel">
        <header>
          <h2>Rate for {{ store.now() | date: 'd MMMM y' }}</h2>
        </header>
        <form class="body" (ngSubmit)="save()">
          <div class="rates">
            @for (k of karats; track k) {
              <label class="field">
                <span><app-karat [karat]="k" /></span>
                <input
                  class="input num"
                  appNum="money"
                  [name]="k"
                  [disabled]="!store.canSetRate()"
                  [ngModel]="draft()[k]"
                  (ngModelChange)="change(k, $event)"
                />
                <small>Last: {{ store.rates()[k]?.rate | money }}</small>
              </label>
            }
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          @if (store.canSetRate()) {
            <div class="actions">
              <button type="button" class="btn" [disabled]="!draft()['24K']" (click)="fromPure()">
                Work out from the 24K rate
              </button>
              <button type="submit" class="btn primary">Save today’s rate</button>
            </div>
          } @else {
            <p class="muted">Only an admin can set the rate.</p>
          }
        </form>
      </section>
      <section class="panel">
        <header><h2>Past rates</h2></header>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Date</th>
                @for (k of karats; track k) {
                  <th class="num">{{ k }}</th>
                }
                <th>Set by</th>
              </tr>
            </thead>
            <tbody>
              @for (d of days(); track d.date) {
                <tr>
                  <td class="nowrap">{{ d.date | date: 'EEE, d MMM y' }}</td>
                  @for (r of d.rates; track $index) {
                    <td class="num">{{ r?.rate | money }}</td>
                  }
                  <td>{{ store.userName(d.by) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: `
    .rates {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 18px;
    }
    .rates .input {
      min-height: 50px;
      font-size: 1.3rem;
      font-weight: 600;
    }
    .actions,
    form > .muted,
    .error {
      margin-top: 18px;
    }
  `,
})
export class RatesPage {
  protected readonly store = inject(PosStore);
  private readonly ui = inject(UiService);
  protected readonly karats = KARATS;
  protected readonly error = signal('');
  protected readonly draft = signal(
    Object.fromEntries(KARATS.map((k) => [k, this.store.rates()[k]?.rate ?? null])) as Record<
      Karat,
      Cents | null
    >,
  );

  protected readonly days = computed(() => {
    const all = this.store.data().goldRates;
    return [...new Set(all.map((r) => r.date))]
      .sort()
      .reverse()
      .slice(0, 30)
      .map((date) => ({
        date,
        rates: KARATS.map((k) => rateFor(all, k, date)),
        by: all.findLast((r) => r.date === date)!.by,
      }));
  });

  protected change(karat: Karat, rate: Cents | null) {
    this.draft.update((d) => ({ ...d, [karat]: rate }));
  }

  /** Rounds each karat to the nearest Rs. 10. */
  protected fromPure() {
    const pure = this.draft()['24K'];
    if (!pure) return;
    this.draft.update((d) => {
      const next = { ...d };
      for (const k of KARATS) {
        if (k !== '24K') next[k] = Math.round((pure * parseInt(k, 10)) / 24 / 1000) * 1000;
      }
      return next;
    });
  }

  protected async save() {
    this.error.set('');
    const draft = this.draft();
    const missing = KARATS.find((k) => !draft[k]);
    if (missing) {
      this.error.set(`Enter a rate for ${missing}.`);
      return;
    }
    try {
      await this.store.run((api) => api.saveRates(draft as Record<Karat, Cents>));
      this.ui.notify('Today’s gold rate saved.');
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
