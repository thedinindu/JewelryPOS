import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { daysBetween, refunded } from '../core/calc';
import { Job, JobStatus } from '../core/models';
import { PosStore } from '../core/pos-store';
import { MoneyPipe } from '../shared/numbers';

const TABS: { status: JobStatus; label: string }[] = [
  { status: 'OPEN', label: 'Open' },
  { status: 'COMPLETED', label: 'Completed' },
  { status: 'CANCELLED', label: 'Cancelled' },
];

@Component({
  selector: 'app-jobs',
  imports: [DatePipe, FormsModule, MoneyPipe, RouterLink],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Jobs</h1>
          <p>Open a job when its paper comes back, to enter prices and take payment.</p>
        </div>
        <a class="btn primary" routerLink="/new-job">New job order</a>
      </div>
      @if (late()) {
        <p class="notice">
          {{ late() }} {{ late() === 1 ? 'job has' : 'jobs have' }} been open for
          {{ store.settings().openJobWarnDays }} days or more. Check with the customer.
        </p>
      }
      <section class="panel">
        <div class="tabs">
          @for (t of tabs; track t.status) {
            <button
              type="button"
              [attr.aria-pressed]="status() === t.status"
              (click)="status.set(t.status)"
            >
              {{ t.label }} ({{ counts()[t.status] }})
            </button>
          }
        </div>
        <div class="toolbar body">
          <input
            class="input grow"
            type="search"
            placeholder="Job no., customer or phone"
            aria-label="Find jobs"
            [(ngModel)]="query"
          />
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Job no.</th>
                <th>Customer</th>
                <th>Work</th>
                <th>Received</th>
                @switch (status()) {
                  @case ('OPEN') {
                    <th>Open for</th>
                    <th></th>
                  }
                  @case ('COMPLETED') {
                    <th>Completed</th>
                    <th class="num">Total (Rs.)</th>
                  }
                  @case ('CANCELLED') {
                    <th>Cancelled</th>
                    <th>Reason</th>
                  }
                }
              </tr>
            </thead>
            <tbody>
              @for (j of jobs(); track j.id) {
                <tr>
                  <td class="nowrap">
                    <a [routerLink]="['/jobs', j.id]">{{ j.no }}</a>
                  </td>
                  <td>
                    {{ store.customerName(j.customerId) }}
                    <span class="sub">{{ store.customers().get(j.customerId)?.phone }}</span>
                  </td>
                  <td>
                    @for (i of j.items; track i.id) {
                      <div>
                        {{ i.description }}<span class="muted">: {{ servicesOf(i) }}</span>
                      </div>
                    }
                  </td>
                  <td class="nowrap">{{ j.at | date: 'd MMM, h:mm a' }}</td>
                  @switch (status()) {
                    @case ('OPEN') {
                      <td>
                        <span class="tag" [class.warn]="age(j) >= store.settings().openJobWarnDays">
                          {{ age(j) === 0 ? 'Today' : age(j) === 1 ? '1 day' : age(j) + ' days' }}
                        </span>
                      </td>
                      <td class="num">
                        <a class="btn small" [routerLink]="['/jobs', j.id]">Enter prices</a>
                      </td>
                    }
                    @case ('COMPLETED') {
                      <td class="nowrap">{{ j.completed?.at | date: 'd MMM, h:mm a' }}</td>
                      <td class="num">
                        {{ j.total | money }}
                        @if (refunded(j.refunds); as amount) {
                          <span class="sub">{{ amount | money }} refunded</span>
                        }
                      </td>
                    }
                    @case ('CANCELLED') {
                      <td class="nowrap">{{ j.cancelled?.at | date: 'd MMM, h:mm a' }}</td>
                      <td>{{ j.cancelled?.reason }}</td>
                    }
                  }
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="empty">
                    {{ query() ? 'No job matches your search.' : 'No jobs here.' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class JobsPage {
  protected readonly store = inject(PosStore);
  protected readonly tabs = TABS;
  protected readonly refunded = refunded;
  protected readonly status = signal<JobStatus>('OPEN');
  protected readonly query = signal('');

  protected readonly counts = computed(() => {
    const out: Record<JobStatus, number> = { OPEN: 0, COMPLETED: 0, CANCELLED: 0 };
    for (const j of this.store.data().jobs) out[j.status]++;
    return out;
  });
  protected readonly late = computed(
    () =>
      this.store.openJobs().filter((j) => this.age(j) >= this.store.settings().openJobWarnDays)
        .length,
  );
  protected readonly jobs = computed(() => {
    const q = this.query().trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const list = this.store.data().jobs.filter((j) => {
      if (j.status !== this.status()) return false;
      const c = this.store.customers().get(j.customerId);
      return (
        `${j.no} ${c?.name} ${c?.business}`.toLowerCase().includes(q) ||
        (!!digits && !!c && c.phone.replace(/\D/g, '').includes(digits))
      );
    });
    // Oldest open jobs first, because those need chasing.
    return this.status() === 'OPEN' ? list : list.reverse();
  });

  protected age(job: Job) {
    return daysBetween(job.at, this.store.now());
  }
  protected servicesOf(item: Job['items'][number]) {
    return item.services.map((s) => s.name).join(', ');
  }
}
