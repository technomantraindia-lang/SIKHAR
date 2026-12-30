# Technomantra Project Memory

> This is a persistent locator map, not a claim that file contents are current. Read each target only once per task and rely on normal invalidation after edits.

- Workspace: SIKHAR Nodejs app
- Technology: React, Vite, Express, MySQL, Node.js/npm
- Active file at refresh: None
- Local code graph: 150 files · 488 edges · 0 matched flows
- Refreshed: 2026-12-29T12:17:01.084Z

## Framework Intelligence (V4.7.8)
- Profiles: react, node
- Package manager: npm
- Node framework: Express

### Entry / bootstrap candidates
- src/main.jsx
- src/App.jsx
- server.js
- index.html

### Components
- src/components/auth/AdminLogin.jsx
- src/components/auth/AuthPage.jsx
- src/components/common/AdminOptionSelect.jsx
- src/components/common/DocumentOcrScannerModal.jsx
- src/components/common/Icons.jsx
- src/components/compliance/ComplianceMasterPage.jsx
- src/components/dashboard/ExecutiveDashboard.jsx
- src/components/dashboard/ModuleViewer.jsx
- src/components/dashboard/RapidoDashboardPage.jsx
- src/components/driver-portal/DriverDashboardOverview.jsx
- src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverInvoicesView.jsx
- src/components/driver-portal/DriverKycLockerView.jsx
- src/components/driver-portal/DriverLeavesView.jsx
- src/components/driver-portal/driverPortal.css
- src/components/driver-portal/DriverPortalShell.jsx

### React component symbols
- src/App.jsx: App, ExecutiveDashboard, RapidoDashboardPage, FleetControlTower, DriverControlTower
- src/components/auth/AdminLogin.jsx: AdminLogin, MIN_PASSWORD, CURRENT_YEAR, HEADINGS, PasswordField
- src/components/auth/AuthPage.jsx: AuthPage
- src/components/common/AdminOptionSelect.jsx: AdminOptionSelect, ADD_NEW_VALUE
- src/components/common/Icons.jsx: Compass, Home, Truck, Bus, Wrench
- src/components/compliance/ComplianceMasterPage.jsx: ComplianceMasterPage
- src/components/dashboard/ExecutiveDashboard.jsx: ExecutiveDashboard, DONUT_LENGTH, FLEET_STATES, ChangePill, MiniBars
- src/components/dashboard/ModuleViewer.jsx: ModuleViewer
- src/components/dashboard/RapidoDashboardPage.jsx: RapidoDashboardPage, DeltaPill, FleetUtilizationDonut, FulfillmentTrendChart, TABS
- src/components/driver-portal/DriverDashboardOverview.jsx: DriverDashboardOverview
- src/components/driver-portal/driverI18n.jsx: DRIVER_TRANSLATIONS, DriverLangProvider, STORAGE_KEY, DriverLangContext
- src/components/driver-portal/DriverInvoicesView.jsx: DriverInvoicesView
- src/components/driver-portal/DriverKycLockerView.jsx: DriverKycLockerView, DOC_LABELS
- src/components/driver-portal/DriverLeavesView.jsx: DriverLeavesView, LEAVE_REASONS
- src/components/driver-portal/DriverPortalShell.jsx: DriverPortalShell, DRIVER_ROUTES, DriverPortalShellInner, Icon
- src/components/driver-portal/DriverProfileHub.jsx: DriverProfileHub
- src/components/driver-portal/DriverShiftsView.jsx: DriverShiftsView
- src/components/driver-portal/DriverSidebar.jsx: DriverSidebar, IconComp
- src/components/driver-portal/DriverSupportView.jsx: DriverSupportView
- src/components/driver-portal/DriverTopHeader.jsx: DriverTopHeader
- src/components/driver-portal/DriverVehicleView.jsx: DriverVehicleView
- src/components/driver-portal/DriverWalletView.jsx: DriverWalletView
- src/components/drivers/AddDriverPage.jsx: AddDriverPage, DOC_CATEGORY_LABELS
- src/components/drivers/AllDriversListPage.jsx: AllDriversListPage
- src/components/drivers/DriverControlTower.jsx: DriverControlTower, PAGE_SIZE
- src/components/drivers/DriverDetailPage.jsx: DriverDetailPage, DOC_CATEGORY_LABELS
- src/components/drivers/DriverDocumentsModal.jsx: DriverDocumentsModal, DOCUMENT_CATEGORIES
- src/components/drivers/FleetLiveLocationMap.jsx: FleetLiveLocationMap, FLEET_GPS_TELEMETRY
- src/components/escalations/EscalationChatSection.jsx: EscalationChatSection, AudioCtx
- src/components/finance/FinanceAssetFinancingPage.jsx: FinanceAssetFinancingPage, Stat

