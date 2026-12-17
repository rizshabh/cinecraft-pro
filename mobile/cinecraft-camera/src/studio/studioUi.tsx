import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Animated, PanResponder, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {theme} from '../theme';
import {Btn} from '../components/ui';
import {Icon, type IconName} from '../components/Icon';

/** Space for the status bar / camera cutout (the studio draws under it). Same rule as the camera screen. */
export const TOP_INSET = Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 0, 32) : 44;

/* ── Toast ── */

/** One message at a time. A new message restarts the clock, and long ones stay up longer. */
export function useToast(): [string | null, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((m: string) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), Math.min(6000, Math.max(2200, m.length * 60)));
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [msg, flash];
}

export function Toast({message}: {message: string | null}) {
  const v = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(message);
  useEffect(() => {
    if (message) setShown(message);
    const a = Animated.timing(v, {toValue: message ? 1 : 0, duration: 160, useNativeDriver: true});
    a.start(({finished}) => { if (finished && !message) setShown(null); });
    return () => a.stop();
  }, [message, v]);
  if (!shown) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityLiveRegion="polite"
      style={[s.toast, {top: TOP_INSET + 62, opacity: v, transform: [{translateY: v.interpolate({inputRange: [0, 1], outputRange: [-8, 0]})}]}]}>
      <Text style={s.toastText}>{shown}</Text>
    </Animated.View>
  );
}

/* ── Two-step button for actions that cannot be undone ── */

export function ConfirmBtn({label, onConfirm, grow}: {label: string; onConfirm: () => void; grow?: boolean}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return <Btn grow={grow} variant="danger" label={armed ? 'Tap to confirm' : label} onPress={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }} />;
}

/* ── Icon button ── */

export function IconBtn({icon, label, onPress, active, disabled}: {icon: IconName; label: string; onPress: () => void; active?: boolean; disabled?: boolean}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={4} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{selected: !!active, disabled: !!disabled}}
      style={({pressed}) => [s.iconBtn, active && s.iconBtnOn, disabled && {opacity: 0.3}, pressed && {opacity: 0.7}]}>
      <Icon name={icon} size={18} color={active ? theme.onAccent : theme.text} stroke={2} />
    </Pressable>
  );
}

/* ── Resizable tool panel ── */

/** Tool panel height: starts as a share of the screen (so small phones keep a usable picture) and can be dragged. */
export function usePanelHeight(share = 0.34) {
  const {height} = useWindowDimensions();
  const min = 130; const max = Math.round(height * 0.5);
  const [h, setH] = useState(() => Math.round(Math.min(320, Math.max(190, height * share))));
  const ref = useRef({h, min, max}); ref.current = {h, min, max};
  const start = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = ref.current.h; },
    onPanResponderMove: (_e, g) => setH(Math.round(Math.min(ref.current.max, Math.max(ref.current.min, start.current - g.dy)))),
  }), []);
  const nudge = (d: number) => setH(x => Math.min(max, Math.max(min, x + d)));
  const grip = (
    <View {...pan.panHandlers} style={s.grip} accessible accessibilityRole="adjustable" accessibilityLabel="Tool panel height"
      accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
      onAccessibilityAction={e => nudge(e.nativeEvent.actionName === 'increment' ? 40 : -40)}>
      <View style={s.gripBar} />
    </View>
  );
  return {height: Math.min(h, max), grip};
}

const s = StyleSheet.create({
  toast: {position: 'absolute', alignSelf: 'center', backgroundColor: 'rgba(24,24,27,0.97)', borderRadius: 14, maxWidth: '88%',
    paddingHorizontal: 16, paddingVertical: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong, elevation: 6},
  toastText: {color: theme.text, fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'center'},
  iconBtn: {width: 38, height: 38, borderRadius: 12, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  iconBtnOn: {backgroundColor: theme.accent},
  grip: {height: 18, alignItems: 'center', justifyContent: 'center'},
  gripBar: {width: 36, height: 4, borderRadius: 2, backgroundColor: theme.lineStrong},
});
