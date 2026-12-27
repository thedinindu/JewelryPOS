# NJSS Jewelry POS: UI prototype

Clickable Angular prototype of the jewelry shop system described in
[the requirements](../Jewelry-Shop-System-Requirements.md) and
[the design](../Jewelry-Shop-System-Design.md). It has no server. Sample data and the business
rules run in the browser, and changes are kept in that browser's local storage.

## Run it

```
npm install
npm start
```

Open http://localhost:4200. If `npm install` stops with `edgesOut` (a bug in npm 10), use
`npx npm@11 install`.

| User    | Role    | PIN  |
| ------- | ------- | ---- |
| Dinusha | Cashier | 1111 |
| Kamal   | Admin   | 1234 |

**Settings > Backup** (admin) has controls to pretend a pen drive is plugged in, to go offline, and
to reset the sample data.

## Put it online for review

```
npm run build
```

Upload everything in `dist/pos-ui/browser` to any static host. It also works in a subfolder and
needs no server rules. Each reviewer gets their own copy of the sample data.

## Check it

```
npm test -- --watch=false
```

## How it is organised

| Folder           | What is in it                                                               |
| ---------------- | --------------------------------------------------------------------------- |
| `src/app/core`   | Data types, price and refund calculations, the `PosApi` contract, app state |
| `src/app/mock`   | Sample data, the business rules standing in for the server, demo controls   |
| `src/app/shared` | Payment, customer picker, approval, printed documents                       |
| `src/app/pages`  | One file per screen                                                         |

Money is a whole number of **cents** and weight a whole number of **milligrams**. Percentages are
hundredths of a percent. The Go API should use `int64` for all three.

## Connect the Go backend

Every screen goes through the abstract class in `src/app/core/pos-api.ts`.

1. Write an `HttpPosApi` that extends `PosApi`, with one HTTP call per method. A failed call should
   reject with an `Error` whose message can be shown to the user.
2. In `src/app/app.config.ts`, use it in place of `MockPosApi`.
3. Delete `src/app/mock`, then remove `LoginHint` from `login.ts` and `DeviceSimulator` from
   `settings.ts`.

`src/app/mock/engine.ts` and its tests are a working description of the rules the Go server must
enforce itself: permissions, approvals, stock, discounts, credit limits, refunds and rounding.

Things to change at that point:

- `load()` returns everything at once. That suits sample data, but the real API should page bills,
  jobs and stock history.
- `verifyApprover` returns the admin's id. The server should return a short-lived approval token.
- Restoring a backup only shows the steps. It does not change any data.
