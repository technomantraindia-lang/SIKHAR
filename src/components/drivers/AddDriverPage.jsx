import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Users,
  User,
  Shield,
  CheckCircle2,
  FileUp,
  FileText,
  Trash2,
  AlertTriangle
} from '../common/Icons';
import { fetchDriversApi, onboardDriverApi, updateDriverApi } from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';

const normPhone10 = (value = '') => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

function detectFileCategory(fileName = '') {
  const lower = fileName.toLowerCase();
  if (lower.includes('aadhaar') || lower.includes('aadhar') || lower.includes('uidai')) return 'aadhaar';
  if (lower.includes('pan')) return 'pan';
  if (lower.includes('dl') || lower.includes('licen')) return 'dl';
  if (lower.includes('police')) return 'police';
  return 'other';
}

const DOC_CATEGORY_LABELS = {
  aadhaar: 'Aadhaar Card',
  pan: 'PAN Card',
  dl: 'Driving Licence',
  police: 'Police Verification',
  other: 'Other Document'
};

function createEmptyFormData() {
  return {
    name: '',
    email: '',
    dob: '',
    gender: '',
    fatherName: '',
    phone: '',
    altPhone: '',
    city: '',
    address: '',
    drivingLicence: '',
    dlExpiry: '',
    dlCategory: '',
    aadhaar: '',
    panCard: '',
    policeVerification: '',
    kycReviewStatus: ''
  };
}

