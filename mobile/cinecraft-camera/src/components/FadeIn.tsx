import React, {useEffect, useRef} from 'react';
import {Animated, type StyleProp, type ViewStyle} from 'react-native';

/** Panels slide up and fade in (180 ms, native driver) instead of popping in. */
export function FadeIn({children, style}: {children: React.ReactNode; style?: StyleProp<ViewStyle>}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, {toValue: 1, duration: 180, useNativeDriver: true}).start();
  }, [v]);
  return (
    <Animated.View style={[style, {
      opacity: v,
      transform: [{translateY: v.interpolate({inputRange: [0, 1], outputRange: [10, 0]})}],
    }]}>
      {children}
    </Animated.View>
  );
}
