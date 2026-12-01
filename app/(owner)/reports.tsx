import { LoadingState } from '@/components/ui/LoadingState';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { StatusBar } from 'expo-status-bar';
import { getSalesReport, type ReportPeriod } from '@/services/reports';
import { getRatingsSummary } from '@/services/ratings';
import { getDepletionAnalytics } from '@/services/analytics';
import { getShopConfig } from '@/services/shop';
import { useAuthStore, type AuthState } from '@/store/authStore';
import { usePermission } from '@/utils/permissions';
import { PeriodSegmentControl } from '@/components/reports/PeriodSegmentControl';
import { HeroRevenueCard } from '@/components/reports/HeroRevenueCard';
import {
  QuickShortcuts,
  TopProductsLeaderboard,
  StaffPerformanceSection,
  RatingsModule,
  StockIntelligence,
  RevenueBreakdownCard,
  PeakActivitySection,
} from '@/components/reports/ReportSections';
import { QueryError } from '@/components/ui/QueryError';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';

// ─── screen ───────────────────────────────────────────────────────────────────

export default function OwnerReports() {
  const tabBarHeight = useTabBarHeight();
  const user = useAuthStore((s: AuthState) => s.user);
  const currency = user?.shop?.currency;
  const [period, setPeriod] = useState<ReportPeriod>('daily');

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['salesReport', period],
    queryFn: () => getSalesReport(period),
  });

  const { data: ratingsData, refetch: refetchRatings, isRefetching: isRefreshingRatings } = useQuery({
    queryKey: ['ratingsSummary'],
    queryFn: getRatingsSummary,
  });

  const { data: depletionData, refetch: refetchDepletion, isRefetching: isRefreshingDepletion } = useQuery({
    queryKey: ['depletionAnalytics'],
    queryFn: () => getDepletionAnalytics(),
  });

  const canViewPurchases = usePermission('view_purchases');
  const { data: shopConfigData } = useQuery({
    queryKey: ['shopConfig'],
    queryFn: getShopConfig,
  });
  // Owners see Purchasing whether or not it is switched on: the flag defaults
  // to false and used to gate every route into the module, so an owner who had
  // never enabled it had no way to discover it existed.
  const purchasing = canViewPurchases
    ? ((shopConfigData?.data?.purchasingEnabled ?? false) ? 'on' : 'off')
    : 'hidden';

  const report = data?.data;
  const ratingsSummary = ratingsData?.data;
  const depletion = depletionData?.data;

  return (
    <>
      <StatusBar style="dark" />
      <ScreenHeader
        title="Reports"
        bordered={false}
        backgroundColor={Colors.background}
        fallbackHref="/(owner)/dashboard"
      />
      <ScrollView
        style={s.root}
        contentContainerStyle={[
          s.content,
          {
            paddingTop: Spacing.lg,
            paddingBottom: tabBarHeight + Spacing.xl,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching || isRefreshingRatings || isRefreshingDepletion}
            onRefresh={() => {
              void refetch();
              void refetchRatings();
              void refetchDepletion();
            }}
            tintColor={Colors.primary}
          />
        }
      >
        <PeriodSegmentControl value={period} onChange={setPeriod} />
        <View style={s.gap} />

        {report ? (
          <>
            {isError && (
              <Text accessibilityLiveRegion="polite" style={s.statusText}>
                Could not refresh. Showing the last loaded report.
              </Text>
            )}
            <HeroRevenueCard
              summary={report.summary}
              series={report.series}
              currency={currency}
              period={report.period}
            />
            <View style={s.gap} />
            <RevenueBreakdownCard summary={report.summary} currency={currency} />
            <View style={s.gap} />
            <PeakActivitySection series={report.series} currency={currency} period={report.period} />
          </>
        ) : isLoading ? (
          <LoadingState fullscreen={false} size={180} />
        ) : (
          <QueryError message="Could not load this period’s report." onRetry={refetch} />
        )}

        <View style={s.sectionGap} />
        <QuickShortcuts purchasing={purchasing} />
        <View style={s.sectionGap} />

        {report && (
          <>
            <TopProductsLeaderboard products={report.topProducts} currency={currency} />
            <View style={s.sectionGap} />
            <StaffPerformanceSection staff={report.byStaff} currency={currency} />
            <View style={s.sectionGap} />
          </>
        )}

        {/* ── customer ratings ───────────────────────────────────────── */}
        <RatingsModule ratings={ratingsSummary} />

        <View style={s.sectionGap} />

        {/* ── stock intelligence ─────────────────────────────────────── */}
        <StockIntelligence depletion={depletion} />
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingHorizontal: Spacing.lg,
  },
  // One rhythm for the whole page: cards that belong to the same idea sit a
  // `gap` apart, separate sections a `sectionGap`. Anything tighter and the
  // section headers read as part of the card above them.
  gap: {
    height: Spacing.lg,
  },
  sectionGap: {
    height: Spacing.xl,
  },
  statusText: {
    fontFamily: Typography.fontFamily,
    fontSize: Typography.size.small,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },
});
