import { Component, computed, input } from '@angular/core';
import { Karat } from '../core/models';

const ICONS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  sale: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  job: 'M9 4h6v3H9zM7 5H5v16h14V5h-2M9 12h6M9 16h4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  bills: 'M7 3h12v14H7zM5 7H4v14h11v-1M10 7h6M10 11h6',
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.500-6 6-6s6 2.500 6 6M16 4.500a3.500 3.500 0 0 1 0 6.500M17.500 14.500c2 .8 3.500 2.700 3.500 5.500',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  rate: 'M4 17l5-6 4 3 7-9M15 5h5v5',
  report: 'M5 20V10M12 20V4M19 20v-7',
  settings:
    'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.500-7 8-7s8 3 8 7',
  backup:
    'M4 6c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3zM4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3',
  menu: 'M4 7h16M4 12h16M4 17h16',
  check: 'M5 13l4 4L19 7',
} as const;
export type IconName = keyof typeof ICONS;

@Component({
  selector: 'app-icon',
  template: `<svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="path()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => ICONS[this.name()]);
}

/** Karat mark, coloured like the alloy it stands for. */
@Component({
  selector: 'app-karat',
  template: `{{ karat() }}`,
  host: { '[class]': '"k" + karat()' },
  styles: `
    :host {
      display: inline-block;
      padding: 1px 6px;
      border: 1px solid rgb(90 60 0 / 0.28);
      border-radius: 3px;
      color: #3d2a00;
      font-size: 0.8rem;
      font-weight: 700;
      line-height: 1.4;
    }
    :host(.k24K) {
      background: #f2b929;
    }
    :host(.k22K) {
      background: #f3cb62;
    }
    :host(.k21K) {
      background: #f5d88b;
    }
    :host(.k18K) {
      background: #f3e4bd;
    }
  `,
})
export class KaratMark {
  readonly karat = input.required<Karat>();
}
