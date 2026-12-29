import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Card, Icon, Notice, Pill, Row, Screen, SectionTitle } from '../components/ui';
import VehicleCard from '../components/VehicleCard';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { centred, colors, space, type } from '../theme';
import { cleanText, formatInr, formatShortDate } from '../utils/driverPortalUtils';

const CHECKS = [
  { key: 'tyres', en: 'Tyres and air pressure', hi: 'टायर और हवा' },
  { key: 'brakes', en: 'Brakes and handbrake', hi: 'ब्रेक और हैंडब्रेक' },
  { key: 'lights', en: 'Headlights and indicators', hi: 'हेडलाइट और इंडिकेटर' },
  { key: 'battery', en: 'Battery / CNG level', hi: 'बैटरी / CNG लेवल' },
  { key: 'cleanliness', en: 'Clean cabin', hi: 'साफ़ केबिन' }
];

const STATUS_TONE = {
  ongoing: 'green',
  completed: 'blue',
  cancelled: 'red',
  pending: 'amber',
  other: 'gray'
};

// `key` is what the list is filtered and ordered by; `kind` only picks the label and colour.
const leaseStatus = (status = '') => {
  const value = String(status || '').toLowerCase();
  if (value === 'active') return { key: 'ongoing', kind: 'ongoing' };
  if (value === 'ended' || value === 'expired' || value === 'completed') return { key: 'completed', kind: 'completed' };
  if (value === 'cancelled') return { key: 'completed', kind: 'cancelled' };
  if (value.includes('pending')) return { key: 'pending', kind: 'pending' };
  return { key: 'other', kind: 'other' };
};

const RANK = { ongoing: 0, pending: 1, completed: 2, other: 2 };

