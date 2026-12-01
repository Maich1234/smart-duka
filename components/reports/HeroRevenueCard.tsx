import React, { useState } from 'react';
import { View, Text, StyleSheet, LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Path,
  Circle,
  Line,
  Defs,
  LinearGradient as SvgGrad,
  Stop,
} from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReportSummary, ReportBucket, ReportPeriod } from '@/services/reports';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { Shadows } from '@/constants/Shadows';
import { formatCurrency } from '@/utils/formatters';

// ─── embedded mini chart ──────────────────────────────────────────────────────

const CHART_H = 104;
const CHART_TOP = 16;
const LABEL_H = 22;
const LABEL_W = 84;

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) / 2;
    const my = (prev.y + curr.y) / 2;
    d += ` Q ${prev.x} ${prev.y} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function MiniChart({ series }: { series: ReportBucket[] }) {
  const [chartW, setChartW] = useState(0);
  const hasData = series.some((b) => b.total > 0);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setChartW(w);
  };

  if (!hasData) {
    return (
      <View style={chart.empty} onLayout={onLayout}>
        <Text style={chart.emptyText}>No sales data in this period</Text>
      </View>
    );
  }

  const maxVal = Math.max(...series.map((b) => b.total), 1);
  const peakIdx = series.reduce(
    (best, b, i) => (b.total > series[best].total ? i : best),
    0,
  );
  const n = series.length;

  const inset = Math.min(7, chartW / 2);
  const xStep = n > 1 ? (chartW - inset * 2) / (n - 1) : 0;
  const pts = series.map((b, i) => ({
    x: n === 1 ? chartW / 2 : inset + i * xStep,
    y: CHART_TOP + (1 - b.total / maxVal) * CHART_H,
  }));

  const line = smoothPath(pts);
  const baseline = CHART_TOP + CHART_H;
  const area = pts.length > 0
    ? `${line} L ${pts[pts.length - 1].x} ${baseline} L ${pts[0].x} ${baseline} Z`
    : '';

  const labelIndices = new Set([0, n - 1]);
  if (chartW >= LABEL_W * 3) labelIndices.add(Math.floor(n / 2));
  const labelWidth = Math.min(LABEL_W, chartW / labelIndices.size);

  return (
    <View onLayout={onLayout}>
      {chartW > 0 && (
        <>
          <Svg width={chartW} height={CHART_TOP + CHART_H}>
            <Defs>
              <SvgGrad id="mcFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={Colors.primary} stopOpacity={0.22} />
                <Stop offset="1" stopColor={Colors.primary} stopOpacity={0} />
              </SvgGrad>
            </Defs>

            {/* mid-line grid */}
            <Line
              x1={0} y1={CHART_TOP + CHART_H * 0.5}
              x2={chartW} y2={CHART_TOP + CHART_H * 0.5}
              stroke={Colors.border} strokeWidth={1} strokeDasharray="4 4"
            />

            <Path d={area} fill="url(#mcFill)" />
            <Path
              d={line}
              stroke={Colors.primary}
              strokeWidth={2.5}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {pts.map((p, i) =>
              i === peakIdx ? (
                <Circle key={i} cx={p.x} cy={p.y} r={5} fill={Colors.accent} stroke="white" strokeWidth={2} />
              ) : (
                <Circle key={i} cx={p.x} cy={p.y} r={2} fill={Colors.primary} opacity={0.5} />
              ),
            )}
          </Svg>

          {/* label row */}
          <View style={{ height: LABEL_H, position: 'relative' }}>
            {series.map((b, i) =>
              labelIndices.has(i) ? (
                <Text
                  key={b.date}
                  numberOfLines={1}
                  style={[
                    chart.label,
                    {
                      position: 'absolute',
                      left: Math.max(0, Math.min(pts[i].x - labelWidth / 2, chartW - labelWidth)),
                      width: labelWidth,
                    },
                    i === peakIdx && chart.labelPeak,
                  ]}
                >
                  {b.label.replace(/^Wk of /, '')}
                </Text>
              ) : null,
            )}
          </View>
        </>
      )}
      {chartW === 0 && (
        <View style={{ height: CHART_TOP + CHART_H + LABEL_H }} onLayout={onLayout} />
      )}
    </View>
  );
}

const chart = StyleSheet.create({
  label: {
    fontSize: 10,
    fontFamily: Typography.fontFamily,
    color: Colors.textTertiary,
    textAlign: 'center',
    top: 4,
  },
  labelPeak: {
    color: Colors.accentDark,
    fontFamily: Typography.fontFamilySemiBold,
  },
  empty: {
    height: CHART_TOP + CHART_H + LABEL_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily,
  },
});

const PERIOD_LABEL: Record<ReportPeriod, string> = {
  daily: 'Today',
  weekly: 'This Week',
  monthly: 'This Month',
};

// ─── HeroRevenueCard ──────────────────────────────────────────────────────────

interface Props {
  summary: ReportSummary;
  series: ReportBucket[];
  currency?: string;
  period: ReportPeriod;
}

export const HeroRevenueCard: React.FC<Props> = ({ summary, series, currency, period }) => {
  const { totalRevenue, cashTotal, mpesaTotal } = summary;
  const otherTotal = Math.max(0, totalRevenue - cashTotal - mpesaTotal);
  const paymentSources: { label: string; amount: number; color: string }[] = [
    { label: 'Cash', amount: cashTotal, color: Colors.success },
    { label: 'M-Pesa', amount: mpesaTotal, color: Colors.info },
  ];
  // A small tolerance avoids displaying an Other row for rounding noise.
  if (otherTotal >= 0.01) {
    paymentSources.push({ label: 'Other', amount: otherTotal, color: Colors.textSecondary });
  }

  const isProfitPos = summary.netProfit >= 0;

  return (
    <View style={[styles.card, Shadows.sm]}>
      <LinearGradient
        colors={['#E8F5F3', '#F2FAF9', '#FAFFFE']}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1.2, y: 1 }}
        style={styles.gradient}
      >
        {/* ── header row ──────────────────────────────────────────────── */}
        <View style={styles.topRow}>
          <View>
            <Text style={styles.periodLabel}>{PERIOD_LABEL[period]}</Text>
            <Text style={styles.revenueLabel} accessibilityRole="header">Total Revenue</Text>
          </View>
        </View>

        {/* ── main value ──────────────────────────────────────────────── */}
        <Text style={styles.revenueValue}>
          {formatCurrency(totalRevenue, currency)}
        </Text>

        {/* ── sub-metrics ─────────────────────────────────────────────── */}
        <View style={styles.metricGrid}>
          <View style={styles.metricCell}>
            <View style={[styles.metricIcon, { backgroundColor: '#E6F4F2' }]}>
              <Ionicons name="receipt-outline" size={13} color={Colors.primary} />
            </View>
            <Text style={styles.metricValue}>{summary.totalTransactions}</Text>
            <Text style={styles.metricLabel}>Sales</Text>
          </View>

          <View style={[styles.metricCell, styles.metricBorder]}>
            <View style={[styles.metricIcon, { backgroundColor: Colors.accentSubtle }]}>
              <Ionicons name="stats-chart-outline" size={13} color={Colors.accent} />
            </View>
            <Text style={styles.metricValue}>
              {formatCurrency(summary.averageSale, currency)}
            </Text>
            <Text style={styles.metricLabel}>Avg. Sale</Text>
          </View>

          <View style={styles.metricCell}>
            <View
              style={[
                styles.metricIcon,
                { backgroundColor: isProfitPos ? Colors.successSubtle : Colors.dangerSubtle },
              ]}
            >
              <Ionicons
                name={isProfitPos ? 'trending-up-outline' : 'trending-down-outline'}
                size={13}
                color={isProfitPos ? Colors.success : Colors.danger}
              />
            </View>
            <Text
              style={[styles.metricValue, isProfitPos ? styles.profitPos : styles.profitNeg]}
            >
              {formatCurrency(summary.netProfit, currency)}
            </Text>
            <Text style={styles.metricLabel}>After Expenses</Text>
          </View>
        </View>

        {/* ── divider ─────────────────────────────────────────────────── */}
        <View style={styles.divider} />

        {/* ── payment sources ─────────────────────────────────────────── */}
        <Text style={styles.sectionMini}>Revenue by Payment Method</Text>
        {paymentSources.map(({ label, amount, color }) => (
          <View key={label} style={styles.payRow}>
            <View style={[styles.payDot, { backgroundColor: color }]} />
            <Text style={styles.payName}>{label}</Text>
            <View style={styles.payTrack}>
              <View style={[
                styles.payFill,
                { width: `${totalRevenue > 0 ? Math.min(amount / totalRevenue * 100, 100) : 0}%`, backgroundColor: color },
              ]} />
            </View>
            <Text style={styles.payAmt}>{formatCurrency(amount, currency)}</Text>
          </View>
        ))}

        {/* ── chart ───────────────────────────────────────────────────── */}
        <View style={styles.divider} />
        <Text style={[styles.sectionMini, { marginBottom: Spacing.sm }]}>Sales Trend</Text>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <MiniChart series={series} />
        </View>
      </LinearGradient>
    </View>
  );
};

// ─── styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#C5E8E4',
  },
  gradient: {
    padding: Spacing.lg,
  },

  // header
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  periodLabel: {
    fontSize: 11,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.primary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  revenueLabel: {
    fontSize: Typography.size.small,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily,
  },
  // revenue value
  revenueValue: {
    fontSize: 44,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    letterSpacing: -1,
    marginTop: Spacing.xs,
    lineHeight: 52,
    marginBottom: Spacing.md,
  },

  // sub metrics
  metricGrid: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: 'rgba(197,232,228,0.7)',
    overflow: 'hidden',
    marginBottom: Spacing.md,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 3,
  },
  metricBorder: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(197,232,228,0.7)',
  },
  metricIcon: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 13,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  metricLabel: {
    fontSize: 10,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
    textAlign: 'center',
    letterSpacing: 0.1,
  },
  profitPos: { color: Colors.success },
  profitNeg: { color: Colors.danger },

  // divider
  divider: {
    height: 1,
    backgroundColor: 'rgba(197,232,228,0.6)',
    marginVertical: Spacing.md,
  },

  // payment
  sectionMini: {
    fontSize: 11,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textSecondary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: Spacing.sm,
  },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: Spacing.xs,
  },
  payDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  payName: {
    fontSize: 12,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textSecondary,
    width: 44,
  },
  payTrack: {
    flex: 1,
    height: 5,
    backgroundColor: 'rgba(197,232,228,0.5)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  payFill: {
    height: '100%',
    borderRadius: 3,
  },
  payAmt: {
    fontSize: 11,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textSecondary,
    maxWidth: '55%',
    textAlign: 'right',
  },
});
