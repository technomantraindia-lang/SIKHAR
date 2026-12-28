# Sikhar Fleet: Knowledge Map

This file is the single source of truth for how the application fits together.

**Rule for every change:** update this file first with the plan (section 11), make the change, then update the affected sections and mark the plan item done.

## 1. What the system does

Sikhar Fleet leases commercial cars to drivers. Admins manage vehicles, drivers, leases, invoices, wallets, maintenance, fuel, compliance and finance. Drivers use a separate portal to see their vehicle, wallet, invoices, documents, leave and support tickets. Rapido / Zaptric sends trip updates to a webhook, and the day's fares decide what a revenue-share driver owes Sikhar.

## 2. Architecture

```
Browser (React 19 SPA, Vite)
   |  src/services/api.js  (the only file that calls fetch)
   v
Production: Apache .htaccess -> public/api/index.php -> UNIX socket (SOCKET_PATH)
Local:      Vite dev server proxy /api -> http://localhost:5000
   v
Express 5 (server/app.js) -> boot gate -> auth -> storage middleware -> server/routes/*
   v                                                  |
server/data/*.json (working copy, atomic writes)      | after each successful change
   v                                                  v
Hydrated at start from ----------------------- MySQL admin_operational_snapshots
```

| Entry point | Used for |
|---|---|
| `server.js` | Production (PM2 on a UNIX socket, or Phusion Passenger) and `npm start` |
| `server/index.js` | Local development (`npm run dev`, `npm run server`) |
| `src/main.jsx` -> `src/App.jsx` | Frontend |

The PHP proxy buffers the whole response and does not decode chunked bodies. Always answer with a `Content-Length` (`res.json`, `res.sendFile`). Do not add streaming or compression middleware in Node.

## 3. Storage

JSON files are the working store. Each file is one "domain" and is copied whole into one row of `admin_operational_snapshots`. At start the MySQL copy overwrites the local file.

| Domain / file | Main content | Written by |
|---|---|---|
| `admin.json` | `admin` profile, password, `sessions[]` | auth |
| `drivers.json` | `drivers[]`: profile, `vehicle`, `todayVehicle`, `temporaryAssignment`, `wallet`, `deal`, `documents`, `kyc`, PIN, session | auth, drivers, rentals, assignments, escalations, fleet, compliance |
| `fleet.json` | `vehicles[]`, `categories[]` | fleet, drivers, rentals, assignments, escalations, maintenance |
| `leases.json` | `leases[]`, `leaves[]`, `summary` | rentals, drivers |
| `invoices.json` | `invoices[]`, `summary` | rentals, drivers |
| `assignments.json` | `activeAssignments[]`, `history[]` | assignments, escalations, drivers |
| `escalations.json` | `tickets[]`, `categories[]` | escalations, trips |
| `trips.json` (about 13,000 trips, 15-20 MB) | `trips[]`, `kpis` | Rapido webhook, trips |
| `trips-staging.json` | Staging webhook trips. Local only, never in MySQL | Rapido staging webhook |
| `rapido-login-hours.json` | `records[]` per phone and date | Rapido login-hours webhook |
| `maintenance.json` | `jobCards[]`, `stages[]` | maintenance, escalations |
| `fuel.json` | `chargingSessions[]`, `fuelLogs[]`, `partnerStations[]` | fuel |
| `compliance.json` | `documents[]`, `challans[]` | compliance |
| `dashboard.json` | Old sample figures, still returned by `GET /api/dashboard` next to `live` but not shown | dashboard |
| `options.json` | Local fallback for dropdown options | options |

Other MySQL tables: `finance_ledger_entries` (`server/routes/financeRoutes.js`, reports) and `admin_dropdown_options` (`server/routes/optionsRoutes.js`).

`requiresLiveDatabase()` is true when `REQUIRE_LIVE_DB=true`, `NODE_ENV=production` or `SOCKET_PATH` is set. A change that cannot reach MySQL is then rolled back and answered with 503.

## 4. Backend modules

