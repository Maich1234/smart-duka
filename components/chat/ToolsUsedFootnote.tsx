import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';

// Renders which real data a model answer was grounded in — the one UI
// element that makes "grounded, not hallucinated" visible to the owner.
const TOOL_LABELS: Record<string, string> = {
  get_business_snapshot: 'business snapshot',
  get_daily_summary: 'daily summary',
  get_sales_trend: 'sales trend',
  get_peak_hours: 'peak hours',
  get_depletion_analytics: 'inventory data',
  detect_sales_anomaly: 'anomaly check',
  get_staff_performance: 'staff performance',
  get_expense_summary: 'expenses',
  search_help_topics: 'Help Center',
  get_setup_status: 'setup status',
};

export function ToolsUsedFootnote({ toolsUsed }: { toolsUsed: string[] }) {
  const labels = Array.from(new Set(toolsUsed.map((tool) => TOOL_LABELS[tool] ?? tool.replace(/^get_/, '').replace(/_/g, ' ')))).join(', ');
  return <Text style={s.text}>Based on: {labels}</Text>;
}

const s = StyleSheet.create({
  text: { fontSize: Typography.size.caption, fontFamily: Typography.fontFamily, color: Colors.textSecondary, marginTop: 4, marginLeft: 4 },
});
