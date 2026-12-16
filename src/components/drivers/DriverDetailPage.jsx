import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Shield,
  Phone,
  CreditCard,
  CheckCircle2,
  FileText,
  AlertTriangle,
  User,
  Trash2,
  Eye,
  X,
  Download,
  FileUp,
  ArrowRight,
  Edit
} from '../common/Icons';
import {
  fetchDriverByIdApi,
  updateDriverStatusApi,
  topupDriverWalletApi,
  deleteDriverApi,
  fetchDriverDocumentsApi,
  addDriverDocumentApi,
  deleteDriverDocumentApi,
  fetchDriverRentalSummaryApi
} from '../../services/api';

function detectFileCategory(fileName = '') {
  const lower = String(fileName).toLowerCase();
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
  other: 'Driver Document'
};

function hasRealFile(doc) {
  const url = doc?.fileUrl;
  return (
    typeof url === 'string' &&
    url.length > 50 &&
    !url.includes('data:image/jpeg;base64,/9j/4AAQSkZJRg==')
  );
}

function isImageDoc(doc) {
  return (
    String(doc?.mimeType || '').startsWith('image/') ||
    String(doc?.fileUrl || '').startsWith('data:image/')
  );
}

function isPdfDoc(doc) {
  return (
    String(doc?.mimeType || '').includes('pdf') ||
    String(doc?.fileUrl || '').startsWith('data:application/pdf') ||
    String(doc?.fileName || doc?.title || '').toLowerCase().endsWith('.pdf')
  );
}

function getStatusDisplay(status) {
  if (status === 'On Duty') return { label: 'Not Available', pillClass: 'status-badge-leave' };
  if (status === 'Ready' || status === 'Standby' || status === 'Unassigned') {
    return { label: 'Available', pillClass: 'status-badge-duty' };
  }
  if (status === 'On Leave') return { label: 'On Leave', pillClass: 'status-badge-leave' };
  if (status === 'Suspended') return { label: 'Suspended', pillClass: 'status-badge-suspended' };
  return { label: status || 'Available', pillClass: 'status-badge-ready' };
}

function formatPhoneClean(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('+')) return val;
  return `+91 ${val}`;
}

