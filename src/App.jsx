import React, { Suspense, lazy, useState, useEffect } from 'react';
import TopHeader from './components/layout/TopHeader';
import Sidebar from './components/layout/Sidebar';
import LandingPage from './components/landing/LandingPage';
import { SESSION_EXPIRED_EVENT, getCachedAdminUser, logoutAdminApi, getCachedDriverUser, logoutDriverApi } from './services/api';
// Loaded here so that App.css keeps its place after them, whichever page opens first.
import './components/driver-portal/driverPortal.css';
import './App.css';

// Each page is downloaded when it is first opened.
const ExecutiveDashboard = lazy(() => import('./components/dashboard/ExecutiveDashboard'));
const RapidoDashboardPage = lazy(() => import('./components/dashboard/RapidoDashboardPage'));
const FleetControlTower = lazy(() => import('./components/fleet/FleetControlTower'));
const DriverControlTower = lazy(() => import('./components/drivers/DriverControlTower'));
const VehicleManager = lazy(() => import('./components/vehicles/VehicleManager'));
const BookingLeasePage = lazy(() => import('./components/rentals/BookingLeasePage'));
const DriverLeavesPage = lazy(() => import('./components/rentals/DriverLeavesPage'));
const InvoicesPage = lazy(() => import('./components/rentals/InvoicesPage'));
const RapidoSharingPage = lazy(() => import('./components/rentals/RapidoSharingPage'));
const GenerateInvoicePage = lazy(() => import('./components/rentals/GenerateInvoicePage'));
const InvoiceDetailPage = lazy(() => import('./components/rentals/InvoiceDetailPage'));
const WalletHealthPage = lazy(() => import('./components/wallet/WalletHealthPage'));
const EscalationMasterPage = lazy(() => import('./components/escalations/EscalationMasterPage'));
const TripsMasterPage = lazy(() => import('./components/trips/TripsMasterPage'));
const MaintenanceMasterPage = lazy(() => import('./components/maintenance/MaintenanceMasterPage'));
const FuelMasterPage = lazy(() => import('./components/fuel/FuelMasterPage'));
const ComplianceMasterPage = lazy(() => import('./components/compliance/ComplianceMasterPage'));
const FinanceComingSoonPage = lazy(() => import('./components/finance/FinanceComingSoonPage'));
const FinanceStatementPage = lazy(() => import('./components/finance/FinanceStatementPage'));
const FinanceReceivablesPage = lazy(() => import('./components/finance/FinanceReceivablesPage'));
const FinanceCustomerSoaPage = lazy(() => import('./components/finance/FinanceCustomerSoaPage'));
const FinancePayablesPage = lazy(() => import('./components/finance/FinancePayablesPage'));
const FinanceAssetFinancingPage = lazy(() => import('./components/finance/FinanceAssetFinancingPage'));
const ManagementReportsPage = lazy(() => import('./components/finance/ManagementReportsPage'));
const ReferenceScreensPage = lazy(() => import('./components/finance/ReferenceScreensPage'));
const ModuleViewer = lazy(() => import('./components/dashboard/ModuleViewer'));
const AdminLogin = lazy(() => import('./components/auth/AdminLogin'));
const DriverPortalShell = lazy(() => import('./components/driver-portal/DriverPortalShell'));

