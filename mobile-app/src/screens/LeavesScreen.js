import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import {
  Button, Card, Chips, DateField, Empty, Field, Loading, Notice, Pill, Row, Screen, SectionTitle, StatCard, StatGrid
} from '../components/ui';
import { unconfirmedText } from '../components/PaymentSheet';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { createLeave } from '../services/api';
import { colors, space, type } from '../theme';
import { cleanText, formatInr, formatShortDate } from '../utils/driverPortalUtils';

// The keys are the values sent to the backend.
const REASONS = {
  'Personal / Family': 'निजी / पारिवारिक',
  'Medical / Health': 'बीमारी / सेहत',
  'Family Emergency': 'पारिवारिक आपातकाल',
  'Out of Station': 'शहर से बाहर',
  Other: 'अन्य'
};

const STATUSES = {
  pending: { en: 'Pending', hi: 'बाकी', tone: 'amber' },
  approved: { en: 'Approved', hi: 'मंज़ूर', tone: 'green' },
  rejected: { en: 'Rejected', hi: 'नामंज़ूर', tone: 'red' }
};

const countDaysBetween = (startStr, endStr) => {
  if (!startStr) return 0;
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${(endStr || startStr)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  return Math.floor((end - start) / (24 * 60 * 60 * 1000)) + 1;
};

const statusOf = leave => String(leave.status || '').toLowerCase();

// The iOS calendar opens inline and needs the full width, so the dates stay stacked there.
const sideBySide = Platform.OS !== 'ios';

export default function LeavesScreen() {
  const { driver, summary, error, refresh } = useDriver();
  const { t, tx } = useLanguage();

  const todayIso = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [reason, setReason] = useState('Personal / Family');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState('all');
  const sending = useRef(false);

  const activeLease = summary?.activeLease || driver.activeLease || null;
  const isRevShare = Boolean(activeLease && String(activeLease.dealType || '').toLowerCase().includes('revenue'));
  const isFixedLease = Boolean(activeLease && !isRevShare);
  const dailyRate = Number(activeLease?.rateAmount || 0);
  const leaseMinDate = activeLease?.startDate ? String(activeLease.startDate).slice(0, 10) : '';
  const leaseMaxDate = activeLease?.endDate ? String(activeLease.endDate).slice(0, 10) : '';

  const leaves = Array.isArray(summary?.leaves) ? summary.leaves : [];
  const approved = leaves.filter(leave => statusOf(leave) === 'approved');
  const pendingCount = leaves.filter(leave => statusOf(leave) === 'pending').length;
  const approvedDays = approved.reduce((sum, leave) => sum + Number(leave.daysCount || (leave.dates || []).length || 0), 0);
  const exemptedAmount = approved.reduce(
    (sum, leave) => sum + Number(leave.waivedAmount || Number(leave.dailyRate || dailyRate) * Number(leave.daysCount || 0)),
    0
  );
  const shown = filter === 'all' ? leaves : leaves.filter(leave => statusOf(leave) === filter);
  const selectedDays = countDaysBetween(startDate, endDate);

  const dayText = count => tx(`${count} day${count === 1 ? '' : 's'}`, `${count} दिन`);
  const statusLabel = key => tx(STATUSES[key].en, STATUSES[key].hi);
  const reasonLabel = value => (REASONS[value] ? tx(value, REASONS[value]) : value);

  const changeStart = value => {
    setStartDate(value);
    if (endDate < value) setEndDate(value);
  };

  const validate = () => {
    if (!startDate || !endDate || startDate > endDate) {
      return tx('End date must be on or after start date.', 'समाप्ति तारीख शुरू की तारीख से पहले नहीं हो सकती।');
    }
    if (leaseMinDate && startDate < leaseMinDate) {
      return tx(`Choose a date on or after ${formatShortDate(leaseMinDate)}.`, `${formatShortDate(leaseMinDate)} या उसके बाद की तारीख चुनें।`);
    }
    if (leaseMaxDate && endDate > leaseMaxDate) {
      return tx(`Choose a date on or before ${formatShortDate(leaseMaxDate)}.`, `${formatShortDate(leaseMaxDate)} या उससे पहले की तारीख चुनें।`);
    }
    return '';
  };

  const submit = async () => {
    if (!isFixedLease || sending.current) return;
    const problem = validate();
    if (problem) {
      setNotice({ tone: 'red', text: problem });
      return;
    }
    sending.current = true;
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await createLeave({
        leaseId: activeLease.id,
        leaseNumber: activeLease.leaseNumber,
        driverId: driver.id,
        driverPhone: driver.phone,
        driverName: driver.name,
        startDate,
        endDate,
        reason,
        notes,
        source: 'driver'
      });
      setNotice({ tone: 'green', text: res?.message || tx('Leave request sent for approval.', 'छुट्टी का अनुरोध मंज़ूरी के लिए भेज दिया गया।') });
      setNotes('');
      await refresh();
    } catch (err) {
      if (err.status === 0) refresh();
      setNotice({ tone: 'red', text: err.status === 0 ? unconfirmedText(tx) : err.message || tx('Could not send the leave request.', 'छुट्टी का अनुरोध नहीं भेजा जा सका।') });
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  if (!summary) {
    return (
      <Screen>
        {error ? <Empty text={tx('Pull down to try again.', 'फिर कोशिश के लिए नीचे खींचें।')} icon="refresh-cw" /> : <Loading />}
      </Screen>
    );
  }

  return (
    <Screen>
      {summary.todayOnLeave ? <Notice tone="amber" text={tx('You are on leave today.', 'आज आप छुट्टी पर हैं।')} /> : null}

      {isFixedLease ? (
        <Card
          title={t('applyForLeave')}
          subtitle={`${activeLease.leaseNumber || ''} · ${formatShortDate(activeLease.startDate)} – ${formatShortDate(activeLease.endDate)}`}
        >
          <View style={sideBySide ? s.dates : null}>
            <View style={sideBySide ? s.date : null}>
              <DateField label={t('leaveStartDate')} value={startDate} onChange={changeStart} min={leaseMinDate || undefined} />
            </View>
            <View style={sideBySide ? s.date : null}>
              <DateField label={t('leaveEndDate')} value={endDate} onChange={setEndDate} min={startDate || leaseMinDate || undefined} />
            </View>
          </View>
          <Chips
            label={t('leaveReason')}
            value={reason}
            onChange={setReason}
            options={Object.keys(REASONS).map(value => ({ value, label: reasonLabel(value) }))}
          />
          <Field label={tx('Note (optional)', 'नोट (वैकल्पिक)')} value={notes} onChangeText={setNotes} multiline />
          <Row label={tx('Leave days', 'छुट्टी के दिन')} value={dayText(selectedDays)} last={!dailyRate} />
          {dailyRate > 0 ? (
            <Row label={tx('Rent saved if approved', 'मंज़ूरी पर किराया बचेगा')} value={formatInr(selectedDays * dailyRate)} valueColor={colors.green} last />
          ) : null}
          <View style={s.submit}>
            {notice ? <Notice tone={notice.tone} text={notice.text} /> : null}
            <Button title={tx('Send request', 'अनुरोध भेजें')} icon="send" onPress={submit} loading={submitting} disabled={selectedDays <= 0} />
          </View>
        </Card>
      ) : (
        <Card title={isRevShare ? tx('No leave request needed', 'छुट्टी के अनुरोध की ज़रूरत नहीं') : tx('No active fixed lease', 'कोई चालू फिक्स्ड लीज़ नहीं')}>
          <Text style={type.body}>
            {isRevShare
              ? tx(
                'You are on a Rapido / Revenue Share plan. If you take a day off, no daily rent is charged.',
                'आप Rapido / रेवेन्यू शेयर प्लान पर हैं। छुट्टी वाले दिन कोई रोज़ का किराया नहीं लगता।'
              )
              : tx(
                'Leave requests are only for Fixed Lease drivers. Call the hub if your lease has not started yet.',
                'छुट्टी का अनुरोध सिर्फ़ फिक्स्ड लीज़ ड्राइवरों के लिए है। अगर आपकी लीज़ शुरू नहीं हुई है तो हब को कॉल करें।'
              )}
          </Text>
        </Card>
      )}

      <SectionTitle title={tx('Your leave history', 'आपकी छुट्टियाँ')} />

      <StatGrid>
        <StatCard label={tx('Approved leave', 'मंज़ूर छुट्टी')} value={dayText(approvedDays)} />
        <StatCard label={tx('Waiting for approval', 'मंज़ूरी बाकी')} value={pendingCount} />
        <StatCard
          label={tx('Rent not charged', 'बचा हुआ किराया')}
          value={formatInr(exemptedAmount)}
          hint={dailyRate > 0 ? tx(`Rent: ${formatInr(dailyRate)} per day`, `किराया: ${formatInr(dailyRate)} प्रति दिन`) : null}
        />
      </StatGrid>

      <Card>
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `${tx('All', 'सभी')} (${leaves.length})` },
            ...Object.keys(STATUSES).map(value => ({ value, label: statusLabel(value) }))
          ]}
        />
        {shown.length === 0 ? <Empty text={tx('No leave requests here.', 'यहाँ कोई छुट्टी नहीं है।')} /> : null}
        {shown.map((leave, index) => {
          const key = statusOf(leave) || 'pending';
          const status = STATUSES[key];
          const range = leave.startDate === leave.endDate
            ? formatShortDate(leave.startDate)
            : `${formatShortDate(leave.startDate)} – ${formatShortDate(leave.endDate)}`;
          return (
            <View key={leave.id || index} style={[s.leave, index === shown.length - 1 && s.last]}>
              <View style={s.head}>
                <Text style={s.range}>{range}{leave.daysCount ? ` · ${dayText(leave.daysCount)}` : ''}</Text>
                <Pill text={status ? statusLabel(key) : leave.status} tone={status?.tone || 'amber'} />
              </View>
              {leave.reason ? <Text style={type.body}>{reasonLabel(cleanText(leave.reason))}</Text> : null}
              {leave.source === 'admin' ? <Text style={type.body}>{tx('Marked absent by admin', 'एडमिन ने अनुपस्थित दर्ज किया')}</Text> : null}
              {leave.notes ? <Text style={type.body}>"{cleanText(leave.notes)}"</Text> : null}
              {leave.adminNote ? <Text style={type.strong}>{tx('Admin', 'एडमिन')}: {cleanText(leave.adminNote)}</Text> : null}
              {key === 'approved' && Number(leave.waivedAmount || 0) > 0 ? (
                <Text style={s.saved}>{formatInr(leave.waivedAmount)} {tx('rent not charged', 'किराया नहीं लगा')}</Text>
              ) : null}
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  // The dates wrap onto two lines when the screen is too narrow for both.
  dates: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md },
  date: { flexGrow: 1, flexBasis: 140 },
  submit: { gap: space.md, marginTop: space.md },
  leave: { gap: space.xs, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  last: { borderBottomWidth: 0, paddingBottom: 0 },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  range: { ...type.strong, flex: 1 },
  saved: { ...type.amount, color: colors.green }
});