| Route file | Mounted at | Endpoints |
|---|---|---|
| `authRoutes.js` | `/api/auth` | `POST /login`, `POST /logout` (ends this device's session), `GET /me`, `POST /driver/check-email`, `POST /driver/register`, `POST /driver/login`, `GET /driver/me` |
| `dashboardRoutes.js` | `/api/dashboard` | `GET /` (`live` = current figures), `GET /status` (vehicle counts and open alerts for the header), `POST /quick-action` |
| `fleetRoutes.js` | `/api/fleet` | `GET /`, `GET/POST /categories`, `PUT /categories/:id`, `GET/PUT/DELETE /vehicles/:id`, `POST /vehicles`, `POST /vehicles/bulk`, `PUT /vehicles/:id/status`, `POST /vehicles/:id/action` |
| `driverRoutes.js` | `/api/drivers` | `GET/POST /`, `GET /wallet-health`, `GET/PUT/DELETE /:id`, `POST /:id/reset-login`, `PUT /:id/status`, `/vehicle`, `/today-vehicle`, `/lease`, `/deal`, `POST /:id/leave`, `POST /:id/wallet/topup`, `/wallet/deduct`, `GET/POST /:id/documents`, `PUT/DELETE /:id/documents/:docId` |
| `assignmentRoutes.js` | `/api/assignments` | `GET/POST /`, `POST /:id/revert`, `POST /:id/extend` |
| `rentalRoutes.js` | `/api/rentals` | Leases: `GET/POST /leases`, `GET /leases/:id`, `POST /leases/:id/sign`, `/deposit`, `/activate`, `/end`, `/pay-escrow-wallet`. Invoices: `GET/POST /invoices`, `POST /invoices/:id/pay-wallet`, `/pay-direct`, `/waive`, `/pay-razorpay-demo`. Rapido: `GET /rapido-sharing`, `GET /rapido-dashboard`, `POST /rapido-sharing/generate-invoice`. Driver: `GET /driver-summary`. Leave: `GET/POST /leaves`, `POST /leaves/:id/approve`, `/reject`, `DELETE /leaves/:id` |
| `escalationRoutes.js` | `/api/escalations` | `GET/POST /`, `GET /available-swap-vehicles`, `GET/PUT /:id`, `POST /:id/notes`, `GET/POST /:id/messages`, `POST /:id/send-maintenance`, `/swap-vehicle`, `/resolve` |
| `tripRoutes.js` | `/api/trips` | `GET/POST /`, `POST /import`, `GET /:id`, `PATCH /:id/status`, `POST /:id/escalate` |
| `maintenanceRoutes.js` | `/api/maintenance` | `GET /`, `GET /:id`, `POST /job-cards`, `PATCH /:id/advance-stage`, `POST /:id/estimate`, `/qc`, `/bill`, `/payment`, `/release` |
| `fuelRoutes.js` | `/api/fuel` | `GET /`, `POST /session/start`, `/session/:id/stop`, `/session/:id/settle`, `POST /log`, `PUT /log/:id/verify` |
| `complianceRoutes.js` | `/api/compliance` | `GET /`, `POST /document`, `PUT /document/:id/renew`, `POST /challan`, `POST /challan/:id/pay`, `PUT /challan/:id/deduct-wallet` |
| `ocrRoutes.js` | `/api/ocr` | `POST /gemini`, `GET /status` |
| `optionsRoutes.js` | `/api/options` | `GET /`, `POST /` |
| `financeRoutes.js` | `/api/finance` | `GET /receivables`, `/customer-soa/:customerKey`, `/payables`, `/asset-financing`, `/reports/:reportType` |
| `rapidoRoutes.js` | `/api/v1/fleet`, `/staging/api/v1/fleet` | `PUT /on_order_status[/:orderId]` (also under `/prod`, `/staging`, `/stage`), `PUT/POST /login_hours` (also `/staging`), `GET /integration-status` |
| `server/app.js` | | `GET /api/health`, `GET /api/db-status` |

Shared code. Use these instead of writing another copy.

| File | Purpose |
|---|---|
| `server/app.js` | Builds the Express application for both entry points |
| `server/config/operationalStore.js` | Loads from MySQL at start; saves the files each request changed |
| `server/config/timezone.js` | Sets the process to India time |
| `server/middleware/auth.js` | Sessions, admin and driver access rules |
| `server/utils/jsonStore.js` | Atomic writes, cached reads, list of files changed by a request |
| `server/utils/ids.js` | Record numbers that do not repeat |
| `server/utils/dates.js` | IST calendar dates |
| `server/utils/driverMatch.js` | Phone, then ID, then name |
| `server/utils/plates.js` | Vehicle number comparison |
| `server/utils/wallet.js` | Dues, wallet deductions, invoice totals |
| `server/utils/sessions.js` | Hashing, session list, sign-in limit |
| `server/utils/compliance.js` | Document validity as of today |
| `server/utils/tickets.js` | Ticket creation, SLA countdown, counts |
| `server/utils/tripNormalization.js` | Trip status groups, trip display fields |

Two route files also export functions: `getLiveFleetState` (`fleetRoutes.js`) and `buildFinanceOverview` (`financeRoutes.js`), both used by `dashboardRoutes.js`. `syncAndExpireAssignments` (`assignmentRoutes.js`) runs in the 15-minute job.

## 5. Frontend modules

| Area | Files in `src/components` | Main API |
|---|---|---|
| Shell | `layout/`, `App.jsx` (hash routes, pages loaded on demand). Header search opens Fleet Control Tower with the text filled in | session helpers, dashboard/status |
| Login, landing | `auth/AdminLogin.jsx`, `landing/` | auth |
| Dashboards | `dashboard/ExecutiveDashboard.jsx`, `RapidoDashboardPage.jsx` | dashboard, rapido-dashboard |
| Fleet, vehicles | `fleet/`, `vehicles/` | fleet, assignments |
| Drivers | `drivers/` | drivers, documents, OCR |
| Leases, invoices, leave, Rapido sharing | `rentals/` | rentals |
| Wallets | `wallet/WalletHealthPage.jsx` | wallet-health, topup, deduct |
| Tickets | `escalations/` | escalations |
| Trips, workshop, fuel, compliance | `trips/`, `maintenance/`, `fuel/`, `compliance/` | same names |
| Finance | `finance/` | finance |
| Driver portal | `driver-portal/` | driver session only, see section 6 |

`auth/AuthPage.jsx` and `services/localStore.js` are not imported by the running application.

Helpers in `src/utils`: `escapeHtml.js` (print pages), `istDate.js`, `tripStatementCsv.js` (CSV import).

Every call goes through `apiFetch` in `src/services/api.js`. It adds the session, and a 401 with `SESSION_REQUIRED` sends the user to `/login`. The session is kept in `sessionStorage` when "remember me" is off.

Browser storage: `sikhar_admin_token`, `sikhar_admin_user`, `sikhar_driver_token`, `sikhar_driver_user`, `sikhar_active_route`, `sikhar_driver_active_route_<id>`, `sikhar_driver_selected_id`, `sikhar_driver_view_mode`, `sikhar_driver_lang`.

## 6. Sign-in and access

| Caller | Access |
|---|---|
| No session | Health, admin login, driver check / register / login, Rapido webhooks |
| Admin session | Everything |
| Driver session | Own profile, rental summary, invoices, invoice payment, documents (read), leave requests, own support tickets |

The token travels in `Authorization: Bearer` and also in `X-Sikhar-Session`, because PHP hosting can drop `Authorization`.

- Passwords, PINs and session tokens are stored as hashes. An older plain value is still accepted.
- Ten failed sign-ins in ten minutes block that account with 429.
- **New driver:** `check-email` looks for the email (or mobile number) in the driver list; if it is there and has no password, `register` sets one (6 to 72 characters) and signs the driver in. An account that already has a password answers 409.
- **Driver sign-in:** email or mobile number and password. PINs set before passwords existed still work and are stored as a password on the next sign-in. There is no OTP.
- **Forgotten password:** only an admin can clear it, with "Reset Password" on the driver page (`POST /api/drivers/:id/reset-login`). This also ends that driver's sessions.
- No response contains a password, PIN or session token hash.

## 7. Business rules

1. **Matching a driver to a record:** last 10 phone digits first, then driver ID, then name. Driver IDs have been reused, so an ID alone is not proof.
2. **Dates** are India time (IST, UTC+5:30).
3. **Fixed lease:** one invoice per billing step (day, week, month). The wallet is debited at once and any remainder becomes an outstanding due.
4. **Approved leave** waives that day's rent on fixed leases and refunds it if the wallet had paid.
5. **Rapido revenue share** uses the whole day's gross fare. Sikhar's share: up to 2,499: 80%; 2,500: 75%; 3,000: 72%; 3,500: 65%; 4,000 and above: 60%. A lease can carry its own slabs. No GST is added.
6. **Security deposit** creates an invoice with `source: 'escrow-deposit'`. Paying it activates the lease. A deposit is a liability, not revenue.
7. **Wallet top-up** settles the oldest dues first.
8. **A Rapido day stays open:** the invoice follows that day's trips. A later trip can raise or lower the total, because the slab applies to the whole day. If a paid total goes down, the difference is credited to the wallet. A finished trip is never reopened by a late update.
9. **Challan "deduct from wallet"** debits once; a repeat answers 409.
10. **Temporary vehicle ends:** the driver gets the original vehicle back, unless it was given to someone else.
11. **Dashboard figures:** revenue is P&L income by invoice date (no GST, deposits or waived bills). Collections are payments received on invoices, wallet payments included. Utilization is the share of registered vehicles that finished a trip that day.
12. **Vehicle in workshop:** the driver can be given a temporary swap vehicle; the lease continues.

## 8. Relationships

```
driver 1---* lease 1---* invoice *---1 driver.wallet (debits, dues)
lease  1---* leave ---> waives invoices of those dates
vehicle 1---1 active driver      vehicle 1---* job card, challan, document
driver 1---* ticket ---> job card (send-maintenance) and temporary assignment (swap)
trip (driverPhone, vehicleNumber) ---> daily revenue-share invoice
invoice, job card, fuel log ---> finance ledger and reports
```

A change to one of these usually has to touch the others: vehicle assignment (`drivers`, `fleet`, `assignments`, `leases`), invoice payment (`invoices`, `drivers`, `leases`), ticket resolution (`escalations`, `maintenance`, `fleet`, `drivers`, `assignments`).

## 9. Dependencies

Runtime: `express`, `cors`, `dotenv`, `mysql2`, `react`, `react-dom`, `leaflet`, `lucide-react`, `tesseract.js`, `canvas-confetti`. Development: `vite`, `@vitejs/plugin-react`, `oxlint`, `concurrently`, `docx`, `ssh2`. External services: MySQL, Rapido / Zaptric webhook, Gemini (optional OCR), OpenStreetMap tiles.

## 10. Environment variables

| Name | Purpose |
|---|---|
| `PORT`, `SOCKET_PATH` | Where the server listens |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL |
| `REQUIRE_LIVE_DB` | Refuse changes that cannot reach MySQL |
| `SKIP_OPERATIONAL_HYDRATION`, `MIGRATE_JSON_TO_SQL` | Start-up data control |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | OCR; model defaults to `gemini-3.8-flash` |
| `RAPIDO_API_KEY_PROD`, `RAPIDO_API_KEY_STAGE` | Webhook keys |
| `RAPIDO_ENFORCE_API_KEY` | `true` rejects webhook calls without a valid key. Off by default |
| `DEMO_PAYMENTS_ENABLED` | `false` switches off the demo Razorpay payment, which marks an invoice paid without taking money. On by default |

**Never start the server against the live database for a test.** The `.env` values point at the live MySQL, so `npm run dev` changes live records, and it restarts on every saved file, so half-finished code runs against them too. Use a separate development database. Use `npm test`, which works on a copy of the data and an unreachable database address.

## 11. Change plan

Status: `planned`, `done`, `decision` (needs the owner), `open` (known, not started).

| ID | Area | Problem and root cause | Change | Status |
|---|---|---|---|---|
| S1 | Security | No API checks who is calling | Session middleware, random hashed sessions, driver scope limited to own records | done |
| S2 | Security | Driver and admin responses contain PINs, passwords and session tokens | Remove secrets from every response | done |
| S3 | Security | Rapido keys printed in logs and shown by `integration-status` | Mask keys; optional enforcement | done |
| S4 | Security | Invoice print page inserts unescaped text | Escape values | done |
| D1 | Data | A crash during a write, or an unreadable file, can wipe data | Atomic writes; unreadable data stops the request | done |
| D2 | Data | The list of files saved to MySQL is per route and incomplete | Save exactly the files that the request changed | done |
| D3 | Data | Requests are accepted before start-up loading ends, so old local data can replace MySQL | Boot gate; no saving until loaded | done |
| D4 | Data | IDs built from the last digits of the clock can repeat | Shared ID generator | done |
| M1 | Money | Rapido invoice is created after the first trip and never updated | Keep the day's invoice in step with the trips | done |
| M2 | Money | Deposit recorded on the lease leaves its invoice open, so it is collected again | Settle both together | done |
| M3 | Money | Wallet payment can charge the wrong driver and reduces dues twice | Phone-first match, reduce once | done |
| M4 | Money | Escrow wallet payment writes an invalid due amount | Pass the paid amount | done |
| M5 | Money | Weekly and monthly leases that began before December are billed daily | Step from the lease start date | done |
| M6 | Money | Wallet deduction for an invoice leaves the due open | Update dues and payment history | done |
| M7 | Money | Driver summary applies one slab to all days together | Add up day by day | done |
| M8 | Money | Challan "deduct from wallet" does not deduct | Debit the wallet once | done |
| M9 | Finance | Deposits and waived invoices counted as revenue; dates shift by a day | Exclude them; use IST | done |
| B1 | Backend | Opening an unknown vehicle creates it | Answer 404 | done |
| B2 | Backend | Tickets raised from trips miss fields and later actions crash | Create complete tickets | done |
| B3 | Backend | Compliance status is frozen on the day of entry | Calculate on read | done |
| B4 | Backend | Releasing a vehicle leaves the fleet status at workshop | Update the fleet | done |
| B5 | Backend | Partial Rapido updates erase the fare and locations | Keep earlier values | done |
| P1 | Speed | Trips file is parsed again on every list request; invoices took 4.4 s | Cache by file version | done |
| P2 | Speed | All pages load in one 1.4 MB script | Load pages on demand | done |
| Q1 | Quality | Two copies of the server set-up; no tests | One `server/app.js`; `npm test` | done |
| E1 | Dashboard | The executive dashboard shows fixed August figures and ignores the data it loads | `GET /api/dashboard` adds `live`, worked out from fleet, trips, invoices, compliance and workshop records; the page shows only that | done |
| E2 | Header | Vehicle count, clock and alerts are fixed text; the search box does nothing | `GET /api/dashboard/status` every 2 minutes, real clock, search opens Fleet Control Tower | done |
| M10 | Money | A due was counted again when it was already in the open invoices | One outstanding total from `wallet.js` | done |
| M11 | Money | Rent text with commas or symbols was read as the wrong number | `parseRupees` | done |
| M12 | Money | A trip could be billed to two drivers through the shared vehicle | Match by phone first | done |
| M13 | Money | Manual invoices used made-up default values | Values must be given | done |
| B6 | Backend | After a temporary swap the driver could lose the original vehicle, or take one given to someone else | `restoreOriginalVehicle` for both expiry and return | done |
| B7 | Backend | SLA text was frozen and the ticket chat contained invented messages | Live countdown, real messages only | done |
| B8 | Backend | OCR used a model that has been shut down | `GEMINI_MODEL` with a current default | done |
| B9 | Backend | Trip import saved three invented trips into real data | Real CSV import that skips duplicates and incomplete rows | done |
| X1 | Security | The database password, SSH passwords and Rapido keys are in git | Change them and keep them only on the server | decision |
| A1 | Sign-in | The demo OTP lets anyone in, and anyone can replace a driver's PIN | Remove both. New drivers confirm their email against the driver list and set a password; the office resets a forgotten one | done |
| A2 | Sign-in | The public login page fills in the real admin password and test driver PINs | Remove the shortcuts; tidy both sign-in screens | done |
| X2 | Security | A new driver is recognised by email or mobile number only, so someone who knows it could set the password first | Add an emailed link or SMS code when a provider is available | decision |
| X3 | Security | Webhook calls without a key are accepted | Confirm Rapido sends the key, then enforce | decision |
| X4 | Data | Local development uses the live database | Separate development database | decision |
| X5 | Money | Older Rapido days were billed below the slab amount | Decide whether to correct past invoices | decision |
| X6 | Money | Online payment is a demo: a driver can mark an invoice paid without paying | Kept on for the customer's test phase (owner's decision, 28 Dec 2026). Connect a real gateway afterwards and set `DEMO_PAYMENTS_ENABLED=false` | decision |
| X7 | Data | Three leases share LSE-2026-0018 and two share LSE-2026-0016 | Renumber | decision |
| X8 | Data | Most vehicles that run trips have no status or driver in the fleet list, so "On Road" is far too low | Assign drivers to those vehicles | decision |
| K1 | Known gap | Fuel savings and efficiency use fixed baselines; the charging wallet hold is not reserved | | open |
| K2 | Known gap | The driver's duty switch is not saved | | open |
| K3 | Known gap | `GET /api/trips` returns every trip (about 15 MB) and trips are saved to MySQL as one row | Page the list; one row per trip | open |
| K4 | Known gap | Three images are 2.3 to 2.5 MB each | Compress | open |

## 12. Checks

`npm test` starts the real server on a throwaway copy with sample data and an unreachable database address. It covers sign-in and access, billing, wallets, storage, assignments, tickets, compliance, the dashboard and CSV import. Saving to a real MySQL server is not covered.

Before a release: `npm test`, `npm run lint`, `npm run build`.
