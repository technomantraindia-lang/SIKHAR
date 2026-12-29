import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Button, Icon, Loading, callPhone } from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, radius, space, type } from '../theme';
import HomeScreen from '../screens/HomeScreen';
import InvoicesScreen from '../screens/InvoicesScreen';
import LeasesScreen from '../screens/LeasesScreen';
import LeavesScreen from '../screens/LeavesScreen';
import LoginScreen from '../screens/LoginScreen';
import MoreScreen from '../screens/MoreScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SupportScreen from '../screens/SupportScreen';
import WalletScreen from '../screens/WalletScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.blue, background: colors.bg } };
const header = {
  headerStyle: { backgroundColor: colors.navy },
  headerTintColor: '#fff',
  headerShadowVisible: false,
  headerTitleStyle: { fontWeight: '700' }
};
const TAB_ICONS = { Home: 'home', Wallet: 'credit-card', Invoices: 'file-text', Leases: 'truck', More: 'menu' };

const SosButton = ({ label }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => callPhone(HUB_PHONE)} hitSlop={8} style={({ pressed }) => [s.sos, pressed && { opacity: 0.7 }]}>
    <Icon name="phone-call" size={15} color="#fff" /><Text style={s.sosText}>SOS</Text>
  </Pressable>
);

function Tabs() {
  const { t, tx } = useLanguage();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        ...header,
        tabBarActiveTintColor: colors.blue,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { height: 62 + insets.bottom, paddingTop: 6, borderTopColor: colors.line, elevation: 0 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarIcon: ({ color }) => <Icon name={TAB_ICONS[route.name]} size={21} color={color} />
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('home'), headerTitle: 'Sikhar Fleet', headerRight: () => <SosButton label={tx('SOS call', 'SOS कॉल')} /> }} />
      <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: t('wallet'), tabBarLabel: tx('Wallet', 'वॉलेट') }} />
      <Tab.Screen name="Invoices" component={InvoicesScreen} options={{ title: t('invoices'), tabBarLabel: t('invoicesTab') }} />
      <Tab.Screen name="Leases" component={LeasesScreen} options={{ title: t('vehicleShort'), tabBarLabel: t('leasesTab') }} />
      <Tab.Screen name="More" component={MoreScreen} options={{ title: tx('More', 'अधिक') }} />
    </Tab.Navigator>
  );
}

function Offline() {
  const { error, retry, signOut } = useDriver();
  const { tx } = useLanguage();
  return (
    <View style={s.center}>
      <Icon name="wifi-off" size={40} color={colors.muted} />
      <Text style={s.text}>{error}</Text>
      <Button title={tx('Try again', 'फिर कोशिश करें')} icon="refresh-cw" onPress={retry} />
      <Button title={tx('Sign out', 'लॉग आउट')} variant="outline" onPress={signOut} />
    </View>
  );
}

function Pages() {
  const { status, sync } = useDriver();
  const { t } = useLanguage();
  if (status === 'loading') return <View style={s.center}><Loading /></View>;
  if (status === 'offline') return <Offline />;
  if (status === 'signedOut') return <LoginScreen />;
  return (
    <NavigationContainer theme={theme} onStateChange={sync} documentTitle={{ enabled: false }}>
      <Stack.Navigator screenOptions={{ ...header, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: t('kyc') }} />
        <Stack.Screen name="Leaves" component={LeavesScreen} options={{ title: t('leaves') }} />
        <Stack.Screen name="Support" component={SupportScreen} options={{ title: t('support') }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function AppNavigator() {
  const { status } = useDriver();
  return (
    <>
      <StatusBar style={status === 'signedIn' ? 'light' : 'dark'} />
      <Pages />
    </>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg, padding: space.xl, backgroundColor: colors.bg },
  text: { ...type.body, textAlign: 'center' },
  sos: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, marginRight: space.lg, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.red },
  sosText: { color: '#fff', fontSize: 14, fontWeight: '700' }
});
