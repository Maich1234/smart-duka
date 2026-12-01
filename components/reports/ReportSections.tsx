import React from 'react';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import Svg, { Rect, Text as SvgText, Line as SvgLine } from 'react-native-svg';
import type { ReportSummary, TopProduct, StaffPerformance, ReportPeriod, ReportBucket } from '@/services/reports';
import type { RatingsSummary } from '@/services/ratings';
import type { DepletionAnalytics } from '@/services/analytics';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { Shadows } from '@/constants/Shadows';
import { haptics } from '@/utils/haptics';
import { formatCurrency } from '@/utils/formatters';

// ─── shared primitives ────────────────────────────────────────────────────────

function SectionHeader({
  icon,
  title,
  subtitle,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={sh.container}>
      <View style={sh.iconWrap}>
        <Ionicons name={icon} size={15} color={Colors.primary} />
      </View>
      <View style={sh.text}>
        <Text style={sh.title} accessibilityRole="header">{title}</Text>
        {subtitle && <Text style={sh.subtitle}>{subtitle}</Text>}
      </View>
    </View>
  );
}

const sh = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  title: {
    fontSize: 15,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
    marginTop: 1,
  },
});

function EmptyCard({
  icon,
  title,
  body,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}) {
  return (
    <View style={ec.card}>
      <View style={ec.iconWrap}>
        <Ionicons name={icon} size={24} color={Colors.textTertiary} />
      </View>
      <Text style={ec.title}>{title}</Text>
      <Text style={ec.body}>{body}</Text>
    </View>
  );
}

const ec = StyleSheet.create({
  card: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderStyle: 'dashed',
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.divider,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  body: {
    fontSize: 12,
    color: Colors.textTertiary,
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 240,
  },
});

// ─── QuickShortcuts ───────────────────────────────────────────────────────────

const SHORTCUTS = [
  {
    id: 'records',
    label: 'Financial Records',
    sub: 'Download PDF, Excel or CSV',
    icon: 'document-text-outline' as const,
    route: '/(owner)/books',
  },
  {
    id: 'business',
    label: 'My Business',
    sub: 'Capital, stock value and assets',
    icon: 'business-outline' as const,
    route: '/(owner)/business',
  },
  {
    id: 'daily-summary',
    label: 'Daily Summary',
    sub: 'Today and yesterday',
    icon: 'sunny-outline' as const,
    route: '/(owner)/summary',
  },
  {
    id: 'shifts',
    label: 'Shifts',
    sub: 'Till sessions',
    icon: 'time-outline' as const,
    route: '/(owner)/shifts',
  },
  {
    id: 'reconciliation',
    label: 'Reconciliation',
    sub: 'Cashiers & cash',
    icon: 'swap-horizontal-outline' as const,
    route: '/(owner)/reconciliation',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    sub: 'Track costs',
    icon: 'cash-outline' as const,
    route: '/(owner)/expenses',
  },
  {
    id: 'sales',
    label: 'All Sales',
    sub: 'View history',
    icon: 'cart-outline' as const,
    route: '/(owner)/sales',
  },
  {
    id: 'inventory',
    label: 'Inventory',
    sub: 'Manage stock',
    icon: 'cube-outline' as const,
    route: '/(owner)/inventory',
  },
  {
    id: 'staff',
    label: 'My Staff',
    sub: 'Team overview',
    icon: 'people-outline' as const,
    route: '/(owner)/staff',
  },
] as const;

const purchasesShortcut = (enabled: boolean) => ({
  id: 'purchases',
  label: 'Purchases',
  // Says which it is, so a tile that opens a setup screen isn't a surprise.
  sub: enabled ? 'Stock buying' : 'Not set up',
  icon: 'cart-outline' as const,
  route: '/(owner)/purchases',
});

