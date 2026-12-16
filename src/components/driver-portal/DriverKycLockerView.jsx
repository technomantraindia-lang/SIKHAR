import React, { useState, useEffect, useCallback } from 'react';
import {
  User,
  Phone,
  MapPin,
  Shield,
  Car,
  FileText,
  Download,
  Eye,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  X
} from '../common/Icons';
import { fetchDriverDocumentsApi } from '../../services/api';

const DOC_LABELS = {
  aadhaar: 'Aadhaar Card',
  pan: 'PAN Card',
  dl: 'Driving Licence',
  police: 'Police Verification',
  photo: 'Driver Photo',
  other: 'KYC Document'
};

function isImageDoc(doc) {
  const src = String(doc?.fileUrl || doc?.dataUrl || doc?.url || doc?.fileName || doc?.name || '').toLowerCase();
  if (src.startsWith('data:image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|svg)(\?.*)?$/i.test(src);
}

function getDocUrl(doc) {
  return doc?.fileUrl || doc?.dataUrl || doc?.url || '';
}

export default function DriverKycLockerView({ driverUser, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const kyc = driver.kyc || {};
  const vehicle = driver.vehicle || {};
  const deal = driver.deal || {};

  const [documents, setDocuments] = useState(() => driver.documents || []);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);

  const loadDocuments = useCallback(async () => {
    if (!driver.id) return;
    try {
      setLoadingDocs(true);
      const res = await fetchDriverDocumentsApi(driver.id);
      if (res?.data?.documents) {
        setDocuments(res.data.documents);
      } else if (Array.isArray(driver.documents)) {
        setDocuments(driver.documents);
      }
    } catch (err) {
      console.warn('Failed to fetch driver documents:', err);
      if (Array.isArray(driver.documents)) {
        setDocuments(driver.documents);
      }
    } finally {
      setLoadingDocs(false);
    }
  }, [driver.id, driver.documents]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const handleSync = async () => {
    if (onRefresh) await onRefresh();
    await loadDocuments();
  };

  const getDlAlert = () => {
    if (!kyc.dlExpiry) return null;
    const exp = new Date(kyc.dlExpiry);
    if (Number.isNaN(exp.getTime())) return null;
    const diffDays = Math.ceil((exp - new Date()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) return { type: 'expired', text: 'Driving Licence expired. Please contact Fleet Admin for renewal.' };
    if (diffDays <= 30) return { type: 'warn', text: `Driving Licence renewal due in ${diffDays} day${diffDays === 1 ? '' : 's'} (${kyc.dlExpiry}).` };
    return null;
  };

  const dlAlert = getDlAlert();
  const initials = driver.name ? driver.name.charAt(0).toUpperCase() : 'D';

  const profileFields = [
    { label: 'Full Name', value: driver.name || '—' },
    { label: 'Driver ID', value: driver.id || '—', mono: true },
    { label: 'Mobile Number', value: driver.phone ? `+91 ${driver.phone}` : '—' },
    { label: 'Alternate Mobile', value: driver.altPhone || '—' },
    { label: 'Email Address', value: driver.email || '—' },
    { label: 'Date of Birth', value: driver.dob || '—' },
    { label: 'Father / Spouse Name', value: driver.fatherName || '—' },
    { label: 'Residential Address', value: driver.address || '—' }
  ];

  const kycFields = [
    { label: 'Driving Licence No.', value: kyc.drivingLicence || '—', mono: true },
    { label: 'DL Expiry Date', value: kyc.dlExpiry || '—' },
    { label: 'Aadhaar Card No.', value: kyc.aadhaar || '—', mono: true },
    { label: 'PAN Card No.', value: kyc.panCard || '—', mono: true },
    { label: 'Police Verification', value: kyc.policeVerification || 'Verified' },
    { label: 'KYC Status', value: kyc.kycStatus || 'Verified' },
    { label: 'Assigned Vehicle', value: vehicle.registration ? `${vehicle.registration}${vehicle.model ? ` (${vehicle.model})` : ''}` : 'Unassigned' },
    { label: 'Active Lease Plan', value: deal.type ? `${deal.type} · ${deal.rate || ''}` : 'No Active Deal' }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {dlAlert && (
        <div
          style={{
            padding: '11px 16px',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 650,
            background: dlAlert.type === 'expired' ? '#fef2f2' : '#fffbeb',
            color: dlAlert.type === 'expired' ? '#b91c1c' : '#b45309',
            border: `1px solid ${dlAlert.type === 'expired' ? '#fecaca' : '#fde68a'}`
          }}
        >
          <AlertTriangle size={16} />
          <span>{dlAlert.text}</span>
        </div>
      )}

      {/* Profile Header Card */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '20px 24px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              fontWeight: 850,
              flexShrink: 0
            }}
          >
            {initials}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 850, color: '#0f172a' }}>
                {driver.name || 'Driver Profile'}
              </h2>
              <span style={{ background: '#eff6ff', color: '#1d4ed8', fontSize: '11.5px', fontWeight: 750, padding: '2px 8px', borderRadius: '999px', fontFamily: 'monospace' }}>
                {driver.id || 'DRV'}
              </span>
              <span style={{ background: '#dcfce7', color: '#15803d', fontSize: '11.5px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px' }}>
                {driver.status || 'Active'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', marginTop: '5px', fontSize: '12.5px', color: '#475569' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Phone size={13} /> +91 {driver.phone || '—'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Car size={13} /> {vehicle.registration || 'No Vehicle'}
              </span>
              {driver.address && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <MapPin size={13} /> {driver.address}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSync}
          disabled={refreshing || loadingDocs}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            background: '#f8fafc',
            color: '#0f172a',
            fontSize: '12.5px',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} className={refreshing || loadingDocs ? 'spinning-icon' : ''} />
          <span>{refreshing || loadingDocs ? 'Syncing...' : 'Sync Profile & Photos'}</span>
        </button>
      </div>

      {/* Driver Details Grid (Personal + KYC & Lease) */}
      <div className="driver-two-col-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
        <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', paddingBottom: '10px', borderBottom: '1px solid #f1f5f9' }}>
            <User size={16} style={{ color: '#2563eb' }} />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>Personal &amp; Contact Information</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '12px' }}>
            {profileFields.map((item) => (
              <div key={item.label} style={{ background: '#f8fafc', borderRadius: '8px', padding: '9px 11px', border: '1px solid #f1f5f9' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{item.label}</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a', marginTop: '3px', fontFamily: item.mono ? 'monospace' : undefined, wordBreak: 'break-word' }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', paddingBottom: '10px', borderBottom: '1px solid #f1f5f9' }}>
            <Shield size={16} style={{ color: '#16a34a' }} />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>KYC, Licence &amp; Fleet Allocation</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '12px' }}>
            {kycFields.map((item) => (
              <div key={item.label} style={{ background: '#f8fafc', borderRadius: '8px', padding: '9px 11px', border: '1px solid #f1f5f9' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{item.label}</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a', marginTop: '3px', fontFamily: item.mono ? 'monospace' : undefined, wordBreak: 'break-word' }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Uploaded KYC Photos & Documents (Direct Photo Preview) */}
      <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid #f1f5f9' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
              Uploaded KYC Photos &amp; Documents ({documents.length})
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
              Photos and statutory files uploaded by Fleet Admin for your profile
            </p>
          </div>
        </div>

        {loadingDocs && documents.length === 0 ? (
          <div style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            Loading uploaded KYC photos...
          </div>
        ) : documents.length === 0 ? (
          <div style={{ padding: '32px 20px', textAlign: 'center', background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '12px', color: '#64748b', fontSize: '13px' }}>
            No KYC photos or documents have been uploaded by Admin yet.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '14px' }}>
            {documents.map((doc, idx) => {
              const url = getDocUrl(doc);
              const isImg = Boolean(url) && isImageDoc(doc);
              const cat = DOC_LABELS[doc.category || doc.type] || doc.categoryLabel || 'KYC Document';
              const title = doc.fileName || doc.name || doc.title || cat;
              return (
                <div
                  key={doc.id || `${title}-${idx}`}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    background: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column'
                  }}
                >
                  <div
                    onClick={() => url && setPreviewDoc(doc)}
                    style={{
                      height: '165px',
                      background: '#f1f5f9',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: url ? 'pointer' : 'default',
                      overflow: 'hidden',
                      position: 'relative'
                    }}
                  >
                    {isImg ? (
                      <img
                        src={url}
                        alt={title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <div style={{ textAlign: 'center', color: '#475569', padding: '12px' }}>
                        <FileText size={34} style={{ color: '#2563eb', marginBottom: '6px' }} />
                        <div style={{ fontSize: '11.5px', fontWeight: 700 }}>{url ? 'PDF / Document File' : 'No Preview File'}</div>
                      </div>
                    )}
                    <span
                      style={{
                        position: 'absolute',
                        top: '8px',
                        left: '8px',
                        background: 'rgba(15, 23, 42, 0.78)',
                        color: '#ffffff',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: '999px'
                      }}
                    >
                      {cat}
                    </span>
                  </div>

                  <div style={{ padding: '11px 12px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 750, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={title}>
                        {title}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={11} style={{ color: '#16a34a' }} />
                        <span>{doc.uploadedAt ? String(doc.uploadedAt).slice(0, 10) : 'Verified on file'}</span>
                      </div>
                    </div>

                    {url && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          style={{
                            flex: 1,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                            padding: '6px 8px',
                            borderRadius: '7px',
                            border: '1px solid #bfdbfe',
                            background: '#eff6ff',
                            color: '#1d4ed8',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <Eye size={12} />
                          <span>View</span>
                        </button>
                        <a
                          href={url}
                          download={title}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '6px 10px',
                            borderRadius: '7px',
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            color: '#334155',
                            textDecoration: 'none'
                          }}
                          title="Download file"
                        >
                          <Download size={12} />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Photo / Document Lightbox Modal */}
      {previewDoc && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(3px)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 2100,
            padding: '20px'
          }}
          onClick={() => setPreviewDoc(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '14px',
              maxWidth: '720px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 48px rgba(0,0,0,0.35)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px', color: '#0f172a' }}>
                {previewDoc.fileName || previewDoc.name || DOC_LABELS[previewDoc.category || previewDoc.type] || 'KYC Document'}
              </strong>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#475569' }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px', background: '#0f172a', display: 'flex', justifyContent: 'center', alignItems: 'center', maxHeight: '72vh', overflow: 'auto' }}>
              {isImageDoc(previewDoc) ? (
                <img
                  src={getDocUrl(previewDoc)}
                  alt={previewDoc.fileName || 'KYC Photo'}
                  style={{ maxWidth: '100%', maxHeight: '66vh', borderRadius: '8px', objectFit: 'contain' }}
                />
              ) : (
                <iframe
                  src={getDocUrl(previewDoc)}
                  title={previewDoc.fileName || 'Document'}
                  style={{ width: '100%', height: '65vh', border: 'none', background: '#ffffff', borderRadius: '6px' }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
