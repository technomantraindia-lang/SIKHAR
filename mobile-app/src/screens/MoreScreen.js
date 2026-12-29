import { Text } from 'react-native';
import { Button, Card, Chips, ListItem, Screen, callPhone, confirmAction } from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { type } from '../theme';

export default function MoreScreen({ navigation }) {
  const { driver, signOut } = useDriver();
  const { lang, setLang, t, tx } = useLanguage();

  const askSignOut = async () => {
    const yes = await confirmAction(
      tx('Sign out?', 'लॉग आउट करें?'),
      tx('You will need your password to sign in again.', 'दोबारा साइन इन करने के लिए पासवर्ड चाहिए होगा।'),
      { ok: tx('Sign out', 'लॉग आउट'), cancel: tx('Cancel', 'रद्द करें') }
    );
    if (yes) signOut();
  };

  return (
    <Screen>
      <Card>
        <ListItem icon="user" title={driver.name || t('profile')} subtitle={t('kyc')} onPress={() => navigation.navigate('Profile')} />
        <ListItem icon="calendar" title={t('leaves')} subtitle={t('applyForLeave')} onPress={() => navigation.navigate('Leaves')} />
        <ListItem icon="tool" title={t('support')} subtitle={tx('Raise a ticket or see your tickets', 'टिकट दर्ज करें या अपने टिकट देखें')} onPress={() => navigation.navigate('Support')} />
        <ListItem icon="phone-call" tone="red" title={tx('Call the hub', 'हब को कॉल करें')} subtitle={HUB_PHONE} onPress={() => callPhone(HUB_PHONE)} last />
      </Card>
      <Card title={t('languageLabel')}>
        <Chips value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिंदी' }]} />
      </Card>
      <Button title={tx('Sign out', 'लॉग आउट')} icon="log-out" variant="outline" onPress={askSignOut} />
      <Text style={[type.small, { textAlign: 'center' }]}>© {new Date().getFullYear()} Sikhar Fleet Private Limited</Text>
    </Screen>
  );
}