interface QuickShortcutsProps {
  /**
   * 'hidden' keeps Purchasing out of navigation entirely — the right answer
   * for staff, who cannot turn it on.
   *
   * Owners get 'on' or 'off', never 'hidden'. Every entry point used to be
   * gated on the shop flag, and the flag defaults to false, so the whole
   * module — purchases, suppliers, landed costs, purchase reports — was
   * invisible to a shop that had never enabled it, with nothing anywhere to
   * say it existed. 'off' shows the tile and routes to its setup screen.
   */
  purchasing?: 'on' | 'off' | 'hidden';
}

export function QuickShortcuts({ purchasing = 'hidden' }: QuickShortcutsProps) {
  const shortcuts = purchasing === 'hidden'
    ? SHORTCUTS
    : [...SHORTCUTS.slice(0, 3), purchasesShortcut(purchasing === 'on'), ...SHORTCUTS.slice(3)];

  return (
    <View>
      <SectionHeader icon="grid-outline" title="Reports & Tools" />
      <View style={qs.grid}>
        {shortcuts.map(({ id, route, icon, label, sub }) => (
          <AnimatedPressable
            key={id}
            style={qs.card}
            onPress={() => router.push(route as never)}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={sub}
          >
            <View style={qs.iconWrap}>
              <Ionicons name={icon} size={18} color={Colors.primary} />
            </View>
            <Text style={qs.label}>{label}</Text>
            <Text style={qs.sub}>{sub}</Text>
          </AnimatedPressable>
        ))}
      </View>
    </View>
  );
}

const qs = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: Spacing.sm,
  },
  card: {
    width: '48.5%',
    minHeight: 44,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    gap: Spacing.xs,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  sub: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
  },
});

// ─── TopProductsLeaderboard ───────────────────────────────────────────────────

const RANK_STYLES = [
  { bg: '#FEF3C7', fg: Colors.accent, label: '1' },
  { bg: '#F1F5F9', fg: Colors.textSecondary, label: '2' },
  { bg: '#FBF1DD', fg: '#9C6F1E', label: '3' },
] as const;

interface TopProductsProps {
  products: TopProduct[];
  currency?: string;
}

