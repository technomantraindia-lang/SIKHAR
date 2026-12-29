import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chips, Empty, Field, ListItem, Loading, Notice, Pill, Screen, callPhone } from '../components/ui';
import { unconfirmedText } from '../components/PaymentSheet';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { createTicket, fetchTickets } from '../services/api';
import { colors, space, type } from '../theme';

// `value` is the category sent to the backend.
const CATEGORIES = [
  { value: 'Vehicle Maintenance / Repair', en: 'Repair needed', hi: 'मरम्मत चाहिए' },
  { value: 'Vehicle Breakdown', en: 'Breakdown / Towing', hi: 'गाड़ी बंद / टोइंग' },
  { value: 'Vehicle Mechanical / Battery', en: 'Battery / CNG / Engine', hi: 'बैटरी / CNG / इंजन' },
  { value: 'Wallet Deduction Query', en: 'Wallet / Money', hi: 'वॉलेट / पैसे' },
  { value: 'Shift or Attendance', en: 'Shift / Attendance', hi: 'शिफ्ट / हाज़िरी' },
  { value: 'Document Renewal', en: 'Documents / Licence', hi: 'कागज़ात / लाइसेंस' },
  { value: 'Other', en: 'Other', hi: 'अन्य' }
];

const STATUSES = {
  Open: 'खुला',
  'In Review': 'जाँच में',
  'Waiting for Driver': 'आपके जवाब का इंतज़ार',
  Resolved: 'हल हो गया',
  Closed: 'बंद'
};

const isClosed = ticket => ticket.status === 'Resolved' || ticket.status === 'Closed';

