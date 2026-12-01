import { Platform, PermissionsAndroid } from 'react-native';
import { dismissAllNotificationsAsync } from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { useAuthStore } from '@/store/authStore';
import { API_BASE_URL } from '@/constants/config';
import api from './api';

const PREFERENCE_KEY = '@smart_duka_notifications_enabled';
let tokenUpdates: Promise<unknown> = Promise.resolve();

function updateTokenInOrder(update: () => Promise<unknown>) {
  const next = tokenUpdates.then(update, update);
  tokenUpdates = next;
  return next;
}

/** Local on/off preference shown in Profile — defaults to enabled. */
export const getNotificationsPreference = async (): Promise<boolean> => {
  const value = await AsyncStorage.getItem(PREFERENCE_KEY);
  return value !== 'false';
};

export const setNotificationsPreference = async (enabled: boolean): Promise<void> => {
  await AsyncStorage.setItem(PREFERENCE_KEY, String(enabled));
};

/**
 * Push notifications use @react-native-firebase/messaging, a native module
 * that's only present after an EAS/dev-client rebuild with the Firebase
 * config files in place. Every entry point here is defensive (dynamic
 * import + try/catch, no-op on web) so the rest of the app — including the
 * web export — keeps working before that rebuild happens.
 */
const loadMessaging = async () => {
  if (Platform.OS === 'web') return null;
  try {
    const mod = await import('@react-native-firebase/messaging');
    return { ...mod, instance: mod.getMessaging() };
  } catch (e) {
    console.warn('Firebase messaging native module unavailable (requires a dev-client rebuild)', e);
    return null;
  }
};

/**
 * @react-native-firebase/messaging's `requestPermission()` is a hardcoded
 * no-op on Android (always resolves AUTHORIZED without showing a dialog or
 * touching POST_NOTIFICATIONS) — it only does real work on iOS. Android 13+
 * needs its own explicit runtime request for that permission.
 */
const requestAndroidPermission = async (): Promise<boolean> => {
  if (Number(Platform.Version) < 33) return true; // no runtime permission needed pre-Android 13
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch (e) {
    console.warn('POST_NOTIFICATIONS permission request failed', e);
    return false;
  }
};

export const requestNotificationPermission = async (prompt = true): Promise<boolean> => {
  if (Platform.OS === 'android') {
    if (prompt) return requestAndroidPermission();
    return Number(Platform.Version) < 33 ||
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }

  const messaging = await loadMessaging();
  if (!messaging) return false;
  try {
    const authStatus = prompt
      ? await messaging.requestPermission(messaging.instance)
      : await messaging.hasPermission(messaging.instance);
    return (
      authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
      authStatus === messaging.AuthorizationStatus.PROVISIONAL
    );
  } catch (e) {
    console.warn('Notification permission request failed', e);
    return false;
  }
};

const getDeviceToken = async (): Promise<string | null> => {
  const messaging = await loadMessaging();
  if (!messaging) return null;
  try {
    return await messaging.getToken(messaging.instance);
  } catch (e) {
    console.warn('Failed to get FCM token', e);
    return null;
  }
};

const hasSameSession = (start: ReturnType<typeof useAuthStore.getState>) => {
  const current = useAuthStore.getState();
  return !!start.user && !!current.token && start.sessionGeneration === current.sessionGeneration &&
    start.user._id === current.user?._id && start.user.shop?._id === current.user?.shop?._id;
};

export type PushRegistrationStatus = 'active' | 'permission_required' | 'pending';

export const registerDeviceForNotifications = async (prompt = true): Promise<PushRegistrationStatus> => {
  const session = useAuthStore.getState();
  if (!session.user || !session.token) return 'pending';
  try {
    if (!(await getNotificationsPreference()) || !hasSameSession(session)) return 'pending';
    const permitted = await requestNotificationPermission(prompt);
    if (!hasSameSession(session)) return 'pending';
    if (!permitted) return 'permission_required';
    const token = await getDeviceToken();
    if (!token) return 'pending';
    let status: PushRegistrationStatus = 'pending';
    await updateTokenInOrder(async () => {
      if ((await getNotificationsPreference()) && hasSameSession(session)) {
        await api.post('/auth/device-token', { token });
        if (hasSameSession(session)) status = 'active';
      }
    });
    return status;
  } catch {
    console.warn('Failed to register device token with backend');
    return 'pending';
  }
};

export async function clearDeliveredNotifications(): Promise<void> {
  if (Platform.OS !== 'web') await dismissAllNotificationsAsync();
}

/** Unregisters this device's token from the backend. Call on logout. */
export const unregisterDeviceFromNotifications = async (accessToken = useAuthStore.getState().token): Promise<void> => {
  if (!accessToken) return;
  try {
    await updateTokenInOrder(async () => {
      const token = await getDeviceToken();
      if (!token) return;
      await axios.delete(`${API_BASE_URL}/auth/device-token`, {
        data: { token },
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 5000,
      });
    });
  } catch {
    console.warn('Failed to unregister device token');
  }
};

/** Subscribes to foreground push messages. Returns an unsubscribe function (no-op if unavailable). */
export const onForegroundMessage = (handler: (message: { notification?: { title?: string; body?: string }; data?: Record<string, string> }) => void): (() => void) => {
  let unsubscribe: (() => void) | undefined;
  let cancelled = false;
  loadMessaging().then((messaging) => {
    if (!messaging || cancelled) return;
    unsubscribe = messaging.onMessage(messaging.instance, async (msg) => handler(msg as unknown as { notification?: { title?: string; body?: string }; data?: Record<string, string> }));
  });
  return () => { cancelled = true; unsubscribe?.(); };
};

/**
 * Fires when the user TAPS a notification — either while the app was
 * backgrounded (onNotificationOpenedApp) or fully quit (getInitialNotification)
 * — so pushes can deep-link straight into the relevant screen.
 */
export const onNotificationOpened = (
  handler: (data: Record<string, string>) => void
): (() => void) => {
  let unsubscribe: (() => void) | undefined;
  let cancelled = false;
  loadMessaging().then((messaging) => {
    if (!messaging || cancelled) return;
    unsubscribe = messaging.onNotificationOpenedApp(messaging.instance, (msg) => {
      if (msg?.data) handler(msg.data as Record<string, string>);
    });
    messaging.getInitialNotification(messaging.instance)
      .then((msg) => {
        if (!cancelled && msg?.data) handler(msg.data as Record<string, string>);
      })
      .catch(() => {});
  });
  return () => { cancelled = true; unsubscribe?.(); };
};

/** Keeps the backend's copy of the device token in sync when Firebase rotates it. */
export const onTokenRefresh = (): (() => void) => {
  let unsubscribe: (() => void) | undefined;
  let cancelled = false;
  loadMessaging().then((messaging) => {
    if (!messaging || cancelled) return;
    unsubscribe = messaging.onTokenRefresh(messaging.instance, async (token: string) => {
      const session = useAuthStore.getState();
      try {
        await updateTokenInOrder(async () => {
          if ((await getNotificationsPreference()) && hasSameSession(session)) {
            await api.post('/auth/device-token', { token });
          }
        });
      } catch {
        console.warn('Failed to re-register refreshed device token');
      }
    });
  });
  return () => { cancelled = true; unsubscribe?.(); };
};
