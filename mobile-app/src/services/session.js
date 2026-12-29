import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Only the session token is kept on the phone, in its secure storage. The browser preview has no secure storage.
const KEY = 'sikhar_driver_token';
const isWeb = Platform.OS === 'web';

export const readToken = () => (isWeb ? AsyncStorage.getItem(KEY) : SecureStore.getItemAsync(KEY));
export const saveToken = token => (isWeb ? AsyncStorage.setItem(KEY, token) : SecureStore.setItemAsync(KEY, token));
export const removeToken = () => (isWeb ? AsyncStorage.removeItem(KEY) : SecureStore.deleteItemAsync(KEY));
