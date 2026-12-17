/**
 * CineCraft Pro UI kit — one visual language for every panel and sheet
 * (modelled on the Settings sheet): dark surface cards, hairline borders, small-caps section
 * labels, amber segmented selection, rounded buttons. No emoji anywhere.
 */
import React from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle} from 'react-native';
import {theme} from '../theme';
import {Icon} from './Icon';

/* ── Floating panel (over the viewfinder) ── */
export function Panel({title, onClose, right, children, style}: {
  title?: string; onClose?: () => void; right?: React.ReactNode; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[ui.panel, style]}>
      {(title || onClose || right) ? (
        <View style={ui.panelHead}>
          {title ? <Text style={ui.panelTitle}>{title}</Text> : <View style={{flex: 1}} />}
          {right}
          {onClose ? <CloseButton onPress={onClose} small /> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/* ── Bottom sheet (same as Settings) ── */
export function Sheet({visible, onClose, title, subtitle, bottomInset, children, leading, scroll}: {
  visible: boolean; onClose: () => void; title: string; subtitle?: string; bottomInset: number;
  children: React.ReactNode; leading?: React.ReactNode;
  /** Scroll the content when it is taller than the sheet (leave off when the content brings its own ScrollView). */
  scroll?: boolean;
}) {
  const {height} = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={ui.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
      <View style={[ui.sheet, {maxHeight: height * 0.88, paddingBottom: bottomInset + 12}]}>
        <View style={ui.grabber} />
        <View style={ui.sheetHead}>
          {leading}
          <View style={{flex: 1}}>
            <Text style={ui.sheetTitle}>{title}</Text>
            {subtitle ? <Text style={ui.sheetSubtitle}>{subtitle}</Text> : null}
          </View>
          <CloseButton onPress={onClose} />
        </View>
        {scroll ? <ScrollView style={{flexShrink: 1}} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView> : children}
      </View>
    </Modal>
  );
}

export function CloseButton({onPress, small}: {onPress: () => void; small?: boolean}) {
  return (
    <Pressable onPress={onPress} hitSlop={10} style={[ui.close, small && ui.closeSmall]} accessibilityRole="button" accessibilityLabel="Close">
      <Icon name="x" size={small ? 15 : 18} stroke={2.2} color={theme.text} />
    </Pressable>
  );
}

/* ── Row: small-caps label + content ── */
export function Row({label, children}: {label: string; children: React.ReactNode}) {
  return (
    <View style={ui.row}>
      <Text style={ui.rowLabel}>{label}</Text>
      <View style={ui.rowBody}>{children}</View>
    </View>
  );
}

export const SectionLabel = ({children}: {children: string}) => <Text style={ui.section}>{children}</Text>;

/* ── Segmented control ── */
export function Segmented<T extends string | number | null>({options, value, onChange, grow, color}: {
  options: Array<{value: T; label: string; disabled?: boolean}>; value: T; onChange: (v: T) => void; grow?: boolean;
  /** Selected colour (defaults to neutral white). */
  color?: string;
}) {
  return (
    <View style={[ui.seg, grow && {flex: 1}]}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} disabled={o.disabled} onPress={() => onChange(o.value)} hitSlop={{top: 6, bottom: 6}}
            accessibilityRole="button" accessibilityLabel={o.label} accessibilityState={{selected: on, disabled: !!o.disabled}}
            style={[ui.segBtn, grow && {flex: 1}, on && ui.segBtnOn, on && color ? {backgroundColor: color} : null, o.disabled && {opacity: 0.4}]}>
            <Text numberOfLines={1} style={[ui.segText, on && ui.segTextOn, null]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ── Buttons ── */
export function Btn({label, onPress, variant = 'secondary', active, grow, disabled}: {
  label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger'; active?: boolean; grow?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={{top: 4, bottom: 4}}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled: !!disabled, selected: !!active}}
      style={({pressed}) => [ui.btn, variant === 'primary' && ui.btnPrimary, variant === 'danger' && ui.btnDanger,
        active && ui.btnActive, grow && {flex: 1}, (pressed || disabled) && {opacity: disabled ? 0.4 : 0.75}]}>
      <Text numberOfLines={1} style={[ui.btnText, variant === 'primary' && ui.btnTextPrimary, variant === 'danger' && ui.btnTextDanger,
        active && ui.btnTextActive]}>{label}</Text>
    </Pressable>
  );
}

/* ── − value + stepper ── */
export function Stepper({value, onMinus, onPlus}: {value: string; onMinus: () => void; onPlus: () => void}) {
  return (
    <View style={ui.stepper}>
      <Pressable onPress={onMinus} hitSlop={6} style={ui.stepBtn}><Text style={ui.stepText}>−</Text></Pressable>
      <Text style={ui.stepValue}>{value}</Text>
      <Pressable onPress={onPlus} hitSlop={6} style={ui.stepBtn}><Text style={ui.stepText}>+</Text></Pressable>
    </View>
  );
}

export const ui = StyleSheet.create({
  panel: {
    backgroundColor: 'rgba(14, 14, 16, 0.95)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.lineStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  panelHead: {flexDirection: 'row', alignItems: 'center', gap: 8},
  panelTitle: {flex: 1, color: theme.text, fontSize: 14, fontWeight: '800', letterSpacing: 0.2},
  backdrop: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)'},
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: theme.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong,
  },
  grabber: {alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: theme.lineStrong, marginTop: 8, marginBottom: 10},
  sheetHead: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10},
  sheetTitle: {color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: 0.2},
  sheetSubtitle: {color: theme.textDim, fontSize: 12, marginTop: 2},
  close: {width: 34, height: 34, borderRadius: 17, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  closeSmall: {width: 28, height: 28, borderRadius: 14},
  closeText: {color: theme.text, fontSize: 14, fontWeight: '800'},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  rowLabel: {width: 52, color: theme.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1.2},
  rowBody: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap'},
  section: {color: theme.textFaint, fontSize: 11, fontWeight: '800', letterSpacing: 1.4},
  seg: {flexDirection: 'row', backgroundColor: theme.surface3, borderRadius: 10, padding: 2},
  segBtn: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, alignItems: 'center'},
  segBtnOn: {backgroundColor: theme.selected},
  segText: {color: theme.textDim, fontSize: 12, fontWeight: '700'},
  segTextOn: {color: '#FFFFFF'},
  btn: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.surface3, alignItems: 'center',
    borderWidth: 1, borderColor: 'transparent'},
  btnPrimary: {backgroundColor: theme.primary},
  btnDanger: {backgroundColor: 'rgba(229, 37, 42, 0.12)', borderColor: 'rgba(229, 37, 42, 0.6)'},
  btnActive: {borderColor: theme.primary, backgroundColor: theme.primarySoft},
  btnText: {color: theme.text, fontSize: 12, fontWeight: '700', letterSpacing: 0.3},
  btnTextPrimary: {color: theme.onAccent},
  btnTextDanger: {color: '#FF6B6B'},
  btnTextActive: {color: theme.accent},
  stepper: {flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface3, borderRadius: 10, padding: 2},
  stepBtn: {width: 30, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center'},
  stepText: {color: theme.text, fontSize: 16, fontWeight: '700', marginTop: -1},
  stepValue: {color: theme.text, fontSize: 12, fontWeight: '700', minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums']},
});
