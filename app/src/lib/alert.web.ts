import type { AlertButton } from 'react-native';

/**
 * Alert.alert for the web build. React Native for web's Alert is a no-op, so confirmations
 * (delete a session, stop a workout) silently did nothing. The browser's own dialogs stand in:
 * a cancel button plus one action becomes confirm(); anything else is a plain notice.
 */
export function alert(title: string, message?: string, buttons?: AlertButton[]) {
  const text = message ? `${title}\n\n${message}` : title;
  const cancel = buttons?.find((b) => b.style === 'cancel');
  const actions = (buttons ?? []).filter((b) => b !== cancel);
  if (cancel && actions.length) {
    if (window.confirm(text)) actions[0].onPress?.();
    else cancel.onPress?.();
    return;
  }
  window.alert(text);
  actions[0]?.onPress?.();
}
