import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { AnekDevanagari_400Regular } from '@expo-google-fonts/anek-devanagari/400Regular';
import { AnekDevanagari_500Medium } from '@expo-google-fonts/anek-devanagari/500Medium';
import { AnekDevanagari_600SemiBold } from '@expo-google-fonts/anek-devanagari/600SemiBold';
import { AnekDevanagari_700Bold } from '@expo-google-fonts/anek-devanagari/700Bold';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DriverProvider } from './src/context/DriverContext';
import { LanguageProvider } from './src/context/LanguageContext';
import AppNavigator from './src/navigation/AppNavigator';

// The phone's own splash stays up until LaunchScreen has drawn, so there is no white flash.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  const [loaded, fontError] = useFonts({
    AnekDevanagari_400Regular, AnekDevanagari_500Medium, AnekDevanagari_600SemiBold, AnekDevanagari_700Bold
  });
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <DriverProvider>
          {/* If the fonts fail the app still opens, in the phone's own font. */}
          <AppNavigator fontsReady={loaded || Boolean(fontError)} />
        </DriverProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
