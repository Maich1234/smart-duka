import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LoadingState } from '@/components/ui/LoadingState';
import { QueryError } from '@/components/ui/QueryError';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { useSubscription, useInvalidateSubscription } from '@/hooks/useSubscription';
import { type SubscriptionPlan } from '@/services/subscription';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { formatDateTime } from '@/utils/formatters';
import { describeSubscription } from '@/utils/subscriptionStatus';

const STATE_META = {
  none: { label: 'Not activated', color: Colors.textSecondary, bg: Colors.background, icon: 'gift-outline' as const },
  trialing: { label: 'Free trial', color: Colors.primaryDark, bg: Colors.primarySubtle, icon: 'sparkles-outline' as const },
  active: { label: 'Active', color: Colors.success, bg: Colors.successSubtle, icon: 'shield-checkmark-outline' as const },
  grace: { label: 'Payment due', color: '#92400E', bg: Colors.warningSubtle, icon: 'alert-circle-outline' as const },
  locked: { label: 'Paused', color: Colors.danger, bg: Colors.dangerSubtle, icon: 'lock-closed-outline' as const },
};

/** Read-only subscription status for the mobile app. */
export default function SubscriptionScreen() {
  const tabBarHeight = useTabBarHeight();
  const { subscription, access, isLoading, isError, refetch } = useSubscription();
  const invalidate = useInvalidateSubscription();
  const [refreshing, setRefreshing] = useState(false);

  const plan = (subscription?.plan ?? null) as SubscriptionPlan | null;
  const state = access?.state ?? 'none';
  const meta = STATE_META[state];
  // A zero-priced tier is a free *plan*, not a countdown to a purchase —
  // calling it a "trial" makes free-tier shops think they are about to lose
  // the app. The date still matters, so the countdown copy stays.
  const status = describeSubscription(access, plan);
  const trialLabel = status?.isFree ? 'free plan' : 'free trial';

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      invalidate();
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  if (isLoading) return <LoadingState />;
  // access is never undefined on a successful response (see SubscriptionAccess
  // in services/subscription.ts) — this is a real fetch failure, not a shop
  // with no subscription, and must not be told apart from STATE_META.none.
  if (isError || !access) return <QueryError onRetry={refetch} message="Could not load your subscription status. Check your connection and try again." />;

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + Spacing.lg }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
    >
      <Animated.View entering={FadeInUp.duration(360)} style={styles.card}>
        <View style={[styles.statusChip, { backgroundColor: meta.bg }]}>
          <Ionicons name={meta.icon} size={14} color={meta.color} />
          <Text style={[styles.statusChipText, { color: meta.color }]}>
            {state === 'trialing' && status?.isFree ? 'Free plan' : meta.label}
          </Text>
        </View>

        <Text style={styles.planName}>{plan?.name ?? 'No plan yet'}</Text>
        {plan?.tagline ? <Text style={styles.planTagline}>{plan.tagline}</Text> : null}

        {state === 'trialing' && access?.expiresAt && status && (
          <Text style={styles.detail}>
            Your {trialLabel} runs until {formatDateTime(access.expiresAt)},{' '}
            {status.daysLeft === 0
              ? 'today is the last day'
              : `${status.daysLeft} day${status.daysLeft === 1 ? '' : 's'} left`}
            .
          </Text>
        )}
        {state === 'active' && access?.expiresAt && (
          <Text style={styles.detail}>Access ends {formatDateTime(access.expiresAt)}.</Text>
        )}
        {state === 'grace' && (
          <Text style={styles.detail}>
            Your subscription has ended. New transactions will pause when the grace period ends.
          </Text>
        )}
        {state === 'locked' && (
          <Text style={styles.detail}>
            Your subscription has ended and this shop is paused. Your data is safe and nothing has been
            deleted.
          </Text>
        )}
        {state === 'none' && (
          <Text style={styles.detail}>This shop doesn&apos;t have a subscription yet.</Text>
        )}
      </Animated.View>

      {subscription?.staffCount ? (
        <Animated.View entering={FadeInUp.duration(360).delay(140)} style={styles.card}>
          <Text style={styles.sectionLabel}>TEAM</Text>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Billable people</Text>
            <Text style={styles.rowValue}>{subscription.staffCount}</Text>
          </View>
          <Text style={styles.footnote}>
            Adding or removing a team member adjusts the next bill automatically, prorated for the days
            left in the current period.
          </Text>
        </Animated.View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.divider,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: Spacing.sm,
  },
  statusChipText: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamilySemiBold,
  },
  planName: {
    fontSize: Typography.size.h2,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  planTagline: {
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
  },
  detail: {
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginTop: Spacing.sm,
  },
  sectionLabel: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textTertiary,
    letterSpacing: 0.8,
    marginBottom: Spacing.xs,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowLabel: { fontSize: Typography.size.body, fontFamily: Typography.fontFamily, color: Colors.textSecondary },
  rowValue: { fontSize: Typography.size.body, fontFamily: Typography.fontFamilySemiBold, color: Colors.textPrimary },
  footnote: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textTertiary,
    lineHeight: 17,
    marginTop: Spacing.sm,
  },
});
