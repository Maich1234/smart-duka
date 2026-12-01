import { useEffect } from 'react';
import { useSegments } from 'expo-router';
import { useAuthStore } from '@/store/authStore';
import { ANALYTICS_SCREENS, captureAnalytics, loadAnalyticsConsent, useAnalyticsConsent } from '@/services/productAnalytics';

export function ProductAnalytics() {
  const account = useAuthStore(s => s.token && !s.isLoading && !s.sessionExpiredReason ? s.user?._id ?? null : null);
  const consentAccount = useAnalyticsConsent(s => s.account);
  const enabled = useAnalyticsConsent(s => s.enabled);
  const segments: readonly string[] = useSegments();
  const [group, route] = segments;
  const screen = group === '(owner)' || group === '(staff)'
    ? ANALYTICS_SCREENS.find(name => name === route)
    : undefined;

  useEffect(() => {
    void loadAnalyticsConsent(account);
    return () => { void loadAnalyticsConsent(null); };
  }, [account]);

  useEffect(() => {
    if (account && account === consentAccount && enabled && screen) {
      captureAnalytics({ event: 'duqana_screen_viewed', screen });
    }
  }, [account, consentAccount, enabled, screen]);

  return null;
}
