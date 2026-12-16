import React, { useState, useEffect } from 'react';
import TopHeader from './components/layout/TopHeader';
import Sidebar from './components/layout/Sidebar';
import ExecutiveDashboard from './components/dashboard/ExecutiveDashboard';
import RapidoDashboardPage from './components/dashboard/RapidoDashboardPage';
import FleetControlTower from './components/fleet/FleetControlTower';
import DriverControlTower from './components/drivers/DriverControlTower';
import VehicleManager from './components/vehicles/VehicleManager';
import BookingLeasePage from './components/rentals/BookingLeasePage';
import DriverLeavesPage from './components/rentals/DriverLeavesPage';
import InvoicesPage from './components/rentals/InvoicesPage';
import RapidoSharingPage from './components/rentals/RapidoSharingPage';
import GenerateInvoicePage from './components/rentals/GenerateInvoicePage';
import InvoiceDetailPage from './components/rentals/InvoiceDetailPage';
import WalletHealthPage from './components/wallet/WalletHealthPage';
import EscalationMasterPage from './components/escalations/EscalationMasterPage';
import TripsMasterPage from './components/trips/TripsMasterPage';
import MaintenanceMasterPage from './components/maintenance/MaintenanceMasterPage';
import FuelMasterPage from './components/fuel/FuelMasterPage';
import ComplianceMasterPage from './components/compliance/ComplianceMasterPage';
import FinanceComingSoonPage from './components/finance/FinanceComingSoonPage';
import FinanceStatementPage from './components/finance/FinanceStatementPage';
import FinanceReceivablesPage from './components/finance/FinanceReceivablesPage';
import FinanceCustomerSoaPage from './components/finance/FinanceCustomerSoaPage';
import FinancePayablesPage from './components/finance/FinancePayablesPage';
import FinanceAssetFinancingPage from './components/finance/FinanceAssetFinancingPage';
import ManagementReportsPage from './components/finance/ManagementReportsPage';
import ReferenceScreensPage from './components/finance/ReferenceScreensPage';
import ModuleViewer from './components/dashboard/ModuleViewer';
import AdminLogin from './components/auth/AdminLogin';
import DriverPortalShell from './components/driver-portal/DriverPortalShell';
import LandingPage from './components/landing/LandingPage';
import { getCachedAdminUser, logoutAdminApi, getCachedDriverUser, logoutDriverApi } from './services/api';
import './App.css';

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

export default function App() {
  const [adminUser, setAdminUser] = useState(() => getCachedAdminUser());
  const [driverUser, setDriverUser] = useState(() => getCachedDriverUser());
  const [activeRoute, setActiveRoute] = useState(getInitialRoute);
  const [publicPath, setPublicPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const handlePathChange = () => setPublicPath(window.location.pathname);
    window.addEventListener('popstate', handlePathChange);
    return () => window.removeEventListener('popstate', handlePathChange);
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
      logoutAdminApi();
      setAdminUser(null);
      setDriverUser(user);
      setActiveRoute('driver-hub');
      window.history.replaceState({}, '', '/');
      setPublicPath('/');
      return;
    }

    logoutDriverApi();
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
    return <AdminLogin onLoginSuccess={handleLoginSuccess} onBackToHome={openLanding} />;
  }

  // If authenticated as Driver, render dedicated Driver Portal (completely isolated from Admin Panel)
  if (driverUser) {
    return <DriverPortalShell user={driverUser} onLogout={handleDriverLogout} />;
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
      />

      {/* Main Split Layout */}
      <div className="terminal-body-layout">
        {/* Institutional Left Sidebar */}
        <Sidebar
          activeRoute={activeRoute}
          onSelectRoute={(id) => navigateTo(id)}
          onLogout={handleLogout}
        />

        {/* Executive Screen Body */}
        <main className="terminal-main-stage">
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
              onNavigate={(target) => navigateTo(target)}
            />
          ) : activeRoute === 'drivers' ? (
            <DriverControlTower
              onNavigate={(target) => navigateTo(target)}
            />
          ) : (activeRoute === 'vehicles' || activeRoute === 'vehicle-assignments') ? (
            <VehicleManager
              subRoute={activeRoute === 'vehicle-assignments' ? 'assignment' : 'master'}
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
        </main>
      </div>
    </div>
  );
}