export function TopProductsLeaderboard({ products, currency }: TopProductsProps) {
  const totalRevenue = products.reduce((s, p) => s + p.revenue, 0);

  return (
    <View>
      <SectionHeader
        icon="trophy-outline"
        title="Top Products"
        subtitle="Ranked by revenue generated"
      />
      {products.length === 0 ? (
        <EmptyCard
          icon="bag-outline"
          title="No product sales yet"
          body="Start selling to see your top-performing products ranked here."
        />
      ) : (
        <View style={[tp.card, Shadows.sm]}>
          {products.map((p, i) => {
            const pct = totalRevenue > 0 ? (p.revenue / totalRevenue) * 100 : 0;
            const rank = RANK_STYLES[i] ?? { bg: Colors.divider, fg: Colors.textSecondary, label: `${i + 1}` };
            const isLast = i === products.length - 1;
            return (
              <View key={p.productName} style={[tp.row, !isLast && tp.rowBorder]}>
                {/* rank badge */}
                <View style={[tp.rankBadge, { backgroundColor: rank.bg }]}>
                  <Text style={[tp.rankText, { color: rank.fg }]}>{rank.label}</Text>
                </View>

                {/* product info */}
                <View style={tp.info}>
                  <Text style={tp.name} numberOfLines={1}>{p.productName}</Text>
                  <View style={tp.barRow}>
                    <View style={tp.barTrack}>
                      <View style={[tp.barFill, { width: `${Math.max(pct, 2)}%` }]} />
                    </View>
                    <Text style={tp.pctLabel}>{pct.toFixed(0)}%</Text>
                  </View>
                </View>

                {/* right side */}
                <View style={tp.right}>
                  <Text style={tp.revenue}>{formatCurrency(p.revenue, currency)}</Text>
                  <Text style={tp.units}>{p.quantitySold} sold</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const tp = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
    gap: Spacing.sm,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rankText: {
    fontSize: 12,
    fontFamily: Typography.fontFamilyBold,
  },
  info: {
    flex: 1,
    gap: 5,
  },
  name: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  barTrack: {
    flex: 1,
    height: 4,
    backgroundColor: Colors.divider,
    borderRadius: 2,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 2,
  },
  pctLabel: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamilySemiBold,
    width: 26,
    textAlign: 'right',
  },
  right: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  revenue: {
    fontSize: 13,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
  },
  units: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
});

// ─── StaffPerformanceSection ──────────────────────────────────────────────────

const AVATAR_COLORS = [
  { bg: '#DBEAFE', fg: '#1D4ED8' },
  { bg: '#D1FAE5', fg: '#065F46' },
  { bg: '#FEF3C7', fg: '#92400E' },
  { bg: '#FCE7F3', fg: '#9D174D' },
  { bg: '#EDE9FE', fg: '#5B21B6' },
];

function avatarColor(name: string) {
  const idx = name.split('').reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_COLORS.length;
  return AVATAR_COLORS[idx];
}

function initials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

interface StaffSectionProps {
  staff: StaffPerformance[];
  currency?: string;
}

export function StaffPerformanceSection({ staff, currency }: StaffSectionProps) {
  const totalSales = staff.reduce((s, m) => s + m.total, 0);

  return (
    <View>
      <SectionHeader
        icon="people-outline"
        title="Staff Performance"
        subtitle="Sales contribution by team member"
      />
      {staff.length === 0 ? (
        <EmptyCard
          icon="person-outline"
          title="No staff sales recorded"
          body="Staff-attributed sales will appear here once team members start selling."
        />
      ) : (
        <View style={[sp.card, Shadows.sm]}>
          {staff.map((m, i) => {
            const av = avatarColor(m.staffName);
            const pct = totalSales > 0 ? (m.total / totalSales) * 100 : 0;
            const avgTxn = m.transactionCount > 0 ? m.total / m.transactionCount : 0;
            const isLast = i === staff.length - 1;
            return (
              <View key={m.staffName} style={[sp.row, !isLast && sp.rowBorder]}>
                {/* rank dot */}
                <View style={sp.rankDot}>
                  <Text style={sp.rankNum}>{i + 1}</Text>
                </View>

                {/* avatar */}
                <View style={[sp.avatar, { backgroundColor: av.bg }]}>
                  <Text style={[sp.avatarText, { color: av.fg }]}>{initials(m.staffName)}</Text>
                </View>

                {/* info */}
                <View style={sp.info}>
                  <Text style={sp.name} numberOfLines={1}>{m.staffName}</Text>
                  <Text style={sp.meta}>
                    {m.transactionCount} sales · avg {formatCurrency(avgTxn, currency)}
                  </Text>
                </View>

                {/* stats */}
                <View style={sp.right}>
                  <Text style={sp.total}>{formatCurrency(m.total, currency)}</Text>
                  <Text style={sp.share}>{pct.toFixed(0)}% share</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const sp = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
    gap: 10,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  rankDot: {
    width: 18,
    alignItems: 'center',
  },
  rankNum: {
    fontSize: 11,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textTertiary,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontSize: 13,
    fontFamily: Typography.fontFamilyBold,
  },
  info: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  meta: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  right: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  total: {
    fontSize: 13,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
  },
  share: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
});

// ─── RatingsModule ────────────────────────────────────────────────────────────

function StarRow({ count, total }: { count: number; total: number }) {
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <View style={rm.starRow}>
      <View style={rm.starTrack}>
        <View style={[rm.starFill, { width: `${Math.max(pct, 1)}%` }]} />
      </View>
      <Text style={rm.starPct}>{pct.toFixed(0)}%</Text>
    </View>
  );
}

interface RatingsProps {
  ratings: RatingsSummary | null | undefined;
}

export function RatingsModule({ ratings }: RatingsProps) {
  const hasData = ratings && ratings.totalRatings > 0;
  const commentCount = ratings?.withComments ?? 0;

  const sentiment =
    !ratings ? '' :
    ratings.avgStars >= 4.5 ? 'Excellent' :
    ratings.avgStars >= 4 ? 'Very Good' :
    ratings.avgStars >= 3 ? 'Good' :
    ratings.avgStars >= 2 ? 'Fair' : 'Needs work';

  return (
    <View>
      <SectionHeader
        icon="star-outline"
        title="Customer Ratings"
        subtitle="All-time customer feedback"
      />
      {!hasData ? (
        <EmptyCard
          icon="chatbubble-outline"
          title="No ratings yet"
          body="Customers can rate their experience after each sale. Share your receipt QR code to collect feedback."
        />
      ) : (
        <View style={[rm.card, Shadows.sm]}>
          {/* score headline */}
          <View style={rm.scoreRow}>
            <View style={rm.scoreLeft}>
              <Text style={rm.scoreNum}>{ratings!.avgStars.toFixed(1)}</Text>
              <Text style={rm.sentiment}>{sentiment}</Text>
            </View>
            <View style={rm.scoreRight}>
              {/* star icons */}
              <View style={rm.stars}>
                {[1, 2, 3, 4, 5].map((s) => (
                  <Ionicons
                    key={s}
                    name={s <= Math.round(ratings!.avgStars) ? 'star' : 'star-outline'}
                    size={16}
                    color={Colors.warning}
                  />
                ))}
              </View>
              <Text style={rm.totalRatings}>{ratings!.totalRatings} reviews</Text>

              {/* distribution bars */}
              <View style={rm.distribution}>
                {[5, 4, 3, 2, 1].map((star) => {
                  const bucket = ratings!.distribution?.find((d) => d.stars === star);
                  return (
                    <View key={star} style={rm.distRow}>
                      <Text style={rm.distLabel}>{star}★</Text>
                      <StarRow count={bucket?.count ?? 0} total={ratings!.totalRatings} />
                    </View>
                  );
                })}
              </View>
            </View>
          </View>

          {/* per-staff breakdown */}
          {ratings!.byStaff.length > 0 && (
            <>
              <View style={rm.divider} />
              {ratings!.byStaff.map((s, i) => {
                const av = avatarColor(s.staffName);
                const isLast = i === ratings!.byStaff.length - 1;
                return (
                  <View key={s.staffId} style={[rm.staffRow, !isLast && rm.staffBorder]}>
                    <View style={[rm.staffAvatar, { backgroundColor: av.bg }]}>
                      <Text style={[rm.staffInit, { color: av.fg }]}>{initials(s.staffName)}</Text>
                    </View>
                    <View style={rm.staffInfo}>
                      <Text style={rm.staffName}>{s.staffName}</Text>
                      <Text style={rm.staffRatingCount}>{s.totalRatings} ratings</Text>
                    </View>
                    <View style={rm.staffScore}>
                      <Text style={rm.staffAvg}>{s.avgStars.toFixed(1)}</Text>
                      <Ionicons name="star" size={11} color={Colors.warning} />
                    </View>
                  </View>
                );
              })}
            </>
          )}

          {/* The comments themselves live on their own screen — a review is
              something you read, not a number you glance at. */}
          <View style={rm.divider} />
          <AnimatedPressable
            onPress={() => { haptics.light(); router.push('/(owner)/ratings' as never); }}
            style={rm.readAll}
            accessibilityRole="button"
            accessibilityLabel="Read customer reviews"
          >
            <Ionicons name="chatbubble-ellipses-outline" size={15} color={Colors.primary} />
            <Text style={rm.readAllText}>
              {commentCount > 0
                ? `Read ${commentCount} written review${commentCount === 1 ? '' : 's'}`
                : 'Browse all reviews'}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
          </AnimatedPressable>
        </View>
      )}
    </View>
  );
}

const rm = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  scoreRow: {
    flexDirection: 'row',
    padding: Spacing.md,
    gap: Spacing.md,
    alignItems: 'flex-start',
  },
  scoreLeft: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: Spacing.md,
    borderRightWidth: 1,
    borderRightColor: Colors.divider,
    minWidth: 72,
  },
  scoreNum: {
    fontSize: 44,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    letterSpacing: -1,
    lineHeight: 50,
  },
  sentiment: {
    fontSize: 11,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.warning,
    textAlign: 'center',
    marginTop: 2,
  },
  scoreRight: {
    flex: 1,
    gap: 6,
  },
  stars: {
    flexDirection: 'row',
    gap: 2,
  },
  totalRatings: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  distribution: {
    gap: 4,
    marginTop: 2,
  },
  distRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  distLabel: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamilySemiBold,
    width: 22,
  },
  starRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  starTrack: {
    flex: 1,
    height: 5,
    backgroundColor: Colors.divider,
    borderRadius: 3,
    overflow: 'hidden',
  },
  starFill: {
    height: '100%',
    backgroundColor: Colors.warning,
    borderRadius: 3,
  },
  starPct: {
    fontSize: 9,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamilySemiBold,
    width: 24,
    textAlign: 'right',
  },
  divider: {
    height: 1,
    backgroundColor: Colors.divider,
  },
  staffRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    gap: 10,
  },
  staffBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  staffAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staffInit: {
    fontSize: 12,
    fontFamily: Typography.fontFamilyBold,
  },
  staffInfo: {
    flex: 1,
    gap: 2,
  },
  staffName: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  staffRatingCount: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  staffScore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  staffAvg: {
    fontSize: 15,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
  },
  readAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
  },
  readAllText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.primary,
  },
});

// ─── StockIntelligence ────────────────────────────────────────────────────────

interface StockIntelligenceProps {
  depletion: DepletionAnalytics | null | undefined;
}

export function StockIntelligence({ depletion }: StockIntelligenceProps) {
  const hasData =
    depletion &&
    (depletion.fastMovers.length > 0 || depletion.slowMovers.length > 0);

  return (
    <View>
      <SectionHeader
        icon="speedometer-outline"
        title="Stock Intelligence"
        subtitle={depletion?.windowDays ? `Sales over the last ${depletion.windowDays} days` : undefined}
      />
      {!hasData ? (
        <EmptyCard
          icon="analytics-outline"
          title="Not enough history yet"
          body="Stock velocity analysis becomes available after a few days of sales data."
        />
      ) : (
        <View style={sv.wrapper}>
          {depletion!.fastMovers.length > 0 && (
            <View style={[sv.card, Shadows.sm]}>
              <View style={sv.cardHeader}>
                <View style={[sv.categoryDot, { backgroundColor: Colors.danger }]} />
                <Text style={sv.categoryLabel}>Fast Movers</Text>
                <Text style={sv.categoryHint}>Monitor stock levels</Text>
              </View>
              {depletion!.fastMovers.slice(0, 5).map((p, i, arr) => {
                const isLast = i === arr.length - 1;
                const urgency =
                  p.daysUntilStockout != null && p.daysUntilStockout <= 3
                    ? 'critical'
                    : p.daysUntilStockout != null && p.daysUntilStockout <= 7
                    ? 'warning'
                    : 'ok';
                const dayColor =
                  urgency === 'critical'
                    ? Colors.danger
                    : urgency === 'warning'
                    ? Colors.warning
                    : Colors.success;
                return (
                  <View key={p.productId} style={[sv.row, !isLast && sv.rowBorder]}>
                    <View style={sv.rowLeft}>
                      <Text style={sv.itemName} numberOfLines={1}>{p.name}</Text>
                      <Text style={sv.velocity}>
                        {p.avgDailyVelocity.toFixed(1)} units/day · {p.quantity} in stock
                      </Text>
                    </View>
                    {p.daysUntilStockout != null ? (
                      <View style={[sv.daysBadge, { backgroundColor: `${dayColor}18` }]}>
                        <Ionicons name="time-outline" size={11} color={dayColor} />
                        <Text style={[sv.daysText, { color: dayColor }]}>
                          {Math.round(p.daysUntilStockout)}d
                        </Text>
                      </View>
                    ) : (
                      <Text style={sv.dashText}>-</Text>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {depletion!.slowMovers.length > 0 && (
            <View style={[sv.card, Shadows.sm]}>
              <View style={sv.cardHeader}>
                <View style={[sv.categoryDot, { backgroundColor: Colors.textTertiary }]} />
                <Text style={sv.categoryLabel}>Slow Movers</Text>
                <Text style={sv.categoryHint}>Review pricing or placement</Text>
              </View>
              {depletion!.slowMovers.slice(0, 5).map((p, i, arr) => {
                const isLast = i === arr.length - 1;
                return (
                  <View key={p.productId} style={[sv.row, !isLast && sv.rowBorder]}>
                    <View style={sv.rowLeft}>
                      <Text style={sv.itemName} numberOfLines={1}>{p.name}</Text>
                      <Text style={sv.velocity}>
                        {p.avgDailyVelocity.toFixed(2)} units/day
                      </Text>
                    </View>
                    <View style={[sv.daysBadge, { backgroundColor: Colors.divider }]}>
                      <Ionicons name="cube-outline" size={11} color={Colors.textTertiary} />
                      <Text style={[sv.daysText, { color: Colors.textSecondary }]}>
                        {p.quantity} left
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const sv = StyleSheet.create({
  wrapper: {
    gap: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    backgroundColor: Colors.divider,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  categoryLabel: {
    fontSize: 12,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
    flex: 1,
  },
  categoryHint: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
    fontStyle: 'italic',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    gap: Spacing.sm,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  rowLeft: {
    flex: 1,
    gap: 3,
  },
  itemName: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  velocity: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  daysBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    flexShrink: 0,
  },
  daysText: {
    fontSize: 12,
    fontFamily: Typography.fontFamilySemiBold,
  },
  dashText: {
    fontSize: 14,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
});

// ─── RevenueBreakdownCard ─────────────────────────────────────────────────────

interface RevenueBreakdownProps {
  summary: ReportSummary;
  currency?: string;
}

export function RevenueBreakdownCard({ summary, currency }: RevenueBreakdownProps) {
  if (summary.totalRevenue <= 0 && summary.expenseTotal <= 0) return null;

  const expensePct = summary.totalRevenue > 0
    ? (summary.expenseTotal / summary.totalRevenue) * 100
    : null;
  const expenseWidth = Math.min(expensePct ?? 0, 100);
  const profitPct = Math.max(100 - expenseWidth, 0);
  const profitNegative = summary.netProfit < 0;

  return (
    <View>
      <View style={[rb.card, Shadows.sm]}>
        {expensePct !== null && (
          <View style={rb.barWrap}>
            {/* revenue full bar (background) */}
            <View style={rb.barBg} />
            {/* expenses portion — overlaid from left */}
            {summary.expenseTotal > 0 && (
              <View style={[rb.barExpense, { width: `${expenseWidth}%` }]} />
            )}
            {/* profit portion — fill from right */}
            {!profitNegative && profitPct > 0 && (
              <View style={[rb.barProfit, { width: `${profitPct}%` }]} />
            )}
            {/* midpoint divider if both exist */}
            {summary.expenseTotal > 0 && !profitNegative && (
              <View style={[rb.barDivider, { left: `${expenseWidth}%` }]} />
            )}
          </View>
        )}

        {/* metric columns */}
        <View style={rb.metricRow}>
          <View style={rb.metric}>
            <View style={[rb.dot, { backgroundColor: Colors.primary }]} />
            <Text style={rb.metricLabel}>Revenue</Text>
            <Text style={rb.metricValue}>{formatCurrency(summary.totalRevenue, currency)}</Text>
          </View>

          {summary.expenseTotal > 0 && (
            <>
              <View style={rb.vDivider} />
              <View style={rb.metric}>
                <View style={[rb.dot, { backgroundColor: '#F97316' }]} />
                <Text style={rb.metricLabel}>Expenses</Text>
                <Text style={[rb.metricValue, { color: '#F97316' }]}>
                  -{formatCurrency(summary.expenseTotal, currency)}
                </Text>
                {expensePct !== null && <Text style={rb.metricSub}>{expensePct.toFixed(0)}% of sales</Text>}
              </View>
            </>
          )}

          <View style={rb.vDivider} />
          <View style={rb.metric}>
            <View style={[rb.dot, { backgroundColor: profitNegative ? Colors.danger : Colors.success }]} />
            <Text style={rb.metricLabel}>After Expenses</Text>
            <Text style={[rb.metricValue, { color: profitNegative ? Colors.danger : Colors.success }]}>
              {formatCurrency(summary.netProfit, currency)}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const rb = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    paddingBottom: Spacing.md,
  },
  barWrap: {
    height: 6,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  barBg: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.primarySubtle,
    borderRadius: 3,
  },
  barExpense: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#F97316',
    borderRadius: 3,
  },
  barProfit: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: Colors.success,
    borderRadius: 3,
  },
  barDivider: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: Colors.surface,
  },
  metricRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
  },
  metric: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginBottom: 2,
  },
  metricLabel: {
    fontSize: 9,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  metricValue: {
    fontSize: 13,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  metricSub: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  vDivider: {
    width: 1,
    backgroundColor: Colors.divider,
    alignSelf: 'stretch',
    marginHorizontal: 2,
  },
});

// ─── PeakActivitySection ──────────────────────────────────────────────────────

const BAR_W = 28;
const BAR_CHART_H = 110;
const BAR_TOP_PAD = 18;

/**
 * Column width follows the labels, not the bars: hourly buckets read "11 AM"
 * but daily ones read "Wed, Jul 29", and a fixed 40px column ran those into
 * each other. The bar stays BAR_W wide and centred either way.
 */
function barColumnWidth(series: ReportBucket[]): number {
  const longest = series.reduce((n, b) => Math.max(n, b.label.length), 0);
  // ~5.2px per glyph at fontSize 10, plus a 6px breathing gap between labels.
  return Math.max(BAR_W + 12, Math.ceil(longest * 5.2) + 8);
}

interface PeakActivityProps {
  series: ReportBucket[];
  currency?: string;
  period: ReportPeriod;
}

export function PeakActivitySection({ series, currency, period }: PeakActivityProps) {
  const hasData = series.some((b) => b.total > 0);
  if (!hasData) return null;

  const maxTotal = Math.max(...series.map((b) => b.total), 1);
  const peakIndex = series.reduce(
    (best, b, i) => (b.total > series[best].total ? i : best),
    0,
  );
  const totalTxns = series.reduce((s, b) => s + b.transactionCount, 0);
  const peakBucket = series[peakIndex];
  const periodUnit = { daily: 'day', weekly: 'week', monthly: 'month' }[period];
  const barCol = barColumnWidth(series);
  const chartWidth = series.length * barCol;

  return (
    <View>
      <SectionHeader
        icon="bar-chart-outline"
        title="Sales History"
        subtitle={`Sales by ${periodUnit} · ${totalTxns} sales across ${series.length} ${periodUnit}s`}
      />
      <View style={[pa.card, Shadows.sm]}>
        {/* peak callout strip */}
        {peakBucket && peakBucket.total > 0 && (
          <View style={pa.peakStrip}>
            <View style={pa.peakIconWrap}>
              <Ionicons name="flame" size={13} color={Colors.accent} />
            </View>
            <Text style={pa.peakText}>
              Peak: <Text style={pa.peakHighlight}>{peakBucket.label}</Text>
            </Text>
            <View style={pa.peakRight}>
              <Text style={pa.peakAmount}>{formatCurrency(peakBucket.total, currency)}</Text>
              <Text style={pa.peakTxns}>{peakBucket.transactionCount} sales</Text>
            </View>
          </View>
        )}

        {/* divider */}
        <View style={pa.stripDivider} />

        {/* bar chart */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          contentContainerStyle={pa.scrollContent}
        >
          <View
            style={{ width: chartWidth }}
            accessible
            accessibilityRole="image"
            accessibilityLabel={series.map((bucket) => `${bucket.label}: ${formatCurrency(bucket.total, currency)}, ${bucket.transactionCount} sales`).join('. ')}
          >
            <Svg width={chartWidth} height={BAR_TOP_PAD + BAR_CHART_H + 2}>
              {/* grid lines at 50% and 100% */}
              {[0, 0.5].map((f) => (
                <SvgLine
                  key={f}
                  x1={0}
                  x2={chartWidth}
                  y1={BAR_TOP_PAD + BAR_CHART_H * f}
                  y2={BAR_TOP_PAD + BAR_CHART_H * f}
                  stroke={Colors.divider}
                  strokeWidth={1}
                />
              ))}

              {series.map((bucket, i) => {
                const barH = Math.max(
                  bucket.total > 0 ? (bucket.total / maxTotal) * BAR_CHART_H : 0,
                  bucket.total > 0 ? 4 : 0,
                );
                const x = i * barCol + (barCol - BAR_W) / 2;
                const y = BAR_TOP_PAD + BAR_CHART_H - barH;
                const isPeak = i === peakIndex;
                const intensity = 0.35 + (bucket.total / maxTotal) * 0.65;

                return (
                  <React.Fragment key={bucket.date + i}>
                    <Rect
                      x={x}
                      y={y}
                      width={BAR_W}
                      height={barH}
                      rx={5}
                      ry={5}
                      fill={isPeak ? Colors.accent : Colors.primary}
                      fillOpacity={isPeak ? 1 : intensity}
                    />
                    {isPeak && barH > 0 && (
                      <SvgText
                        x={x + BAR_W / 2}
                        y={y - 5}
                        textAnchor="middle"
                        fontSize={10}
                        fill={Colors.accentDark}
                        fontWeight="bold"
                      >
                        ★
                      </SvgText>
                    )}
                  </React.Fragment>
                );
              })}
            </Svg>

            {/* labels row */}
            <View style={pa.labelRow}>
              {series.map((bucket, i) => (
                <View key={bucket.date + i} style={[pa.labelCell, { width: barCol }]}>
                  <Text
                    style={[pa.label, i === peakIndex && pa.labelPeak]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {bucket.label}
                  </Text>
                  {bucket.transactionCount > 0 && (
                    <Text style={pa.txnCount}>{bucket.transactionCount}</Text>
                  )}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const pa = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  peakStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    gap: 8,
  },
  peakIconWrap: {
    width: 26,
    height: 26,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peakText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
  },
  peakHighlight: {
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  peakRight: {
    alignItems: 'flex-end',
    gap: 1,
  },
  peakAmount: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  peakTxns: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
  stripDivider: {
    height: 1,
    backgroundColor: Colors.divider,
  },
  scrollContent: {
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  labelRow: {
    flexDirection: 'row',
    marginTop: 6,
  },
  labelCell: {
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  label: {
    fontSize: 10,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
    textAlign: 'center',
  },
  labelPeak: {
    color: Colors.accentDark,
    fontFamily: Typography.fontFamilySemiBold,
  },
  txnCount: {
    fontSize: 9,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
    marginTop: 1,
  },
});
