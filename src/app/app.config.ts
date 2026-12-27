import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';

import { routes } from './app.routes';
import { PosApi } from './core/pos-api';
import { PosStore } from './core/pos-store';
import { MockPosApi } from './mock/mock-pos-api';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Hash URLs let the prototype run on any static host or in a subfolder.
    provideRouter(routes, withComponentInputBinding(), withHashLocation()),
    // Swap MockPosApi for an HTTP implementation to connect the Go backend.
    { provide: PosApi, useClass: MockPosApi },
    provideAppInitializer(() => inject(PosStore).init()),
  ],
};
