import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { ToolsUsedFootnote } from './ToolsUsedFootnote';
import formatChatText from './formatChatText';

interface MessageBubbleProps {
  role: 'user' | 'model';
  text: string;
  toolsUsed?: string[];
  onReport?: () => void;
}

export function MessageBubble({ role, text, toolsUsed, onReport }: MessageBubbleProps) {
  const isUser = role === 'user';
  return (
    <View style={[s.row, isUser ? s.rowUser : s.rowModel]}>
      <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleModel]}>
        {isUser ? <Text style={[s.text, s.textUser]}>{text}</Text> : formatChatText(text)}
      </View>
      {!isUser && toolsUsed && toolsUsed.length > 0 ? <ToolsUsedFootnote toolsUsed={toolsUsed} /> : null}
      {onReport && (
        <AnimatedPressable accessibilityRole="button" onPress={onReport} style={s.report}>
          <Text style={s.reportText}>Report response</Text>
        </AnimatedPressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  report: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
  reportText: { color: Colors.primary, fontSize: Typography.size.small, fontFamily: Typography.fontFamilySemiBold },
  row: { marginBottom: Spacing.sm, maxWidth: '85%' },
  rowUser: { alignSelf: 'flex-end' },
  rowModel: { alignSelf: 'flex-start' },
  bubble: { borderRadius: BorderRadius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleUser: { backgroundColor: Colors.primary, borderBottomRightRadius: 4 },
  bubbleModel: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderBottomLeftRadius: 4 },
  text: { fontSize: Typography.size.small, lineHeight: 20, fontFamily: Typography.fontFamily },
  textUser: { color: Colors.white },
});
