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
| `dashboard.json` | Static executive dashboard figures | dashboard |
| `options.json` | Local fallback for dropdown options | options |

Other MySQL tables: `finance_ledger_entries` (`server/routes/financeRoutes.js`, reports) and `admin_dropdown_options` (`server/routes/optionsRoutes.js`).

`requiresLiveDatabase()` is true when `REQUIRE_LIVE_DB=true`, `NODE_ENV=production` or `SOCKET_PATH` is set. A change that cannot reach MySQL is then rolled back and answered with 503.

## 4. Backend modules

| Route file | Mounted at | Endpoints |
|---|---|---|
| `authRoutes.js` | `/api/auth` | `POST /login`, `GET /me`, `POST /driver/check-email`, `POST /driver/register`, `POST /driver/login`, `GET /driver/me` |
| `dashboardRoutes.js` | `/api/dashboard` | `GET /`, `POST /quick-action` |
| `fleetRoutes.js` | `/api/fleet` | `GET /`, `GET/POST /categories`, `PUT /categories/:id`, `GET/PUT/DELETE /vehicles/:id`, `POST /vehicles`, `POST /vehicles/bulk`, `PUT /vehicles/:id/status`, `POST /vehicles/:id/action` |
| `driverRoutes.js` | `/api/drivers` | `GET/POST /`, `GET /wallet-health`, `GET/PUT/DELETE /:id`, `PUT /:id/status`, `/vehicle`, `/today-vehicle`, `/lease`, `/deal`, `POST /:id/leave`, `POST /:id/wallet/topup`, `/wallet/deduct`, `GET/POST /:id/documents`, `PUT/DELETE /:id/documents/:docId` |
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

## 5. Frontend modules

| Area | Files in `src/components` | Main API |
|---|---|---|
| Shell | `layout/`, `App.jsx` (hash routes) | session helpers |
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

Browser storage: `sikhar_admin_token`, `sikhar_admin_user`, `sikhar_driver_token`, `sikhar_driver_user`, `sikhar_active_route`, `sikhar_driver_active_route_<id>`, `sikhar_driver_selected_id`, `sikhar_driver_view_mode`, `sikhar_driver_lang`.

## 6. Sign-in and access

| Caller | Access |
|---|---|
| No session | Health, admin login, driver check / register / login, Rapido webhooks |
| Admin session | Everything |
| Driver session | Own profile, rental summary, invoices, invoice payment, documents (read), leave requests, own support tickets |

The token travels in `Authorization: Bearer` and also in `X-Sikhar-Session`, because PHP hosting can drop `Authorization`.

## 7. Business rules

1. **Matching a driver to a record:** last 10 phone digits first, then driver ID, then name. Driver IDs have been reused, so an ID alone is not proof.
2. **Dates** are India time (IST, UTC+5:30).
3. **Fixed lease:** one invoice per billing step (day, week, month). The wallet is debited at once and any remainder becomes an outstanding due.
4. **Approved leave** waives that day's rent on fixed leases and refunds it if the wallet had paid.
5. **Rapido revenue share** uses the whole day's gross fare. Sikhar's share: up to 2,499: 80%; 2,500: 75%; 3,000: 72%; 3,500: 65%; 4,000 and above: 60%. A lease can carry its own slabs. No GST is added.
6. **Security deposit** creates an invoice with `source: 'escrow-deposit'`. Paying it activates the lease. A deposit is a liability, not revenue.
7. **Wallet top-up** settles the oldest dues first.
8. **Vehicle in workshop:** the driver can be given a temporary swap vehicle; the lease continues.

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
| `GEMINI_API_KEY` | OCR |
| `RAPIDO_API_KEY_PROD`, `RAPIDO_API_KEY_STAGE` | Webhook keys |

**Never start the server against the live database for a test.** The `.env` values point at the live MySQL. Use `npm test`, which works on a copy of the data and an unreachable database address.

## 11. Change plan

Status: `planned`, `done`, `decision` (needs the owner).

| ID | Area | Problem and root cause | Change | Status |
|---|---|---|---|---|
| S1 | Security | No API checks who is calling | Session middleware, random hashed sessions, driver scope limited to own records | planned |
| S2 | Security | Driver and admin responses contain PINs, passwords and session tokens | Remove secrets from every response | planned |
| S3 | Security | Rapido keys printed in logs and shown by `integration-status` | Mask keys; optional enforcement | planned |
| S4 | Security | Invoice print page inserts unescaped text | Escape values | planned |
| D1 | Data | A crash during a write, or an unreadable file, can wipe data | Atomic writes; unreadable data stops the request | planned |
| D2 | Data | The list of files saved to MySQL is per route and incomplete | Save exactly the files that the request changed | planned |
| D3 | Data | Requests are accepted before start-up loading ends, so old local data can replace MySQL | Boot gate; no saving until loaded | planned |
| D4 | Data | IDs built from the last digits of the clock can repeat | Shared ID generator | planned |
| M1 | Money | Rapido invoice is created after the first trip and never updated | Keep the day's invoice in step with the trips | planned |
| M2 | Money | Deposit recorded on the lease leaves its invoice open, so it is collected again | Settle both together | planned |
| M3 | Money | Wallet payment can charge the wrong driver and reduces dues twice | Phone-first match, reduce once | planned |
| M4 | Money | Escrow wallet payment writes an invalid due amount | Pass the paid amount | planned |
| M5 | Money | Weekly and monthly leases that began before December are billed daily | Step from the lease start date | planned |
| M6 | Money | Wallet deduction for an invoice leaves the due open | Update dues and payment history | planned |
| M7 | Money | Driver summary applies one slab to all days together | Add up day by day | planned |
| M8 | Money | Challan "deduct from wallet" does not deduct | Debit the wallet once | planned |
| M9 | Finance | Deposits and waived invoices counted as revenue; dates shift by a day | Exclude them; use IST | planned |
| B1 | Backend | Opening an unknown vehicle creates it | Answer 404 | planned |
| B2 | Backend | Tickets raised from trips miss fields and later actions crash | Create complete tickets | planned |
| B3 | Backend | Compliance status is frozen on the day of entry | Calculate on read | planned |
| B4 | Backend | Releasing a vehicle leaves the fleet status at workshop | Update the fleet | planned |
| B5 | Backend | Partial Rapido updates erase the fare and locations | Keep earlier values | planned |
| P1 | Speed | Trips file is parsed again on every list request; invoices took 4.4 s | Cache by file version | planned |
| P2 | Speed | All pages load in one 1.4 MB script | Load pages on demand | planned |
| Q1 | Quality | Two copies of the server set-up; no tests | One `server/app.js`; `npm test` | planned |
