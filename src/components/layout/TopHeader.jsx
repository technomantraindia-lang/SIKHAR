import React, { useEffect, useRef, useState } from 'react';
import { Search, Clock, Bell, MapPin, ChevronDown, LogOut } from '../common/Icons';
import { fetchDashboardStatusApi } from '../../services/api';

const STATUS_REFRESH_MS = 120000;

function istTimeText() {
  return new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
}

export default function TopHeader({ user, onLogout, onNavigate, onSearch }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [status, setStatus] = useState(null);
  const [timeText, setTimeText] = useState(istTimeText);
  const searchRef = useRef(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.hidden) return;
      fetchDashboardStatusApi()
        .then((result) => { if (active) setStatus(result); })
        .catch((err) => console.warn('Fleet status refresh failed:', err.message));
    };
    load();
    const statusTimer = setInterval(load, STATUS_REFRESH_MS);
    const clockTimer = setInterval(() => setTimeText(istTimeText()), 1000);
    return () => {
      active = false;
      clearInterval(statusTimer);
      clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    const focusSearch = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const alerts = status?.alerts || [];
  const fleet = status?.fleet;

  return (
    <header className="sikhar-top-header">
      {/* 1. Left: Brand & Entity Identification */}
      <div className="header-brand-block">
        <div className="brand-logo-text-group">
          <div className="brand-logo-sikhar">SIKHAR</div>
          <div className="brand-logo-fleet">FLEET</div>
          <div className="brand-logo-tagline">TO PEAK TO SIKHAR</div>
        </div>

        <div className="header-divider-v"></div>

        <div className="header-company-block">
          <div className="company-title">Sikhar Fleet Private Limited</div>
          <div className="company-subtitle">
            <MapPin size={12} className="company-pin-icon" />
            <span>Delhi NCR Central Hub • Operations Terminal</span>
          </div>
        </div>
      </div>

      {/* 2. Center: Global Search Bar */}
      <div className="header-search-container">
        <div className="search-pill-box">
          <Search size={15} className="search-icon" />
          <input
            ref={searchRef}
            type="text"
            placeholder="Search vehicle or driver"
            aria-label="Search fleet by vehicle number or driver"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchTerm.trim()) onSearch?.(searchTerm.trim());
            }}
          />
          <span className="search-shortcut-tag">Ctrl K</span>
        </div>
      </div>

      {/* 3. Right: Telemetry & Profile Controls */}
      <div className="header-telemetry-block">
        {/* Live Operational Status */}
        <div className="live-status-pill">
          <span className="status-live-dot"></span>
          <span>Fleet Live: <strong>{fleet ? `${fleet.onRoad}/${fleet.total} On-Road` : '—'}</strong></span>
        </div>

        {/* Operational Clock */}
        <div className="time-status-pill">
          <Clock size={13} className="time-clock-icon" />
          <span>{timeText} IST</span>
        </div>

        {/* Notifications */}
        <div className="notif-wrapper">
          <button
            className="notif-bell-btn"
            onClick={() => setShowNotifications(!showNotifications)}
            title="Operational Alerts"
            aria-label="Alerts"
          >
            <Bell size={16} />
            {alerts.length > 0 && <span className="notif-counter-badge">{alerts.length}</span>}
          </button>

          {showNotifications && (
            <div className="notif-dropdown-card">
              <div className="notif-dropdown-head">
                <h4>Operational Alerts ({alerts.length} Active)</h4>
                <button onClick={() => setShowNotifications(false)}>×</button>
              </div>
              <div className="notif-dropdown-list">
                {alerts.length === 0 && (
                  <div className="notif-item info">
                    <div className="notif-item-title">{status ? 'Nothing needs attention' : 'Alerts could not be loaded yet'}</div>
                  </div>
                )}
                {alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`notif-item ${alert.status === 'bad' ? 'danger' : 'warning'}`}
                    role="button"
                    tabIndex={0}
                    style={{ cursor: 'pointer' }}
                    onClick={() => { setShowNotifications(false); onNavigate?.(alert.targetRoute); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { setShowNotifications(false); onNavigate?.(alert.targetRoute); } }}
                  >
                    <div className="notif-item-title">{alert.label}: {alert.count}</div>
                    <div className="notif-item-sub">Open to review</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Pill */}
        <div className="profile-pill-container">
          <button 
            className="profile-pill-btn"
            onClick={() => setShowProfileMenu(!showProfileMenu)}
          >
            <div className="profile-avatar-circle">
              {user?.initials || 'FA'}
            </div>
            <div className="profile-details-col">
              <span className="profile-name-text">{user?.name || 'Fleet Administrator'}</span>
              <span className="profile-role-text">{user?.role || 'Administrator'}</span>
            </div>
            <ChevronDown size={14} className="profile-chevron" />
          </button>

          {showProfileMenu && (
            <div className="profile-dropdown-card">
              <div className="profile-dropdown-user">
                <div className="dropdown-user-name">{user?.name || 'Fleet Administrator'}</div>
                <div className="dropdown-user-email">{user?.email || 'admin@sikharfleet.com'}</div>
              </div>
              <button className="dropdown-signout-row" onClick={onLogout}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* Direct Quick Log Out Button */}
        <button
          className="header-direct-logout-btn"
          onClick={onLogout}
          title="Sign out of administrative terminal"
        >
          <LogOut size={14} />
          <span>Log Out</span>
        </button>
      </div>
    </header>
  );
}
