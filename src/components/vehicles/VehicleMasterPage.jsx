import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Plus,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Car,
  X,
  Trash2,
  Edit
} from '../common/Icons';
import { fetchFleetTowerApi, deleteVehicleApi, updateVehicleApi } from '../../services/api';

const PAGE_SIZE = 12;

export default function VehicleMasterPage({
  onSelectVehicle,
  onOpenAddVehicle,
  onBackToDashboard
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [toastMessage, setToastMessage] = useState(null);
  const [inlineEditKey, setInlineEditKey] = useState(null);
  const [inlinePlateValue, setInlinePlateValue] = useState('');
  const [inlineSaving, setInlineSaving] = useState(false);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const loadVehicleData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchFleetTowerApi('all', '');
      if (data) {
        setVehicles(Array.isArray(data.vehicles) ? data.vehicles : []);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
      }
    } catch (err) {
      console.error('Failed to load vehicle registry:', err);
      setError('Unable to load vehicle master records. Please verify backend connection.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVehicleData();
  }, [loadVehicleData]);

  const handleDeleteVehicle = async (veh) => {
    const label = veh.registration || veh.category || veh.model || veh.id;
    const isAssigned = veh.driver && veh.driver !== 'Unassigned' && veh.driver !== 'Yard Inventory';
    const confirmMsg = isAssigned
      ? `Are you sure you want to permanently delete vehicle "${label}" (${veh.model})?\n\nAssigned driver "${veh.driver}" will automatically be unassigned.`
      : `Are you sure you want to permanently delete vehicle "${label}" from the fleet registry?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await deleteVehicleApi(veh.id || veh.registration);
      showToast(res.message || `Vehicle ${label} deleted successfully.`);
      loadVehicleData();
    } catch (err) {
      alert('Failed to delete vehicle: ' + (err.message || 'Unknown error'));
    }
  };

  const handleStartInlinePlateEdit = (e, vehicle) => {
    e.stopPropagation();
    const rowKey = vehicle.id || vehicle.registration;
    setInlineEditKey(rowKey);
    setInlinePlateValue(String(vehicle.registration || '').toUpperCase());
  };

  const handleCancelInlinePlateEdit = (e) => {
    if (e) e.stopPropagation();
    setInlineEditKey(null);
    setInlinePlateValue('');
  };

  const handleSaveInlinePlate = async (e, vehicle) => {
    if (e) e.stopPropagation();
    const cleanPlate = String(inlinePlateValue || '').toUpperCase().replace(/\s+/g, '').trim();
    const targetId = vehicle.id || vehicle.registration;
    try {
      setInlineSaving(true);
      const res = await updateVehicleApi(targetId, { registration: cleanPlate });
      const updatedVeh = res?.vehicle;
      setVehicles((prev) =>
        prev.map((v) =>
          (v.id || v.registration) === targetId
            ? { ...v, ...(updatedVeh || {}), registration: cleanPlate }
            : v
        )
      );
      setInlineEditKey(null);
      setInlinePlateValue('');
      showToast(cleanPlate ? `Vehicle number saved: ${cleanPlate}` : 'Vehicle number cleared.');
    } catch (err) {
      alert(err.message || 'Failed to update vehicle number.');
    } finally {
      setInlineSaving(false);
    }
  };

  const filteredVehicles = vehicles.filter((v) => {
    if (selectedCategory !== 'all') {
      const vCat = String(v.category || v.model || '').trim().toLowerCase();
      if (vCat !== selectedCategory.toLowerCase()) return false;
    }

    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        (v.registration && v.registration.toLowerCase().includes(q)) ||
        (v.category && v.category.toLowerCase().includes(q)) ||
        (v.model && v.model.toLowerCase().includes(q)) ||
        (v.driver && v.driver.toLowerCase().includes(q)) ||
        (v.chassis && v.chassis.toLowerCase().includes(q));
      if (!matchSearch) return false;
    }

    return true;
  });

  const totalFiltered = filteredVehicles.length;
  const isAllCategories = selectedCategory === 'all';
  const totalPages = isAllCategories ? Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE)) : 1;
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = isAllCategories ? (safePage - 1) * PAGE_SIZE : 0;
  const paginatedVehicles = isAllCategories
    ? filteredVehicles.slice(startIndex, startIndex + PAGE_SIZE)
    : filteredVehicles;

  return (
    <div className="terminal-content vehicle-master-stage">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="clean-toast-notification">
          <div className="clean-toast-content">
            <CheckCircle2 size={16} color="#10b981" />
            <span>{toastMessage}</span>
          </div>
          <button
            type="button"
            className="toast-dismiss-btn"
            onClick={() => setToastMessage(null)}
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Executive Header Banner */}
      <div className="sv-hero-header">
        <div className="sv-hero-left">
          <div className="sv-hero-icon">
            <Car size={24} />
          </div>
          <div>
            <div className="sv-hero-breadcrumb">
              <span
                className="sv-hero-breadcrumb-link"
                onClick={() => onBackToDashboard && onBackToDashboard()}
              >
                Dashboard
              </span>
              <ChevronRight size={12} />
              <span>Vehicles</span>
            </div>
            <h1 className="sv-hero-title">Vehicle Master Registry</h1>
            <p className="sv-hero-sub">
              Organize fleet vehicles by category, add cars in bulk, and edit vehicle numbers &amp; details anytime.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn primary"
          onClick={() =>
            onOpenAddVehicle && onOpenAddVehicle(selectedCategory !== 'all' ? selectedCategory : '')
          }
          style={{
            position: 'relative',
            zIndex: 2,
            height: '42px',
            padding: '0 18px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            fontSize: '13.5px',
            borderRadius: '10px',
            boxShadow: '0 6px 18px rgba(37, 99, 235, 0.35)'
          }}
        >
          <Plus size={16} />
          <span>Add Vehicles</span>
        </button>
      </div>

      {/* Clean Category Filter Strip + Compact Search */}
      <div
        className="sv-card"
        style={{
          padding: '14px 18px',
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setCurrentPage(1);
            }}
            style={{
              padding: '7px 14px',
              borderRadius: '9px',
              border: selectedCategory === 'all' ? '1.5px solid #0f172a' : '1px solid #e2e8f0',
              background: selectedCategory === 'all' ? '#0f172a' : '#f8fafc',
              color: selectedCategory === 'all' ? '#ffffff' : '#334155',
              fontSize: '12.5px',
              fontWeight: 650,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px'
            }}
          >
            <span>All Categories</span>
            <span
              style={{
                fontSize: '11px',
                padding: '1px 7px',
                borderRadius: '999px',
                background: selectedCategory === 'all' ? 'rgba(255,255,255,0.2)' : '#e2e8f0',
                color: selectedCategory === 'all' ? '#ffffff' : '#475569'
              }}
            >
              {vehicles.length}
            </span>
          </button>

          {categories.map((cat) => {
            const active = selectedCategory.toLowerCase() === cat.name.toLowerCase();
            return (
              <button
                key={cat.id || cat.name}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.name);
                  setCurrentPage(1);
                }}
                style={{
                  padding: '7px 13px',
                  borderRadius: '9px',
                  border: active ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                  background: active ? '#eff6ff' : '#ffffff',
                  color: active ? '#1d4ed8' : '#334155',
                  fontSize: '12.5px',
                  fontWeight: 650,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px'
                }}
              >
                <span>{cat.name}</span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '1px 6px',
                    borderRadius: '999px',
                    background: active ? '#dbeafe' : '#f1f5f9',
                    color: active ? '#1d4ed8' : '#64748b'
                  }}
                >
                  {cat.vehicleCount || 0}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className="vm-search-input-wrap"
          style={{ width: '260px', maxWidth: '100%', flex: '0 0 auto' }}
        >
          <Search size={15} color="#94a3b8" />
          <input
            type="text"
            placeholder="Search vehicle no. or category..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="vm-clear-btn"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Table Registry View */}
      {loading ? (
        <div className="vm-empty-state-box">
          <div className="spinner" style={{ margin: '0 auto 14px' }}></div>
          <h4>Loading Vehicle Registry...</h4>
          <p>Fetching fleet vehicle records.</p>
        </div>
      ) : error ? (
        <div className="vm-empty-state-box error">
          <AlertTriangle size={32} color="#dc2626" style={{ margin: '0 auto 10px' }} />
          <h4>{error}</h4>
          <button type="button" className="btn primary" onClick={loadVehicleData} style={{ marginTop: '12px' }}>
            Retry
          </button>
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div className="vm-empty-state-box">
          <div style={{ fontSize: '32px', marginBottom: '8px' }}>🚗</div>
          <h4>No Vehicles Found</h4>
          <p>
            {selectedCategory !== 'all'
              ? `No vehicles added under "${selectedCategory}" yet.`
              : 'No vehicles match the selected filter criteria.'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '14px' }}>
            {selectedCategory !== 'all' && (
              <button
                type="button"
                className="btn primary"
                onClick={() => onOpenAddVehicle && onOpenAddVehicle(selectedCategory)}
              >
                + Add {selectedCategory} Vehicles
              </button>
            )}
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setCurrentPage(1);
              }}
            >
              Show All Categories
            </button>
          </div>
        </div>
      ) : (
        <div className="terminal-panel fleet-table-panel" style={{ marginTop: '0' }}>
          <div className="table-responsive">
            <table className="terminal-data-table vehicle-master-table">
              <thead>
                <tr>
                  <th>Vehicle No. &amp; Category</th>
                  <th>Assigned Driver</th>
                  <th>Details</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedVehicles.map((vehicle) => {
                  const isAssigned = Boolean(
                    vehicle.driver &&
                    vehicle.driver !== 'Unassigned' &&
                    vehicle.driver !== 'Yard Inventory'
                  );

                  const rowKey = vehicle.id || vehicle.registration;
                  const isInlineEditing = inlineEditKey === rowKey;
                  const categoryLabel = vehicle.category || vehicle.model || 'Uncategorized';
                  const hasRegistration = Boolean(String(vehicle.registration || '').trim());

                  const detailParts = [];
                  if (vehicle.odometer) detailParts.push(vehicle.odometer);
                  if (vehicle.chassis) detailParts.push(`VIN: ${vehicle.chassis}`);
                  if (vehicle.status && vehicle.status !== 'Ready to Deploy') {
                    detailParts.push(vehicle.status);
                  }

                  return (
                    <tr
                      key={rowKey}
                      className="table-row-clickable"
                      onClick={() => {
                        if (!isInlineEditing && onSelectVehicle) {
                          onSelectVehicle(rowKey);
                        }
                      }}
                    >
                      <td>
                        <div className="table-vehicle-cell">
                          {isInlineEditing ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
                            >
                              <input
                                type="text"
                                autoFocus
                                value={inlinePlateValue}
                                placeholder="e.g. DL52GD6605"
                                disabled={inlineSaving}
                                onChange={(e) => setInlinePlateValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveInlinePlate(e, vehicle);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleCancelInlinePlateEdit(e);
                                  }
                                }}
                                style={{
                                  width: '148px',
                                  padding: '5px 10px',
                                  borderRadius: '7px',
                                  border: '1.5px solid #2563eb',
                                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                  fontSize: '12.5px',
                                  fontWeight: 700,
                                  color: '#0f172a',
                                  background: '#ffffff',
                                  outline: 'none'
                                }}
                              />
                              <button
                                type="button"
                                disabled={inlineSaving}
                                onClick={(e) => handleSaveInlinePlate(e, vehicle)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '7px',
                                  border: 'none',
                                  background: '#2563eb',
                                  color: '#ffffff',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                              >
                                {inlineSaving ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                disabled={inlineSaving}
                                onClick={handleCancelInlinePlateEdit}
                                title="Cancel"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '7px',
                                  border: '1px solid #cbd5e1',
                                  background: '#f8fafc',
                                  color: '#475569',
                                  cursor: 'pointer'
                                }}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : hasRegistration ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                              <div className="table-hsrp-badge">
                                <div className="table-hsrp-ind">
                                  <span>IND</span>
                                </div>
                                <span className="table-hsrp-number">{vehicle.registration}</span>
                              </div>
                              <button
                                type="button"
                                title={`Edit ${vehicle.registration}`}
                                aria-label={`Edit ${vehicle.registration}`}
                                onClick={(e) => handleStartInlinePlateEdit(e, vehicle)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '7px',
                                  border: '1px solid #bfdbfe',
                                  background: '#eff6ff',
                                  color: '#1d4ed8',
                                  cursor: 'pointer',
                                  flexShrink: 0
                                }}
                              >
                                <Edit size={13} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              title="Add Vehicle No."
                              onClick={(e) => handleStartInlinePlateEdit(e, vehicle)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 11px',
                                borderRadius: '8px',
                                border: '1.5px dashed #f59e0b',
                                background: '#fffbeb',
                                color: '#b45309',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                width: 'fit-content'
                              }}
                            >
                              <Edit size={12} />
                              <span>Add Vehicle No.</span>
                            </button>
                          )}

                          <span className="table-vehicle-model" style={{ marginTop: '3px' }}>
                            {categoryLabel}
                          </span>
                        </div>
                      </td>

                      <td>
                        {isAssigned ? (
                          <span className="badge-assigned-signed" style={{ fontSize: '11.5px', padding: '4px 10px' }}>
                            ✓ {vehicle.driver}
                          </span>
                        ) : (
                          <span className="badge-not-assigned" style={{ fontSize: '11.5px', padding: '4px 10px' }}>
                            Not Assigned
                          </span>
                        )}
                      </td>

                      <td>
                        {detailParts.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            {detailParts.map((part, idx) => (
                              <span
                                key={idx}
                                style={{
                                  fontSize: idx === 0 ? '13px' : '11.5px',
                                  fontWeight: idx === 0 ? 600 : 500,
                                  color: idx === 0 ? '#0f172a' : '#64748b'
                                }}
                              >
                                {part}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#94a3b8' }}>— Empty —</span>
                        )}
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            className="table-action-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onSelectVehicle) {
                                onSelectVehicle(vehicle.id || vehicle.registration);
                              }
                            }}
                          >
                            <span>View</span>
                            <ChevronRight size={13} className="action-arrow" />
                          </button>

                          <button
                            type="button"
                            className="table-delete-btn"
                            title={`Delete vehicle ${vehicle.registration || categoryLabel}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteVehicle(vehicle);
                            }}
                          >
                            <Trash2 size={12} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="fleet-table-footer">
            <span>
              {isAllCategories ? (
                <>
                  Showing{' '}
                  <strong>
                    {totalFiltered === 0 ? 0 : startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, totalFiltered)}
                  </strong>{' '}
                  of <strong>{totalFiltered}</strong> vehicles
                </>
              ) : (
                <>
                  Showing all <strong>{totalFiltered}</strong> vehicles in <strong>{selectedCategory}</strong>
                </>
              )}
            </span>

            {isAllCategories && totalPages > 1 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="table-action-btn"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  style={{ opacity: safePage <= 1 ? 0.5 : 1 }}
                >
                  ← Previous
                </button>
                <span style={{ fontSize: '12.5px', color: '#475569' }}>
                  Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  type="button"
                  className="table-action-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  style={{ opacity: safePage >= totalPages ? 0.5 : 1 }}
                >
                  Next →
                </button>
              </div>
            ) : (
              <span style={{ color: '#64748b', fontSize: '12px' }}>
                Click Edit on any row to add or update its vehicle number and details
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
