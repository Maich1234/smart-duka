import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { ToolsUsedFootnote } from './ToolsUsedFootnote';
import formatChatText from './formatChatText';

import { chatTimestamp } from '@/utils/chatLabels';

interface MessageBubbleProps {
  role: 'user' | 'model';
  text: string;
  createdAt?: string;
  toolsUsed?: string[];
  onReport?: () => void;
}

export function MessageBubble({ role, text, createdAt, toolsUsed, onReport }: MessageBubbleProps) {
  const isUser = role === 'user';
  const timestamp = chatTimestamp(createdAt);
  return (
    <View style={[s.row, isUser ? s.rowUser : s.rowModel]}>
      {!isUser && <Text style={s.author}>DuQana AI</Text>}
      <View style={isUser ? s.bubbleUser : undefined}>
        {isUser ? <Text style={[s.text, s.textUser]}>{text}</Text> : formatChatText(text)}
      </View>
      {!isUser && toolsUsed && toolsUsed.length > 0 ? <ToolsUsedFootnote toolsUsed={toolsUsed} /> : null}
      {!!timestamp && <Text style={s.time}>{timestamp}</Text>}
      {onReport && (
        <AnimatedPressable accessibilityRole="button" onPress={onReport} style={s.report}>
          <Text style={s.reportText}>Report response</Text>
        </AnimatedPressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  time: { color: Colors.textSecondary, fontSize: Typography.size.caption, marginTop: Spacing.xs },
  report: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
  reportText: { color: Colors.primary, fontSize: Typography.size.small, fontFamily: Typography.fontFamilySemiBold },
  row: { marginBottom: Spacing.md },
  rowUser: { alignSelf: 'flex-end', maxWidth: '85%' },
  rowModel: { alignSelf: 'flex-start', maxWidth: '95%' },
  bubbleUser: { backgroundColor: Colors.primarySubtle, borderRadius: BorderRadius.xl, paddingHorizontal: 14, paddingVertical: 10 },
  author: { color: Colors.primaryDark, fontSize: Typography.size.caption, fontFamily: Typography.fontFamilySemiBold, marginBottom: Spacing.xs },
  text: { fontSize: Typography.size.small, lineHeight: 20, fontFamily: Typography.fontFamily },
  textUser: { color: Colors.textPrimary },
});
