import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DriverProvider } from './src/context/DriverContext';
import { LanguageProvider } from './src/context/LanguageContext';
import AppNavigator from './src/navigation/AppNavigator';

export default function App() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <DriverProvider>
          <AppNavigator />
        </DriverProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