// Read initial route from URL hash or localStorage so refreshing stays on the active view
const getInitialRoute = () => {
  try {
    const hash = window.location.hash.replace(/^#\/?/, '').trim();
    if (hash) return hash;
    const stored = localStorage.getItem('sikhar_active_route');
    if (stored) return stored;
  } catch {
    // fallback
  }
  return 'dashboard';
};

function PageLoading() {
  return <div role="status" style={{ padding: '48px', textAlign: 'center', color: '#64748b' }}>Loading…</div>;
}

export default function App() {
  const [adminUser, setAdminUser] = useState(() => getCachedAdminUser());
  const [driverUser, setDriverUser] = useState(() => getCachedDriverUser());
  const [activeRoute, setActiveRoute] = useState(getInitialRoute);
  const [publicPath, setPublicPath] = useState(() => window.location.pathname);
  const [fleetSearch, setFleetSearch] = useState({ text: '', id: 0 });

  useEffect(() => {
    const handlePathChange = () => setPublicPath(window.location.pathname);
    window.addEventListener('popstate', handlePathChange);
    return () => window.removeEventListener('popstate', handlePathChange);
  }, []);

  // The server no longer accepts this session: go back to the sign-in page.
  useEffect(() => {
    const handleSessionExpired = () => {
      setAdminUser(null);
      setDriverUser(null);
      window.history.replaceState({}, '', '/login');
      setPublicPath('/login');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, []);

  const openLogin = () => {
    // Use a clean browser URL so the login page is opened even when the
    // landing page was reached through an old dashboard hash.
    window.location.assign('/login');
  };

  const openLanding = () => {
    window.history.pushState({}, '', '/');
    setActiveRoute('dashboard');
    setPublicPath('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Centralized navigation function syncing state, localStorage, and URL hash
  const navigateTo = (target) => {
    if (!target) return;
    setActiveRoute(target);
    try {
      localStorage.setItem('sikhar_active_route', target);
      if (window.location.hash !== `#/${target}`) {
        window.location.hash = `#/${target}`;
      }
    } catch {
      // ignore
    }
  };

  // Sync hash changes (Browser Back / Forward / Direct URL anchor)
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace(/^#\/?/, '').trim();
      if (hash && hash !== activeRoute) {
        setActiveRoute(hash);
        try {
          localStorage.setItem('sikhar_active_route', hash);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [activeRoute]);

  // A logged-out visitor must always see the public home URL. Clear a stale
  // dashboard hash left behind by a previous authenticated session.
  useEffect(() => {
    if (!adminUser && (publicPath === '/' || publicPath === '') && window.location.hash) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
  }, [adminUser, publicPath]);

  // Ensure the authenticated workspace hash matches the current route.
  // The public homepage and /login must remain clean browser URLs.
  useEffect(() => {
    if (!adminUser || publicPath === '/login' || (publicPath === '/' && !window.location.hash)) return;
    const initial = getInitialRoute();
    if (window.location.hash !== `#/${initial}`) {
      window.location.hash = `#/${initial}`;
    }
  }, [adminUser, publicPath]);

  const handleLoginSuccess = (user) => {
    if (user.role === 'driver') {
      setAdminUser(null);
      setDriverUser(user);
      setActiveRoute('driver-hub');
      window.history.replaceState({}, '', '/');
      setPublicPath('/');
      return;
    }

    setDriverUser(null);
    setAdminUser(user);
    setActiveRoute('dashboard');
    window.history.replaceState({}, '', '/');
    setPublicPath('/');
    navigateTo('dashboard');
  };

  const handleLogout = () => {
    logoutAdminApi();
    localStorage.removeItem('sikhar_active_route');
    window.history.replaceState({}, '', '/');
    setActiveRoute('dashboard');
    setPublicPath('/');
    setAdminUser(null);
  };

  const handleDriverLogout = () => {
    logoutDriverApi();
    try {
      localStorage.removeItem(`sikhar_driver_active_route_${driverUser?.id || 'current'}`);
    } catch {
      // ignore storage restrictions during logout
    }
    localStorage.removeItem('sikhar_active_route');
    setDriverUser(null);
    window.history.replaceState({}, '', '/login');
    setPublicPath('/login');
  };

  const isFinanceRoute = activeRoute.startsWith('finance-');
  const isFinanceStatementRoute = activeRoute === 'finance-pnl' || activeRoute === 'finance-cash-flow';

  // Public entry experience: root is the product landing page, /login is always the gateway.
  if (publicPath === '/login') {
    return (
      <Suspense fallback={<PageLoading />}>
        <AdminLogin onLoginSuccess={handleLoginSuccess} onBackToHome={openLanding} />
      </Suspense>
    );
  }

  // If authenticated as Driver, render dedicated Driver Portal (completely isolated from Admin Panel)
  if (driverUser) {
    return (
      <Suspense fallback={<PageLoading />}>
        <DriverPortalShell user={driverUser} onLogout={handleDriverLogout} />
      </Suspense>
    );
  }

  // Keep the public homepage reachable at the clean root URL, even when an old session is cached.
  if (adminUser && (publicPath === '/' || publicPath === '') && !window.location.hash) {
    return <LandingPage onOpenLogin={openLogin} />;
  }

  if (!adminUser) {
    return <LandingPage onOpenLogin={openLogin} />;
  }

  return (
    <div className="terminal-app-shell">
      {/* Precision Top Header */}
      <TopHeader
        user={adminUser}
        onLogout={handleLogout}
        onNavigate={(target) => navigateTo(target)}
        onSearch={(text) => {
          setFleetSearch((current) => ({ text, id: current.id + 1 }));
          navigateTo('fleet');
        }}
      />

      {/* Main Split Layout */}
      <div className="terminal-body-layout">
        {/* Institutional Left Sidebar */}
        <Sidebar
          activeRoute={activeRoute}
          onSelectRoute={(id) => {
            setFleetSearch((current) => ({ ...current, text: '' }));
            navigateTo(id);
          }}
          onLogout={handleLogout}
        />

        {/* Executive Screen Body */}
        <main className="terminal-main-stage">
          <Suspense fallback={<PageLoading />}>
          {activeRoute === 'dashboard' ? (
            <ExecutiveDashboard
              user={adminUser}
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'rapido-dashboard' ? (
            <RapidoDashboardPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'fleet' ? (
            <FleetControlTower
              key={fleetSearch.id}
              initialSearch={fleetSearch.text}
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'drivers' ? (
            <DriverControlTower
              onNavigate={(target) => navigateTo(target)}
            />
          ) : (activeRoute === 'vehicles' || activeRoute === 'vehicle-assignments') ? (
            <VehicleManager
              subRoute="master"
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'bookings' ? (
            <BookingLeasePage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'driver-leaves' ? (
            <DriverLeavesPage
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'invoices' ? (
            <InvoicesPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'rapido-sharing' ? (
            <RapidoSharingPage
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'generate-invoice' ? (
            <GenerateInvoicePage
              onBackToInvoices={() => navigateTo('invoices')}
              onBackToDashboard={() => navigateTo('dashboard')}
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'invoice-detail' ? (
            <InvoiceDetailPage
              onBackToInvoices={() => navigateTo('invoices')}
              onBackToDashboard={() => navigateTo('dashboard')}
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'wallet' ? (
            <WalletHealthPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'escalation-master' ? (
            <EscalationMasterPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'trips' ? (
            <TripsMasterPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'maintenance' ? (
            <MaintenanceMasterPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'fuel' ? (
            <FuelMasterPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'compliance' ? (
            <ComplianceMasterPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : isFinanceStatementRoute ? (
            <FinanceStatementPage
              reportType={activeRoute === 'finance-cash-flow' ? 'cash-flow' : 'pnl'}
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-accounts-receivable' ? (
            <FinanceReceivablesPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-customer-soa' ? (
            <FinanceCustomerSoaPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-accounts-payable' ? (
            <FinancePayablesPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-asset-financing' ? (
            <FinanceAssetFinancingPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-management-reports' ? (
            <ManagementReportsPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : activeRoute === 'finance-reference-screens' ? (
            <ReferenceScreensPage
              onNavigate={(target) => navigateTo(target)}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : isFinanceRoute ? (
            <FinanceComingSoonPage
              routeId={activeRoute}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          ) : (
            <ModuleViewer
              routeId={activeRoute}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

