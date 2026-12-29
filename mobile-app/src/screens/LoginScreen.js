import { useState } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Field, Notice, callPhone } from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { checkDriver, loginDriver, registerDriver } from '../services/api';
import { centred, colors, font, radius, space, type } from '../theme';

const MIN_PASSWORD = 6;

const Link = ({ title, onPress }) => (
  <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={s.link}><Text style={s.linkText}>{title}</Text></Pressable>
);

export default function LoginScreen() {
  const { signIn, expired } = useDriver();
  const { lang, setLang, tx } = useLanguage();
  const insets = useSafeAreaInsets();
  // Steps: 'signin', 'find' (new driver), 'create' (set password), 'forgot'
  const [step, setStep] = useState('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [driverName, setDriverName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headings = {
    signin: [tx('Driver sign in', 'ड्राइवर साइन इन'), tx('Use your registered email or mobile number.', 'अपना पंजीकृत ईमेल या मोबाइल नंबर डालें।')],
    find: [tx('New driver', 'नए ड्राइवर'), tx('Enter the email the fleet office has for you.', 'वह ईमेल डालें जो फ्लीट ऑफिस के पास है।')],
    create: [tx('Set your password', 'अपना पासवर्ड बनाएं'), tx('You will use it every time you sign in.', 'हर बार साइन इन करने के लिए यही काम आएगा।')],
    forgot: [tx('Forgot password', 'पासवर्ड भूल गए'), tx('The fleet office can reset it for you.', 'फ्लीट ऑफिस इसे रीसेट कर सकता है।')]
  };
  const [title, subtitle] = headings[step];

  const open = (next, message = '') => {
    setStep(next);
    setError('');
    setNotice(message);
  };

  const edit = setter => value => {
    setter(value);
    setError('');
  };

  const run = action => async () => {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const needIdentifier = () => {
    if (!identifier.trim()) throw new Error(tx('Enter your email or mobile number.', 'अपना ईमेल या मोबाइल नंबर डालें।'));
  };

  const findDriver = async () => {
    needIdentifier();
    const result = await checkDriver(identifier);
    if (result.alreadyActivated) {
      open('signin', tx('Your password is already set. Please sign in.', 'आपका पासवर्ड पहले से बना है। कृपया साइन इन करें।'));
      return;
    }
    setDriverName(result.driver?.name || '');
    setNewPassword('');
    setConfirmPassword('');
    open('create');
  };

  const signInDriver = async () => {
    needIdentifier();
    if (!password) throw new Error(tx('Enter your password.', 'अपना पासवर्ड डालें।'));
    try {
      await signIn(await loginDriver(identifier, password));
    } catch (err) {
      if (!err.data?.needsRegistration) throw err;
      await findDriver();
    }
  };

  const createPassword = async () => {
    if (newPassword.length < MIN_PASSWORD) throw new Error(tx(`Please choose a password of at least ${MIN_PASSWORD} characters.`, `कम से कम ${MIN_PASSWORD} अक्षरों का पासवर्ड चुनें।`));
    if (newPassword !== confirmPassword) throw new Error(tx('The two passwords do not match.', 'दोनों पासवर्ड एक जैसे नहीं हैं।'));
    try {
      await signIn(await registerDriver(identifier, newPassword));
    } catch (err) {
      if (!err.data?.alreadyActivated) throw err;
      open('signin', err.message);
    }
  };

  const identifierField = (
    <Field
      label={tx('Email or mobile number', 'ईमेल या मोबाइल नंबर')}
      placeholder="you@example.com"
      value={identifier}
      onChangeText={edit(setIdentifier)}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="username"
      keyboardType="email-address"
    />
  );

  return (
    <KeyboardAvoidingView style={s.page} behavior="padding">
      <Image source={require('../../assets/night-road.jpg')} style={s.photo} resizeMode="cover" />
      <LinearGradient colors={['rgba(6,18,39,0.75)', 'rgba(6,18,39,0)', colors.night]} locations={[0, 0.55, 1]} style={s.photo} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <View style={[s.top, { paddingTop: insets.top + space.lg }]}>
          <Image source={require('../../assets/logo-white.png')} style={s.logo} resizeMode="contain" accessibilityLabel="Sikhar Fleet" />
          <Pressable accessibilityRole="button" onPress={() => setLang(lang === 'hi' ? 'en' : 'hi')} hitSlop={8} style={s.lang}>
            <Text style={s.langText}>{lang === 'hi' ? 'English' : 'हिंदी'}</Text>
          </Pressable>
        </View>
        <View style={[s.form, { paddingBottom: insets.bottom + space.xl }]}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.subtitle}>{subtitle}</Text>
          {expired && step === 'signin' && !notice && !error
            ? <View style={s.notice}><Notice tone="amber" text={tx('Your session has expired. Please sign in again.', 'आपका सत्र समाप्त हो गया है। कृपया फिर साइन इन करें।')} /></View> : null}
          {notice ? <View style={s.notice}><Notice tone="green" text={notice} /></View> : null}
          {error ? <View style={s.notice}><Notice tone="red" text={error} /></View> : null}

          {step === 'signin' ? (
            <>
              {identifierField}
              <Field secure label={tx('Password', 'पासवर्ड')} value={password} onChangeText={edit(setPassword)} autoCapitalize="none" autoComplete="current-password" onSubmitEditing={run(signInDriver)} />
              <Button title={tx('Sign in', 'साइन इन')} loading={loading} onPress={run(signInDriver)} />
              <Link title={tx('Forgot password?', 'पासवर्ड भूल गए?')} onPress={() => open('forgot')} />
              <Button variant="outline" title={tx('New driver: set a password', 'नए ड्राइवर: पासवर्ड बनाएं')} onPress={() => open('find')} />
            </>
          ) : null}

          {step === 'find' ? (
            <>
              {identifierField}
              <Button title={tx('Continue', 'आगे बढ़ें')} loading={loading} onPress={run(findDriver)} />
              <Link title={tx('Already have a password? Sign in', 'पासवर्ड है? साइन इन करें')} onPress={() => open('signin')} />
            </>
          ) : null}

          {step === 'create' ? (
            <>
              <View style={s.notice}><Notice tone="green" text={`${driverName ? tx(`Welcome, ${driverName}. `, `स्वागत है, ${driverName}। `) : ''}${tx('You are on the driver list.', 'आप ड्राइवर सूची में हैं।')}`} /></View>
              <Field secure label={tx('New password', 'नया पासवर्ड')} hint={tx(`At least ${MIN_PASSWORD} characters.`, `कम से कम ${MIN_PASSWORD} अक्षर।`)} value={newPassword} onChangeText={edit(setNewPassword)} autoCapitalize="none" autoComplete="new-password" maxLength={72} />
              <Field secure label={tx('Confirm password', 'पासवर्ड दोबारा डालें')} value={confirmPassword} onChangeText={edit(setConfirmPassword)} autoCapitalize="none" autoComplete="new-password" maxLength={72} />
              <Button title={tx('Save and continue', 'सेव करें और आगे बढ़ें')} loading={loading} onPress={run(createPassword)} />
              <Link title={tx('Use a different email', 'दूसरा ईमेल इस्तेमाल करें')} onPress={() => open('find')} />
            </>
          ) : null}

          {step === 'forgot' ? (
            <>
              <Text style={s.steps}>{tx(
                '1. Call the fleet office and ask them to reset your password.\n2. Come back here and tap "My password was reset".\n3. Enter your email and set a new password.',
                '1. फ्लीट ऑफिस को कॉल करके पासवर्ड रीसेट करने को कहें।\n2. यहां वापस आकर "मेरा पासवर्ड रीसेट हो गया" दबाएं।\n3. अपना ईमेल डालकर नया पासवर्ड बनाएं।'
              )}</Text>
              <Button icon="call" title={tx('Call the fleet office', 'फ्लीट ऑफिस को कॉल करें')} onPress={() => callPhone(HUB_PHONE)} />
              <Button style={{ marginTop: space.md }} variant="outline" title={tx('My password was reset', 'मेरा पासवर्ड रीसेट हो गया')} onPress={() => open('find')} />
              <Link title={tx('Back to sign in', 'साइन इन पर वापस जाएं')} onPress={() => open('signin')} />
            </>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const PHOTO_HEIGHT = 420;

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.night },
  photo: { position: 'absolute', top: 0, left: 0, right: 0, width: '100%', height: PHOTO_HEIGHT },
  content: { flexGrow: 1, width: '100%', maxWidth: 520, alignSelf: 'center', justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: space.xl, minHeight: 300 },
  logo: { width: 172, height: 48 },
  lang: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(6,18,39,0.4)' },
  langText: { ...centred, fontFamily: font.medium, fontSize: 16, lineHeight: 22, color: colors.onNavy },
  form: { flexGrow: 1, backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: space.xl, paddingTop: 28 },
  title: type.title,
  subtitle: { ...type.body, marginBottom: 20 },
  notice: { marginBottom: space.lg },
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  linkText: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: colors.blue },
  steps: { ...type.body, lineHeight: 26, marginBottom: space.lg }
});