export default function SupportScreen() {
  const { driver, refresh } = useDriver();
  const { t, tx } = useLanguage();
  const defaultVehicle =
    driver.todayVehicle?.originalVehicle?.registration ||
    driver.vehicle?.registration ||
    driver.activeLease?.vehicleRegistration ||
    '';

  const [vehicleNumber, setVehicleNumber] = useState(defaultVehicle);
  const [category, setCategory] = useState(CATEGORIES[0].value);
  const [problem, setProblem] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tickets, setTickets] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const sending = useRef(false);

  useEffect(() => {
    if (defaultVehicle) setVehicleNumber(current => current || defaultVehicle);
  }, [defaultVehicle]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTickets();
      setTickets(res?.tickets || []);
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const submit = async () => {
    if (sending.current) return;
    if (!problem.trim()) {
      setNotice({ tone: 'red', text: tx('Describe the problem first.', 'पहले समस्या लिखें।') });
      return;
    }
    sending.current = true;
    setSubmitting(true);
    setNotice(null);
    const lower = category.toLowerCase();
    const isMaintenance = lower.includes('maintenance') || lower.includes('breakdown') || lower.includes('mechanical');
    try {
      const res = await createTicket({
        driver: driver.name || 'Driver',
        driverId: driver.id || '',
        driverPhone: driver.phone || '',
        vehicle: vehicleNumber.trim().toUpperCase() || 'Not assigned',
        vehicleModel:
          driver.todayVehicle?.originalVehicle?.model ||
          driver.vehicle?.model ||
          driver.activeLease?.vehicleModel ||
          'Fleet Vehicle',
        category,
        priority: lower.includes('breakdown') ? 'P1' : 'P2',
        problem: problem.trim(),
        impact: isMaintenance
          ? 'Maintenance ticket raised by driver from 24/7 SOS portal.'
          : 'Operations support requested from Driver Console.',
        location: driver.hub || 'Gurgaon Hub #1',
        team: isMaintenance ? 'Fleet Operations' : 'Driver Support',
        source: 'Driver App SOS'
      });
      const id = res?.ticket?.id || '';
      setNotice({ tone: 'green', text: tx(`Ticket ${id} sent. The hub will reply soon.`, `टिकट ${id} भेज दिया गया। हब जल्द जवाब देगा।`) });
      setProblem('');
      refresh();
      await loadTickets();
    } catch (err) {
      if (err.status === 0) loadTickets();
      setNotice({ tone: 'red', text: err.status === 0 ? unconfirmedText(tx) : err.message || tx('Could not send the ticket. Please call the hub.', 'टिकट नहीं भेजा जा सका। कृपया हब को कॉल करें।') });
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  const emergencyContact = driver.kyc?.emergencyContact;
  const contacts = [
    { title: tx('Towing and breakdown', 'टोइंग और ब्रेकडाउन'), phone: '1800-102-4444' },
    { title: tx('Charging help', 'चार्जिंग सहायता'), phone: '+91 98118 77654' },
    { title: tx('Money, fines and toll', 'पैसे, चालान और टोल'), phone: '+91 98101 88990' },
    ...(emergencyContact ? [{ title: tx('Your emergency contact', 'आपका आपातकालीन संपर्क'), phone: String(emergencyContact) }] : [])
  ];

  const list = tickets || [];
  const active = list.filter(ticket => !isClosed(ticket) && (ticket.maintenanceState?.active || ticket.swapAssignment?.active));
  const statusLabel = status => (STATUSES[status] ? tx(status, STATUSES[status]) : status);
  const swapDay = swap => tx(`Day ${swap.daysUsed || 1} of ${swap.durationDays || '—'}`, `दिन ${swap.daysUsed || 1} / ${swap.durationDays || '—'}`);

  return (
    <Screen onRefresh={loadTickets}>
      <Card title={tx('Emergency calls', 'आपातकालीन कॉल')}>
        <Button title={tx('Call the hub', 'हब को कॉल करें')} icon="phone-call" variant="danger" onPress={() => callPhone(HUB_PHONE)} style={s.call} />
        {contacts.map((contact, index) => (
          <ListItem
            key={contact.title}
            icon="phone"
            title={contact.title}
            subtitle={contact.phone}
            onPress={() => callPhone(contact.phone)}
            last={index === contacts.length - 1}
          />
        ))}
      </Card>

      {active.map(ticket => {
        const maintenance = ticket.maintenanceState?.active ? ticket.maintenanceState : null;
        const swap = ticket.swapAssignment?.active ? ticket.swapAssignment : null;
        return (
          <Card
            key={ticket.id}
            title={maintenance
              ? tx(`${ticket.vehicle} is in the workshop`, `${ticket.vehicle} वर्कशॉप में है`)
              : tx('Replacement car given', 'बदली गाड़ी दी गई है')}
            subtitle={ticket.id}
            right={ticket.status ? <Pill text={statusLabel(ticket.status)} tone="amber" /> : null}
          >
            {maintenance ? (
              <Text style={type.body}>
                {[
                  maintenance.severity && `${maintenance.severity} ${tx('maintenance', 'मरम्मत')}`,
                  maintenance.workshop && `${tx('Workshop', 'वर्कशॉप')}: ${maintenance.workshop}`,
                  maintenance.estimatedDays && tx(`About ${maintenance.estimatedDays} day(s)`, `लगभग ${maintenance.estimatedDays} दिन`),
                  maintenance.expectedReturnDate && `${tx('Ready by', 'कब तक')}: ${maintenance.expectedReturnDate}`
                ].filter(Boolean).join('\n')}
              </Text>
            ) : null}
            {swap ? (
              <Text style={s.swap}>
                {tx('Your car now', 'अभी आपकी गाड़ी')}: {swap.vehicleRegistration}{swap.vehicleModel ? ` (${swap.vehicleModel})` : ''} · {swapDay(swap)}
              </Text>
            ) : null}
          </Card>
        );
      })}

      <Card title={tx('Report a problem', 'समस्या बताएं')}>
        <Field
          label={tx('Vehicle number', 'वाहन नंबर')}
          value={vehicleNumber}
          onChangeText={value => setVehicleNumber(value.toUpperCase())}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="DL52GD6233"
        />
        <Chips
          label={t('issueCategoryLabel')}
          value={category}
          onChange={setCategory}
          options={CATEGORIES.map(item => ({ value: item.value, label: tx(item.en, item.hi) }))}
        />
        <Field label={t('problemDescLabel')} value={problem} onChangeText={setProblem} multiline />
        <View style={s.submit}>
          {notice ? <Notice tone={notice.tone} text={notice.text} /> : null}
          <Button title={tx('Send ticket', 'टिकट भेजें')} icon="send" onPress={submit} loading={submitting} />
        </View>
      </Card>

      <Card title={`${tx('Your tickets', 'आपके टिकट')}${tickets ? ` (${list.length})` : ''}`}>
        {loadError ? (
          <View style={s.submit}>
            <Notice tone="red" text={loadError} />
            <Button title={tx('Try again', 'फिर कोशिश करें')} icon="refresh-cw" variant="outline" onPress={loadTickets} loading={loading} />
          </View>
        ) : null}
        {loading && !tickets ? <Loading /> : null}
        {tickets && list.length === 0 ? <Empty text={tx('No tickets yet.', 'अभी कोई टिकट नहीं है।')} /> : null}
        {list.map((ticket, index) => {
          const resolved = isClosed(ticket);
          const maintenance = ticket.maintenanceState?.active ? ticket.maintenanceState : null;
          const swap = ticket.swapAssignment?.active ? ticket.swapAssignment : null;
          const known = CATEGORIES.find(item => item.value === ticket.category);
          return (
            <View key={ticket.id} style={[s.ticket, index === list.length - 1 && s.last]}>
              <View style={s.head}>
                <Text style={s.title}>{known ? tx(known.en, known.hi) : ticket.category}</Text>
                <Pill
                  text={maintenance ? tx('In Maintenance', 'मरम्मत में') : statusLabel(ticket.status) || '—'}
                  tone={resolved ? 'green' : maintenance ? 'amber' : 'blue'}
                />
              </View>
              <Text style={type.small}>{[ticket.id, ticket.vehicle].filter(Boolean).join(' · ')}</Text>
              {ticket.maintenanceType ? (
                <Pill text={`${ticket.maintenanceType} ${tx('Maintenance', 'मरम्मत')}`} tone={ticket.maintenanceType === 'Major' ? 'red' : 'blue'} />
              ) : null}
              {ticket.problem ? <Text style={type.body}>{ticket.problem}</Text> : null}
              {maintenance ? (
                <Text style={type.body}>
                  {[
                    maintenance.workshop,
                    maintenance.estimatedDays && tx(`About ${maintenance.estimatedDays} day(s)`, `लगभग ${maintenance.estimatedDays} दिन`),
                    maintenance.expectedReturnDate && `${tx('Ready by', 'कब तक')} ${maintenance.expectedReturnDate}`
                  ].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              {swap ? <Text style={s.swap}>{tx('Replacement car', 'बदली गाड़ी')}: {swap.vehicleRegistration} · {swapDay(swap)}</Text> : null}
              {resolved && ticket.resolution?.note ? <Text style={s.swap}>{ticket.resolution.note}</Text> : null}
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  call: { minHeight: 56, marginBottom: space.sm },
  submit: { gap: space.md, marginBottom: space.sm },
  ticket: { gap: space.xs, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  last: { borderBottomWidth: 0, paddingBottom: 0 },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  title: { ...type.strong, flex: 1 },
  swap: { ...type.strong, color: colors.green }
});
