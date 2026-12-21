import React from 'react';
import { Menu } from '../common/Icons';
import { useDriverLang } from './driverI18n';

export default function DriverTopHeader({
  activeRoute,
  driverUser,
  dutyStatus,
  onToggleDuty,
  onOpenMobileMenu,
  onSelectRoute
}) {
  const driver = driverUser || {};
  const { lang, setLang, t } = useDriverLang();

  const routeTitles = {
    overview: t('overview'),
    leaves: t('leaves'),
    kyc: t('kyc'),
    documents: t('kyc'),
    wallet: t('wallet'),
    invoices: t('invoices'),
    vehicle: t('vehicle'),
    shifts: t('shifts'),
    support: t('support')
  };

  const currentTitle = routeTitles[activeRoute] || t('driverConsole');

  return (
    <>
      <header
        style={{
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          padding: '10px 20px',
          position: 'sticky',
          top: 0,
          zIndex: 100,
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)'
        }}
      >
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px'
        }}>
          {/* Left: Hamburger & Breadcrumbs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="driver-hamburger-btn"
              style={{
                background: '#f1f5f9',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '7px 9px',
                cursor: 'pointer',
                display: 'none',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#0f172a'
              }}
              title="Open Navigation Menu"
            >
              <Menu size={18} />
            </button>

            <div>
              <div style={{
                fontSize: '11px',
                color: '#64748b',
                fontWeight: 650,
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}>
                <span>{t('driverConsole')}</span>
                <span>/</span>
                <span style={{ color: '#0284c7', fontWeight: 700 }}>{currentTitle}</span>
              </div>
              <h1 style={{
                fontSize: '17px',
                fontWeight: 800,
                color: '#0f172a',
                margin: 0,
                letterSpacing: '-0.2px'
              }}>
                {currentTitle}
              </h1>
            </div>
          </div>

          {/* Center: Duty & Assigned Vehicle Pill (Desktop) */}
          <div className="driver-header-center-shift" style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            padding: '5px 12px',
            borderRadius: '20px'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: dutyStatus === 'On Duty' ? '#16a34a' : '#d97706',
              boxShadow: dutyStatus === 'On Duty' ? '0 0 6px #16a34a' : 'none'
            }} />
            <span style={{ fontSize: '11.5px', color: '#334155', fontWeight: 650 }}>
              {t('vehicleLabel')}:
            </span>
            <span style={{ fontSize: '11.5px', color: '#0284c7', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              {driver.todayVehicle?.registration ? (
                <>
                  <span>{driver.todayVehicle.registration}</span>
                  <span style={{
                    fontSize: '9.5px',
                    background: '#fef3c7',
                    color: '#b45309',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontWeight: 800,
                    letterSpacing: '0.4px',
                    border: '1px solid #fde68a'
                  }}>
                    {t('todaysCar')}
                  </span>
                </>
              ) : (
                <span>{driver.vehicle?.registration || t('unassigned')}</span>
              )}
            </span>
          </div>

          {/* Right: Language Switcher, Duty Status & Profile */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {/* Clear Language Switcher (English / हिंदी) */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '3px',
                gap: '4px'
              }}
              title="Change Language / भाषा चुनें"
            >
              <span
                className="hide-on-mobile"
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#475569',
                  paddingLeft: '7px',
                  paddingRight: '3px',
                  whiteSpace: 'nowrap'
                }}
              >
                🌐 {lang === 'hi' ? 'भाषा:' : 'Language:'}
              </span>
              {[
                { id: 'en', label: 'English' },
                { id: 'hi', label: 'हिंदी' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLang(opt.id)}
                  style={{
                    border: 'none',
                    borderRadius: '7px',
                    padding: '5px 10px',
                    fontSize: '12px',
                    fontWeight: 750,
                    cursor: 'pointer',
                    background: lang === opt.id ? '#1d4ed8' : 'transparent',
                    color: lang === opt.id ? '#ffffff' : '#334155',
                    transition: 'all 0.15s ease',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Quick Duty Status Toggle Button */}
            <button
              type="button"
              onClick={onToggleDuty}
              title="Toggle Duty Status"
              style={{
                background: dutyStatus === 'On Duty' ? '#dcfce7' : '#fef3c7',
                color: dutyStatus === 'On Duty' ? '#15803d' : '#b45309',
                border: `1px solid ${dutyStatus === 'On Duty' ? '#86efac' : '#fcd34d'}`,
                padding: '6px 12px',
                borderRadius: '7px',
                fontSize: '12px',
                fontWeight: 750,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
            >
              <span style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                background: dutyStatus === 'On Duty' ? '#16a34a' : '#d97706',
                boxShadow: dutyStatus === 'On Duty' ? '0 0 6px #16a34a' : 'none'
              }} />
              <span>{dutyStatus === 'On Duty' ? t('onDuty') : t('offDuty')}</span>
            </button>

            {/* Profile Avatar Pill */}
            <div
              onClick={() => onSelectRoute('kyc')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '3px 8px 3px 4px',
                background: '#f1f5f9',
                borderRadius: '20px',
                border: '1px solid #e2e8f0',
                cursor: 'pointer'
              }}
              title="View Driver Profile"
            >
              <div style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #1d4ed8, #2563eb)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '11px',
                display: 'grid',
                placeItems: 'center'
              }}>
                {driver.name ? driver.name.charAt(0).toUpperCase() : 'D'}
              </div>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a' }} className="hide-on-mobile">
                {driver.name || 'Driver'}
              </span>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
