import React, { useEffect, useState } from 'react';
import {
  Car,
  CheckCircle2,
  AlertTriangle,
  Plus,
  ChevronRight,
  Edit
} from '../common/Icons';
import {
  fetchVehicleCategoriesApi,
  createVehicleCategoryApi,
  updateVehicleCategoryApi,
  createVehiclesBulkApi,
  updateVehicleApi
} from '../../services/api';

function extractNumericOdometer(value) {
  if (!value) return '';
  return String(value).replace(/[^0-9]/g, '');
}

function stripValidPrefix(value) {
  if (!value) return '';
  return String(value).replace(/^Valid\s*·\s*/i, '').trim();
}

export default function AddVehiclePage({ onBack, onSuccess, vehicle = null, initialCategory = '' }) {
  const isEditMode = Boolean(vehicle);

  const [categories, setCategories] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);

  // Category selection + creation + inline rename states
  const [categorySource, setCategorySource] = useState('existing'); // 'existing' | 'new'
  const [selectedCategoryName, setSelectedCategoryName] = useState(initialCategory || '');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryType, setNewCategoryType] = useState('EV');

  const [editingCatKey, setEditingCatKey] = useState(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [savingCatRename, setSavingCatRename] = useState(false);

  // Quantity & optional plates
  const [vehicleCount, setVehicleCount] = useState(1);
  const [showOptionalPlates, setShowOptionalPlates] = useState(false);
  const [plateInputs, setPlateInputs] = useState(['']);

  // Single vehicle edit state
  const [editForm, setEditForm] = useState({
    registration: vehicle?.registration || '',
    category: vehicle?.category || vehicle?.model || '',
    type: vehicle?.type === 'CNG' ? 'CNG' : 'EV',
    chassis: vehicle?.chassis || '',
    odometer: extractNumericOdometer(vehicle?.odometer),
    permitExpiry: stripValidPrefix(vehicle?.permitExpiry || vehicle?.permit),
    insuranceExpiry: stripValidPrefix(vehicle?.insuranceExpiry || vehicle?.insurance),
    fitnessExpiry: stripValidPrefix(vehicle?.fitnessExpiry || vehicle?.fitness),
    pucExpiry: stripValidPrefix(vehicle?.pucExpiry || vehicle?.puc),
    notes: vehicle?.notes || ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [savingCategoryOnly, setSavingCategoryOnly] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadCategories() {
      try {
        setLoadingCategories(true);
        const list = await fetchVehicleCategoriesApi();
        if (!active) return;
        setCategories(list);
        if (!isEditMode) {
          if (list.length === 0) {
            setCategorySource('new');
          } else if (initialCategory) {
            const match = list.find((c) => c.name.toLowerCase() === initialCategory.toLowerCase());
            setSelectedCategoryName(match ? match.name : list[0].name);
          } else {
            setSelectedCategoryName((prev) => prev || list[0].name);
          }
        }
      } catch (err) {
        console.error('Failed to load vehicle categories:', err);
      } finally {
        if (active) setLoadingCategories(false);
      }
    }
    loadCategories();
    return () => {
      active = false;
    };
  }, [isEditMode, initialCategory]);

  const adjustCount = (nextVal) => {
    const parsed = parseInt(nextVal, 10);
    const clamped = Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(50, parsed));
    setVehicleCount(clamped);
    setPlateInputs((prev) => {
      const next = [];
      for (let i = 0; i < clamped; i++) {
        next.push(prev[i] || '');
      }
      return next;
    });
  };

  const handleCreateCategoryOnly = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      setErrorMsg('Please enter a category name (e.g. WAGONR, NEXON, TIGOR).');
      return;
    }

    try {
      setSavingCategoryOnly(true);
      const res = await createVehicleCategoryApi({ name: cleanName, type: newCategoryType });
      const updatedList = res.categories || (await fetchVehicleCategoriesApi());
      setCategories(updatedList);
      setSelectedCategoryName(res.category?.name || cleanName);
      setNewCategoryName('');
      setCategorySource('existing');
      setSuccessMsg(`Category "${res.category?.name || cleanName}" saved.`);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to create category.');
    } finally {
      setSavingCategoryOnly(false);
    }
  };

  const handleStartEditCategory = (cat, e) => {
    e.stopPropagation();
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditingCatKey(cat.id || cat.name);
    setEditingCatName(cat.name);
  };

  const handleCancelEditCategory = (e) => {
    if (e) e.stopPropagation();
    setEditingCatKey(null);
    setEditingCatName('');
  };

  const handleSaveEditCategory = async (cat, e) => {
    if (e) e.stopPropagation();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanName = editingCatName.trim();
    if (!cleanName) {
      setErrorMsg('Category name cannot be empty.');
      return;
    }

    if (cleanName === cat.name) {
      setEditingCatKey(null);
      return;
    }

    try {
      setSavingCatRename(true);
      const res = await updateVehicleCategoryApi(cat.id || cat.name, {
        name: cleanName,
        oldName: cat.name
      });
      const updatedList = res.categories || (await fetchVehicleCategoriesApi());
      setCategories(updatedList);
      if (selectedCategoryName.toLowerCase() === cat.name.toLowerCase()) {
        setSelectedCategoryName(cleanName);
      }
      setEditingCatKey(null);
      setEditingCatName('');
      setSuccessMsg(res.message || `Category renamed to "${cleanName}".`);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to rename category.');
    } finally {
      setSavingCatRename(false);
    }
  };

  const handleBulkAddSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const activeCatName =
      categorySource === 'new' ? newCategoryName.trim() : selectedCategoryName.trim();

    if (!activeCatName) {
      setErrorMsg(
        categorySource === 'new'
          ? 'Please enter the new category name.'
          : 'Please select a vehicle category from the list.'
      );
      return;
    }

    const selectedObj = categories.find(
      (c) => c.name.toLowerCase() === activeCatName.toLowerCase()
    );
    const activeFuelType =
      categorySource === 'new' ? newCategoryType : selectedObj?.type || 'EV';

    const countInt = parseInt(vehicleCount, 10) || 1;
    const items = showOptionalPlates
      ? Array.from({ length: countInt }, (_, i) => ({
          registration: (plateInputs[i] || '').trim().toUpperCase().replace(/\s+/g, '')
        }))
      : [];

    try {
      setSubmitting(true);
      const res = await createVehiclesBulkApi({
        categoryName: activeCatName,
        type: activeFuelType,
        count: countInt,
        items
      });
      setSuccessMsg(
        res.message || `${countInt} ${activeCatName} vehicle${countInt > 1 ? 's' : ''} added.`
      );
      setTimeout(() => {
        if (onSuccess) onSuccess(null);
      }, 650);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to add vehicles.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!editForm.category.trim()) {
      setErrorMsg('Please enter or select a vehicle category.');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        registration: editForm.registration.trim().toUpperCase().replace(/\s+/g, ''),
        category: editForm.category.trim(),
        model: editForm.category.trim(),
        chassis: editForm.chassis.trim().toUpperCase(),
        odometer: editForm.odometer,
        permitExpiry: editForm.permitExpiry.trim(),
        insuranceExpiry: editForm.insuranceExpiry.trim(),
        fitnessExpiry: editForm.fitnessExpiry.trim(),
        pucExpiry: editForm.pucExpiry.trim(),
        notes: editForm.notes.trim()
      };

      const res = await updateVehicleApi(vehicle.id || vehicle.registration, payload);
      setSuccessMsg(res.message || 'Vehicle updated successfully.');
      setTimeout(() => {
        if (onSuccess) onSuccess(res.vehicle);
      }, 650);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save vehicle changes.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="terminal-content">
      {/* Executive Header Banner */}
      <div className="sv-hero-header">
        <div className="sv-hero-left">
          <div className="sv-hero-icon">
            <Car size={24} />
          </div>
          <div>
            <div className="sv-hero-breadcrumb">
              <span className="sv-hero-breadcrumb-link" onClick={onBack}>
                All Vehicles
              </span>
              <ChevronRight size={12} />
              <span>{isEditMode ? 'Edit Vehicle' : 'Add Vehicles'}</span>
            </div>
            <h1 className="sv-hero-title">
              {isEditMode
                ? `Edit Vehicle · ${vehicle?.registration || vehicle?.category || 'Details'}`
                : 'Add Vehicles by Category'}
            </h1>
            <p className="sv-hero-sub">
              {isEditMode
                ? 'Update vehicle registration plate, category, specifications, and compliance dates.'
                : 'Select or rename a category from the list, create a new category if needed, and choose how many vehicles to add.'}
            </p>
          </div>
        </div>

        <button type="button" className="sv-hero-back-btn" onClick={onBack}>
          <span>← Back to Vehicles</span>
        </button>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          style={{
            marginBottom: '18px',
            padding: '13px 16px',
            borderRadius: '12px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13.5px',
            fontWeight: 600
          }}
        >
          <AlertTriangle size={16} color="#dc2626" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            marginBottom: '18px',
            padding: '13px 16px',
            borderRadius: '12px',
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13.5px',
            fontWeight: 600
          }}
        >
          <CheckCircle2 size={16} color="#059669" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* ADD MODE: Clean Single-Column List Structure */}
      {!isEditMode ? (
        <form onSubmit={handleBulkAddSubmit} className="sv-main-stack">
          {/* 1. Category List Table */}
          <div className="sv-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div
              className="sv-card-head"
              style={{ padding: '20px 24px 16px', marginBottom: 0 }}
            >
              <div className="sv-card-head-left">
                <span className="sv-step-pill">Step 01</span>
                <div>
                  <h2 className="sv-card-title">Vehicle Category List</h2>
                  <p className="sv-card-sub">
                    Select a category row, rename any category inline, or add a new category
                  </p>
                </div>
              </div>

              <div className="sv-segmented">
                <button
                  type="button"
                  className={`sv-segmented-btn ${categorySource === 'existing' ? 'is-active' : ''}`}
                  onClick={() => setCategorySource('existing')}
                >
                  <span>Category List ({categories.length})</span>
                </button>
                <button
                  type="button"
                  className={`sv-segmented-btn ${categorySource === 'new' ? 'is-active' : ''}`}
                  onClick={() => setCategorySource('new')}
                >
                  <Plus size={13} />
                  <span>New Category</span>
                </button>
              </div>
            </div>

            {categorySource === 'existing' ? (
              loadingCategories ? (
                <div style={{ padding: '28px 24px', color: '#64748b', fontSize: '13.5px' }}>
                  Loading categories...
                </div>
              ) : categories.length === 0 ? (
                <div style={{ padding: '32px 24px', textAlign: 'center', color: '#475569', fontSize: '13.5px' }}>
                  No categories saved yet. Click <strong>+ New Category</strong> above to create one.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="terminal-data-table vehicle-master-table">
                    <thead>
                      <tr>
                        <th style={{ width: '56px', textAlign: 'center' }}>Select</th>
                        <th>Category Name</th>
                        <th>Vehicles in Fleet</th>
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categories.map((cat) => {
                        const rowKey = cat.id || cat.name;
                        const isSelected = selectedCategoryName.toLowerCase() === cat.name.toLowerCase();
                        const isEditingRow = editingCatKey === rowKey;

                        return (
                          <tr
                            key={rowKey}
                            className="table-row-clickable"
                            onClick={() => {
                              if (!isEditingRow) setSelectedCategoryName(cat.name);
                            }}
                            style={{
                              background: isSelected ? '#eff6ff' : '#ffffff',
                              boxShadow: isSelected ? 'inset 4px 0 0 #2563eb' : undefined
                            }}
                          >
                            <td style={{ textAlign: 'center' }}>
                              <input
                                type="radio"
                                name="selectedVehicleCategory"
                                checked={isSelected}
                                onChange={() => setSelectedCategoryName(cat.name)}
                                onClick={(e) => e.stopPropagation()}
                                style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#2563eb' }}
                              />
                            </td>

                            <td>
                              {isEditingRow ? (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '420px' }}
                                >
                                  <input
                                    type="text"
                                    className="sv-input"
                                    style={{ height: '36px', fontSize: '13.5px' }}
                                    value={editingCatName}
                                    onChange={(e) => setEditingCatName(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveEditCategory(cat);
                                      } else if (e.key === 'Escape') {
                                        handleCancelEditCategory();
                                      }
                                    }}
                                    autoFocus
                                  />
                                </div>
                              ) : (
                                <span
                                  style={{
                                    fontSize: '14px',
                                    fontWeight: isSelected ? 750 : 650,
                                    color: '#0f172a'
                                  }}
                                >
                                  {cat.name}
                                </span>
                              )}
                            </td>

                            <td>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: '#475569' }}>
                                {cat.vehicleCount || 0} vehicle{cat.vehicleCount === 1 ? '' : 's'}
                              </span>
                            </td>

                            <td style={{ textAlign: 'right' }}>
                              {isEditingRow ? (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                                >
                                  <button
                                    type="button"
                                    className="btn primary"
                                    disabled={savingCatRename}
                                    onClick={(e) => handleSaveEditCategory(cat, e)}
                                    style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                                  >
                                    {savingCatRename ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn secondary"
                                    disabled={savingCatRename}
                                    onClick={handleCancelEditCategory}
                                    style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                  <button
                                    type="button"
                                    className="table-action-btn"
                                    onClick={(e) => handleStartEditCategory(cat, e)}
                                    style={{
                                      background: '#f8fafc',
                                      color: '#1e293b',
                                      borderColor: '#cbd5e1'
                                    }}
                                  >
                                    <Edit size={12} />
                                    <span>Edit Name</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="table-action-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedCategoryName(cat.name);
                                    }}
                                    style={{
                                      background: isSelected ? '#2563eb' : '#eff6ff',
                                      color: isSelected ? '#ffffff' : '#1d4ed8',
                                      borderColor: isSelected ? '#2563eb' : '#bfdbfe'
                                    }}
                                  >
                                    <span>{isSelected ? 'Selected' : 'Select'}</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <div style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="sv-field-grid">
                  <div>
                    <label className="sv-field-label">Category Name *</label>
                    <input
                      type="text"
                      className="sv-input"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="e.g. WAGONR, NEXON, TIGOR"
                    />
                  </div>

                  <div>
                    <label className="sv-field-label">Fuel Type *</label>
                    <div
                      className="sv-segmented"
                      style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr' }}
                    >
                      {[
                        { id: 'EV', label: 'EV · Electric' },
                        { id: 'CNG', label: 'CNG · Gas' }
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`sv-segmented-btn ${newCategoryType === opt.id ? 'is-active' : ''}`}
                          style={{ justifyContent: 'center', height: '34px' }}
                          onClick={() => setNewCategoryType(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Quick fill:</span>
                    {['WAGONR', 'TIGOR', 'NEXON', 'DZIRE'].map((presetName) => (
                      <button
                        key={presetName}
                        type="button"
                        onClick={() => setNewCategoryName(presetName)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          color: '#334155',
                          fontSize: '11.5px',
                          fontWeight: 650,
                          cursor: 'pointer'
                        }}
                      >
                        {presetName}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn secondary"
                    disabled={savingCategoryOnly || !newCategoryName.trim()}
                    onClick={handleCreateCategoryOnly}
                    style={{ fontSize: '12.5px', padding: '7px 14px' }}
                  >
                    {savingCategoryOnly ? 'Saving...' : 'Save Category Only'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 2. How Many Cars to Add */}
          <div className="sv-card">
            <div className="sv-card-head">
              <div className="sv-card-head-left">
                <span className="sv-step-pill">Step 02</span>
                <div>
                  <h2 className="sv-card-title">Number of Vehicles to Add</h2>
                  <p className="sv-card-sub">
                    Selected category:{' '}
                    <strong style={{ color: '#0f172a' }}>
                      {categorySource === 'new'
                        ? newCategoryName.trim() || 'New Category'
                        : selectedCategoryName || 'None'}
                    </strong>
                    {' · '}All optional vehicle details start empty
                  </p>
                </div>
              </div>
            </div>

            <div className="sv-qty-bar">
              <div className="sv-stepper">
                <button
                  type="button"
                  className="sv-stepper-btn"
                  onClick={() => adjustCount(vehicleCount - 1)}
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="sv-stepper-input"
                  value={vehicleCount}
                  onChange={(e) => adjustCount(e.target.value)}
                />
                <button
                  type="button"
                  className="sv-stepper-btn"
                  onClick={() => adjustCount(vehicleCount + 1)}
                >
                  +
                </button>
              </div>

              <div className="sv-preset-row">
                {[1, 3, 5, 10].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`sv-preset-chip ${vehicleCount === preset ? 'is-active' : ''}`}
                    onClick={() => adjustCount(preset)}
                  >
                    {preset} {preset === 1 ? 'Car' : 'Cars'}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Plate Inputs Toggle */}
            <div
              className="sv-switch-row"
              onClick={() => {
                const next = !showOptionalPlates;
                setShowOptionalPlates(next);
                if (next) adjustCount(vehicleCount);
              }}
            >
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                  Enter vehicle numbers right now (optional)
                </div>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Keep off to leave registration numbers blank and fill them later from the vehicles list
                </div>
              </div>
              <div className={`sv-switch-track ${showOptionalPlates ? 'is-on' : ''}`}>
                <div className="sv-switch-thumb" />
              </div>
            </div>

            {showOptionalPlates && (
              <div style={{ marginTop: '14px' }}>
                <div className="table-responsive">
                  <table className="terminal-data-table vehicle-master-table">
                    <thead>
                      <tr>
                        <th style={{ width: '80px' }}>#</th>
                        <th>Vehicle Registration Number (Optional)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: vehicleCount }, (_, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 700, color: '#475569' }}>Car #{idx + 1}</td>
                          <td>
                            <input
                              type="text"
                              className="sv-input mono"
                              style={{ maxWidth: '340px', height: '38px' }}
                              placeholder="Enter plate number (optional)"
                              value={plateInputs[idx] || ''}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setPlateInputs((prev) => {
                                  const next = [...prev];
                                  next[idx] = val;
                                  return next;
                                });
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Clean Action Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '12px',
              paddingTop: '4px'
            }}
          >
            <button type="button" className="btn secondary" onClick={onBack} disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn primary"
              disabled={submitting}
              style={{ height: '42px', padding: '0 22px', fontSize: '14px' }}
            >
              {submitting
                ? 'Adding Vehicles...'
                : `Add ${vehicleCount} Vehicle${vehicleCount > 1 ? 's' : ''}`}
            </button>
          </div>
        </form>
      ) : (
        /* EDIT MODE: Clean Structured Full-Width Form (No Right Sidebar Card) */
        <form onSubmit={handleEditSubmit} className="sv-main-stack">
          <div className="sv-card">
            <div className="sv-card-head">
              <div className="sv-card-head-left">
                <span className="sv-step-pill">01</span>
                <div>
                  <h2 className="sv-card-title">Vehicle Identity &amp; Details</h2>
                  <p className="sv-card-sub">Edit vehicle number, category, specifications, and compliance dates</p>
                </div>
              </div>
            </div>

            <div className="sv-field-grid">
              <div>
                <label className="sv-field-label">Vehicle Number (Registration Plate)</label>
                <input
                  type="text"
                  className="sv-input mono"
                  value={editForm.registration}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, registration: e.target.value.toUpperCase() }))
                  }
                  placeholder="Enter plate number"
                />
              </div>

              <div>
                <label className="sv-field-label">Category / Model *</label>
                <input
                  type="text"
                  list="sikhar-vehicle-category-list"
                  className="sv-input"
                  value={editForm.category}
                  onChange={(e) => {
                    const val = e.target.value;
                    const match = categories.find(
                      (c) => c.name.toLowerCase() === val.trim().toLowerCase()
                    );
                    setEditForm((p) => ({
                      ...p,
                      category: val,
                      type: match ? match.type : p.type
                    }));
                  }}
                  placeholder="Select or type category"
                />
                <datalist id="sikhar-vehicle-category-list">
                  {categories.map((cat) => (
                    <option key={cat.id || cat.name} value={cat.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="sv-field-label">Chassis (VIN) Number</label>
                <input
                  type="text"
                  className="sv-input mono"
                  value={editForm.chassis}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, chassis: e.target.value.toUpperCase() }))
                  }
                  placeholder="Enter chassis number"
                />
              </div>

              <div>
                <label className="sv-field-label">Odometer Reading</label>
                <div className="sv-input-adorned">
                  <input
                    type="number"
                    min={0}
                    className="sv-input"
                    style={{ paddingRight: '42px' }}
                    value={editForm.odometer}
                    onChange={(e) => setEditForm((p) => ({ ...p, odometer: e.target.value }))}
                    placeholder="0"
                  />
                  <span className="sv-input-suffix">km</span>
                </div>
              </div>

              <div>
                <label className="sv-field-label">Permit Expiry</label>
                <input
                  type="text"
                  className="sv-input"
                  value={editForm.permitExpiry}
                  onChange={(e) => setEditForm((p) => ({ ...p, permitExpiry: e.target.value }))}
                  placeholder="DD MMM YYYY"
                />
              </div>

              <div>
                <label className="sv-field-label">Insurance Expiry</label>
                <input
                  type="text"
                  className="sv-input"
                  value={editForm.insuranceExpiry}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, insuranceExpiry: e.target.value }))
                  }
                  placeholder="DD MMM YYYY"
                />
              </div>

              <div>
                <label className="sv-field-label">Fitness Expiry</label>
                <input
                  type="text"
                  className="sv-input"
                  value={editForm.fitnessExpiry}
                  onChange={(e) => setEditForm((p) => ({ ...p, fitnessExpiry: e.target.value }))}
                  placeholder="DD MMM YYYY"
                />
              </div>

              <div>
                <label className="sv-field-label">PUC Expiry</label>
                <input
                  type="text"
                  className="sv-input"
                  value={editForm.pucExpiry}
                  onChange={(e) => setEditForm((p) => ({ ...p, pucExpiry: e.target.value }))}
                  placeholder="DD MMM YYYY"
                />
              </div>
            </div>

            <div style={{ marginTop: '16px' }}>
              <label className="sv-field-label">Remarks / Notes</label>
              <textarea
                rows={3}
                className="sv-input"
                style={{ height: 'auto', padding: '11px 13px', resize: 'vertical' }}
                value={editForm.notes}
                onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Add handover remarks, servicing notes, or condition updates..."
              />
            </div>

            <div
              style={{
                marginTop: '22px',
                paddingTop: '16px',
                borderTop: '1px solid #f1f5f9',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '12px'
              }}
            >
              <button type="button" className="btn secondary" onClick={onBack} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={submitting}
                style={{ height: '42px', padding: '0 22px', fontSize: '14px' }}
              >
                {submitting ? 'Saving Changes...' : 'Save Vehicle Changes'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
