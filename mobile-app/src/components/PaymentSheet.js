import { useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { Button, Chips, Notice, Row, Sheet } from './ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { payInvoiceDemo } from '../services/api';
import { cleanText, formatInr } from '../utils/driverPortalUtils';
import { getInvoiceAmounts, invoiceKey } from '../utils/invoicePdf';

/** A popup, so the result is seen wherever the page is scrolled. */
export function showMessage(title, message) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

/** The request may have reached the server although no reply came back. */
export const unconfirmedText = tx => tx(
  'The connection was lost, so we could not confirm this. Check the list before you try again.',
  'कनेक्शन टूट गया, इसलिए पुष्टि नहीं हो सकी। दोबारा कोशिश करने से पहले सूची देखें।'
);

/** Demo online payment for one invoice. Hidden while `invoice` is empty. */
export default function PaymentSheet({ invoice, onClose }) {
  const { refresh } = useDriver();
  const { t, tx } = useLanguage();
  const [mode, setMode] = useState('UPI');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const due = invoice ? getInvoiceAmounts(invoice).due : 0;
  const number = invoice ? cleanText(invoice.invoiceNumber || invoice.id) : '';

  const close = () => {
    if (lock.current) return;
    setMode('UPI');
    onClose();
  };

  const pay = async () => {
    if (lock.current || !invoice) return;
    lock.current = true;
    setBusy(true);
    let title = tx('Demo payment done', 'डेमो भुगतान हो गया');
    let message;
    let paid = false;
    try {
      const res = await payInvoiceDemo(invoiceKey(invoice), { amount: due, paymentMode: mode });
      message = res.message || number;
      paid = true;
      await refresh();
    } catch (err) {
      const lost = err.status === 0;
      title = lost ? tx('Payment not confirmed', 'भुगतान की पुष्टि नहीं हुई') : tx('Payment failed', 'भुगतान नहीं हुआ');
      message = lost ? unconfirmedText(tx) : err.message;
      if (lost) refresh();
    }
    lock.current = false;
    setBusy(false);
    if (paid) close();
    showMessage(title, cleanText(message));
  };

  return (
    <Sheet visible={Boolean(invoice)} title={tx('Demo online payment', 'डेमो ऑनलाइन भुगतान')} onClose={close}>
      <Notice tone="amber" text={tx(
        'This is a demo. No money is taken, but the invoice will be marked as paid.',
        'यह डेमो है। कोई पैसा नहीं कटेगा, लेकिन चालान भुगतान किया हुआ माना जाएगा।'
      )} />
      <Row label={t('invoicesTab')} value={number} />
      <Row label={tx('Amount due', 'बकाया राशि')} value={formatInr(due, { decimals: 2 })} last />
      <Chips
        label={tx('Pay by', 'भुगतान का तरीका')}
        value={mode}
        onChange={setMode}
        options={[
          { value: 'UPI', label: 'UPI' },
          { value: 'Card', label: tx('Card', 'कार्ड') },
          { value: 'NetBanking', label: tx('Net banking', 'नेट बैंकिंग') }
        ]}
      />
      <Button
        title={`${tx('Demo pay', 'डेमो भुगतान करें')} ${formatInr(due, { decimals: 2 })}`}
        icon="card-outline"
        loading={busy}
        disabled={due <= 0}
        onPress={pay}
      />
    </Sheet>
  );
}
