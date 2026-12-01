import React, { useMemo } from 'react';
import { View, Text, StyleSheet, RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListFooterLoader } from '@/components/ui/ListFooterLoader';
import { ListSkeleton } from '@/components/ui/ListSkeleton';
import { QueryError } from '@/components/ui/QueryError';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { getShifts, type Shift } from '@/services/shifts';
import { formatCurrency, formatDateTime } from '@/utils/formatters';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { Shadows } from '@/constants/Shadows';

const staffName = (shift: Shift) =>
  typeof shift.staff === 'object' ? shift.staff.name : 'Staff';

const duration = (shift: Shift) => {
  const mins = shift.summary?.durationMinutes;
  if (mins == null) return null;
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

const DiscrepancyBadge: React.FC<{ value: number | null | undefined }> = ({ value }) => {
  if (value == null) return null;
  const balanced = value === 0;
  const over = value > 0;
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: balanced ? Colors.successSubtle : over ? '#DBEAFE' : Colors.dangerSubtle },
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          { color: balanced ? Colors.success : over ? Colors.info : Colors.danger },
        ]}
      >
        {balanced ? 'Balanced' : over ? `Over ${formatCurrency(value)}` : `Short ${formatCurrency(Math.abs(value))}`}
      </Text>
    </View>
  );
};

export default function ShiftsList() {
  const tabBarHeight = useTabBarHeight();
  const {
    data, isLoading, isError, isRefetching, refetch,
    fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    // 'paged' namespaces the infinite cache entry away from the plain
    // useQuery consumers of the same entity. React Query keeps ONE entry per
    // key, and an infinite query stores { pages, pageParams } where a plain
    // one stores the response itself — sharing a key makes whichever ran last
    // hand the other a shape it cannot read. Prefix invalidation on
    // ['<entity>'] still matches this.
    queryKey: ['shifts', 'paged'],
    queryFn: ({ pageParam }) => getShifts({ page: pageParam, limit: 10 }),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.pages ? last.pagination.page + 1 : undefined,
  });

  const shifts = useMemo(() => data?.pages.flatMap((p) => p.data) ?? [], [data]);

  if (isLoading && shifts.length === 0) return <ListSkeleton />;
  // Only when there's nothing to fall back on — a page-switch error with
  // keepPreviousData still has the prior page's shifts to show.
  if (isError && shifts.length === 0) return <QueryError onRetry={refetch} />;

  return (
    <FlashList
      data={shifts}
      keyExtractor={(item) => item._id}
      showsVerticalScrollIndicator={false}
      // The floating tab bar overlaps the list — without this the last shift
      // card sits underneath it.
      contentContainerStyle={{ ...styles.list, paddingBottom: tabBarHeight + Spacing.lg }}
      refreshControl={
        <RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} tintColor={Colors.primary} colors={[Colors.primary]} />
      }
      ListEmptyComponent={
        <EmptyState title="No shifts yet" subtitle="Shift sessions will appear here once staff start clocking in." />
      }
      renderItem={({ item, index }) => (
        <Animated.View entering={FadeInUp.duration(350).delay(Math.min(index, 6) * 50)}>
          <AnimatedPressable
            onPress={() => router.push(`/(owner)/shifts/${item._id}`)}
            pressScale={0.98}
            style={styles.card}
            accessibilityRole="button"
          >
            <View style={styles.cardHeader}>
              <View style={styles.avatar}>
                <Ionicons name="person" size={15} color={Colors.primary} />
              </View>
              <View style={styles.cardHeaderText}>
                <Text style={styles.name}>{staffName(item)}</Text>
                <Text style={styles.meta}>
                  {formatDateTime(item.startedAt)}
                  {duration(item) ? ` · ${duration(item)}` : ''}
                </Text>
              </View>
              {item.status === 'active' ? (
                <View style={[styles.badge, { backgroundColor: Colors.primarySubtle }]}>
                  <Text style={[styles.badgeText, { color: Colors.primary }]}>ACTIVE</Text>
                </View>
              ) : (
                <DiscrepancyBadge value={item.summary?.cashDiscrepancy} />
              )}
            </View>
            {item.summary ? (
              <View style={styles.statsRow}>
                <Text style={styles.stat}>
                  <Text style={styles.statValue}>{item.summary.salesCount}</Text> sales
                </Text>
                <Text style={styles.stat}>
                  <Text style={styles.statValue}>{formatCurrency(item.summary.grossSales)}</Text> total
                </Text>
                <Text style={styles.stat}>
                  <Text style={styles.statValue}>{formatCurrency(item.summary.byMethod.cash.total)}</Text> cash
                </Text>
              </View>
            ) : null}
          </AnimatedPressable>
        </Animated.View>
      )}
      // Pages arrive as the owner reaches the end of the list rather than
      // from Prev/Next buttons: a shift list is read by scrolling back
      // through time, and a pager made that a tap-wait-tap loop.
      onEndReached={() => { if (hasNextPage && !isFetchingNextPage) fetchNextPage(); }}
      onEndReachedThreshold={0.5}
      ListFooterComponent={<ListFooterLoader loading={isFetchingNextPage} />}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: Spacing.md },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.divider,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeaderText: { flex: 1 },
  name: {
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  meta: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  badgeText: {
    fontSize: 10,
    fontFamily: Typography.fontFamilySemiBold,
    letterSpacing: 0.3,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  stat: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
  },
  statValue: {
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
});
