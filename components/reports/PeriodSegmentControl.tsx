import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, LayoutChangeEvent } from 'react-native';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import Animated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import type { ReportPeriod } from '@/services/reports';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { BorderRadius } from '@/constants/BorderRadius';
import { Shadows } from '@/constants/Shadows';

const PERIODS: { value: ReportPeriod; label: string }[] = [
  { value: 'daily', label: 'Today' },
  { value: 'weekly', label: 'This Week' },
  { value: 'monthly', label: 'This Month' },
];

interface Props {
  value: ReportPeriod;
  onChange: (v: ReportPeriod) => void;
  labels?: Record<ReportPeriod, string>;
}

export const PeriodSegmentControl: React.FC<Props> = ({ value, onChange, labels }) => {
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIndex = PERIODS.findIndex((p) => p.value === value);
  const pillX = useSharedValue(0);

  useEffect(() => {
    if (containerWidth > 0) {
      const segW = (containerWidth - 10) / PERIODS.length;
      pillX.value = withSpring(activeIndex * segW, {
        damping: 22,
        stiffness: 280,
        overshootClamping: true,
      });
    }
    // Reanimated shared values: stable identities, declared for honesty.
  }, [activeIndex, containerWidth, pillX]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && w !== containerWidth) setContainerWidth(w);
  };

  const segWidth = containerWidth > 0 ? (containerWidth - 10) / PERIODS.length : 0;

  return (
    <View style={styles.track} onLayout={onLayout} accessibilityRole="tablist" accessibilityLabel="Report period">
      {containerWidth > 0 && (
        <Animated.View pointerEvents="none" style={[styles.pill, { width: segWidth }, pillStyle]} />
      )}
      {PERIODS.map((p) => (
        <AnimatedPressable
          key={p.value}
          style={styles.option}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === p.value }}
          onPress={() => onChange(p.value)}
        >
          <Text style={[styles.label, value === p.value && styles.labelActive]}>
            {labels?.[p.value] ?? p.label}
          </Text>
        </AnimatedPressable>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.sm,
  },
  pill: {
    position: 'absolute',
    top: 4,
    left: 4,
    bottom: 4,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
  },
  option: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    zIndex: 1,
  },
  label: {
    fontSize: 13,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textSecondary,
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  labelActive: {
    color: Colors.white,
  },
});