### React dependency / API chains
- src/App.jsx: used by src/main.jsx · depends on src/components/layout/TopHeader.jsx, src/components/layout/Sidebar.jsx, src/components/landing/LandingPage.jsx, src/services/api.js, src/components/driver-portal/driverPortal.css
- src/components/auth/AdminLogin.jsx: depends on src/services/api.js, src/components/common/Icons.jsx
- src/components/auth/AuthPage.jsx: depends on src/services/localStore.js
- src/components/common/AdminOptionSelect.jsx: used by src/components/compliance/ComplianceMasterPage.jsx, src/components/drivers/AddDriverPage.jsx, src/components/drivers/DriverDocumentsModal.jsx, src/components/escalations/EscalationMasterPage.jsx · depends on src/services/api.js
- src/components/common/Icons.jsx: used by src/components/auth/AdminLogin.jsx, src/components/compliance/ComplianceMasterPage.jsx, src/components/dashboard/ExecutiveDashboard.jsx, src/components/dashboard/RapidoDashboardPage.jsx
- src/components/compliance/ComplianceMasterPage.jsx: depends on src/components/common/Icons.jsx, src/services/api.js, src/components/common/AdminOptionSelect.jsx
- src/components/dashboard/ExecutiveDashboard.jsx: depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/dashboard/RapidoDashboardPage.jsx: depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/driver-portal/DriverDashboardOverview.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverPortalUtils.js, src/components/driver-portal/driverPortal.css, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/driverI18n.jsx: used by src/components/driver-portal/DriverDashboardOverview.jsx, src/components/driver-portal/DriverInvoicesView.jsx, src/components/driver-portal/DriverLeavesView.jsx, src/components/driver-portal/DriverSidebar.jsx
- src/components/driver-portal/DriverInvoicesView.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverKycLockerView.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/driver-portal/DriverLeavesView.jsx: depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverPortalUtils.js, src/components/driver-portal/driverPortal.css, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverPortalShell.jsx: depends on src/components/driver-portal/DriverSidebar.jsx, src/components/driver-portal/DriverTopHeader.jsx, src/components/driver-portal/DriverDashboardOverview.jsx, src/components/driver-portal/DriverKycLockerView.jsx, src/components/driver-portal/DriverWalletView.jsx, src/components/driver-portal/DriverVehicleView.jsx
- src/components/driver-portal/driverPortalUtils.js: used by src/components/driver-portal/DriverDashboardOverview.jsx, src/components/driver-portal/DriverLeavesView.jsx, src/components/driver-portal/DriverVehicleView.jsx, src/components/driver-portal/DriverWalletView.jsx
- src/components/driver-portal/DriverProfileHub.jsx: depends on src/components/common/Icons.jsx
- src/components/driver-portal/DriverShiftsView.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx
- src/components/driver-portal/DriverSidebar.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverSupportView.jsx: depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverTopHeader.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverVehicleView.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverPortalUtils.js, src/components/driver-portal/driverPortal.css, src/components/driver-portal/driverI18n.jsx
- src/components/driver-portal/DriverWalletView.jsx: used by src/components/driver-portal/DriverPortalShell.jsx · depends on src/components/common/Icons.jsx, src/services/api.js, src/components/driver-portal/driverPortalUtils.js, src/components/driver-portal/driverPortal.css, src/components/driver-portal/driverI18n.jsx
- src/components/drivers/AddDriverPage.jsx: used by src/components/drivers/DriverControlTower.jsx · depends on src/components/common/Icons.jsx, src/services/api.js, src/components/common/AdminOptionSelect.jsx
- src/components/drivers/AllDriversListPage.jsx: used by src/components/drivers/DriverControlTower.jsx · depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/drivers/DriverControlTower.jsx: depends on src/components/common/Icons.jsx, src/services/api.js, src/components/drivers/DriverDetailPage.jsx, src/components/drivers/AddDriverPage.jsx, src/components/drivers/AllDriversListPage.jsx
- src/components/drivers/DriverDetailPage.jsx: used by src/components/drivers/DriverControlTower.jsx · depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/drivers/DriverDocumentsModal.jsx: depends on src/components/common/Icons.jsx, src/services/api.js, src/components/common/AdminOptionSelect.jsx, src/components/common/DocumentOcrScannerModal.jsx
- src/components/drivers/FleetLiveLocationMap.jsx: depends on src/components/common/Icons.jsx
- src/components/drivers/StatutoryCertificateViewerModal.jsx: depends on src/components/common/Icons.jsx, src/services/api.js
- src/components/escalations/EscalationChatSection.jsx: depends on src/components/common/Icons.jsx, src/services/api.js

