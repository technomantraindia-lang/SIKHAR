import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import LaunchScreen from '../components/LaunchScreen';
import { Button, Icon, callPhone } from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { centred, colors, font, radius, space, type } from '../theme';
import HomeScreen from '../screens/HomeScreen';
import InvoicesScreen from '../screens/InvoicesScreen';
import LeasesScreen from '../screens/LeasesScreen';
import LeavesScreen from '../screens/LeavesScreen';
import LoginScreen from '../screens/LoginScreen';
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
  headerTitleAlign: 'left',
  headerTitleStyle: { fontFamily: font.semibold, fontSize: 18 }
};
const TAB_ICONS = { Home: 'home', Wallet: 'wallet', Invoices: 'receipt', Leases: 'car-sport', Profile: 'person' };

const Logo = () => <Image source={require('../../assets/logo-white.png')} style={s.logo} resizeMode="contain" accessibilityLabel="Sikhar Fleet" />;

const SosButton = ({ label }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => callPhone(HUB_PHONE)} hitSlop={8} style={({ pressed }) => [s.sos, pressed && { opacity: 0.7 }]}>
    <Icon name="call" size={15} color="#fff" /><Text style={s.sosText}>SOS</Text>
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
        tabBarStyle: {
          height: 60 + Math.max(8, insets.bottom),
          paddingTop: 6,
          paddingBottom: Math.max(8, insets.bottom),
          backgroundColor: colors.card,
          borderTopColor: colors.line,
          elevation: 8,
          shadowColor: colors.night,
          shadowOpacity: 0.06,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: -2 }
        },
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
        tabBarIcon: ({ color, focused }) => <Icon name={focused ? TAB_ICONS[route.name] : `${TAB_ICONS[route.name]}-outline`} size={23} color={color} />
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('home'), headerTitle: Logo, headerRight: () => <SosButton label={tx('SOS call', 'SOS कॉल')} /> }} />
      <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: tx('Wallet', 'वॉलेट') }} />
      <Tab.Screen name="Invoices" component={InvoicesScreen} options={{ title: t('invoicesTab') }} />
      <Tab.Screen name="Leases" component={LeasesScreen} options={{ title: tx('My vehicle', 'मेरी गाड़ी'), tabBarLabel: tx('Vehicle', 'गाड़ी') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: t('profile') }} />
    </Tab.Navigator>
  );
}

function Offline() {
  const { error, retry, signOut } = useDriver();
  const { tx } = useLanguage();
  return (
    <View style={s.center}>
      <Icon name="cloud-offline-outline" size={44} color={colors.sky} />
      <Text style={s.text}>{error}</Text>
      <Button title={tx('Try again', 'फिर कोशिश करें')} icon="refresh" onPress={retry} />
      <Button title={tx('Sign out', 'लॉग आउट')} variant="light" onPress={signOut} />
    </View>
  );
}

function Pages() {
  const { status, sync } = useDriver();
  const { tx } = useLanguage();
  if (status === 'offline') return <Offline />;
  if (status === 'signedOut') return <LoginScreen />;
  return (
    <NavigationContainer theme={theme} onStateChange={sync} documentTitle={{ enabled: false }}>
      <Stack.Navigator screenOptions={{ ...header, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="Leaves" component={LeavesScreen} options={{ title: tx('Leave', 'छुट्टी') }} />
        <Stack.Screen name="Support" component={SupportScreen} options={{ title: tx('Help', 'सहायता') }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function AppNavigator({ fontsReady }) {
  const { status } = useDriver();
  const ready = fontsReady && status !== 'loading';
  return (
    <View style={s.app}>
      <StatusBar style="light" />
      {ready ? <Pages /> : null}
      <LaunchScreen ready={ready} />
    </View>
  );
}

const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.night },
  logo: { width: 118, height: 33 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg, padding: space.xl, backgroundColor: colors.night },
  text: { ...type.body, color: colors.onNavySoft, textAlign: 'center' },
  sos: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, marginRight: space.lg, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.red },
  sosText: { ...centred, fontFamily: font.bold, fontSize: 15, lineHeight: 21, color: '#fff' }
});
