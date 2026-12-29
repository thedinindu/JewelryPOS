import { Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { creditPart, refunded, sumBy } from '../core/calc';
import { Job, JobItem, PAY_LABEL, SaleLine } from '../core/models';
import { PosStore } from '../core/pos-store';
import { PrintDoc, UiService } from '../core/ui.service';
import { Dialog } from './dialog';
import { Icon } from './icon';
import { GramsPipe, MoneyPipe, QtyPipe } from './numbers';

const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  J: 'nnnnwwwnn',
  S: 'nnwnnnwwn',
  '-': 'nwnnnnwnw',
  '*': 'nwnnwnwnn',
};

/** Code 39 barcode, readable by any ordinary scanner when the paper comes back. */
@Component({
  selector: 'app-barcode',
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + code().width + ' 10'"
      preserveAspectRatio="none"
      role="img"
      [attr.aria-label]="'Barcode ' + value()"
    >
      <path [attr.d]="code().path" />
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      shape-rendering: crispEdges;
    }
  `,
})
export class Barcode {
  readonly value = input.required<string>();
  protected readonly code = computed(() => {
    let x = 0;
    let path = '';
    for (const char of `*${this.value()}*`) {
      [...CODE39[char]].forEach((size, i) => {
        const w = size === 'w' ? 3 : 1;
        if (i % 2 === 0) path += `M${x} 0h${w}v10h-${w}z`;
        x += w;
      });
      x += 1;
    }
    return { path, width: x - 1 };
  });
}

interface JobRow {
  no: number;
  item: JobItem;
  /** False for the second and later services of the same item. */
  first: boolean;
  service: string;
  needsCertificate: boolean;
  certificate: string;
  price: number | null;
}
interface SaleRow {
  no: number;
  line: SaleLine;
}

/** Heights in millimetres, matching the sizes in documents.scss. */
const LINE_MM = 4.4;
const SMALL_LINE_MM = 3.7;
const CELL_PADDING_MM = 2.3;
/** Room left on one half sheet for the table rows and whatever follows them. */
const JOB_SPACE_MM = 74;
const SALE_SPACE_MM = 95;

const lineCount = (text: string, perLine: number) => Math.ceil(text.length / perLine);

/** Splits rows over half sheets, always leaving room for the totals after the last row. */
function paginate<T>(rows: T[], height: (row: T) => number, space: number, footer: number): T[][] {
  const pages: T[][] = [[]];
  let used = 0;
  for (const row of rows) {
    if (used + height(row) > space && pages.at(-1)!.length) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(row);
    used += height(row);
  }
  const last = pages.at(-1)!;
  if (used + footer > space && last.length > 1) {
    const moved = [last.pop()!];
    let room = space - footer - height(moved[0]);
    while (last.length > 1 && height(last.at(-1)!) <= room) {
      room -= height(last.at(-1)!);
      moved.unshift(last.pop()!);
    }
    pages.push(moved);
  }
  return pages;
}
/** A4 sheets perforated across the middle: each half is one copy. */
@Component({
  selector: 'app-print-sheet',
  imports: [Barcode, DatePipe, GramsPipe, MoneyPipe, QtyPipe],
  template: `
    @if (doc(); as d) {
      @for (page of sheets(); track $index; let pageNo = $index; let last = $last) {
        <div class="sheet">
          @for (copy of copies(); track copy) {
            <section class="half">
              @if (d.reprint) {
                <div class="reprint">REPRINT</div>
              }
              <header>
                <div>
                  <strong class="shop">{{ store.settings().shopName }}</strong>
                  <div>{{ store.settings().shopAddress }}</div>
                  <div>Tel: {{ store.settings().shopPhone }}</div>
                </div>
                <div class="title">
                  <strong>{{ title() }}</strong>
                  @if (copy) {
                    <span class="copy">{{ copy }}</span>
                  }
                  @if (sheets().length > 1) {
                    <span>Page {{ pageNo + 1 }} of {{ sheets().length }}</span>
                  }
                </div>
              </header>

              @if (d.kind === 'SALE') {
                <div class="meta">
                  <div>
                    <b>Bill no. {{ d.sale.no }}</b>
                    <span>{{ d.sale.at | date: 'd MMM y, h:mm a' }}</span>
                  </div>
                  <div>
                    <span>Customer: {{ store.customerName(d.sale.customerId) }}</span>
                    <span>Cashier: {{ store.userName(d.sale.by) }}</span>
                  </div>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th class="w-no">#</th>
                      <th>Item</th>
                      <th class="w-k">Karat</th>
                      <th class="r">Weight / qty</th>
                      <th class="r">Rate</th>
                      <th class="r">Making</th>
                      <th class="r">Amount (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of saleRows(page); track r.no) {
                      @let l = r.line;
                      <tr>
                        <td>{{ r.no }}</td>
                        <td>{{ l.name }}</td>
                        <td>{{ l.karat }}</td>
                        <td class="r">{{ l.qty | qty: l.unit }}</td>
                        <td class="r">{{ l.rate | money }}</td>
                        <td class="r">{{ l.making ? (l.making | money) : '' }}</td>
                        <td class="r">{{ l.amount | money }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                @if (last) {
                  <div class="foot">
                    <div class="grow">
                      <p>{{ store.settings().billFooter }}</p>
                      @if (d.sale.status === 'VOID') {
                        <p>
                          <b>VOID. {{ d.sale.voided?.reason }}</b>
                        </p>
                      }
                      @for (r of d.sale.refunds; track r.id) {
                        <p>
                          Returned {{ r.at | date: 'd MMM y' }}: Rs. {{ r.cash + r.credit | money }}
                        </p>
                      }
                    </div>
                    <dl>
                      @if (d.sale.discount || d.sale.rounding) {
                        <dt>Subtotal</dt>
                        <dd>{{ d.sale.subtotal | money }}</dd>
                      }
                      @if (d.sale.discount) {
                        <dt>Discount</dt>
                        <dd>-{{ d.sale.discount | money }}</dd>
                      }
                      @if (d.sale.rounding) {
                        <dt>Rounding</dt>
                        <dd>{{ d.sale.rounding | money }}</dd>
                      }
                      <dt class="total">Total</dt>
                      <dd class="total">{{ d.sale.total | money }}</dd>
                      @for (p of paid(); track p.label) {
                        <dt>{{ p.label }}</dt>
                        <dd>{{ p.amount | money }}</dd>
                      }
                      @if (d.sale.change) {
                        <dt>Change</dt>
                        <dd>{{ d.sale.change | money }}</dd>
                      }
                    </dl>
                  </div>
                }
              } @else {
                <div class="meta job">
                  <div>
                    <b class="job-no">Job no. {{ d.job.no }}</b>
                    <span>Received {{ d.job.at | date: 'd MMM y, h:mm a' }}</span>
                    @if (d.job.completed) {
                      <span>Completed {{ d.job.completed.at | date: 'd MMM y, h:mm a' }}</span>
                    }
                  </div>
                  <div>
                    @if (customer(); as c) {
                      <b class="name">{{ c.name }}</b>
                      <span class="business">{{ c.business }}</span>
                      <span>{{ c.phone }}</span>
                    }
                  </div>
                  <div class="code">
                    <app-barcode [value]="d.job.no" />
                    <strong class="status">{{ jobStatus() }}</strong>
                  </div>
                </div>
                <table class="job" [class.blank]="!d.job.completed">
                  <thead>
                    <tr>
                      <th class="w-no">#</th>
                      <th>Item</th>
                      <th class="w-k">Karat</th>
                      <th class="r w-wt">Weight</th>
                      <th class="w-sv">Service</th>
                      <th class="w-ct">Certificate no.</th>
                      <th class="r w-pr">Price (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of jobRows(page); track $index) {
                      @let named = r.first || $first;
                      <tr>
                        <td>{{ named ? r.no : '' }}</td>
                        <td>
                          @if (named) {
                            {{ r.item.description }}
                          }
                          @if (r.first && r.item.instructions) {
                            <small>{{ r.item.instructions }}</small>
                          }
                        </td>
                        <td>{{ named ? r.item.karat : '' }}</td>
                        <td class="r">{{ named ? (r.item.weight | grams) : '' }}</td>
                        <td>{{ r.service }}</td>
                        <td>
                          @if (r.needsCertificate || r.certificate) {
                            {{ r.certificate }}
                          } @else {
                            <span class="na">n/a</span>
                          }
                        </td>
                        <td class="r">{{ r.price | money }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                @if (last) {
                  <div class="foot">
                    <div class="grow">
                      <b>Notes</b>
                      @if (d.job.completed) {
                        <p>{{ d.job.notes || 'None' }}</p>
                        @for (r of d.job.refunds; track r.id) {
                          <p>
                            Refunded {{ r.at | date: 'd MMM y' }}: Rs.
                            {{ r.cash + r.credit | money }}
                          </p>
                        }
                      } @else {
                        <i></i><i></i><i></i><i></i>
                      }
                    </div>
                    @if (d.job.completed) {
                      <dl>
                        @if (d.job.discount || d.job.rounding) {
                          <dt>Subtotal</dt>
                          <dd>{{ d.job.subtotal | money }}</dd>
                        }
                        @if (d.job.discount) {
                          <dt>Discount</dt>
                          <dd>-{{ d.job.discount | money }}</dd>
                        }
                        @if (d.job.rounding) {
                          <dt>Rounding</dt>
                          <dd>{{ d.job.rounding | money }}</dd>
                        }
                        <dt class="total">Total</dt>
                        <dd class="total">{{ d.job.total | money }}</dd>
                        @for (p of paid(); track p.label) {
                          <dt>{{ p.label }}</dt>
                          <dd>{{ p.amount | money }}</dd>
                        }
                        @if (d.job.change) {
                          <dt>Change</dt>
                          <dd>{{ d.job.change | money }}</dd>
                        }
                      </dl>
                    } @else {
                      <dl>
                        <dt class="total">Total</dt>
                        <dd class="total box"></dd>
                      </dl>
                    }
                  </div>
                }
                <div class="sign">
                  <span>Customer signature</span>
                  @if (d.job.completed) {
                    <span>Cashier: {{ store.userName(d.job.completed.by) }}</span>
                  } @else {
                    <em>Bring this job order to the cashier for payment.</em>
                    <span>Received by: {{ store.userName(d.job.by) }}</span>
                  }
                </div>
              }
            </section>
          }
        </div>
      }
    }
  `,
  styleUrl: './documents.scss',
})
export class PrintSheet {
  protected readonly store = inject(PosStore);
  readonly doc = input.required<PrintDoc | null>();

  protected readonly title = computed(() => {
    const d = this.doc();
    if (d?.kind === 'SALE') return 'SALES BILL';
    return d?.job.completed ? 'JOB ORDER + INVOICE' : 'JOB ORDER';
  });

  protected readonly copies = computed(() => {
    const d = this.doc();
    if (d?.kind === 'SALE') {
      return this.store.settings().saleOfficeCopy ? ['CUSTOMER COPY', 'OFFICE COPY'] : [''];
    }
    return d?.job.completed
      ? ['ORIGINAL', 'OFFICE COPY']
      : ['CUSTOMER / WORKSHOP COPY', 'OFFICE COPY'];
  });

  protected readonly customer = computed(() => {
    const d = this.doc();
    return d?.kind === 'JOB' ? this.store.customers().get(d.job.customerId) : undefined;
  });

  protected readonly paid = computed(() => {
    const d = this.doc();
    if (!d) return [];
    const { payments, change } = d.kind === 'SALE' ? d.sale : d.job;
    return payments.map((p) => ({
      label: p.method === 'CREDIT' ? 'On credit' : `Paid: ${PAY_LABEL[p.method]}`,
      amount: p.method === 'CASH' ? p.amount + change : p.amount,
    }));
  });

  protected readonly jobStatus = computed(() => {
    const d = this.doc();
    if (d?.kind !== 'JOB') return '';
    if (d.job.status === 'CANCELLED') return 'CANCELLED';
    if (!d.job.completed) return 'UNPAID';
    if (d.job.refunds.length && refunded(d.job.refunds) === d.job.total) return 'REFUNDED';
    const credit = creditPart(d.job.payments);
    if (!credit) return 'PAID';
    return credit === sumBy(d.job.payments, (p) => p.amount) ? 'ON CREDIT' : 'PART PAID';
  });

  protected readonly sheets = computed<unknown[][]>(() => {
    const d = this.doc();
    if (!d) return [];
    const { discount, rounding, change } = d.kind === 'SALE' ? d.sale : d.job;
    const amounts =
      this.paid().length +
      (discount || rounding ? 1 : 0) +
      (discount ? 1 : 0) +
      (rounding ? 1 : 0) +
      (change ? 1 : 0);
    const totals = 10 + amounts * 5;
    const refunds = 5 * (d.kind === 'SALE' ? d.sale : d.job).refunds.length;

    if (d.kind === 'SALE') {
      const rows = d.sale.lines.map<SaleRow>((line, i) => ({ no: i + 1, line }));
      const height = (r: SaleRow) => CELL_PADDING_MM + LINE_MM * lineCount(r.line.name, 36);
      return paginate(rows, height, SALE_SPACE_MM, Math.max(totals, 10 + refunds));
    }
    const height = (r: JobRow) => {
      const item =
        lineCount(r.item.description, 27) * LINE_MM +
        (r.first ? lineCount(r.item.instructions, 32) * SMALL_LINE_MM : 0);
      const certificate = lineCount(r.certificate, 12) * LINE_MM;
      const content = CELL_PADDING_MM + Math.max(item, certificate, LINE_MM);
      return d.job.completed ? content : Math.max(content, 8.5);
    };
    return paginate(this.rowsOf(d.job), height, JOB_SPACE_MM, Math.max(totals, 32 + refunds));
  });
  protected saleRows = (page: unknown[]) => page as SaleRow[];
  protected jobRows = (page: unknown[]) => page as JobRow[];

  private rowsOf(job: Job): JobRow[] {
    return job.items.flatMap((item, i) =>
      item.services.map((s, n) => ({
        no: i + 1,
        item,
        first: n === 0,
        service: s.name,
        needsCertificate: this.store.services().get(s.serviceId)?.needsCertificate ?? false,
        certificate: [s.certificateNo, s.testResult && `(${s.testResult})`]
          .filter(Boolean)
          .join(' '),
        price: s.price,
      })),
    );
  }
}
@Component({
  selector: 'app-print-preview',
  imports: [Dialog, Icon, MoneyPipe, PrintSheet],
  template: `
    @if (ui.printing(); as doc) {
      <app-dialog [title]="heading()" width="720px" (closed)="ui.printing.set(null)">
        <div class="paper">
          <app-print-sheet [doc]="doc" />
        </div>
        <div dialog-actions>
          @if (change(); as amount) {
            <strong class="hint change">Change to give: Rs. {{ amount | money }}</strong>
          } @else {
            <span class="muted hint">A4 paper, torn across the middle</span>
          }
          <button type="button" class="btn" (click)="ui.printing.set(null)">Close</button>
          <button type="button" class="btn primary" data-focus (click)="print()">
            <app-icon name="print" /> {{ printed() ? 'Print again' : 'Print' }}
          </button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .paper {
      margin: -20px;
      padding: 20px;
      background: #c9d3d6;
      overflow-x: auto;
    }
    app-print-sheet {
      display: block;
      width: max-content;
      margin: 0 auto;
      zoom: 0.84;
    }
    .hint {
      margin-right: auto;
      align-self: center;
      font-size: 0.9rem;
    }
    .change {
      padding: 6px 12px;
      border-radius: var(--radius);
      background: var(--ok-soft);
      color: #14552f;
      font-size: 1.15rem;
    }
    @media (max-width: 720px) {
      app-print-sheet {
        zoom: 0.44;
      }
    }
  `,
})
export class PrintPreview {
  protected readonly ui = inject(UiService);
  protected readonly printed = signal(false);

  protected readonly change = computed(() => {
    const doc = this.ui.printing();
    if (!doc || doc.reprint) return 0;
    return doc.kind === 'SALE' ? doc.sale.change : doc.job.change;
  });

  protected readonly heading = computed(() => {
    const doc = this.ui.printing();
    if (!doc) return '';
    const no = doc.kind === 'SALE' ? doc.sale.no : doc.job.no;
    const what =
      doc.kind === 'SALE' ? 'Sales bill' : doc.job.completed ? 'Job order + invoice' : 'Job order';
    return `${what} ${no}${doc.reprint ? ' (reprint)' : ''}`;
  });

  protected print() {
    window.print();
    this.printed.set(true);
  }
}
