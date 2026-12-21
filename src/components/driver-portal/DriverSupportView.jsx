import React, { useState, useEffect, useCallback } from 'react';
import {
  Phone,
  CheckCircle2,
  Car,
  RefreshCw
} from '../common/Icons';
import { createEscalationApi, fetchEscalationsApi } from '../../services/api';
import { useDriverLang } from './driverI18n';

export default function DriverSupportView({ driverUser }) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const defaultVehicle =
    driver.todayVehicle?.originalVehicle?.registration ||
    driver.vehicle?.registration ||
    driver.activeLease?.vehicleRegistration ||
    '';

  const [vehicleNumber, setVehicleNumber] = useState(defaultVehicle);
  const [ticketSubject, setTicketSubject] = useState('Vehicle Maintenance / Repair');
  const [ticketMsg, setTicketMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [createdTicketId, setCreatedTicketId] = useState('');

  const [tickets, setTickets] = useState([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  useEffect(() => {
    if (!vehicleNumber && defaultVehicle) {
      setVehicleNumber(defaultVehicle);
    }
  }, [defaultVehicle, vehicleNumber]);

  const loadDriverTickets = useCallback(async () => {
    if (!driver.id && !driver.phone && !driver.name) {
      setLoadingTickets(false);
      return;
    }
    try {
      setLoadingTickets(true);
      const res = await fetchEscalationsApi({
        driverId: driver.id || '',
        driver: driver.name || '',
        phone: driver.phone || ''
      });
      setTickets(res?.tickets || []);
    } catch (err) {
      console.warn('Could not load driver support tickets:', err);
    } finally {
      setLoadingTickets(false);
    }
  }, [driver.id, driver.phone, driver.name]);

  useEffect(() => {
    loadDriverTickets();
  }, [loadDriverTickets]);

  const isMaintenanceCategory =
    ticketSubject.toLowerCase().includes('maintenance') ||
    ticketSubject.toLowerCase().includes('breakdown') ||
    ticketSubject.toLowerCase().includes('mechanical');

  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    if (!ticketMsg.trim() || !ticketSubject) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const cleanPlate = String(vehicleNumber || '').trim().toUpperCase();
      const res = await createEscalationApi({
        driver: driver.name || 'Driver',
        driverId: driver.id || '',
        driverPhone: driver.phone || '',
        vehicle: cleanPlate || 'Not assigned',
        vehicleModel:
          driver.todayVehicle?.originalVehicle?.model ||
          driver.vehicle?.model ||
          driver.activeLease?.vehicleModel ||
          'Fleet Vehicle',
        category: ticketSubject,
        priority: ticketSubject.toLowerCase().includes('breakdown') ? 'P1' : 'P2',
        problem: ticketMsg.trim(),
        impact: isMaintenanceCategory
          ? 'Maintenance ticket raised by driver from 24/7 SOS portal.'
          : 'Operations support requested from Driver Console.',
        location: driver.hub || 'Gurgaon Hub #1',
        team: isMaintenanceCategory ? 'Fleet Operations' : 'Driver Support',
        source: 'Driver App SOS'
      });
      setCreatedTicketId(res?.ticket?.id || 'Submitted');
      setTicketMsg('');
      await loadDriverTickets();
      setTimeout(() => setCreatedTicketId(''), 7000);
    } catch (err) {
      setSubmitError(err.message || 'Unable to submit ticket. Please call Hub Hotline.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeMaintTickets = tickets.filter(
    (t) =>
      t.status !== 'Resolved' &&
      t.status !== 'Closed' &&
      (t.maintenanceState?.active || t.swapAssignment?.active)
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Red Alert SOS Hero */}
      <div style={{
        background: 'linear-gradient(135deg, #7f1d1d 0%, #991b1b 60%, #450a0a 100%)',
        borderRadius: '16px',
        padding: '24px 28px',
        color: '#ffffff',
        border: '1px solid rgba(248, 113, 113, 0.3)',
        boxShadow: '0 8px 24px rgba(153, 27, 27, 0.3)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '16px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <span style={{
              background: '#ef4444',
              color: '#ffffff',
              padding: '3px 8px',
              borderRadius: '5px',
              fontSize: '11px',
              fontWeight: 800,
              textTransform: 'uppercase'
            }}>
              🚨 24/7 Priority Emergency
            </span>
            <span style={{ color: '#fca5a5', fontSize: '12px' }}>
              Instant roadside and accident response
            </span>
          </div>

          <h1 style={{ fontSize: '24px', fontWeight: 900, margin: '0 0 6px', color: '#ffffff' }}>
            {t('hubHelpCenter')}
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#fecaca', maxWidth: '600px' }}>
            For on-road vehicle breakdown, accident claim, battery charging help, or personal emergency, contact our dispatch marshals right now.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <a
            href="tel:9818778654"
            style={{
              background: '#ffffff',
              color: '#991b1b',
              padding: '12px 20px',
              borderRadius: '9px',
              fontWeight: 850,
              fontSize: '14px',
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
            }}
          >
            <Phone size={16} />
            <span>Call Hub Hotline</span>
          </a>
        </div>
      </div>

      {/* Active Vehicle Maintenance & Swap Banner */}
      {activeMaintTickets.map((mt) => (
        <div
          key={mt.id}
          style={{
            background: '#fffbeb',
            border: '1px solid #f59e0b',
            borderRadius: '14px',
            padding: '16px 20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '14px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: '#fef3c7',
              color: '#d97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Car size={20} />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 850, color: '#92400e' }}>
                {mt.maintenanceState?.active
                  ? `Vehicle ${mt.vehicle} is Under ${mt.maintenanceState.severity || ''} Maintenance (Till ${mt.maintenanceState.expectedReturnDate || 'Completion'})`
                  : `Escalation ${mt.id} — Replacement Car Active`}
              </div>
              <div style={{ fontSize: '12.5px', color: '#78350f', marginTop: '3px', lineHeight: 1.5 }}>
                {mt.maintenanceState?.active && (
                  <span>
                    Workshop: <strong>{mt.maintenanceState.workshop}</strong> · Est. {mt.maintenanceState.estimatedDays} day(s)
                    {mt.swapAssignment?.active ? ' · ' : ''}
                  </span>
                )}
                {mt.swapAssignment?.active && (
                  <span>
                    You are driving swap vehicle <strong>{mt.swapAssignment.vehicleRegistration}</strong> ({mt.swapAssignment.vehicleModel}) —{' '}
                    <strong>Day {mt.swapAssignment.daysUsed || 1} of {mt.swapAssignment.durationDays}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>
          <span style={{
            fontSize: '11px',
            fontWeight: 800,
            background: '#fef3c7',
            color: '#92400e',
            border: '1px solid #fcd34d',
            padding: '4px 10px',
            borderRadius: '999px'
          }}>
            {mt.id} · {mt.status}
          </span>
        </div>
      ))}

      {/* Directory Cards */}
      <div className="driver-two-col-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
        gap: '20px'
      }}>
        {/* Left: Contact Directory */}
        <div style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '22px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <h3 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
            Direct Fleet Communications Directory
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {[
              { title: 'Gurgaon Central Terminal Dispatch', sub: 'Hub Operations Supervisor', phone: '+91 98187 78654', badge: 'Hub #1' },
              { title: 'Towing & Roadside Crane Recovery', sub: '24/7 Breakdown Recovery Unit', phone: '1800-102-4444', badge: 'Toll-Free' },
              { title: 'Fast-Charging Emergency Support', sub: 'EV Traction Battery / Charger Assistance', phone: '+91 98118 77654', badge: 'EV Team' },
              { title: 'Driver Dispute & Claims Desk', sub: 'Wallet, fines, toll reconciliation', phone: '+91 98101 88990', badge: 'Finance' },
              { title: 'Emergency Contact on Your Record', sub: 'Listed Next-of-Kin', phone: driver.kyc?.emergencyContact || '7986451320 (Brother)', badge: 'Kin' }
            ].map((c, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '9px'
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <strong style={{ fontSize: '13px', color: '#0f172a' }}>{c.title}</strong>
                    <span style={{ fontSize: '10px', background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                      {c.badge}
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '2px' }}>{c.sub}</span>
                </div>

                <a
                  href={`tel:${c.phone.replace(/[^0-9]/g, '')}`}
                  style={{
                    padding: '6px 12px',
                    background: '#0284c7',
                    color: '#ffffff',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 750,
                    textDecoration: 'none'
                  }}
                >
                  Call
                </a>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Submit Request / Ticket */}
        <div style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '22px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <h3 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
            {t('raiseTicketTitle')}
          </h3>
          <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 16px' }}>
            Sent directly to Admin Escalation Master. Fleet Admin will assign workshop maintenance &amp; replacement car if needed.
          </p>

          {createdTicketId && (
            <div style={{
              background: '#dcfce7',
              border: '1px solid #86efac',
              borderRadius: '8px',
              padding: '12px',
              color: '#15803d',
              fontSize: '12.5px',
              fontWeight: 700,
              marginBottom: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <CheckCircle2 size={16} />
              <span>Ticket {createdTicketId} sent to Admin Escalation Master! Hub manager will review & respond shortly.</span>
            </div>
          )}

          {submitError && (
            <div style={{
              background: '#fef2f2',
              border: '1px solid #fca5a5',
              borderRadius: '8px',
              padding: '10px 12px',
              color: '#b91c1c',
              fontSize: '12.5px',
              fontWeight: 650,
              marginBottom: '14px'
            }}>
              {submitError}
            </div>
          )}

          <form onSubmit={handleSubmitTicket}>
            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {t('vehicleNumberLabel')}
              </label>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                placeholder="e.g. DL52GD6233 or HR55AZ8764"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  boxSizing: 'border-box'
                }}
                required
              />
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {t('issueCategoryLabel')}
              </label>
              <select
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  background: '#ffffff',
                  boxSizing: 'border-box'
                }}
                required
              >
                <option value="Vehicle Maintenance / Repair">Vehicle Maintenance / Repair Needed</option>
                <option value="Vehicle Breakdown">On-Road Vehicle Breakdown / Towing</option>
                <option value="Vehicle Mechanical / Battery">Vehicle Mechanical or EV Battery / CNG Issue</option>
                <option value="Wallet Deduction Query">Wallet Rental Auto-Debit / Recharge Query</option>
                <option value="Shift or Attendance">Shift Timing or Attendance Adjustment</option>
                <option value="Document Renewal">Document / Licence Renewal Alert</option>
                <option value="Other">Other Yard Inquiries</option>
              </select>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                {t('problemDescLabel')}
              </label>
              <textarea
                value={ticketMsg}
                onChange={(e) => setTicketMsg(e.target.value)}
                rows={4}
                placeholder="Describe vehicle repair / maintenance issue, warning lights, noise, or location..."
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit'
                }}
                required
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: '100%',
                padding: '11px',
                background: '#0f172a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 750,
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.7 : 1
              }}
            >
              {submitting ? t('sendingTicketBtn') : t('submitTicketBtn')}
            </button>
          </form>
        </div>
      </div>

      {/* Live Driver Escalation History */}
      <div style={{
        background: '#ffffff',
        borderRadius: '14px',
        padding: '20px 22px',
        border: '1px solid #e2e8f0',
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '10px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
              {t('yourTicketsTitle')} ({tickets.length})
            </h3>
            <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
              Track workshop repair progress, expected return date, and temporary replacement vehicles.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDriverTickets}
            disabled={loadingTickets}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              fontSize: '12px',
              fontWeight: 700,
              color: '#334155',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={13} className={loadingTickets ? 'spinning-icon' : ''} />
            <span>{loadingTickets ? 'Refreshing...' : 'Refresh Status'}</span>
          </button>
        </div>

        {loadingTickets && tickets.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            Loading your support & maintenance tickets...
          </div>
        ) : tickets.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px', background: '#f8fafc', borderRadius: '10px' }}>
            No maintenance or assistance tickets raised yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {tickets.map((t) => {
              const resolved = t.status === 'Resolved' || t.status === 'Closed';
              const inMaint = Boolean(t.maintenanceState?.active);
              const hasSwap = Boolean(t.swapAssignment?.active);
              return (
                <div
                  key={t.id}
                  style={{
                    border: inMaint ? '1px solid #fcd34d' : '1px solid #e2e8f0',
                    background: inMaint ? '#fffdf5' : '#ffffff',
                    borderRadius: '10px',
                    padding: '13px 15px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>{t.id}</span>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 750,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: '#f1f5f9',
                          color: '#334155'
                        }}>
                          {t.vehicle}
                        </span>
                        {t.maintenanceType && (
                          <span style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: t.maintenanceType === 'Major' ? '#fee2e2' : '#dbeafe',
                            color: t.maintenanceType === 'Major' ? '#b91c1c' : '#1d4ed8'
                          }}>
                            {t.maintenanceType} Maintenance
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginTop: '5px' }}>
                        {t.category}
                      </div>
                      <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '3px' }}>
                        {t.problem}
                      </div>
                    </div>

                    <span style={{
                      fontSize: '11.5px',
                      fontWeight: 800,
                      padding: '4px 10px',
                      borderRadius: '999px',
                      background: resolved ? '#dcfce7' : inMaint ? '#fef3c7' : '#e0f2fe',
                      color: resolved ? '#15803d' : inMaint ? '#b45309' : '#0369a1'
                    }}>
                      {inMaint ? 'In Maintenance' : t.status}
                    </span>
                  </div>

                  {(inMaint || hasSwap || resolved) && (
                    <div style={{
                      marginTop: '10px',
                      paddingTop: '9px',
                      borderTop: '1px dashed #e2e8f0',
                      fontSize: '12px',
                      color: '#334155',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '12px'
                    }}>
                      {inMaint && (
                        <span>
                          🔧 <strong>{t.maintenanceState.workshop}</strong> · Est. {t.maintenanceState.estimatedDays} day(s) (Expected till{' '}
                          <strong>{t.maintenanceState.expectedReturnDate}</strong>)
                        </span>
                      )}
                      {hasSwap && (
                        <span style={{ color: '#047857', fontWeight: 700 }}>
                          🚗 Replacement Car: <strong>{t.swapAssignment.vehicleRegistration}</strong> (Day {t.swapAssignment.daysUsed || 1} of{' '}
                          {t.swapAssignment.durationDays})
                        </span>
                      )}
                      {resolved && t.resolution?.note && (
                        <span style={{ color: '#15803d' }}>
                          ✓ {t.resolution.note}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
