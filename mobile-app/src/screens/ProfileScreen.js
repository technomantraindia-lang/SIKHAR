import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chips, Empty, Icon, ListItem, Loading, Notice, Pill, Row, Screen, Sheet, confirmAction } from '../components/ui';
import { SERVER_URL } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { fetchDocuments } from '../services/api';
import { colors, radius, space, type } from '../theme';
import { formatShortDate } from '../utils/driverPortalUtils';
import { openDataFile } from '../utils/openDataFile';

const DOC_LABELS = {
  aadhaar: ['Aadhaar Card', 'आधार कार्ड'],
  pan: ['PAN Card', 'पैन कार्ड'],
  dl: ['Driving Licence', 'ड्राइविंग लाइसेंस'],
  police: ['Police Verification', 'पुलिस सत्यापन'],
  photo: ['Driver Photo', 'ड्राइवर फ़ोटो'],
  other: ['KYC Document', 'KYC दस्तावेज़']
};

const getDocUrl = doc => {
  const url = String(doc.fileUrl || doc.dataUrl || doc.url || '');
  if (!url || /^(data:|https?:)/i.test(url)) return url;
  return `${SERVER_URL}/${url.replace(/^\/+/, '')}`;
};

// <Image> cannot draw SVG, so it is not treated as a picture here.
const isImageDoc = doc => {
  const src = String(doc.fileUrl || doc.dataUrl || doc.url || doc.fileName || doc.name || '').toLowerCase();
  if (src.startsWith('data:')) return /^data:image\/(?!svg)/.test(src);
  return /\.(png|jpe?g|webp|gif|bmp)(\?.*)?$/.test(src);
};

// Only "pending" is shown: the server answers "Verified" for documents nobody has marked, so that is not proof.
const isDocPending = doc => doc.verified === false || doc.status === 'Pending Review';

const dateText = value => (/^\d{4}-\d{2}-\d{2}/.test(value || '') ? formatShortDate(value) : value);

// Some records already contain the country code.
const withCountryCode = phone => (String(phone).trim().startsWith('+') ? phone : `+91 ${phone}`);

