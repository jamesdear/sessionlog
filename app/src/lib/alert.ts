import { Alert, type AlertButton } from 'react-native';

/** Alert.alert, on the phone. On the web (alert.web.ts) React Native's Alert does nothing, so it has its own. */
export function alert(title: string, message?: string, buttons?: AlertButton[]) {
  Alert.alert(title, message, buttons);
}
