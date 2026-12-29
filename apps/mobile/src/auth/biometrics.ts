import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

/** Is a fingerprint or face set up, and can this build use it? */
export async function canUseBiometrics() {
  if (Platform.OS === 'web') return false;
  // Expo Go cannot use Face ID on iPhone. A development build can.
  const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  if (Platform.OS === 'ios' && expoGo) return false;

  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG;
}

export async function askForBiometrics(promptMessage: string) {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Use PIN',
    // The phone's own passcode is not a substitute. Other people in the shop may know it.
    disableDeviceFallback: true,
    biometricsSecurityLevel: 'strong',
  });
  return result.success;
}