export default function ProfileScreen() {
  const { driver, signOut } = useDriver();
  const { lang, setLang, t, tx } = useLanguage();
  const [documents, setDocuments] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [openError, setOpenError] = useState('');

  const kyc = driver.kyc || {};

  const loadDocuments = useCallback(async () => {
    if (!driver.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchDocuments(driver.id);
      if (res?.data?.documents) setDocuments(res.data.documents);
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [driver.id]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const docs = documents || driver.documents || [];

  const docLabel = doc => {
    const label = DOC_LABELS[doc.category || doc.type];
    return label ? tx(...label) : doc.categoryLabel || tx(...DOC_LABELS.other);
  };

  const openDoc = async doc => {
    const url = getDocUrl(doc);
    setOpenError('');
    if (isImageDoc(doc)) {
      setPreviewFailed(false);
      setPreview(doc);
      return;
    }
    try {
      await (url.startsWith('data:') ? openDataFile(url) : Linking.openURL(url));
    } catch {
      setOpenError(tx('Could not open this document.', 'यह दस्तावेज़ नहीं खुल सका।'));
    }
  };

  const licenceAlert = () => {
    if (!kyc.dlExpiry) return null;
    const expiry = new Date(kyc.dlExpiry);
    if (Number.isNaN(expiry.getTime())) return null;
    const days = Math.ceil((expiry - new Date()) / (1000 * 60 * 60 * 24));
    if (days < 0) {
      return {
        tone: 'red',
        text: tx('Your driving licence has expired. Please contact Fleet Admin to renew it.', 'आपका ड्राइविंग लाइसेंस खत्म हो गया है। नवीनीकरण के लिए फ्लीट एडमिन से संपर्क करें।')
      };
    }
    if (days <= 30) {
      return {
        tone: 'amber',
        text: tx(
          `Renew your driving licence in ${days} day${days === 1 ? '' : 's'} (${kyc.dlExpiry}).`,
          `${days} दिन में ड्राइविंग लाइसेंस नवीनीकरण कराएँ (${kyc.dlExpiry})।`
        )
      };
    }
    return null;
  };
  const alert = licenceAlert();

  const personal = [
    [tx('Other mobile', 'दूसरा मोबाइल'), driver.altPhone],
    [tx('Email', 'ईमेल'), driver.email],
    [tx('Date of birth', 'जन्म तारीख'), dateText(kyc.dob)],
    [tx('Father / Spouse', 'पिता / पति / पत्नी'), kyc.fatherName],
    [tx('Address', 'पता'), kyc.address]
  ].filter(([, value]) => value);

  const kycRows = [
    [tx('Licence number', 'लाइसेंस नंबर'), kyc.drivingLicence],
    [tx('Licence valid till', 'लाइसेंस कब तक'), dateText(kyc.dlExpiry)],
    [tx('Aadhaar number', 'आधार नंबर'), kyc.aadhaar],
    [tx('PAN number', 'पैन नंबर'), kyc.panCard],
    [tx('Police verification', 'पुलिस सत्यापन'), kyc.policeVerification],
    [tx('KYC status', 'KYC स्थिति'), kyc.status]
  ].filter(([, value]) => value);

  const askSignOut = async () => {
    const yes = await confirmAction(
      tx('Sign out?', 'लॉग आउट करें?'),
      tx('You will need your password to sign in again.', 'दोबारा साइन इन करने के लिए पासवर्ड चाहिए होगा।'),
      { ok: tx('Sign out', 'लॉग आउट'), cancel: tx('Cancel', 'रद्द करें') }
    );
    if (yes) signOut();
  };

  const rows = items => items.map(([label, value], index) => (
    <Row key={label} label={label} value={value} last={index === items.length - 1} />
  ));

  return (
    <Screen
      onRefresh={loadDocuments}
      hero={
        <View style={s.header}>
          <View style={s.avatar}><Text style={s.initial}>{driver.name ? driver.name.charAt(0).toUpperCase() : 'D'}</Text></View>
          <View style={s.headerText}>
            <Text style={s.name}>{driver.name || t('profile')}</Text>
            {driver.phone ? <Text style={s.heroText}>{withCountryCode(driver.phone)}</Text> : null}
            {driver.id ? <Text style={s.heroText}>{tx('Driver ID', 'ड्राइवर ID')}: {driver.id}</Text> : null}
            {driver.status ? <Pill onNavy text={driver.status} tone={driver.status === 'On Duty' ? 'green' : 'gray'} /> : null}
          </View>
        </View>
      }
    >
      {alert ? <Notice tone={alert.tone} text={alert.text} /> : null}

      {personal.length ? <Card title={tx('Your details', 'आपकी जानकारी')}>{rows(personal)}</Card> : null}
      {kycRows.length ? <Card title={tx('Licence and KYC', 'लाइसेंस और KYC')}>{rows(kycRows)}</Card> : null}

      <Card title={tx('Documents', 'दस्तावेज़')}>
        {loadError ? (
          <View style={s.error}>
            <Notice tone="red" text={loadError} />
            <Button title={tx('Try again', 'फिर कोशिश करें')} icon="refresh" variant="outline" onPress={loadDocuments} loading={loading} />
          </View>
        ) : null}
        {openError ? <Notice tone="amber" text={openError} /> : null}
        {loading && docs.length === 0 ? <Loading /> : null}
        {!loading && !loadError && docs.length === 0 ? (
          <Empty text={tx('No documents uploaded yet.', 'अभी कोई दस्तावेज़ अपलोड नहीं हुआ है।')} />
        ) : null}
        {docs.map((doc, index) => {
          const hasFile = Boolean(getDocUrl(doc));
          const name = doc.fileName || doc.name || doc.title;
          const uploaded = hasFile && doc.uploadedAt ? String(doc.uploadedAt).slice(0, 10) : '';
          return (
            <ListItem
              key={doc.id || index}
              icon={hasFile && isImageDoc(doc) ? 'image-outline' : 'document-text-outline'}
              tone={hasFile ? 'blue' : 'gray'}
              title={docLabel(doc)}
              subtitle={[name, uploaded, hasFile ? '' : tx('No file uploaded', 'कोई फ़ाइल नहीं')].filter(Boolean).join('\n')}
              onPress={hasFile ? () => openDoc(doc) : undefined}
              right={
                <View style={s.docRight}>
                  {isDocPending(doc) ? <Pill text={tx('Pending', 'बाकी')} tone="amber" /> : null}
                  {hasFile ? <Icon name="eye-outline" color={colors.blue} /> : null}
                </View>
              }
              last={index === docs.length - 1}
            />
          );
        })}
      </Card>

      <Card title={t('languageLabel')}>
        <Chips value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिंदी' }]} />
      </Card>
      <Button title={tx('Sign out', 'लॉग आउट')} icon="log-out-outline" variant="outline" onPress={askSignOut} />
      <Text style={s.copyright}>© {new Date().getFullYear()} Sikhar Fleet Private Limited</Text>

      <Sheet visible={Boolean(preview)} title={preview ? docLabel(preview) : ''} onClose={() => setPreview(null)}>
        {previewFailed ? (
          <Notice tone="red" text={tx('Could not show this picture.', 'यह फ़ोटो नहीं दिखाई जा सकी।')} />
        ) : preview ? (
          <Image
            source={{ uri: getDocUrl(preview) }}
            resizeMode="contain"
            style={s.image}
            accessibilityLabel={docLabel(preview)}
            onError={() => setPreviewFailed(true)}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerText: { flex: 1, gap: space.xs },
  avatar: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  initial: { top: 2, ...type.heading, color: colors.onNavy },
  name: { ...type.heading, color: colors.onNavy },
  heroText: { ...type.small, color: colors.onNavySoft },
  docRight: { alignItems: 'flex-end', gap: space.sm },
  error: { gap: space.md },
  image: { width: '100%', height: 420 },
  copyright: { ...type.small, textAlign: 'center' }
});