### Node route / backend symbols
- src/services/api.js: SESSION_EXPIRED_EVENT, fetchAdminOptionsApi, createAdminOptionApi, loginAdminApi, checkDriverEmailApi, registerDriverApi, loginDriverApi, getCachedDriverUser, logoutDriverApi, fetchDriverProfileApi, fetchDashboardApi, fetchDashboardStatusApi
- src/services/localStore.js: getRegisteredUsers, registerUser, authenticateUser, getCurrentUser, logoutUser, getDashboardData
- server/routes/assignmentRoutes.js: GET /, POST /, POST /:id/revert, POST /:id/extend, syncAndExpireAssignments, readJson, writeJson, restoreOriginalVehicle, driver, newVehStatus, isAlreadyAllocated, conflictingLease
- server/routes/authRoutes.js: POST /login, GET /me, POST /logout, POST /driver/check-email, POST /driver/register, POST /driver/login, GET /driver/me, getAdminFile, getDriversData, saveDriversData, findDriverByIdentifier, getDriverLease
- server/routes/complianceRoutes.js: GET /, POST /document, PUT /document/:id/renew, POST /challan, POST /challan/:id/pay, PUT /challan/:id/deduct-wallet, getComplianceData, saveComplianceData, calculateComplianceKpis, deductChallanFromWallet, updateComplianceKpis, byName
- server/routes/dashboardRoutes.js: GET /status, GET /, POST /quick-action, getDashboardData, lastDays, buildStatus, readCompliance, buildUtilization, buildReminders, buildLiveOverview, count, pendingChallans
- server/routes/driverRoutes.js: GET /, GET /wallet-health, GET /:id, PUT /:id, PUT /:id/status, POST /:id/reset-login, POST /:id/wallet/topup, POST /:id/wallet/deduct, readJsonSafe, writeJsonSafe, recalculateInvoicesSummary, readDriversData
- server/routes/escalationRoutes.js: GET /, GET /available-swap-vehicles, GET /:id, POST /, POST /:id/notes, GET /:id/messages, POST /:id/messages, PUT /:id, readJsonSafe, writeJsonSafe, getTodayIstDateStr, addDaysToYmd
- server/routes/financeRoutes.js: GET /receivables, GET /customer-soa/:customerKey, GET /payables, GET /asset-financing, GET /reports/:reportType, buildFinanceOverview, readJson, amount, parseDate, dateKey, isDepositInvoice, isWaived
- server/routes/fleetRoutes.js: GET /, GET /categories, POST /categories, PUT /categories/:id, GET /vehicles/:id, POST /vehicles/bulk, POST /vehicles, PUT /vehicles/:id, getLiveFleetState, readJsonSafe, getFleetData, getTodayIstYmd
- server/routes/fuelRoutes.js: GET /, POST /session/start, POST /session/:id/stop, POST /session/:id/settle, POST /log, PUT /log/:id/verify, getFuelData, saveFuelData, updateFuelKpis, activeSessions, _settledSessions, totalKwh
- server/routes/maintenanceRoutes.js: GET /, GET /:id, POST /job-cards, PATCH /:id/advance-stage, POST /:id/estimate, POST /:id/qc, POST /:id/bill, POST /:id/payment, returnVehicleToService, getMaintenanceData, saveMaintenanceData, updateMaintKpis
- server/routes/ocrRoutes.js: POST /gemini, GET /status, extractBase64
- server/routes/optionsRoutes.js: GET /, POST /, readLocalOptions, writeLocalOptions, normalizeGroup, normalizeOption, localOptionsFor, ensureOptionsSchema, seedGroup
- server/routes/rapidoRoutes.js: PUT /on_order_status, PUT /on_order_status/:orderId, PUT /prod/on_order_status, PUT /prod/on_order_status/:orderId, PUT /staging/on_order_status, PUT /staging/on_order_status/:orderId, PUT /stage/on_order_status, PUT /stage/on_order_status/:orderId, verifyRapidoApiKey, formatLocationString, environmentOf, handleOrderStatus
- server/routes/tripRoutes.js: GET /, GET /:id, POST /, POST /import, PATCH /:id/status, POST /:id/escalate, nextTripId, getTripsData, saveTripsData, updateKpiCounts, enrichedTrips
- tests/.tmp/run-2DMSat/server/routes/assignmentRoutes.js: GET /, POST /, POST /:id/revert, POST /:id/extend, syncAndExpireAssignments, readJson, writeJson, restoreOriginalVehicle, driver, newVehStatus, isAlreadyAllocated, conflictingLease
- tests/.tmp/run-2DMSat/server/routes/authRoutes.js: POST /login, GET /me, POST /logout, POST /driver/check-email, POST /driver/register, POST /driver/login, GET /driver/me, getAdminFile, getDriversData, saveDriversData, findDriverByIdentifier, getDriverLease
- tests/.tmp/run-2DMSat/server/routes/complianceRoutes.js: GET /, POST /document, PUT /document/:id/renew, POST /challan, POST /challan/:id/pay, PUT /challan/:id/deduct-wallet, getComplianceData, saveComplianceData, calculateComplianceKpis, deductChallanFromWallet, updateComplianceKpis, byName
- tests/.tmp/run-2DMSat/server/routes/dashboardRoutes.js: GET /status, GET /, POST /quick-action, getDashboardData, lastDays, buildStatus, readCompliance, buildUtilization, buildReminders, buildLiveOverview, count, pendingChallans
- tests/.tmp/run-2DMSat/server/routes/driverRoutes.js: GET /, GET /wallet-health, GET /:id, PUT /:id, PUT /:id/status, POST /:id/reset-login, POST /:id/wallet/topup, POST /:id/wallet/deduct, readJsonSafe, writeJsonSafe, recalculateInvoicesSummary, readDriversData
- tests/.tmp/run-2DMSat/server/routes/escalationRoutes.js: GET /, GET /available-swap-vehicles, GET /:id, POST /, POST /:id/notes, GET /:id/messages, POST /:id/messages, PUT /:id, readJsonSafe, writeJsonSafe, getTodayIstDateStr, addDaysToYmd
- tests/.tmp/run-2DMSat/server/routes/financeRoutes.js: GET /receivables, GET /customer-soa/:customerKey, GET /payables, GET /asset-financing, GET /reports/:reportType, buildFinanceOverview, readJson, amount, parseDate, dateKey, isDepositInvoice, isWaived
- tests/.tmp/run-2DMSat/server/routes/fleetRoutes.js: GET /, GET /categories, POST /categories, PUT /categories/:id, GET /vehicles/:id, POST /vehicles/bulk, POST /vehicles, PUT /vehicles/:id, getLiveFleetState, readJsonSafe, getFleetData, getTodayIstYmd
- tests/.tmp/run-2DMSat/server/routes/fuelRoutes.js: GET /, POST /session/start, POST /session/:id/stop, POST /session/:id/settle, POST /log, PUT /log/:id/verify, getFuelData, saveFuelData, updateFuelKpis, activeSessions, _settledSessions, totalKwh
- tests/.tmp/run-2DMSat/server/routes/maintenanceRoutes.js: GET /, GET /:id, POST /job-cards, PATCH /:id/advance-stage, POST /:id/estimate, POST /:id/qc, POST /:id/bill, POST /:id/payment, returnVehicleToService, getMaintenanceData, saveMaintenanceData, updateMaintKpis
- tests/.tmp/run-2DMSat/server/routes/ocrRoutes.js: POST /gemini, GET /status, extractBase64
- tests/.tmp/run-2DMSat/server/routes/optionsRoutes.js: GET /, POST /, readLocalOptions, writeLocalOptions, normalizeGroup, normalizeOption, localOptionsFor, ensureOptionsSchema, seedGroup
- tests/.tmp/run-2DMSat/server/routes/rapidoRoutes.js: PUT /on_order_status, PUT /on_order_status/:orderId, PUT /prod/on_order_status, PUT /prod/on_order_status/:orderId, PUT /staging/on_order_status, PUT /staging/on_order_status/:orderId, PUT /stage/on_order_status, PUT /stage/on_order_status/:orderId, verifyRapidoApiKey, formatLocationString, environmentOf, handleOrderStatus
- tests/.tmp/run-2DMSat/server/routes/tripRoutes.js: GET /, GET /:id, POST /, POST /import, PATCH /:id/status, POST /:id/escalate, nextTripId, getTripsData, saveTripsData, updateKpiCounts, enrichedTrips

