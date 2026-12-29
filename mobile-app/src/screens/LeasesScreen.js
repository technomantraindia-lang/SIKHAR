import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Chips, Empty, Notice, Pill, Plate, Row, Screen, SectionTitle } from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, space, type } from '../theme';
import { cleanText, formatInr, formatShortDate } from '../utils/driverPortalUtils';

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
  const [filter, setFilter] = useState('all');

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
  const shown = filter === 'all' ? leases : byKey(filter);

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
  const fuel = active.type || currentLease?.vehicleType;
  const approvedLeaves = summary?.approvedLeaveDates?.length || 0;

  const vehicleTitle = currentLease || hasRegular
    ? t('currentAssignedVehicle')
    : isTodayChanged ? t('replacementVehicleAssigned') : t('vehicleLabel');
  const vehicleSubtitle = [
    driver.city ? `${tx('Hub', 'हब')}: ${driver.city}` : '',
    currentLease
      ? [currentLease.leaseNumber, currentLease.dealType].filter(Boolean).join(' · ')
      : hasRegular ? tx('Given to you directly', 'सीधे आपको दी गई')
        : isTodayChanged ? tx('Temporary change', 'कुछ समय के लिए बदली')
          : tx('No vehicle given yet', 'अभी कोई गाड़ी नहीं मिली')
  ].filter(Boolean).join(' · ');
  const vehiclePill = currentLease
    ? { text: statusLabel(currentLease.status), tone: STATUS_TONE[leaseStatus(currentLease.status).kind] }
    : hasRegular ? { text: cleanText(driver.status || tx('Assigned', 'आवंटित')), tone: 'green' }
      : isTodayChanged ? { text: tx('Replacement', 'बदली गाड़ी'), tone: 'green' }
        : { text: t('unassigned'), tone: 'gray' };

  const filters = [
    { value: 'all', label: `${tx('All', 'सभी')} (${leases.length})` },
    { value: 'ongoing', label: `${tx('Ongoing', 'चालू')} (${byKey('ongoing').length})` },
    { value: 'completed', label: `${tx('Completed', 'पूरी')} (${byKey('completed').length})` },
    { value: 'pending', label: `${tx('Pending', 'लंबित')} (${byKey('pending').length})` }
  ];

  const emptyText = !summary && !leases.length
    ? tx('Leases not loaded yet. Pull down to refresh.', 'लीज़ अभी लोड नहीं हुई। नीचे खींचकर रिफ़्रेश करें।')
    : tx('No lease found here.', 'यहाँ कोई लीज़ नहीं है।');

  const hasPlate = Boolean(primary.registration && primary.registration !== 'Unassigned');
  const hero = (
    <View style={s.hero}>
      <Text style={[type.small, s.heroSoft]}>{vehicleTitle}</Text>
      {hasPlate
        ? <Plate number={primary.registration} large />
        : <Text style={[type.heading, s.heroText]}>{tx('No vehicle is assigned to you right now.', 'अभी आपको कोई गाड़ी नहीं दी गई है।')}</Text>}
      {primary.model ? <Text style={[type.heading, s.heroText]}>{primary.model}</Text> : null}
      {vehicleSubtitle ? <Text style={[type.small, s.heroSoft]}>{vehicleSubtitle}</Text> : null}
      <View style={s.pills}>
        <Pill text={vehiclePill.text} tone={vehiclePill.tone} />
        {primary.type ? <Pill text={primary.type} /> : null}
        {approvedLeaves ? <Pill tone="green" text={tx(`${approvedLeaves} approved leave day${approvedLeaves === 1 ? '' : 's'}`, `${approvedLeaves} दिन की छुट्टी मंज़ूर`)} /> : null}
      </View>
    </View>
  );

  return (
    <Screen hero={hero}>
      {isTodayChanged || ticket
        ? <ReplacementNotice todayVehicle={isTodayChanged ? todayVehicle : null} ticket={ticket} regular={regular} />
        : null}

      <Card title={currentLease ? tx('Current lease', 'मौजूदा लीज़') : tx('Lease details', 'लीज़ की जानकारी')}>
        <Row
          label={tx('Lease period', 'लीज़ की अवधि')}
          value={currentLease ? `${formatShortDate(currentLease.startDate)} – ${endText(currentLease)}` : ''}
        />
        <Row label={tx('Plan / rate', 'प्लान / किराया')} value={currentLease ? rateText(currentLease) : cleanText(driver.deal?.rate || '')} />
        <Row
          label={t('securityDeposit')}
          value={currentLease ? depositText(currentLease) : cleanText(driver.deal?.deposit || '')}
          last={!fuel}
        />
        {fuel ? <Row label={tx('Fuel type', 'ईंधन')} value={fuel} last /> : null}
      </Card>

      <SectionTitle title={tx('All your leases', 'आपकी सभी लीज़')} />
      <Chips options={filters} value={filter} onChange={setFilter} />

      {shown.length ? shown.map((lease, index) => {
        const { key, kind } = leaseStatus(lease.status);
        const vehicle = `${lease.vehicleRegistration || t('unassigned')}${lease.vehicleModel ? ` (${lease.vehicleModel})` : ''}`;
        const reason = lease.endReason && key === 'completed' ? cleanText(lease.endReason) : '';
        return (
          <Card
            key={lease.id || lease.leaseNumber || index}
            title={lease.leaseNumber || lease.id}
            subtitle={lease.dealType}
            right={<Pill text={statusLabel(lease.status)} tone={STATUS_TONE[kind]} />}
          >
            {key === 'completed' ? (
              <View style={s.past}>
                <Text style={type.strong}>{vehicle}</Text>
                <Text style={type.small}>{t('leaveStartDate')}: {formatShortDate(lease.startDate)}</Text>
                <Text style={type.small}>{t('leaveEndDate')}: {endText(lease)}</Text>
                <Text style={type.small}>{tx('Rate', 'किराया')}: {rateText(lease)}</Text>
                <Text style={type.small}>{t('securityDeposit')}: {depositText(lease)}</Text>
                {reason ? <Text style={type.small}>{tx('Why it ended', 'बंद होने का कारण')}: {reason}</Text> : null}
              </View>
            ) : (
              <>
                <Row label={t('vehicleLabel')} value={vehicle} />
                <Row label={t('leaveStartDate')} value={formatShortDate(lease.startDate)} />
                <Row label={t('leaveEndDate')} value={endText(lease)} />
                <Row label={tx('Rate', 'किराया')} value={rateText(lease)} />
                <Row label={t('securityDeposit')} value={depositText(lease)} last />
              </>
            )}
          </Card>
        );
      }) : <Empty text={emptyText} />}
    </Screen>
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
    `${tx('Replacement vehicle', 'बदली गाड़ी')}: ${todayVehicle.registration}${todayVehicle.model ? ` (${todayVehicle.model})` : ''}`,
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
  hero: { gap: space.sm },
  heroText: { color: colors.onNavy },
  heroSoft: { color: colors.onNavySoft },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  past: { gap: space.xs }
});
