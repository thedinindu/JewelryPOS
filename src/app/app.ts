import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UiService } from './core/ui.service';
import { PrintSheet } from './shared/documents';

@Component({
  selector: 'app-root',
  imports: [PrintSheet, RouterOutlet],
  template: `
    <router-outlet />
    <app-print-sheet class="print-area" [doc]="ui.printing()" />
  `,
})
export class App {
  protected readonly ui = inject(UiService);
}