### Node route -> handler graph
- server/routes/assignmentRoutes.js: GET / -> handler, POST / -> handler, POST /:id/revert -> handler, POST /:id/extend -> handler
- server/routes/authRoutes.js: POST /login -> handler, GET /me -> handler, POST /logout -> handler, POST /driver/check-email -> handler, POST /driver/register -> handler, POST /driver/login -> handler, GET /driver/me -> handler
- server/routes/complianceRoutes.js: GET / -> handler, POST /document -> handler, PUT /document/:id/renew -> handler, POST /challan -> handler, POST /challan/:id/pay -> handler, PUT /challan/:id/deduct-wallet -> handler
- server/routes/dashboardRoutes.js: GET /status -> handler, GET / -> handler, POST /quick-action -> handler
- server/routes/driverRoutes.js: GET / -> handler, GET /wallet-health -> handler, GET /:id -> handler, PUT /:id -> handler, PUT /:id/status -> handler, POST /:id/reset-login -> handler, POST /:id/wallet/topup -> handler, POST /:id/wallet/deduct -> handler, POST / -> handler, PUT /:id/vehicle -> handler, PUT /:id/today-vehicle -> handler, PUT /:id/lease -> handler, POST /:id/leave -> handler, PUT /:id/deal -> handler, GET /:id/documents -> handler, DELETE /:id -> handler, POST /:id/documents -> handler, PUT /:id/documents/:docId -> handler, DELETE /:id/documents/:docId -> handler
- server/routes/escalationRoutes.js: GET / -> handler, GET /available-swap-vehicles -> handler, GET /:id -> handler, POST / -> handler, POST /:id/notes -> handler, GET /:id/messages -> handler, POST /:id/messages -> handler, PUT /:id -> handler, POST /:id/send-maintenance -> handler, POST /:id/swap-vehicle -> handler, POST /:id/resolve -> handler
- server/routes/financeRoutes.js: GET /receivables -> handler, GET /customer-soa/:customerKey -> handler, GET /payables -> handler, GET /asset-financing -> handler, GET /reports/:reportType -> handler
- server/routes/fleetRoutes.js: GET / -> handler, GET /categories -> handler, POST /categories -> handler, PUT /categories/:id -> handler, GET /vehicles/:id -> handler, POST /vehicles/bulk -> handler, POST /vehicles -> handler, PUT /vehicles/:id -> handler, PUT /vehicles/:id/status -> handler, POST /vehicles/:id/action -> handler, DELETE /vehicles/:id -> handler
- server/routes/fuelRoutes.js: GET / -> handler, POST /session/start -> handler, POST /session/:id/stop -> handler, POST /session/:id/settle -> handler, POST /log -> handler, PUT /log/:id/verify -> handler
- server/routes/maintenanceRoutes.js: GET / -> handler, GET /:id -> handler, POST /job-cards -> handler, PATCH /:id/advance-stage -> handler, POST /:id/estimate -> handler, POST /:id/qc -> handler, POST /:id/bill -> handler, POST /:id/payment -> handler, POST /:id/release -> handler
- server/routes/ocrRoutes.js: POST /gemini -> handler, GET /status -> handler
- server/routes/optionsRoutes.js: GET / -> handler, POST / -> handler
- server/routes/rapidoRoutes.js: PUT /on_order_status -> handler, PUT /on_order_status/:orderId -> handler, PUT /prod/on_order_status -> handler, PUT /prod/on_order_status/:orderId -> handler, PUT /staging/on_order_status -> handler, PUT /staging/on_order_status/:orderId -> handler, PUT /stage/on_order_status -> handler, PUT /stage/on_order_status/:orderId -> handler, PUT /login_hours -> handler, POST /login_hours -> handler, PUT /staging/login_hours -> handler, POST /staging/login_hours -> handler, GET /integration-status -> handler
- server/routes/rentalRoutes.js: GET /leases -> handler, GET /leases/:id -> handler, POST /leases -> handler, POST /leases/:id/sign -> handler, POST /leases/:id/deposit -> handler, POST /leases/:id/activate -> handler, POST /leases/:id/end -> handler, GET /invoices -> handler, POST /invoices -> handler, POST /invoices/:id/pay-wallet -> handler, POST /invoices/:id/pay-direct -> handler, POST /invoices/:id/waive -> handler, POST /invoices/:id/pay-razorpay-demo -> handler, GET /rapido-sharing -> handler, GET /rapido-dashboard -> handler, POST /rapido-sharing/generate-invoice -> handler, GET /driver-summary -> handler, POST /leases/:id/pay-escrow-wallet -> handler, GET /leaves -> handler, POST /leaves -> handler, POST /leaves/:id/approve -> handler, POST /leaves/:id/reject -> handler
- server/routes/tripRoutes.js: GET / -> handler, GET /:id -> handler, POST / -> handler, POST /import -> handler, PATCH /:id/status -> handler, POST /:id/escalate -> handler
- tests/.tmp/run-2DMSat/server/routes/assignmentRoutes.js: GET / -> handler, POST / -> handler, POST /:id/revert -> handler, POST /:id/extend -> handler
- tests/.tmp/run-2DMSat/server/routes/authRoutes.js: POST /login -> handler, GET /me -> handler, POST /logout -> handler, POST /driver/check-email -> handler, POST /driver/register -> handler, POST /driver/login -> handler, GET /driver/me -> handler
- tests/.tmp/run-2DMSat/server/routes/complianceRoutes.js: GET / -> handler, POST /document -> handler, PUT /document/:id/renew -> handler, POST /challan -> handler, POST /challan/:id/pay -> handler, PUT /challan/:id/deduct-wallet -> handler
- tests/.tmp/run-2DMSat/serve
