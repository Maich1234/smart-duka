import React, { useState } from 'react';
import { View, Text, StyleSheet, Switch, Pressable } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Spacing } from '@/constants/Spacing';
import { analyticsAvailable, setAnalyticsConsent, useAnalyticsConsent } from '@/services/productAnalytics';

export function ProductAnalyticsSetting() {
  const { account, enabled, ready } = useAnalyticsConsent();
  const [saving, setSaving] = useState(false);
  const [failedValue, setFailedValue] = useState<boolean | null>(null);
  if (!analyticsAvailable || !account || !ready) return null;

  const toggle = async (value: boolean) => {
    setSaving(true);
    setFailedValue(null);
    try {
      await setAnalyticsConsent(account, value);
    } catch {
      setFailedValue(value);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={styles.label}>Optional usage analytics</Text>
        <Switch
          accessibilityLabel="Share optional usage analytics with PostHog"
          value={enabled}
          disabled={saving}
          onValueChange={value => { void toggle(value); }}
        />
      </View>
      <Text style={styles.description}>
        If enabled, DuQana sends feature views and whether you used the sale-saving feature to PostHog,
        along with platform, account role and a random app-session ID. We use this to improve the app.
        PostHog receives your IP address when the app connects. You can turn this off at any time.
      </Text>
      {failedValue !== null && (
        <Text accessibilityLiveRegion="polite" style={styles.description}>
          We could not save your preference.
        </Text>
      )}
      {failedValue !== null && (
        <Pressable accessibilityRole="button" onPress={() => { void toggle(failedValue); }} style={styles.retry}>
          <Text style={styles.label}>Retry saving preference</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: Spacing.md, gap: Spacing.xs, borderTopWidth: 1, borderTopColor: Colors.divider },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  label: { flex: 1, fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  retry: { minHeight: 44, justifyContent: 'center' },
  description: { fontSize: 14, lineHeight: 20, color: Colors.textSecondary },
});
