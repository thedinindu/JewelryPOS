import {
  Directive,
  ElementRef,
  Pipe,
  PipeTransform,
  forwardRef,
  inject,
  input,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { fmtGrams, fmtMoney, fmtQty, formatScaled, parseScaled } from '../core/calc';
import { Unit } from '../core/models';

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform = (cents: number | null | undefined) => (cents == null ? '' : fmtMoney(cents));
}

@Pipe({ name: 'grams' })
export class GramsPipe implements PipeTransform {
  transform = (mg: number | null | undefined) => (mg == null ? '' : `${fmtGrams(mg)} g`);
}

@Pipe({ name: 'qty' })
export class QtyPipe implements PipeTransform {
  transform = (qty: number, unit: Unit) => fmtQty(qty, unit);
}

const DECIMALS = { money: 2, grams: 3, percent: 2, count: 0 } as const;

/**
 * Number box bound to whole base units: cents, milligrams, basis points or a count.
 * An empty or unfinished entry is `null`.
 */
@Directive({
  selector: 'input[appNum]',
  host: {
    inputmode: 'decimal',
    autocomplete: 'off',
    '(input)': 'typed()',
    '(blur)': 'left()',
    '(focus)': 'el.select()',
  },
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => NumInput), multi: true }],
})
export class NumInput implements ControlValueAccessor {
  readonly appNum = input.required<keyof typeof DECIMALS>();
  protected readonly el: HTMLInputElement = inject(ElementRef).nativeElement;
  private value: number | null = null;
  private changed: (value: number | null) => void = () => {};
  private touched: () => void = () => {};

  private show() {
    const kind = this.appNum();
    this.el.value =
      this.value == null
        ? ''
        : formatScaled(this.value, DECIMALS[kind], kind === 'percent' ? 0 : DECIMALS[kind]);
  }

  protected typed() {
    const decimals = DECIMALS[this.appNum()];
    const [whole, ...rest] = this.el.value.replace(/[^\d.,]/g, '').split('.');
    const text = rest.length && decimals ? `${whole}.${rest.join('').slice(0, decimals)}` : whole;
    if (text !== this.el.value) this.el.value = text;
    this.value = parseScaled(text, decimals);
    this.changed(this.value);
  }

  protected left() {
    this.show();
    this.touched();
  }

  writeValue(value: number | null) {
    this.value = value;
    this.show();
  }
  registerOnChange(fn: (value: number | null) => void) {
    this.changed = fn;
  }
  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }
  setDisabledState(disabled: boolean) {
    this.el.disabled = disabled;
  }
}
