import * as ExpoHaptics from 'expo-haptics';

const run = (effect: () => Promise<void>) => {
  // Keep optional feedback failures out of the button press handler.
  void Promise.resolve().then(effect).catch(() => {});
};

export const haptics = {
  /** Button presses, tab selection — the default tap feedback. */
  light: () =>
    run(() =>
      ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light)
    ),
  /** Confirming actions with weight — checkout, saving a form. */
  medium: () =>
    run(() =>
      ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium)
    ),
  /** Filter changes, toggles, pickers scrolling through options. */
  selection: () => run(() => ExpoHaptics.selectionAsync()),
  /** Completed payment, successful sync, product saved. */
  success: () =>
    run(() =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success)
    ),
  /** Insufficient stock, offline mode, destructive confirmation prompts. */
  warning: () =>
    run(() =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Warning)
    ),
  /** Failed payment, failed sync, validation errors. */
  error: () =>
    run(() =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Error)
    ),
};
