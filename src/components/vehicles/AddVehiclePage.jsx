import React, { useState, useEffect } from 'react';
import {
  Car,
  ChevronRight,
  Shield,
  AlertTriangle
} from '../common/Icons';
import { createVehicleApi, updateVehicleApi } from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';

const dateFromLabel = (value = '') => {
  const raw = String(value).split('·').pop().split('Â·').pop().trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
};

function createEmptyVehicleForm() {
  return {
    registration: '',
    model: '',
    type: 'EV',
    chassis: '',
    hub: '',
    status: 'Ready to Deploy',
    odometer: '',
    permitExpiry: '',
    insuranceExpiry: '',
    fitnessExpiry: '',
    pucExpiry: '',
    notes: ''
  };
}

export default function AddVehiclePage({ onBack, onSuccess, vehicle = null }) {
  const isEditMode = Boolean(vehicle);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [formData, setFormData] = useState(createEmptyVehicleForm);

  useEffect(() => {
    if (!vehicle) {
      setFormData(createEmptyVehicleForm());
      return;
    }
    setFormData({
      registration: vehicle.registration || '',
      model: vehicle.model || '',
      type: vehicle.type || 'EV',
      chassis: vehicle.chassis || '',
      hub: vehicle.hub || vehicle.location || '',
      status: vehicle.status || 'Ready to Deploy',
      odometer: String(vehicle.odometer || '').replace(/[^0-9.]/g, ''),
      permitExpiry: dateFromLabel(vehicle.permitExpiry || vehicle.permit),
      insuranceExpiry: dateFromLabel(vehicle.insuranceExpiry || vehicle.insurance),
      fitnessExpiry: dateFromLabel(vehicle.fitnessExpiry || vehicle.fitness),
      pucExpiry: dateFromLabel(vehicle.pucExpiry || vehicle.puc),
      notes: vehicle.notes || ''
    });
  }, [vehicle]);

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!formData.registration || formData.registration.trim().length < 6) {
      setError('Please provide a valid Registration Plate (e.g. DL52GD9901).');
      return;
    }
    if (!formData.model.trim()) {
      setError('Please select or enter the Vehicle Model.');
      return;
    }

    try {
      setLoading(true);
      const cleanPlate = formData.registration.trim().toUpperCase().replace(/\s+/g, '');
      const payload = {
        registration: cleanPlate,
        model: formData.model.trim(),
        type: formData.type || 'EV',
        chassis: formData.chassis.trim().toUpperCase(),
        hub: formData.hub.trim(),
        status: formData.status || 'Ready to Deploy',
        odometer: formData.odometer ? String(formData.odometer).trim() : '0',
        permitExpiry: formData.permitExpiry || '',
        insuranceExpiry: formData.insuranceExpiry || '',
        fitnessExpiry: formData.fitnessExpiry || '',
        pucExpiry: formData.pucExpiry || '',
        notes: formData.notes.trim()
      };

      const result = isEditMode
        ? await updateVehicleApi(vehicle.id || vehicle.registration, payload)
        : await createVehicleApi(payload);

      if (result.success) {
        if (onSuccess) {
          onSuccess(result.vehicle);
        } else {
          onBack();
        }
      }
    } catch (err) {
      console.error('Vehicle save error:', err);
      setError(err.message || 'Failed to save vehicle details.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="terminal-content add-vehicle-stage">
      {/* Top Header */}
      <div className="command-header">
        <div>
          <div className="breadcrumb-nav">
            <span className="breadcrumb-link" onClick={onBack}>
              Vehicle Master
            </span>
            <ChevronRight size={14} className="breadcrumb-sep" />
            <span className="breadcrumb-active">
              {isEditMode ? 'Edit Vehicle' : 'Add New Vehicle'}
            </span>
          </div>
          <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
            {isEditMode ? 'Edit Vehicle Details' : 'Add New Vehicle'}
          </h1>
          <div className="executive-subline">
            Fill in the vehicle registration details, base hub, odometer, and RTO compliance dates.
          </div>
        </div>

        <div className="command-actions-row">
          <button type="button" className="btn secondary" onClick={onBack} disabled={loading}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={handleSubmit} disabled={loading}>
            {loading ? 'Saving...' : isEditMode ? 'Save Changes' : 'Save Vehicle'}
          </button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="terminal-alert-box error" style={{ marginBottom: '20px' }}>
          <AlertTriangle size={18} color="#ef4444" />
          <span>{error}</span>
        </div>
      )}

      {/* Clean Side-by-Side 2-Card Form */}
      <form onSubmit={handleSubmit} autoComplete="off" className="add-vehicle-form-layout">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
            gap: '20px',
            alignItems: 'start'
          }}
        >
          {/* Card 1: Vehicle Details */}
          <div className="terminal-panel av-section-card" style={{ margin: 0 }}>
            <div className="panel-title-row">
              <div className="panel-title-with-badge">
                <Car size={18} color="#2563eb" />
                <h3>01 · Vehicle Details</h3>
              </div>
            </div>

            <div className="av-form-grid">
              <div className="form-group">
                <label>Registration Number *</label>
                <input
                  type="text"
                  name="vehicle_reg_number"
                  autoComplete="off"
                  className="terminal-input"
                  placeholder="e.g. DL52GD9901"
                  value={formData.registration}
                  onChange={(e) => handleChange('registration', e.target.value.toUpperCase())}
                  disabled={isEditMode}
                  required
                />
              </div>

              <div className="form-group">
                <label>Vehicle Model *</label>
                <AdminOptionSelect
                  group="vehicle_model"
                  className="terminal-select"
                  value={formData.model}
                  onChange={(e) => handleChange('model', e.target.value)}
                >
                  <option value="">Select vehicle model</option>
                  <option value="TATA TIGOR EV XPRESS T">Tata Tigor EV Xpress T</option>
                  <option value="TATA TIAGO EV">Tata Tiago EV</option>
                  <option value="TATA NEXON EV PRIME">Tata Nexon EV Prime</option>
                  <option value="MG ZS EV EXCITE">MG ZS EV Excite</option>
                  <option value="WAGONR H3 CNG">Maruti WagonR H3 CNG</option>
                  <option value="MARUTI DZIRE TOUR S CNG">Maruti Dzire Tour S CNG</option>
                </AdminOptionSelect>
              </div>

              <div className="form-group">
                <label>Vehicle Type *</label>
                <div className="radio-pill-group">
                  <button
                    type="button"
                    className={`radio-pill-btn ${formData.type === 'EV' ? 'active' : ''}`}
                    onClick={() => handleChange('type', 'EV')}
                  >
                    EV
                  </button>
                  <button
                    type="button"
                    className={`radio-pill-btn ${formData.type === 'CNG' ? 'active' : ''}`}
                    onClick={() => handleChange('type', 'CNG')}
                  >
                    CNG
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label>Chassis (VIN) Number</label>
                <input
                  type="text"
                  name="vehicle_chassis_vin"
                  autoComplete="off"
                  className="terminal-input"
                  placeholder="Enter chassis / VIN number"
                  value={formData.chassis}
                  onChange={(e) => handleChange('chassis', e.target.value.toUpperCase())}
                />
              </div>

              <div className="form-group">
                <label>Assigned Hub / Yard</label>
                <AdminOptionSelect
                  group="fleet_hub"
                  className="terminal-select"
                  value={formData.hub}
                  onChange={(e) => handleChange('hub', e.target.value)}
                >
                  <option value="">Select base hub / yard</option>
                  <option value="Sikhar Hub Central Operations Yard">Sikhar Hub Central Operations Yard (Okhla)</option>
                  <option value="ABC Motors Gurgaon Workshop Hub">ABC Motors Gurgaon Workshop Hub (Sec 29)</option>
                  <option value="Sikhar Noida Sector 62 Charging Hub">Sikhar Noida Sector 62 Charging Hub</option>
                  <option value="Aerocity Logistics & Transit Yard">Aerocity Logistics &amp; Transit Yard</option>
                </AdminOptionSelect>
              </div>

              <div className="form-group">
                <label>Operational Status</label>
                <AdminOptionSelect
                  group="vehicle_status"
                  className="terminal-select"
                  value={formData.status}
                  onChange={(e) => handleChange('status', e.target.value)}
                >
                  <option value="Ready to Deploy">Ready to Deploy</option>
                  <option value="At Workshop">At Workshop</option>
                  <option value="On Road">On Road</option>
                </AdminOptionSelect>
              </div>

              <div className="form-group full-width">
                <label>Odometer Reading (km)</label>
                <input
                  type="number"
                  min="0"
                  name="vehicle_odometer"
                  autoComplete="off"
                  className="terminal-input"
                  placeholder="Enter odometer in km"
                  value={formData.odometer}
                  onChange={(e) => handleChange('odometer', e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Card 2: RTO Compliance & Notes */}
          <div className="terminal-panel av-section-card" style={{ margin: 0 }}>
            <div className="panel-title-row">
              <div className="panel-title-with-badge">
                <Shield size={18} color="#16a34a" />
                <h3>02 · RTO Compliance &amp; Notes</h3>
              </div>
            </div>

            <div className="av-form-grid">
              <div className="form-group">
                <label>Permit Expiry</label>
                <input
                  type="date"
                  className="terminal-input"
                  value={formData.permitExpiry}
                  onChange={(e) => handleChange('permitExpiry', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Insurance Expiry</label>
                <input
                  type="date"
                  className="terminal-input"
                  value={formData.insuranceExpiry}
                  onChange={(e) => handleChange('insuranceExpiry', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Fitness Certificate Expiry</label>
                <input
                  type="date"
                  className="terminal-input"
                  value={formData.fitnessExpiry}
                  onChange={(e) => handleChange('fitnessExpiry', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>PUC Certificate Expiry</label>
                <input
                  type="date"
                  className="terminal-input"
                  value={formData.pucExpiry}
                  onChange={(e) => handleChange('pucExpiry', e.target.value)}
                />
              </div>

              <div className="form-group full-width">
                <label>Notes</label>
                <textarea
                  className="terminal-input"
                  rows={3}
                  placeholder="Optional remarks about this vehicle..."
                  value={formData.notes}
                  onChange={(e) => handleChange('notes', e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Submission Footer */}
        <div className="form-footer-actions">
          <button type="button" className="btn secondary" onClick={onBack} disabled={loading}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={loading}>
            {loading ? 'Saving...' : isEditMode ? 'Save Vehicle Changes' : 'Save Vehicle'}
          </button>
        </div>
      </form>
    </div>
  );
}
