import { StyleSheet, Text, View } from 'react-native';
import { Menu, MenuTile, Pill, Screen } from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, space, type } from '../theme';
import { cleanText, formatInr } from '../utils/driverPortalUtils';
import { getDues } from '../utils/invoicePdf';

/** The menu. Every tile opens one page and shows only its most important fact; details stay on that page. */
export default function HomeScreen({ navigation }) {
  const { driver, summary } = useDriver();
  const { t, tx } = useLanguage();

  const balance = Number(driver.wallet?.spendableBalance || 0);
  const dues = getDues(driver, summary).total;
  const todayPlate = driver.todayVehicle?.registration;
  const plate = todayPlate || driver.vehicle?.registration || t('unassigned');
  const inRepair = (driver.activeMaintenanceTickets || []).some(ticket => ticket.maintenanceState?.active);
  const status = driver.status === 'On Duty' ? t('onDuty')
    : driver.status === 'Off Duty' ? t('offDuty')
      : cleanText(driver.status || '');

  const open = page => () => navigation.navigate(page);

  return (
    <Screen
      hero={
        <View style={s.hero}>
          <Text style={s.name}>{driver.name || tx('Driver', 'ड्राइवर')}</Text>
          {status ? <Pill onNavy text={status} tone={driver.status === 'On Duty' ? 'green' : 'gray'} /> : null}
        </View>
      }
    >
      <Menu>
        <MenuTile icon="wallet-outline" label={tx('Wallet', 'वॉलेट')} info={formatInr(balance)} tone={balance < 0 ? 'red' : 'gray'} onPress={open('Wallet')} />
        <MenuTile
          icon="receipt-outline"
          label={t('invoicesTab')}
          info={dues > 0 ? tx(`${formatInr(dues)} to pay`, `${formatInr(dues)} देना है`) : tx('Nothing to pay', 'कुछ बकाया नहीं')}
          tone={dues > 0 ? 'red' : 'green'}
          onPress={open('Invoices')}
        />
        <MenuTile
          icon="car-sport-outline"
          label={tx('My vehicle', 'मेरी गाड़ी')}
          info={todayPlate ? `${plate} (${tx('replacement', 'बदली गाड़ी')})` : inRepair ? `${plate} (${tx('in repair', 'मरम्मत में')})` : plate}
          tone={todayPlate || inRepair ? 'amber' : 'gray'}
          onPress={open('Leases')}
        />
        <MenuTile
          icon="calendar-outline"
          label={tx('Leave', 'छुट्टी')}
          info={summary?.todayOnLeave ? tx('On leave today', 'आज छुट्टी है') : tx('Ask for leave', 'छुट्टी माँगें')}
          tone={summary?.todayOnLeave ? 'green' : 'gray'}
          onPress={open('Leaves')}
        />
        <MenuTile icon="person-outline" label={t('profile')} info={tx('Details and documents', 'जानकारी और कागज़')} onPress={open('Profile')} />
        <MenuTile icon="construct-outline" label={tx('Help', 'सहायता')} info={tx('Call or report a problem', 'कॉल करें या समस्या बताएं')} onPress={open('Support')} />
      </Menu>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { ...type.heading, flex: 1, color: colors.onNavy }
});