export default function AddDriverPage({ onBack, onDriverCreated, onDriverUpdated, driver = null }) {
  const isEditMode = Boolean(driver);
  const [loading, setLoading] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [mobileVerified, setMobileVerified] = useState(Boolean(driver?.phone));
  const fileInputRef = useRef(null);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [existingDrivers, setExistingDrivers] = useState([]);
  const [formError, setFormError] = useState('');

  const [formData, setFormData] = useState(createEmptyFormData);

  useEffect(() => {
    let active = true;
    fetchDriversApi()
      .then((res) => {
        if (!active) return;
        const list = res?.data?.drivers || res?.drivers || [];
        if (Array.isArray(list)) setExistingDrivers(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const findExistingByNumber = (numStr) => {
    const p10 = normPhone10(numStr);
    if (p10.length < 10) return null;
    return (
      existingDrivers.find(
        (d) =>
          (!driver?.id || d.id !== driver.id) &&
          (normPhone10(d.phone) === p10 || normPhone10(d.altPhone) === p10)
      ) || null
    );
  };

  const duplicatePrimaryOwner = useMemo(
    () => findExistingByNumber(formData.phone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingDrivers, formData.phone, driver?.id]
  );

  const duplicateAltOwner = useMemo(
    () => findExistingByNumber(formData.altPhone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingDrivers, formData.altPhone, driver?.id]
  );

  const samePrimaryAndAlt =
    normPhone10(formData.phone).length >= 10 &&
    normPhone10(formData.altPhone).length >= 10 &&
    normPhone10(formData.phone) === normPhone10(formData.altPhone);

  useEffect(() => {
    if (!driver) {
      setFormData(createEmptyFormData());
      setUploadedFiles([]);
      setMobileVerified(false);
      setOtpSent(false);
      return;
    }
    const kyc = driver.kyc || {};
    setFormData({
      name: driver.name || '',
      email: driver.email || '',
      phone: driver.phone || '',
      altPhone: driver.altPhone || '',
      city: driver.city || driver.location || '',
      address: kyc.address || '',
      drivingLicence: kyc.drivingLicence || '',
      dlExpiry: kyc.dlExpiry || '',
      dlCategory: kyc.dlCategory || '',
      aadhaar: kyc.aadhaar || '',
      panCard: kyc.panCard || '',
      policeVerification: kyc.policeVerification || '',
      kycReviewStatus: kyc.status || '',
      dob: kyc.dob || '',
      gender: kyc.gender || '',
      fatherName: kyc.fatherName || ''
    });
    setMobileVerified(Boolean(driver.phone));
    if (Array.isArray(driver.documents)) {
      setUploadedFiles(
        driver.documents.filter((doc) => doc && doc.fileUrl && doc.fileUrl.length > 50)
      );
    } else {
      setUploadedFiles([]);
    }
  }, [driver]);

  const formatFileSize = (bytes) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleFilesSelected = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const added = await Promise.all(
      files.map(
        (file, idx) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (ev) => {
              const category = detectFileCategory(file.name);
              resolve({
                id: `doc-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
                category,
                type: DOC_CATEGORY_LABELS[category] || 'Driver Document',
                title: file.name,
                fileName: file.name,
                mimeType: file.type || '',
                fileSize: formatFileSize(file.size),
                fileUrl: ev.target.result,
                docNumber:
                  category === 'dl'
                    ? formData.drivingLicence
                    : category === 'aadhaar'
                    ? formData.aadhaar
                    : category === 'pan'
                    ? formData.panCard
                    : '',
                uploadedAt: new Date().toISOString(),
                verified: true,
                status: 'Verified'
              });
            };
            reader.readAsDataURL(file);
          })
      )
    );

    setUploadedFiles((prev) => [...prev, ...added]);
    e.target.value = '';
  };

  const handleUpdateFileCategory = (docId, nextCategory) => {
    setUploadedFiles((prev) =>
      prev.map((doc) =>
        doc.id === docId
          ? {
              ...doc,
              category: nextCategory,
              type: DOC_CATEGORY_LABELS[nextCategory] || 'Driver Document'
            }
          : doc
      )
    );
  };

  const handleRemoveUploadedFile = (docId) => {
    setUploadedFiles((prev) => prev.filter((doc) => doc.id !== docId));
  };

  const updateField = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSendOtp = () => {
    setOtpSent(true);
    setTimeout(() => {
      setMobileVerified(true);
    }, 800);
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setFormError('');
    if (!formData.name.trim() || !formData.phone.trim() || !formData.drivingLicence.trim()) {
      const msg = 'Please fill in required fields: Full Name, Mobile Phone, and Commercial Driving Licence.';
      setFormError(msg);
      alert(msg);
      return;
    }
    if (duplicatePrimaryOwner) {
      const msg = `Driver already exists: ${duplicatePrimaryOwner.name} (${duplicatePrimaryOwner.id}) is already registered with mobile number ${formData.phone.trim()}.`;
      setFormError(msg);
      alert(msg);
      return;
    }
    if (duplicateAltOwner) {
      const msg = `Driver already exists: ${duplicateAltOwner.name} (${duplicateAltOwner.id}) is already registered with alternate number ${formData.altPhone.trim()}.`;
      setFormError(msg);
      alert(msg);
      return;
    }
    if (samePrimaryAndAlt) {
      const msg = 'Alternate mobile number cannot be the same as primary mobile number.';
      setFormError(msg);
      alert(msg);
      return;
    }

    try {
      setLoading(true);

      const payload = {
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        dob: formData.dob.trim(),
        gender: formData.gender,
        fatherName: formData.fatherName.trim(),
        phone: formData.phone.trim(),
        altPhone: formData.altPhone.trim(),
        city: formData.city,
        address: formData.address.trim(),
        drivingLicence: formData.drivingLicence.trim().toUpperCase(),
        dlExpiry: formData.dlExpiry || '',
        dlCategory: formData.dlCategory,
        aadhaar: formData.aadhaar.trim(),
        panCard: formData.panCard.trim().toUpperCase() || '',
        policeVerification: formData.policeVerification || 'Pending Review',
        kycReviewStatus: formData.kycReviewStatus || 'Submitted',
        documents: uploadedFiles,
        replaceDocuments: isEditMode
      };

      const res = isEditMode
        ? await updateDriverApi(driver.id, payload)
        : await onboardDriverApi({
            ...payload,
            leaseAssigned: false,
            vehicleRegistration: '',
            initialBalance: 0
          });
      if (isEditMode && onDriverUpdated) {
        onDriverUpdated(res.data || res.driver);
      } else if (onDriverCreated) {
        onDriverCreated(res.data);
      } else {
        onBack();
      }
    } catch (err) {
      const msg = err.message || 'Failed to onboard driver. Please try again.';
      setFormError(msg);
      alert(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="adp-wrapper">
      {/* Top Header & Breadcrumb Ribbon */}
      <div className="adp-top-ribbon">
        <div className="adp-breadcrumb-cluster">
          <button type="button" className="adp-btn-back-roster" onClick={onBack} title="Back to Driver Directory">
            <span className="adp-back-arrow">←</span>
            <span>Back to Driver Directory</span>
          </button>
          <span className="adp-crumb-sep">/</span>
          <span className="adp-crumb-current">{isEditMode ? 'Edit Driver Profile' : 'Add New Driver'}</span>
        </div>

        <div className="adp-top-actions">
          <button type="button" className="adp-btn-cancel-top" onClick={onBack}>
            Cancel
          </button>
          <button
            type="button"
            className="adp-btn-submit-top"
            onClick={handleSubmit}
            disabled={loading}
          >
            {loading ? 'Saving...' : isEditMode ? '✓ Save Changes' : '✓ Save Driver Profile'}
          </button>
        </div>
      </div>

      {/* Simple Clean Header */}
      <div className="adp-hero-card">
        <div className="adp-hero-left">
          <div className="adp-hero-avatar-badge">
            <Users size={24} />
          </div>
          <div className="adp-hero-copy">
            <h1 className="adp-hero-title">{isEditMode ? 'Edit Driver Profile' : 'Add New Driver'}</h1>
            <p className="adp-hero-desc">
              Fill in the driver&apos;s personal details, contact information, driving licence, and KYC verification details.
            </p>
          </div>
        </div>
      </div>

      {/* Duplicate / Validation Alert Banner */}
      {(formError || duplicatePrimaryOwner || duplicateAltOwner || samePrimaryAndAlt) && (
        <div
          style={{
            marginBottom: '14px',
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#fef2f2',
            border: '1.5px solid #fca5a5',
            color: '#991b1b',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 700
          }}
        >
          <AlertTriangle size={18} />
          <span>
            {formError ||
              (duplicatePrimaryOwner
                ? `Driver already exists: ${duplicatePrimaryOwner.name} (${duplicatePrimaryOwner.id}) is already registered with mobile number ${formData.phone.trim()}.`
                : duplicateAltOwner
                ? `Driver already exists: ${duplicateAltOwner.name} (${duplicateAltOwner.id}) is already registered with alternate number ${formData.altPhone.trim()}.`
                : 'Alternate mobile number cannot be the same as primary mobile number.')}
          </span>
        </div>
      )}

      {/* Full-Width Two-Column Clean Form Layout */}
      <form onSubmit={handleSubmit} noValidate autoComplete="off" className="adp-clean-form">
        <div className="adp-two-cards-grid">

          {/* CARD 1: Personal & Contact */}
          <div className="adp-card-section" id="step-personal">
            <div className="adp-card-header">
              <div className="card-header-icon blue">
                <User size={18} />
              </div>
              <div className="card-header-texts">
                <div className="card-step-badge">01 • PERSONAL &amp; CONTACT</div>
                <h2 className="card-title">Personal &amp; Contact Details</h2>
                <p className="card-sub">Driver identity, mobile number, portal login email, and address.</p>
              </div>
            </div>

            <div className="adp-grid-2col">
              <div className="adp-form-group full-width">
                <label className="adp-field-label">
                  Full Driver Name <span className="req">*</span>
                </label>
                <input
                  type="text"
                  name="driver_full_name"
                  autoComplete="off"
                  className="adp-text-input"
                  required
                  placeholder="Enter full driver name"
                  value={formData.name}
                  onChange={(e) => updateField('name', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">
                  Date of Birth <span className="req">*</span>
                </label>
                <input
                  type="text"
                  className="adp-text-input font-mono"
                  placeholder="DD/MM/YYYY"
                  value={formData.dob}
                  onChange={(e) => updateField('dob', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Gender</label>
                <AdminOptionSelect
                  group="driver_gender"
                  className="adp-select-input"
                  value={formData.gender}
                  onChange={(e) => updateField('gender', e.target.value)}
                >
                  <option value="" disabled>Select gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </AdminOptionSelect>
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Father / Spouse Name</label>
                <input
                  type="text"
                  className="adp-text-input"
                  placeholder="e.g. Rajendra Singh"
                  value={formData.fatherName}
                  onChange={(e) => updateField('fatherName', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">
                  Primary Mobile Number <span className="req">*</span>
                </label>
                <div className="adp-phone-input-wrap">
                  <span className="country-code-pill">+91</span>
                  <input
                    type="tel"
                    name="driver_primary_phone"
                    autoComplete="off"
                    className="adp-text-input phone-field"
                    required
                    placeholder="Enter 10-digit mobile number"
                    value={formData.phone}
                    onChange={(e) => {
                      updateField('phone', e.target.value);
                      if (e.target.value.length >= 10 && !mobileVerified) {
                        setMobileVerified(true);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-verify-otp-pill"
                    onClick={handleSendOtp}
                    title="Verify phone via OTP"
                  >
                    {mobileVerified ? '✓ Verified' : otpSent ? 'Resend' : 'Verify'}
                  </button>
                </div>
                {duplicatePrimaryOwner && (
                  <div style={{ color: '#dc2626', fontSize: '11.5px', fontWeight: 700, marginTop: '4px' }}>
                    Driver already exists: {duplicatePrimaryOwner.name} ({duplicatePrimaryOwner.id})
                  </div>
                )}
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Alternate Mobile Number</label>
                <div className="adp-phone-input-wrap">
                  <span className="country-code-pill">+91</span>
                  <input
                    type="tel"
                    className="adp-text-input phone-field"
                    placeholder="98123 45678"
                    value={formData.altPhone}
                    onChange={(e) => updateField('altPhone', e.target.value)}
                  />
                </div>
                {duplicateAltOwner && (
                  <div style={{ color: '#dc2626', fontSize: '11.5px', fontWeight: 700, marginTop: '4px' }}>
                    Driver already exists: {duplicateAltOwner.name} ({duplicateAltOwner.id})
                  </div>
                )}
                {!duplicateAltOwner && samePrimaryAndAlt && (
                  <div style={{ color: '#dc2626', fontSize: '11.5px', fontWeight: 700, marginTop: '4px' }}>
                    Alternate number must differ from primary number.
                  </div>
                )}
              </div>

              <div className="adp-form-group full-width">
                <label className="adp-field-label">Driver Email Address (Used for Driver Portal Login)</label>
                <input
                  type="email"
                  name="driver_portal_email"
                  autoComplete="new-password"
                  className="adp-text-input"
                  placeholder="Enter driver email address"
                  value={formData.email}
                  onChange={(e) => updateField('email', e.target.value)}
                />
              </div>

              <div className="adp-form-group full-width">
                <label className="adp-field-label">Permanent Residential Address</label>
                <input
                  type="text"
                  className="adp-text-input"
                  placeholder="House / Street / Locality / City"
                  value={formData.address}
                  onChange={(e) => updateField('address', e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* CARD 2: Driving Licence & KYC Verification */}
          <div className="adp-card-section" id="step-kyc">
            <div className="adp-card-header">
              <div className="card-header-icon green">
                <Shield size={18} />
              </div>
              <div className="card-header-texts">
                <div className="card-step-badge">02 • DRIVING LICENCE &amp; KYC</div>
                <h2 className="card-title">Driving Licence &amp; KYC Details</h2>
                <p className="card-sub">Licence details, Aadhaar, PAN, and background verification status.</p>
              </div>
            </div>

            <div className="adp-grid-2col">
              <div className="adp-form-group full-width">
                <label className="adp-field-label">
                  Commercial Driving Licence (DL) Number <span className="req">*</span>
                </label>
                <input
                  type="text"
                  className="adp-text-input font-mono"
                  required
                  placeholder="e.g. GJ06 20250013670"
                  value={formData.drivingLicence}
                  onChange={(e) => updateField('drivingLicence', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Licence Expiry Date</label>
                <input
                  type="date"
                  className="adp-text-input"
                  value={formData.dlExpiry}
                  onChange={(e) => updateField('dlExpiry', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Licence Category</label>
                <AdminOptionSelect
                  group="driver_licence_category"
                  className="adp-select-input"
                  value={formData.dlCategory}
                  onChange={(e) => updateField('dlCategory', e.target.value)}
                >
                  <option value="" disabled>Select category</option>
                  <option value="Commercial LMV">Commercial LMV</option>
                  <option value="Commercial Transport">Commercial Transport</option>
                  <option value="LMV-NT">LMV-NT</option>
                </AdminOptionSelect>
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Aadhaar Card Number</label>
                <input
                  type="text"
                  className="adp-text-input font-mono"
                  placeholder="1234 5678 9012"
                  value={formData.aadhaar}
                  onChange={(e) => updateField('aadhaar', e.target.value)}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">PAN Card Number</label>
                <input
                  type="text"
                  className="adp-text-input font-mono uppercase"
                  placeholder="ABCDE1234F"
                  maxLength={10}
                  value={formData.panCard}
                  onChange={(e) => updateField('panCard', e.target.value.toUpperCase())}
                />
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">Police Verification</label>
                <AdminOptionSelect
                  group="driver_police_verification"
                  className="adp-select-input"
                  value={formData.policeVerification}
                  onChange={(e) => updateField('policeVerification', e.target.value)}
                >
                  <option value="">Select verification status</option>
                  <option value="Verified (Clear)">Verified (Clear)</option>
                  <option value="In Verification">In Verification</option>
                  <option value="Pending Review">Pending Review</option>
                </AdminOptionSelect>
              </div>

              <div className="adp-form-group">
                <label className="adp-field-label">KYC Review Status</label>
                <AdminOptionSelect
                  group="driver_kyc_status"
                  className="adp-select-input"
                  value={formData.kycReviewStatus}
                  onChange={(e) => updateField('kycReviewStatus', e.target.value)}
                >
                  <option value="">Select KYC status</option>
                  <option value="Verified">Verified</option>
                  <option value="Submitted">Submitted</option>
                  <option value="Provisional">Provisional</option>
                </AdminOptionSelect>
              </div>
            </div>
          </div>

        </div>

        {/* CARD 3: Simple Multi-File Document Upload (Images, PDFs, Any Files) */}
        <div className="adp-card-section">
          <div className="adp-card-header" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="card-header-icon blue">
                <FileUp size={18} />
              </div>
              <div className="card-header-texts">
                <div className="card-step-badge">03 • DOCUMENTS &amp; FILES</div>
                <h2 className="card-title">Upload Driver Documents</h2>
                <p className="card-sub">Attach Aadhaar card, PAN card, Driving Licence, or any image / PDF files.</p>
              </div>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.doc,.docx,*/*"
                onChange={handleFilesSelected}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                style={{
                  padding: '9px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#2563eb',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)'
                }}
              >
                <FileUp size={15} />
                <span>Upload Multiple Files (Image / PDF)</span>
              </button>
            </div>
          </div>

          {uploadedFiles.length === 0 ? (
            <div
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              style={{
                border: '1.5px dashed #cbd5e1',
                borderRadius: '10px',
                padding: '22px',
                textAlign: 'center',
                background: '#f8fafc',
                cursor: 'pointer',
                color: '#64748b',
                fontSize: '13px'
              }}
            >
              Click <strong>Upload Multiple Files (Image / PDF)</strong> above to attach Aadhaar, PAN, Driving Licence, or PDF documents.
            </div>
          ) : (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
              gap: '12px'
            }}>
              {uploadedFiles.map((file) => {
                const isImage =
                  String(file.mimeType || '').startsWith('image/') ||
                  String(file.fileUrl || '').startsWith('data:image/');
                const isPdf =
                  String(file.mimeType || '').includes('pdf') ||
                  String(file.fileUrl || '').startsWith('data:application/pdf') ||
                  String(file.fileName || file.title || '').toLowerCase().endsWith('.pdf');

                return (
                  <div
                    key={file.id}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column'
                    }}
                  >
                    <div style={{
                      height: '110px',
                      background: isImage ? '#0f172a' : '#eff6ff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      {isImage ? (
                        <img
                          src={file.fileUrl}
                          alt={file.fileName || file.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <div style={{ textAlign: 'center', color: isPdf ? '#dc2626' : '#2563eb' }}>
                          <FileText size={28} />
                          <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '4px' }}>
                            {isPdf ? 'PDF DOCUMENT' : 'FILE ATTACHED'}
                          </div>
                        </div>
                      )}
                    </div>

                    <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div>
                        <div style={{
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: '#0f172a',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }} title={file.fileName || file.title}>
                          {file.fileName || file.title}
                        </div>
                        {file.fileSize && (
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{file.fileSize}</div>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <select
                          value={file.category || 'other'}
                          onChange={(e) => handleUpdateFileCategory(file.id, e.target.value)}
                          style={{
                            flex: 1,
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '11.5px',
                            background: '#ffffff',
                            color: '#334155'
                          }}
                        >
                          <option value="aadhaar">Aadhaar Card</option>
                          <option value="pan">PAN Card</option>
                          <option value="dl">Driving Licence</option>
                          <option value="police">Police Verification</option>
                          <option value="other">Other Document</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveUploadedFile(file.id)}
                          title="Remove file"
                          style={{
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #fecaca',
                            background: '#fef2f2',
                            color: '#dc2626',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center'
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Form Action Buttons */}
        <div className="adp-master-submit-footer">
          <button
            type="button"
            className="btn-cancel-onboard"
            onClick={onBack}
          >
            Cancel &amp; Return
          </button>
          <button
            type="submit"
            className="btn-submit-onboard"
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="adp-btn-spinner" />
                <span>{isEditMode ? 'Saving Changes...' : 'Creating Driver Profile...'}</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={18} />
                <span>{isEditMode ? 'Save Driver Profile Changes' : 'Save & Activate Driver Profile'}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
