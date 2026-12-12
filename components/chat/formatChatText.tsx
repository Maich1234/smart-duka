import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Spacing } from '@/constants/Spacing';
import { Typography } from '@/constants/Typography';

/** Native formatting for the short business summaries returned by /ai/chat. */
export default function formatChatText(text: string): React.ReactNode {
  const blocks: React.ReactNode[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const item = /^([-*+]|\d+[.)])\s+(.+)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);

    if (heading) {
      blocks.push(
        <Text key={i} selectable accessibilityRole="header" style={[s.text, s.heading]}>
          {renderInline(heading[2])}
        </Text>
      );
    } else if (item) {
      blocks.push(
        <View key={i} style={s.listRow}>
          <Text style={s.text}>{/^\d/.test(item[1]) ? item[1] : '•'}</Text>
          <Text selectable style={[s.text, s.listItemText]}>{renderInline(item[2])}</Text>
        </View>
      );
    } else {
      blocks.push(
        <Text key={i} selectable style={[s.text, i > 0 && s.paragraphSpacing, !!quote && s.quote]}>
          {renderInline(quote ? quote[1] : line)}
        </Text>
      );
    }
  }
  return <>{blocks}</>;
}

// Match whole spans only. Preserve unmatched punctuation, escaped markers and
// underscores inside SKUs such as UHT_MILK_500ML.
function renderInline(line: string): React.ReactNode[] {
  const spans = /\\([*_\\`])|`([^`]+)`|(\*{1,3})(?![\s*])(\S(?:.*?\S)??)\3(?!\*)|(^|[^\w_])(_{1,3})(?![\s_])(\S(?:.*?\S)??)\6(?![\w_])/g;
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const match of line.matchAll(spans)) {
    parts.push(line.slice(end, match.index));
    if (match[1]) {
      parts.push(match[1]);
    } else if (match[2]) {
      parts.push(<Text key={match.index} style={s.code}>{match[2]}</Text>);
    } else {
      if (match[5]) parts.push(match[5]);
      const marker = match[3] ?? match[6];
      parts.push(
        <Text key={match.index} style={[marker.length >= 2 && s.bold, marker.length !== 2 && s.italic]}>
          {match[4] ?? match[7]}
        </Text>
      );
    }
    end = match.index! + match[0].length;
  }
  parts.push(line.slice(end));
  return parts;
}
const s = StyleSheet.create({
  text: { fontSize: Typography.size.small, lineHeight: 20, fontFamily: Typography.fontFamily, color: Colors.textPrimary },
  paragraphSpacing: { marginTop: Spacing.xs },
  bold: { fontFamily: Typography.fontFamilySemiBold, color: Colors.primary },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', backgroundColor: Colors.border, borderRadius: 3, paddingHorizontal: 3 },
  heading: { fontSize: Typography.size.body, lineHeight: Typography.lineHeight.body, fontFamily: Typography.fontFamilyBold, marginVertical: Spacing.xs },
  quote: { borderLeftWidth: 2, borderLeftColor: Colors.primary, paddingLeft: Spacing.sm, color: Colors.textSecondary },
  listRow: { flexDirection: 'row', gap: 6 },
  listItemText: { flex: 1 },
});
