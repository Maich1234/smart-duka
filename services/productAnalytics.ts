import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { useAuthStore } from '@/store/authStore';
import { randomUUID } from '@/utils/uuid';

const token = process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host = process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim().replace(/\/+$/, '');
export const analyticsAvailable = Platform.OS !== 'web' && !!token && !!host;

export const ANALYTICS_SCREENS = ['dashboard', 'sales', 'inventory', 'purchases', 'expenses', 'reports'] as const;
type Screen = typeof ANALYTICS_SCREENS[number];
type AnalyticsEvent =
  | { event: 'duqana_screen_viewed'; screen: Screen }
  | { event: 'duqana_pos_sale_saved' };

type Consent = { account: string | null; enabled: boolean; ready: boolean };
export const useAnalyticsConsent = create<Consent>(() => ({ account: null, enabled: false, ready: false }));

let revision = 0;
let sessionId: string | null = null;
const inFlight = new Set<AbortController>();
const consentKey = (account: string) => `duqana.analytics.v1.${account}`;

function endSession() {
  sessionId = null;
  inFlight.forEach(request => request.abort());
  inFlight.clear();
}

export async function loadAnalyticsConsent(account: string | null) {
  const request = ++revision;
  endSession();
  useAnalyticsConsent.setState({ account, enabled: false, ready: false });
  if (!account || !analyticsAvailable) return;

  const stored = await AsyncStorage.getItem(consentKey(account)).catch(() => null);
  if (request !== revision) return;
  useAnalyticsConsent.setState({ enabled: stored === 'on', ready: true });
}

export async function setAnalyticsConsent(account: string, enabled: boolean) {
  const state = useAnalyticsConsent.getState();
  if (!state.ready || state.account !== account) return;

  const request = ++revision;
  if (!enabled) {
    endSession();
    useAnalyticsConsent.setState({ enabled: false });
  }
  await AsyncStorage.setItem(consentKey(account), enabled ? 'on' : 'off');
  if (request === revision) useAnalyticsConsent.setState({ enabled });
}

export function captureAnalytics(input: AnalyticsEvent) {
  if (!analyticsAvailable || !token || !host || inFlight.size >= 8) return;
  const { account, enabled } = useAnalyticsConsent.getState();
  const { user, token: accessToken, isLoading, sessionExpiredReason } = useAuthStore.getState();
  if (!enabled || !user || user._id !== account || !accessToken || isLoading || sessionExpiredReason) return;

  sessionId ??= randomUUID();
  const request = new AbortController();
  inFlight.add(request);
  const timeout = setTimeout(() => request.abort(), 5000);
  const properties = {
    $session_id: sessionId,
    $process_person_profile: false,
    $geoip_disable: true,
    platform: Platform.OS,
    role: user.role,
    ...(input.event === 'duqana_screen_viewed' ? { screen: input.screen } : {}),
  };

  // Analytics are best-effort and never enter the offline sales queue.
  void fetch(`${host}/i/v0/e`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: token, event: input.event, distinct_id: user._id, properties }),
    signal: request.signal,
  }).catch(() => {}).finally(() => {
    clearTimeout(timeout);
    inFlight.delete(request);
  });
}
