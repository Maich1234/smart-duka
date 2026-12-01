import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Shimmer } from '@/components/ui/Shimmer';
import { Spacing } from '@/constants/Spacing';

export function TypingIndicator() {
  return (
    <View style={styles.bubble} accessible accessibilityLabel="DuQana AI is responding" accessibilityState={{ busy: true }}>
      <Shimmer height={12} style={{ width: '90%' }} />
      <Shimmer height={12} style={{ width: '65%' }} />
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { alignSelf: 'flex-start', width: '65%', paddingVertical: Spacing.sm, gap: Spacing.sm },
});