export default function LeasesScreen() {
  const { driver, summary } = useDriver();
  const { t, tx } = useLanguage();

  const statusLabel = status => ({
    ongoing: tx('Ongoing', 'चालू'),
    completed: tx('Completed', 'पूरी हो गई'),
    cancelled: tx('Cancelled', 'रद्द'),
    pending: tx('Pending', 'लंबित'),
    other: status || tx('Assigned', 'आवंटित')
  })[leaseStatus(status).kind];

  const rateText = lease => {
    if (String(lease.dealType || '').toLowerCase().includes('revenue')) {
      const share = lease.driverSharePercent && lease.sikharSharePercent
        ? ` ${lease.driverSharePercent}% / ${lease.sikharSharePercent}%`
        : '';
      return `${tx('Revenue share', 'कमाई में हिस्सा')}${share}`;
    }
    const frequency = lease.billingFrequency ? ` / ${lease.billingFrequency}` : '';
    return `${formatInr(lease.rateAmount || lease.dailyRate || 0)}${frequency}`;
  };

  const depositText = lease => {
    const state = cleanText(lease.depositStatus || '');
    return `${formatInr(lease.securityDeposit || 0)}${state ? ` (${state})` : ''}`;
  };

  const endText = lease => (lease.endDate ? formatShortDate(lease.endDate) : tx('Open', 'तय नहीं'));

  const temporary = driver.temporaryAssignment;
  const todayVehicle = driver.todayVehicle || (temporary?.isTemporary ? {
    registration: temporary.assignedVehicle?.registration,
    model: temporary.assignedVehicle?.model,
    type: temporary.assignedVehicle?.type,
    reason: temporary.reason,
    durationDays: temporary.durationDays,
    expectedReturnDate: temporary.expectedReturnDate,
    originalVehicle: temporary.originalVehicle
  } : null);
  const ticket = (driver.activeMaintenanceTickets || []).find(item => item.maintenanceState?.active || item.swapAssignment?.active);
  const isTodayChanged = Boolean(todayVehicle?.registration);
  const regular = driver.vehicle || {};
  const active = isTodayChanged
    ? {
      registration: todayVehicle.registration,
      model: todayVehicle.model || regular.model,
      type: todayVehicle.type || regular.type
    }
    : regular;

  const source = summary?.leases?.length ? summary.leases : driver.activeLease ? [driver.activeLease] : [];
  const leases = [...source].sort((a, b) =>
    RANK[leaseStatus(a?.status).key] - RANK[leaseStatus(b?.status).key]
    || String(b?.startDate || '').localeCompare(String(a?.startDate || '')));
  const byKey = key => leases.filter(lease => leaseStatus(lease.status).key === key);

  const currentLease = byKey('ongoing')[0] || byKey('pending')[0]
    || (summary?.activeLease && leaseStatus(summary.activeLease.status).key !== 'completed' ? summary.activeLease : null);
  const hasRegular = Boolean(regular.registration && regular.registration !== 'Unassigned');
  const primary = currentLease
    ? {
      registration: currentLease.vehicleRegistration || regular.registration || active.registration,
      model: currentLease.vehicleModel || regular.model || active.model,
      type: currentLease.vehicleType || regular.type || active.type
    }
    : hasRegular ? regular : isTodayChanged ? active : regular;
  // The car in the driver's hands today comes first; the notice below names the regular one.
  const car = isTodayChanged ? active : primary;
  const otherLeases = leases.filter(lease => lease !== currentLease);

  return (
    <Screen>
      <VehicleCard
        registration={car.registration && car.registration !== 'Unassigned' ? car.registration : ''}
        model={car.model}
        caption={[car.type, driver.city ? `${tx('Hub', 'हब')}: ${driver.city}` : ''].filter(Boolean).join(' • ')}
        emptyText={tx('No vehicle is assigned to you right now.', 'अभी आपको कोई गाड़ी नहीं दी गई है।')}
        pills={isTodayChanged ? [{ text: tx('Replacement car', 'बदली गाड़ी'), tone: 'amber' }] : []}
      />
      {isTodayChanged || ticket
        ? <ReplacementNotice todayVehicle={isTodayChanged ? todayVehicle : null} ticket={ticket} regular={regular} />
        : null}

      <TripCheck />

      <Card
        title={tx('My lease', 'मेरी लीज़')}
        right={currentLease ? <Pill text={statusLabel(currentLease.status)} tone={STATUS_TONE[leaseStatus(currentLease.status).kind]} /> : null}
      >
        {currentLease ? (
          <>
            <Row label={tx('Rent', 'किराया')} value={rateText(currentLease)} />
            <Row label={t('securityDeposit')} value={depositText(currentLease)} />
            <Row label={t('leaveStartDate')} value={formatShortDate(currentLease.startDate)} />
            <Row label={t('leaveEndDate')} value={endText(currentLease)} />
            <Row label={tx('Plan', 'प्लान')} value={currentLease.dealType} />
            <Row label={tx('Lease number', 'लीज़ नंबर')} value={currentLease.leaseNumber} last />
          </>
        ) : driver.deal?.rate || driver.deal?.deposit ? (
          <>
            <Row label={tx('Rent', 'किराया')} value={cleanText(driver.deal.rate || '')} />
            <Row label={t('securityDeposit')} value={cleanText(driver.deal.deposit || '')} last />
          </>
        ) : (
          <Text style={type.body}>
            {summary ? tx('No active lease.', 'कोई चालू लीज़ नहीं।') : tx('Not loaded yet. Pull down to refresh.', 'अभी लोड नहीं हुआ। नीचे खींचकर रिफ़्रेश करें।')}
          </Text>
        )}
      </Card>

      {otherLeases.length ? <SectionTitle title={tx('Other leases', 'दूसरी लीज़')} /> : null}
      {otherLeases.map((lease, index) => (
        <Card
          key={lease.id || lease.leaseNumber || index}
          title={lease.vehicleRegistration || t('unassigned')}
          subtitle={lease.vehicleModel}
          right={<Pill text={statusLabel(lease.status)} tone={STATUS_TONE[leaseStatus(lease.status).kind]} />}
        >
          <Row label={tx('Dates', 'तारीख')} value={`${formatShortDate(lease.startDate)} – ${endText(lease)}`} />
          <Row label={tx('Rent', 'किराया')} value={rateText(lease)} />
          <Row label={t('securityDeposit')} value={depositText(lease)} />
          <Row label={tx('Plan', 'प्लान')} value={lease.dealType} />
          <Row label={tx('Lease number', 'लीज़ नंबर')} value={lease.leaseNumber || lease.id} last={!lease.endReason} />
          {lease.endReason ? <Row label={tx('Why it ended', 'बंद होने का कारण')} value={cleanText(lease.endReason)} last /> : null}
        </Card>
      ))}
    </Screen>
  );
}

