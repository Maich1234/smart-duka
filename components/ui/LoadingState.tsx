import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Shimmer } from '@/components/ui/Shimmer';
import { Spacing } from '@/constants/Spacing';

interface LoadingStateProps {
  size?: number;
  fullscreen?: boolean;
}

export function LoadingState({ size = 96, fullscreen = true }: LoadingStateProps) {
  return (
    <View
      style={fullscreen ? styles.screen : styles.inline}
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
    >
      <Shimmer height={fullscreen ? 22 : 12} style={{ width: '56%' }} />
      <Shimmer height={fullscreen ? 14 : 10} style={{ width: '36%' }} />
      <Shimmer height={size} borderRadius={12} />
      {fullscreen && <Shimmer height={size} borderRadius={12} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, gap: Spacing.md },
  inline: { alignSelf: 'stretch', paddingVertical: Spacing.sm, gap: Spacing.sm },
});
