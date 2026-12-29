import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DRIVER_TRANSLATIONS } from '../utils/translations';

const KEY = 'sikhar_driver_lang';
const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState('en');

  useEffect(() => {
    AsyncStorage.getItem(KEY).then(saved => { if (saved === 'hi') setLangState('hi'); }).catch(() => {});
  }, []);

  const setLang = useCallback(next => {
    setLangState(next);
    AsyncStorage.setItem(KEY, next).catch(() => {});
  }, []);

  const value = useMemo(() => ({
    lang,
    setLang,
    // t('key') reads the dictionary shared with the website; tx(english, hindi) is for app-only text.
    t: key => DRIVER_TRANSLATIONS[lang][key] || DRIVER_TRANSLATIONS.en[key] || key,
    tx: (en, hi) => (lang === 'hi' ? hi : en)
  }), [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => useContext(LanguageContext);
