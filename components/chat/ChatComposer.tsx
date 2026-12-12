import React from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';
import { BorderRadius } from '@/constants/BorderRadius';

interface ChatComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  disabled?: boolean;
}

export function ChatComposer({ value, onChangeText, onSend, disabled }: ChatComposerProps) {
  const canSend = value.trim().length > 0 && !disabled;
  return (
    <View style={s.row}>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChangeText}
        placeholder="Ask about your business..."
        placeholderTextColor={Colors.textTertiary}
        multiline
        maxLength={2000}
        editable={!disabled}
        accessibilityLabel="Message DuQana AI"
      />
      <AnimatedPressable
        onPress={onSend}
        disabled={!canSend}
        style={[s.sendButton, !canSend && s.sendButtonDisabled]}
        accessibilityRole="button"
        accessibilityLabel="Send message"
        accessibilityState={{ disabled: !canSend }}
      >
        <Ionicons name="arrow-up" size={18} color={canSend ? Colors.white : Colors.textSecondary} />
      </AnimatedPressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    marginHorizontal: Spacing.md,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderRadius: BorderRadius.sheet,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamily,
    color: Colors.textPrimary,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: Colors.disabledBackground,
  },
});