/** Pre-trip check. Kept on the phone only, until the app is closed. */
function TripCheck() {
  const { tx } = useLanguage();
  const [done, setDone] = useState({});
  const count = CHECKS.filter(item => done[item.key]).length;
  return (
    <Card
      title={tx('Check before trip', 'ट्रिप से पहले जाँचें')}
      right={<Text style={[type.strong, count === CHECKS.length && { color: colors.green }]}>{count}/{CHECKS.length}</Text>}
    >
      {CHECKS.map(item => {
        const checked = Boolean(done[item.key]);
        return (
          <Pressable
            key={item.key}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            onPress={() => setDone(previous => ({ ...previous, [item.key]: !previous[item.key] }))}
            style={s.check}
          >
            <Icon name={checked ? 'checkbox' : 'square-outline'} size={24} color={checked ? colors.green : colors.muted} />
            <Text style={s.checkText}>{tx(item.en, item.hi)}</Text>
          </Pressable>
        );
      })}
    </Card>
  );
}

function ReplacementNotice({ todayVehicle, ticket, regular }) {
  const { tx } = useLanguage();
  const state = ticket?.maintenanceState;

  if (!todayVehicle) {
    const plate = ticket?.vehicle || regular.registration || '';
    const severity = state?.severity ? `${state.severity} ` : '';
    const text = [
      tx(`Vehicle ${plate} is in ${severity}maintenance`, `गाड़ी ${plate} मरम्मत में है`),
      state?.workshop ? `${tx('Workshop', 'वर्कशॉप')}: ${state.workshop}` : '',
      state?.estimatedDays ? tx(`About ${state.estimatedDays} day${Number(state.estimatedDays) === 1 ? '' : 's'}`, `लगभग ${state.estimatedDays} दिन`) : '',
      state?.expectedReturnDate ? `${tx('Expected till', 'कब तक')}: ${formatShortDate(state.expectedReturnDate)}` : ''
    ].filter(Boolean).join('\n');
    return <Notice tone="amber" text={text} />;
  }

  const original = todayVehicle.originalVehicle?.registration || regular.registration || '';
  const returnDate = todayVehicle.expectedReturnDate || state?.expectedReturnDate;
  const text = [
    original ? `${tx('Your regular vehicle', 'आपकी पुरानी गाड़ी')}: ${original}` : '',
    returnDate ? `${tx('In maintenance till', 'मरम्मत में')}: ${formatShortDate(returnDate)}` : '',
    todayVehicle.durationDays
      ? tx(`Day ${todayVehicle.daysUsed || 1} of ${todayVehicle.durationDays}`, `${todayVehicle.durationDays} में से दिन ${todayVehicle.daysUsed || 1}`)
      : '',
    cleanText(todayVehicle.reason || tx('Temporary replacement', 'कुछ समय के लिए बदली'))
  ].filter(Boolean).join('\n');
  return <Notice tone="amber" text={text} />;
}

const s = StyleSheet.create({
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 46 },
  checkText: { ...type.strong, ...centred, flex: 1 }
});
