import React from 'react';
import { Pressable, type PressableProps } from 'react-native';
import { Motion } from '@/constants/Motion';

export interface AnimatedPressableProps extends PressableProps {
  pressScale?: number;
}

export const AnimatedPressable: React.FC<AnimatedPressableProps> = ({
  pressScale = Motion.press.scale,
  style,
  ...props
}) => (
  <Pressable
    {...props}
    style={(state) => [
      typeof style === 'function' ? style(state) : style,
      state.pressed && !props.disabled && pressScale !== 1
        ? { transform: [{ scale: pressScale }] }
        : null,
    ]}
  />
);