export default function DriverDetailPage({ driverId, initialTab = 'overview', onBack, onStatusUpdated, onEdit }) {
  const [driver, setDriver] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(
    initialTab === 'wallet' ? 'wallet' : 'overview'
  );
  const [topupAmount, setTopupAmount] = useState('');
  const [isTopupLoading, setIsTopupLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Uploaded documents state
  const [documents, setDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const multiUploadRef = useRef(null);

  // Modals
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [rentalSummary, setRentalSummary] = useState(null);

  useEffect(() => {
    if (initialTab === 'wallet') {
      setActiveTab('wallet');
    } else {
      setActiveTab('overview');
    }
  }, [initialTab]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  const loadDriverDocuments = useCallback(async () => {
    if (!driverId) return;
    try {
      setLoadingDocs(true);
      const res = await fetchDriverDocumentsApi(driverId);
      if (res?.data?.documents) {
        setDocuments(res.data.documents);
      }
    } catch (err) {
      console.warn('Could not fetch driver documents:', err.message);
    } finally {
      setLoadingDocs(false);
    }
  }, [driverId]);

  const loadDriverData = useCallback(async () => {
    if (!driverId) return;
    try {
      setLoading(true);
      const res = await fetchDriverByIdApi(driverId);
      setDriver(res);
      loadDriverDocuments();
      if (res) {
        fetchDriverRentalSummaryApi(res.id || driverId, res.phone || '', res.name || '')
          .then((summary) => setRentalSummary(summary))
          .catch((e) => console.warn('Could not load driver rental summary:', e.message));
      }
    } catch (err) {
      console.error('Failed to load driver details:', err);
    } finally {
      setLoading(false);
    }
  }, [driverId, loadDriverDocuments]);

  useEffect(() => {
    loadDriverData();
  }, [loadDriverData]);

  const formatFileSize = (bytes) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleMultiFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !driver?.id) return;

    try {
      setIsUploadingFiles(true);
      for (const file of files) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const category = detectFileCategory(file.name);
        await addDriverDocumentApi(driver.id, {
          type: DOC_CATEGORY_LABELS[category] || 'Driver Document',
          title: file.name,
          fileName: file.name,
          mimeType: file.type || '',
          fileSize: formatFileSize(file.size),
          fileUrl: dataUrl,
          docNumber: '',
          verified: true
        });
      }
      await loadDriverDocuments();
      showToast(`Uploaded ${files.length} file${files.length > 1 ? 's' : ''} successfully.`);
    } catch (err) {
      alert('Failed to upload file: ' + (err.message || 'Unknown error'));
    } finally {
      setIsUploadingFiles(false);
      e.target.value = '';
    }
  };

  const handleDeleteDocument = async (doc) => {
    if (!driver?.id) return;
    if (!window.confirm(`Remove "${doc.fileName || doc.title || 'this file'}"?`)) return;
    try {
      await deleteDriverDocumentApi(driver.id, doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      showToast(`Removed "${doc.fileName || doc.title}".`);
    } catch (err) {
      alert('Failed to delete file: ' + (err.message || 'Unknown error'));
    }
  };

  const handleStatusSwitch = async (newStatus) => {
    if (!driver) return;
    try {
      await updateDriverStatusApi(driver.id, newStatus);
      setDriver((prev) => ({ ...prev, status: newStatus }));
      showToast(`Driver status updated to "${getStatusDisplay(newStatus).label}"`);
      if (onStatusUpdated) onStatusUpdated();
    } catch (err) {
      alert(err.message || 'Failed to update status');
    }
  };

  const handleTopup = async (e) => {
    e.preventDefault();
    if (!driver || !topupAmount) return;
    try {
      setIsTopupLoading(true);
      const res = await topupDriverWalletApi(driver.id, topupAmount, 'Admin Top-Up Voucher');
      setDriver(res.data);
      setTopupAmount('');
      showToast(`₹${topupAmount} credited to ${driver.name}'s wallet.`);
      if (onStatusUpdated) onStatusUpdated();
    } catch (err) {
      alert(err.message || 'Failed to credit wallet');
    } finally {
      setIsTopupLoading(false);
    }
  };

  const handleDeleteDriverConfirm = async () => {
    if (!driver) return;
    try {
      setIsDeleting(true);
      await deleteDriverApi(driver.id);
      setShowDeleteConfirmModal(false);
      showToast(`Driver ${driver.name} deleted.`);
      if (onStatusUpdated) onStatusUpdated();
      setTimeout(() => onBack(), 500);
    } catch (err) {
      alert('Failed to delete driver: ' + (err.message || 'Unknown error'));
    } finally {
      setIsDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="driver-detail-page-container">
        <div className="driver-detail-loading-state">
          <div className="loading-spinner"></div>
          <p>Loading driver details...</p>
        </div>
      </div>
    );
  }

  if (!driver) {
    return (
      <div className="driver-detail-page-container">
        <div className="driver-detail-error-card">
          <AlertTriangle size={36} className="text-red" />
          <h3>Driver Profile Not Found</h3>
          <p>Could not load profile for driver ID: {driverId}</p>
          <button className="btn-secondary" onClick={onBack}>
            ← Back to Driver Directory
          </button>
        </div>
      </div>
    );
  }

  const initials = (driver.name || 'DR')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const statusDisplay = getStatusDisplay(driver.status);
  const uploadedFilesList = (documents || []).filter(hasRealFile);

  const personalInfoRows = [
    { label: 'Full Name', value: driver.name || '' },
    { label: 'City / Hub', value: driver.city || driver.location || '' },
    { label: 'Mobile Number', value: formatPhoneClean(driver.phone), mono: true },
    { label: 'Alternate Mobile', value: formatPhoneClean(driver.altPhone), mono: true },
    { label: 'Email Address', value: driver.email || '', isEmail: true },
    { label: 'Date of Birth', value: driver.kyc?.dob || '' },
    { label: 'Gender', value: driver.kyc?.gender || '' },
    { label: 'Father / Spouse Name', value: driver.kyc?.fatherName || '' },
    { label: 'Residential Address', value: driver.kyc?.address || '', fullWidth: true }
  ];

  const kycStatusLabel = driver.kyc?.status || 'Submitted';
  const policeStatus = driver.kyc?.policeVerification || 'Pending Review';

  const kycInfoRows = [
    { label: 'Driving Licence Number', value: driver.kyc?.drivingLicence || '', mono: true },
    { label: 'Licence Expiry Date', value: driver.kyc?.dlExpiry || '' },
    { label: 'Licence Category', value: driver.kyc?.dlCategory || '' },
    { label: 'Aadhaar Card Number', value: driver.kyc?.aadhaar || '', mono: true, badge: driver.kyc?.aadhaar ? 'UIDAI' : '' },
    { label: 'PAN Card Number', value: driver.kyc?.panCard || '', mono: true },
    {
      label: 'Police Verification',
      value: policeStatus,
      isSuccess: policeStatus.toLowerCase().includes('verified') || policeStatus.toLowerCase().includes('clear')
    }
  ];

  return (
    <div className="driver-detail-page-container">
      {toastMessage && (
        <div className="driver-action-toast-float">
          <CheckCircle2 size={16} className="text-green" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Breadcrumb & Actions */}
      <div className="driver-detail-top-nav-bar">
        <div className="nav-left-breadcrumb">
          <button className="btn-back-roster" onClick={onBack} title="Back to Driver Directory">
            <span className="back-arrow">←</span>
            <span>Back to Driver Directory</span>
          </button>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-crumb current">{driver.name}</span>
        </div>

        <div className="nav-right-actions">
          <button className="btn-refresh-telemetry" onClick={() => onEdit?.(driver)} title="Edit Driver Profile">
            <Edit size={14} />
            <span>Edit Driver</span>
          </button>
          <a href={`tel:${driver.phone}`} className="btn-quick-call" title={`Call ${driver.phone}`}>
            <Phone size={14} />
            <span>Call Driver</span>
          </a>
          <button
            type="button"
            className="btn-refresh-telemetry"
            style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fff5f5' }}
            onClick={() => setShowDeleteConfirmModal(true)}
            title="Delete Driver"
          >
            <Trash2 size={14} />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Executive Hero Header */}
      <div
        className="driver-detail-hero-banner"
        style={{
          background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
          borderTop: '3px solid #2563eb',
          padding: '22px 26px'
        }}
      >
        <div className="hero-profile-primary" style={{ gap: '18px' }}>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div
              className="driver-big-avatar-circle"
              style={{
                width: '66px',
                height: '66px',
                background: 'linear-gradient(135deg, #1d4ed8 0%, #3b82f6 100%)',
                boxShadow: '0 8px 20px -4px rgba(37, 99, 235, 0.35)',
                border: '3px solid #ffffff'
              }}
            >
              <span className="avatar-initials-text" style={{ fontSize: '22px' }}>{initials}</span>
            </div>
            <span
              title={statusDisplay.label}
              style={{
                position: 'absolute',
                right: '2px',
                bottom: '2px',
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                border: '2.5px solid #ffffff',
                background: driver.status === 'Ready' ? '#16a34a' : driver.status === 'Suspended' ? '#dc2626' : '#f59e0b'
              }}
            />
          </div>

          <div className="hero-driver-headings">
            <div className="hero-title-row" style={{ gap: '10px', flexWrap: 'wrap' }}>
              <h1 className="driver-hero-name" style={{ fontSize: '21px', letterSpacing: '-0.02em' }}>{driver.name}</h1>
              <span className={`driver-status-pill-lg ${statusDisplay.pillClass}`}>
                <span className="duty-dot">●</span> {statusDisplay.label}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  fontFamily: 'monospace',
                  color: '#475569',
                  background: '#f1f5f9',
                  border: '1px solid #e2e8f0',
                  padding: '2px 8px',
                  borderRadius: '6px'
                }}
              >
                ID: {driver.id}
              </span>
            </div>

            <div className="hero-identity-meta-strip" style={{ marginTop: '6px', gap: '10px', flexWrap: 'wrap' }}>
              <span className="meta-item" style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '3px 9px', borderRadius: '6px', fontSize: '12.5px' }}>
                <Phone size={12} className="text-muted" />
                <strong style={{ color: '#0f172a' }}>{formatPhoneClean(driver.phone) || 'No phone'}</strong>
              </span>
              <span className="meta-item" style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '3px 9px', borderRadius: '6px', fontSize: '12.5px', color: driver.email ? '#1d4ed8' : '#64748b' }}>
                <span>✉</span>
                <strong>{driver.email || 'Email not added'}</strong>
                {!driver.email && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(driver)}
                    style={{
                      marginLeft: '4px',
                      padding: '1px 7px',
                      borderRadius: '4px',
                      border: '1px solid #bfdbfe',
                      background: '#eff6ff',
                      color: '#2563eb',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    + Add
                  </button>
                )}
              </span>
              {(driver.city || driver.location) && (
                <span className="meta-item" style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '3px 9px', borderRadius: '6px', fontSize: '12.5px', color: '#475569' }}>
                  <span>📍</span>
                  <strong>{driver.city || driver.location}</strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Quick Status Switch */}
        <div className="hero-quick-status-control">
          <span className="quick-status-lbl">STATUS UPDATE:</span>
          <div className="status-toggle-pill-group">
            <button
              className={`status-btn-pill on-duty ${driver.status === 'On Duty' ? 'active' : ''}`}
              onClick={() => handleStatusSwitch('On Duty')}
            >
              Not Available
            </button>
            <button
              className={`status-btn-pill ${driver.status === 'Ready' ? 'active' : ''}`}
              style={driver.status === 'Ready' ? { background: '#16a34a', color: '#ffffff', borderColor: '#16a34a' } : {}}
              onClick={() => handleStatusSwitch('Ready')}
            >
              Available
            </button>
            <button
              className={`status-btn-pill leave ${driver.status === 'On Leave' ? 'active' : ''}`}
              onClick={() => handleStatusSwitch('On Leave')}
            >
              Leave
            </button>
            <button
              className={`status-btn-pill block ${driver.status === 'Suspended' ? 'active' : ''}`}
              onClick={() => handleStatusSwitch('Suspended')}
            >
              Block
            </button>
          </div>
        </div>
      </div>

      {/* Clean 3-Tab Header */}
      <div className="driver-detail-tabs-header">
        <button
          className={`detail-tab-item ${activeTab === 'overview' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <User size={16} />
          <span>Driver Details &amp; Documents</span>
        </button>

        <button
          className={`detail-tab-item ${activeTab === 'wallet' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('wallet')}
        >
          <CreditCard size={16} />
          <span>3-Pocket Smart Wallet</span>
          {driver.wallet?.postedBalance < 0 && (
            <span className="tab-pill-alert">Negative</span>
          )}
        </button>
      </div>

      {/* TAB 1: CLEAN DRIVER DETAILS & UPLOADED DOCUMENTS */}
      {activeTab === 'overview' && (
        <div className="driver-detail-tab-content" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Side-by-Side Personal Info & KYC Info Cards */}
          <div className="overview-two-col-layout">
            {/* Personal & Contact Card */}
            <div className="overview-col-card" style={{ boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '9px',
                    background: '#eff6ff',
                    border: '1px solid #dbeafe',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0
                  }}>
                    <User size={16} className="text-blue" />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 750, color: '#0f172a' }}>Personal &amp; Contact Details</h3>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>Driver identity &amp; primary reachability</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEdit?.(driver)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: '7px',
                    border: '1px solid #dbeafe',
                    background: '#f8fafc',
                    color: '#2563eb',
                    fontSize: '12px',
                    fontWeight: 650,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Edit size={12} />
                  <span>Edit</span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                {personalInfoRows.map((item) => {
                  const hasVal = Boolean(item.value);
                  return (
                    <div
                      key={item.label}
                      style={{
                        gridColumn: item.fullWidth ? '1 / -1' : undefined,
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '10px 13px'
                      }}
                    >
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
                        {item.label}
                      </div>
                      {item.isEmail && !hasVal && onEdit ? (
                        <button
                          type="button"
                          onClick={() => onEdit(driver)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            color: '#2563eb',
                            fontSize: '13px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          + Add Email Address
                        </button>
                      ) : (
                        <div style={{
                          fontSize: '13.5px',
                          fontWeight: hasVal ? 700 : 500,
                          color: hasVal ? '#0f172a' : '#94a3b8',
                          fontFamily: item.mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined,
                          wordBreak: 'break-word'
                        }}>
                          {hasVal ? item.value : 'Not provided'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Driving Licence & KYC Card */}
            <div className="overview-col-card" style={{ boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '9px',
                    background: '#ecfdf5',
                    border: '1px solid #bbf7d0',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0
                  }}>
                    <Shield size={16} color="#059669" />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 750, color: '#0f172a' }}>Driving Licence &amp; KYC Details</h3>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>Government ID, DL validity &amp; clearance</div>
                  </div>
                </div>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 750,
                    background: kycStatusLabel.toLowerCase().includes('verif') || kycStatusLabel.toLowerCase().includes('clear') ? '#dcfce7' : '#eff6ff',
                    color: kycStatusLabel.toLowerCase().includes('verif') || kycStatusLabel.toLowerCase().includes('clear') ? '#166534' : '#1d4ed8',
                    border: '1px solid rgba(37, 99, 235, 0.15)'
                  }}
                >
                  KYC: {kycStatusLabel}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                {kycInfoRows.map((item) => {
                  const hasVal = Boolean(item.value);
                  return (
                    <div
                      key={item.label}
                      style={{
                        background: item.isSuccess ? '#f0fdf4' : '#f8fafc',
                        border: `1px solid ${item.isSuccess ? '#bbf7d0' : '#e2e8f0'}`,
                        borderRadius: '10px',
                        padding: '10px 13px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontSize: '10.5px', fontWeight: 700, color: item.isSuccess ? '#15803d' : '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          {item.label}
                        </span>
                        {item.badge && (
                          <span style={{ fontSize: '9.5px', fontWeight: 800, color: '#059669', background: '#dcfce7', padding: '1px 5px', borderRadius: '4px' }}>
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <div style={{
                        fontSize: '13.5px',
                        fontWeight: hasVal ? 700 : 500,
                        color: item.isSuccess ? '#166534' : hasVal ? '#0f172a' : '#94a3b8',
                        fontFamily: item.mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined,
                        wordBreak: 'break-word'
                      }}>
                        {hasVal ? item.value : 'Not provided'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Lease / Rapido Revenue Share Summary Card (Context-Aware by Deal Type) */}
          {(() => {
            const activeLease = rentalSummary?.activeLease || null;
            const effectiveDealType = activeLease?.dealType || driver?.deal?.type || '';
            const isRapidoPlan = Boolean(String(effectiveDealType).toLowerCase().includes('revenue') || String(effectiveDealType).toLowerCase().includes('rapido'));
            const approvedLeaves = Array.isArray(rentalSummary?.approvedLeaveDates) ? rentalSummary.approvedLeaveDates : [];
            const dailyRateAmt = Number(activeLease?.rateAmount || activeLease?.dailyRate || 0);

            return (
              <div className="detail-section-white-card" style={{ borderRadius: '16px', boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '10px',
                      background: isRapidoPlan ? '#f5f3ff' : '#eef2ff',
                      color: isRapidoPlan ? '#6d28d9' : '#4f46e5',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <FileText size={17} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 750, color: '#0f172a' }}>
                        {isRapidoPlan
                          ? 'Rapido Sharing & Daily Invoices'
                          : 'Fixed Lease Agreement · Daily Invoices'}
                      </h3>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        {isRapidoPlan
                          ? `Live Rapido trip share summary (${rentalSummary?.todayDate || 'Today'})`
                          : `Live fixed lease billing & attendance summary (${rentalSummary?.todayDate || 'Today'})`}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {!isRapidoPlan && rentalSummary?.todayOnLeave && (
                      <span style={{
                        background: '#fef2f2',
                        color: '#b91c1c',
                        border: '1px solid #fecaca',
                        fontSize: '11.5px',
                        fontWeight: 750,
                        padding: '4px 10px',
                        borderRadius: '999px'
                      }}>
                        Absent / On Leave Today · No Rent Cut
                      </span>
                    )}
                    {activeLease && (
                      <span style={{
                        background: isRapidoPlan ? '#f5f3ff' : '#dcfce7',
                        color: isRapidoPlan ? '#6d28d9' : '#15803d',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: '999px'
                      }}>
                        {activeLease.leaseNumber} · {activeLease.dealType || 'Active'}
                      </span>
                    )}
                  </div>
                </div>

                {isRapidoPlan ? (
                  /* RAPIDO / REVENUE SHARE ONLY */
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Rapido Sharing Plan</div>
                      {activeLease ? (
                        <>
                          <div style={{ fontSize: '14px', fontWeight: 750, color: '#0f172a', marginTop: '4px' }}>
                            {activeLease.vehicleRegistration || 'Unassigned'} · {activeLease.dealType}
                          </div>
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                            {Array.isArray(activeLease.revenueSlabs) && activeLease.revenueSlabs.length > 0
                              ? `${activeLease.revenueSlabs.length} Daily Slabs (${rentalSummary?.rapidoSummary?.driverSharePercent}% Driver / ${rentalSummary?.rapidoSummary?.sikharSharePercent}% Sikhar)`
                              : `Share: ${activeLease.driverSharePercent || 75}% Driver / ${activeLease.sikharSharePercent || 25}% Sikhar`}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                            Term: {activeLease.startDate || '—'} to {activeLease.endDate || 'Open'}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '6px' }}>No active Rapido plan</div>
                      )}
                    </div>

                    <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#6d28d9', textTransform: 'uppercase' }}>
                        Rapido Today ({rentalSummary?.rapidoSummary?.today?.tripCount || 0} trips)
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#4c1d95', marginTop: '4px' }}>
                        ₹{Number(rentalSummary?.rapidoSummary?.today?.grossEarnings || 0).toLocaleString('en-IN')} Gross
                      </div>
                      <div style={{ fontSize: '12px', color: '#5b21b6', marginTop: '2px' }}>
                        Driver {rentalSummary?.rapidoSummary?.driverSharePercent || 75}%: <strong>₹{Number(rentalSummary?.rapidoSummary?.today?.driverShare || 0).toLocaleString('en-IN')}</strong> · Sikhar: <strong>₹{Number(rentalSummary?.rapidoSummary?.today?.sikharShare || 0).toLocaleString('en-IN')}</strong>
                      </div>
                    </div>

                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
                        Rapido All-Time ({rentalSummary?.rapidoSummary?.allTime?.tripCount || 0} trips)
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#14532d', marginTop: '4px' }}>
                        ₹{Number(rentalSummary?.rapidoSummary?.allTime?.grossEarnings || 0).toLocaleString('en-IN')} Gross
                      </div>
                      <div style={{ fontSize: '12px', color: '#166534', marginTop: '2px' }}>
                        Driver Earned: <strong>₹{Number(rentalSummary?.rapidoSummary?.allTime?.driverShare || 0).toLocaleString('en-IN')}</strong> · Sikhar: <strong>₹{Number(rentalSummary?.rapidoSummary?.allTime?.sikharShare || 0).toLocaleString('en-IN')}</strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* BOOKINGS & LEASE (FIXED LEASE) ONLY — NO RAPIDO CARDS */
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Active Booking / Lease</div>
                      {activeLease ? (
                        <>
                          <div style={{ fontSize: '14px', fontWeight: 750, color: '#0f172a', marginTop: '4px' }}>
                            {activeLease.vehicleRegistration || 'Unassigned'} · {activeLease.dealType || 'Fixed Lease'}
                          </div>
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                            Daily Rate: <strong>₹{dailyRateAmt.toLocaleString('en-IN')}/day</strong> ({activeLease.billingFrequency || 'Daily'})
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                            Term: {activeLease.startDate || '—'} to {activeLease.endDate || 'Open'}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '6px' }}>No active lease agreement</div>
                      )}
                    </div>

                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>Escrow Deposit &amp; Status</div>
                      {activeLease ? (
                        <>
                          <div style={{ fontSize: '16px', fontWeight: 800, color: '#1e3a8a', marginTop: '4px' }}>
                            ₹{Number(activeLease.securityDeposit || 0).toLocaleString('en-IN')}
                          </div>
                          <div style={{ fontSize: '12px', color: activeLease.depositStatus === 'Pending' ? '#b45309' : '#15803d', fontWeight: 700, marginTop: '2px' }}>
                            {activeLease.depositStatus === 'Pending'
                              ? `Pending Deposit: ₹${Number(activeLease.depositPending ?? activeLease.securityDeposit ?? 0).toLocaleString('en-IN')}`
                              : `✓ ${activeLease.depositStatus || 'Held in Escrow'}`}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '6px' }}>—</div>
                      )}
                    </div>

                    <div style={{ background: approvedLeaves.length > 0 ? '#fef2f2' : '#f0fdf4', border: `1px solid ${approvedLeaves.length > 0 ? '#fecaca' : '#bbf7d0'}`, borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: approvedLeaves.length > 0 ? '#b91c1c' : '#15803d', textTransform: 'uppercase' }}>
                        Leave &amp; Absent Exemptions
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: approvedLeaves.length > 0 ? '#991b1b' : '#14532d', marginTop: '4px' }}>
                        {approvedLeaves.length} Day{approvedLeaves.length === 1 ? '' : 's'} Absent
                      </div>
                      <div style={{ fontSize: '12px', color: approvedLeaves.length > 0 ? '#b91c1c' : '#166534', marginTop: '2px' }}>
                        {approvedLeaves.length > 0
                          ? `Exempted: ${approvedLeaves.join(', ')} (No Rent Cut)`
                          : 'Regular daily lease billing active'}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '8px' }}>
                    Today&apos;s Generated Invoices ({rentalSummary?.todayInvoices?.length || 0})
                  </div>
                  {rentalSummary?.todayInvoices && rentalSummary.todayInvoices.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {rentalSummary.todayInvoices.map((inv) => (
                        <div
                          key={inv.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 12px',
                            borderRadius: '8px',
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            fontSize: '12.5px'
                          }}
                        >
                          <div>
                            <strong style={{ color: '#0f172a' }}>{inv.invoiceNumber || inv.id}</strong>
                            <span style={{ color: '#64748b', marginLeft: '8px' }}>{inv.dealType || inv.category || 'Daily Rental'}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <span style={{ fontWeight: 700, color: '#0f172a' }}>₹{Number(inv.totalAmount || 0).toLocaleString('en-IN')}</span>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '999px',
                              fontSize: '11px',
                              fontWeight: 700,
                              background: inv.status === 'Paid' || inv.status === 'Waived' ? '#dcfce7' : '#fef3c7',
                              color: inv.status === 'Paid' || inv.status === 'Waived' ? '#15803d' : '#b45309'
                            }}>
                              {inv.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '12px', color: '#94a3b8', padding: '8px 12px', background: '#f8fafc', borderRadius: '8px' }}>
                      {!isRapidoPlan && rentalSummary?.todayOnLeave
                        ? 'Driver is on approved leave today — no daily lease invoice generated.'
                        : 'No invoice generated for today yet.'}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Uploaded Documents & Files Card */}
          <div className="detail-section-white-card" id="onpage-document-vault" style={{ borderRadius: '16px', boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '9px',
                  background: '#eef2ff',
                  border: '1px solid #c7d2fe',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0
                }}>
                  <FileText size={16} color="#4f46e5" />
                </div>
                <div>
                  <h3 className="section-block-title" style={{ margin: 0, fontSize: '14.5px' }}>
                    Uploaded Documents &amp; Files ({uploadedFilesList.length})
                  </h3>
                  <p className="text-muted text-xs" style={{ margin: '2px 0 0' }}>
                    Aadhaar card, PAN card, driving licence, PDFs, or any uploaded driver files.
                  </p>
                </div>
              </div>

              <div>
                <input
                  ref={multiUploadRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,*/*"
                  onChange={handleMultiFileUpload}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => multiUploadRef.current && multiUploadRef.current.click()}
                  disabled={isUploadingFiles}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                    color: '#ffffff',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: isUploadingFiles ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    boxShadow: '0 3px 10px -2px rgba(37, 99, 235, 0.35)'
                  }}
                >
                  <FileUp size={15} />
                  <span>{isUploadingFiles ? 'Uploading...' : '+ Upload Multiple Files'}</span>
                </button>
              </div>
            </div>

            {loadingDocs ? (
              <div style={{ textAlign: 'center', padding: '28px', color: '#64748b', fontSize: '13px' }}>
                Loading uploaded files...
              </div>
            ) : uploadedFilesList.length === 0 ? (
              <div
                onClick={() => multiUploadRef.current && multiUploadRef.current.click()}
                style={{
                  textAlign: 'center',
                  padding: '28px 20px',
                  background: 'linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)',
                  borderRadius: '12px',
                  border: '1.5px dashed #cbd5e1',
                  color: '#475569',
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                <div style={{
                  width: '42px',
                  height: '42px',
                  margin: '0 auto 10px',
                  borderRadius: '12px',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  display: 'grid',
                  placeItems: 'center',
                  color: '#2563eb',
                  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)'
                }}>
                  <FileUp size={18} />
                </div>
                <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                  No documents uploaded yet
                </div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '12px' }}>
                  Click here or <strong>+ Upload Multiple Files</strong> to attach KYC scans or PDFs.
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {['Aadhaar Card', 'PAN Card', 'Driving Licence', 'Police Verification'].map((docLbl) => (
                    <span
                      key={docLbl}
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: '#475569',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        padding: '3px 9px',
                        borderRadius: '999px'
                      }}
                    >
                      {docLbl}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
                gap: '14px'
              }}>
                {uploadedFilesList.map((doc) => {
                  const isImg = isImageDoc(doc);
                  const isPdf = isPdfDoc(doc);
                  const displayName = doc.fileName || doc.title || doc.type || 'Uploaded File';

                  return (
                    <div
                      key={doc.id}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        background: '#ffffff',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}
                    >
                      <div
                        onClick={() => setPreviewDoc(doc)}
                        style={{
                          height: '140px',
                          background: isImg ? '#0f172a' : '#eff6ff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer'
                        }}
                        title="Click to view file"
                      >
                        {isImg ? (
                          <img
                            src={doc.fileUrl}
                            alt={displayName}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <div style={{ textAlign: 'center', color: isPdf ? '#dc2626' : '#2563eb' }}>
                            <FileText size={34} />
                            <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '6px' }}>
                              {isPdf ? 'PDF FILE' : 'DOCUMENT FILE'}
                            </div>
                          </div>
                        )}
                      </div>

                      <div style={{ padding: '12px' }}>
                        <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#2563eb', textTransform: 'uppercase', marginBottom: '2px' }}>
                          {doc.type || doc.category || 'Document'}
                        </div>
                        <div style={{
                          fontSize: '13px',
                          fontWeight: 700,
                          color: '#0f172a',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }} title={displayName}>
                          {displayName}
                        </div>
                        {doc.fileSize && (
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{doc.fileSize}</div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid #bfdbfe',
                                background: '#eff6ff',
                                color: '#2563eb',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              <Eye size={12} />
                              <span>View</span>
                            </button>
                            <a
                              href={doc.fileUrl}
                              download={displayName}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid #cbd5e1',
                                background: '#f8fafc',
                                color: '#334155',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              <Download size={12} />
                              <span>Download</span>
                            </a>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc)}
                            title="Delete file"
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              border: '1px solid #fecaca',
                              background: '#fff1f2',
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

        </div>
      )}

      {/* TAB 2: 3-POCKET SMART WALLET */}
      {activeTab === 'wallet' && (
        <div className="driver-detail-tab-content">
          <div className="detail-section-white-card">
            <h3 className="section-block-title">3-Pocket Smart Wallet Balance</h3>

            {(driver.wallet?.pendingLeases?.length > 0 || driver.wallet?.outstandingDues > 0) && (
              <div className="outstanding-dues-alert-banner" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                  <div className="dues-alert-left">
                    <div className="dues-alert-icon-wrap">
                      <AlertTriangle size={22} color="#b45309" />
                    </div>
                    <div>
                      <h4 className="dues-alert-title">
                        Pending Lease Dues: ₹{Number(driver.wallet.pendingLeaseDues || driver.wallet.outstandingDues || 0).toLocaleString('en-IN')}
                      </h4>
                      <p className="dues-alert-desc">
                        Wallet had insufficient funds when lease was created. Top up the wallet to automatically clear pending lease charges.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-settle-outstanding"
                    onClick={() => setTopupAmount(String(driver.wallet.outstandingDues || driver.wallet.pendingLeaseDues || ''))}
                  >
                    <span>Settle Pending Lease</span>
                    <ArrowRight size={14} />
                  </button>
                </div>

                {Array.isArray(driver.wallet?.pendingLeases) && driver.wallet.pendingLeases.length > 0 && (
                  <div style={{ display: 'grid', gap: '8px', paddingTop: '8px', borderTop: '1px solid #fde68a' }}>
                    {driver.wallet.pendingLeases.map((pl) => (
                      <div
                        key={pl.leaseId || pl.leaseNumber}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px',
                          background: '#ffffff',
                          border: '1px solid #fed7aa',
                          borderRadius: '8px',
                          padding: '8px 12px'
                        }}
                      >
                        <div style={{ fontSize: '12.5px', color: '#0f172a' }}>
                          <strong>{pl.leaseNumber || pl.leaseId}</strong>
                          {pl.vehicleRegistration ? ` · ${pl.vehicleRegistration}` : ''}
                          {pl.billingFrequency ? ` (${pl.billingFrequency})` : ''}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: '#fef3c7',
                            color: '#b45309',
                            fontSize: '11px',
                            fontWeight: 700
                          }}>
                            Pending Lease
                          </span>
                          <strong style={{ color: '#dc2626', fontSize: '13px' }}>
                            ₹{Number(pl.pendingAmount || 0).toLocaleString('en-IN')} due
                          </strong>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="wallet-three-pocket-grid-lg">
              <div className="pocket-box-lg posted">
                <span className="pocket-lbl-lg">POSTED BALANCE</span>
                <strong className={`pocket-val-lg ${(driver.wallet?.postedBalance || 0) < 0 ? 'text-red' : ''}`}>
                  ₹{(driver.wallet?.postedBalance || 0).toLocaleString('en-IN')}
                </strong>
                <span className="pocket-sub-lg">Total ledger funds</span>
              </div>

              <div className="pocket-box-lg hold">
                <span className="pocket-lbl-lg">ACTIVE HOLDS</span>
                <strong className="pocket-val-lg text-orange">
                  ₹{(driver.wallet?.activeHolds || 0).toLocaleString('en-IN')}
                </strong>
                <span className="pocket-sub-lg">Reserved funds</span>
              </div>

              <div className="pocket-box-lg spendable">
                <span className="pocket-lbl-lg">SPENDABLE BALANCE</span>
                <strong className="pocket-val-lg text-green">
                  ₹{(driver.wallet?.spendableBalance || 0).toLocaleString('en-IN')}
                </strong>
                <span className="pocket-sub-lg">Available balance</span>
              </div>
            </div>

            <div className="wallet-topup-container-lg">
              <h4 className="topup-form-heading">Credit Wallet / Issue Top-Up Voucher</h4>
              <form onSubmit={handleTopup} className="wallet-topup-form-lg">
                <div className="topup-input-wrapper-lg">
                  <span className="rupee-icon-box">₹</span>
                  <input
                    type="number"
                    placeholder="Enter amount (e.g. 1000)"
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(e.target.value)}
                    min="50"
                    required
                    className="topup-input-field-lg"
                  />
                </div>

                <div className="preset-amount-chips">
                  {[500, 1000, 2000, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className="preset-chip"
                      onClick={() => setTopupAmount(amt.toString())}
                    >
                      +₹{amt.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={isTopupLoading || !topupAmount}
                  className="btn-add-balance-lg"
                >
                  {isTopupLoading ? 'Processing...' : 'Add Balance'}
                </button>
              </form>
            </div>

            <div className="wallet-ledger-container-lg">
              <div className="ledger-header-row">
                <h4 className="ledger-heading">Recent Wallet Transactions</h4>
                <span className="ledger-count-badge">
                  {driver.wallet?.recentTransactions?.length || 0} Transactions
                </span>
              </div>

              <div className="ledger-table-responsive-wrapper">
                <table className="ledger-table-lg">
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Transaction Type</th>
                      <th>Amount</th>
                      <th>Method / Reference</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {driver.wallet?.recentTransactions?.map((tx, idx) => {
                      const isCredit = String(tx.amount || '').startsWith('+');
                      return (
                        <tr key={idx} className="ledger-row">
                          <td className="tx-date-cell">{tx.date}</td>
                          <td className="tx-type-cell"><strong>{tx.type}</strong></td>
                          <td className={`tx-amount-cell ${isCredit ? 'credit text-green' : 'debit text-red'}`}>
                            {tx.amount}
                          </td>
                          <td className="tx-method-cell">
                            <span className="method-pill">{tx.method}</span>
                          </td>
                          <td className="tx-status-cell">
                            <span className="pill green">{tx.status || 'Success'}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW MODAL FOR UPLOADED IMAGE / PDF */}
      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(4px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '14px',
              width: 'min(820px, 94vw)',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.35)'
            }}
          >
            <div style={{
              padding: '14px 18px',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <div>
                <strong style={{ fontSize: '15px', color: '#0f172a' }}>
                  {previewDoc.fileName || previewDoc.title || 'Document Preview'}
                </strong>
                <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                  {previewDoc.type || previewDoc.category} {previewDoc.fileSize ? `• ${previewDoc.fileSize}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <a
                  href={previewDoc.fileUrl}
                  download={previewDoc.fileName || previewDoc.title || 'document'}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    background: '#2563eb',
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Download size={13} />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '4px' }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div style={{ padding: '16px', overflow: 'auto', textAlign: 'center', background: '#f8fafc', flex: 1 }}>
              {isImageDoc(previewDoc) ? (
                <img
                  src={previewDoc.fileUrl}
                  alt={previewDoc.fileName || previewDoc.title}
                  style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: '8px', objectFit: 'contain' }}
                />
              ) : isPdfDoc(previewDoc) ? (
                <iframe
                  src={previewDoc.fileUrl}
                  title={previewDoc.fileName || previewDoc.title}
                  style={{ width: '100%', height: '72vh', border: 'none', borderRadius: '8px', background: '#ffffff' }}
                />
              ) : (
                <div style={{ padding: '40px 20px', color: '#475569' }}>
                  <FileText size={40} style={{ marginBottom: '10px', color: '#2563eb' }} />
                  <p style={{ margin: '0 0 12px', fontWeight: 600 }}>
                    Preview not available for this file type. Use Download to open it.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Driver Confirmation Dialog */}
      {showDeleteConfirmModal && (
        <div
          className="driver-modal-overlay-custom"
          onClick={() => !isDeleting && setShowDeleteConfirmModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(4px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
        >
          <div
            className="driver-modal-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '14px',
              maxWidth: '440px',
              width: '100%',
              padding: '22px',
              boxShadow: '0 25px 60px rgba(0,0,0,0.3)'
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              Delete Driver Profile?
            </h3>
            <p style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5, margin: '0 0 18px' }}>
              Are you sure you want to permanently delete <strong>{driver.name}</strong>?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteConfirmModal(false)}
                className="btn-driver-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteDriverConfirm}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: isDeleting ? 'not-allowed' : 'pointer'
                }}
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete Driver'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
