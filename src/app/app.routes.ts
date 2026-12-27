import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Permission } from './core/models';
import { PosStore } from './core/pos-store';
import { Shell } from './layout/shell';
import { Login } from './pages/login';

const signedIn: CanActivateFn = () =>
  !!inject(PosStore).user() || inject(Router).createUrlTree(['/login']);

const allowed =
  (permission: Permission): CanActivateFn =>
  () =>
    inject(PosStore).can(permission) || inject(Router).createUrlTree(['/today']);

export const routes: Routes = [
  { path: 'login', component: Login },
  {
    path: '',
    component: Shell,
    canActivate: [signedIn],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'today' },
      { path: 'today', loadComponent: () => import('./pages/today').then((m) => m.Today) },
      { path: 'sale', loadComponent: () => import('./pages/sale').then((m) => m.SalePage) },
      { path: 'new-job', loadComponent: () => import('./pages/new-job').then((m) => m.NewJobPage) },
      { path: 'jobs', loadComponent: () => import('./pages/jobs').then((m) => m.JobsPage) },
      { path: 'jobs/:id', loadComponent: () => import('./pages/job').then((m) => m.JobPage) },
      { path: 'bills', loadComponent: () => import('./pages/bills').then((m) => m.BillsPage) },
      {
        path: 'customers',
        loadComponent: () => import('./pages/customers').then((m) => m.CustomersPage),
      },
      { path: 'rates', loadComponent: () => import('./pages/rates').then((m) => m.RatesPage) },
      {
        path: 'inventory',
        canActivate: [allowed('INVENTORY_EDIT')],
        loadComponent: () => import('./pages/inventory').then((m) => m.InventoryPage),
      },
      {
        path: 'reports',
        canActivate: [allowed('REPORT_VIEW')],
        loadComponent: () => import('./pages/reports').then((m) => m.ReportsPage),
      },
      {
        path: 'settings',
        canActivate: [allowed('SETTINGS_EDIT')],
        loadComponent: () => import('./pages/settings').then((m) => m.SettingsPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
