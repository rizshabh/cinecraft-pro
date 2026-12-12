import React from 'react';
import {Modal, View, Text, Pressable, ScrollView, Switch, StyleSheet, Image, useWindowDimensions} from 'react-native';
import {theme} from '../theme';
import {Icon, type IconName} from './Icon';

type Option<T> = {value: T; label: string; desc?: string};

export interface SettingsSheetProps<G extends string> {
  visible: boolean;
  onClose: () => void;
  bottomInset: number;
  // capture
  timer: number;
  onTimer: (s: 0 | 3 | 5 | 10) => void;
  orientation: 'auto' | 'portrait' | 'landscape';
  onOrientation: (m: 'auto' | 'portrait' | 'landscape') => void;
  stabilization: boolean;
  onStabilization: () => void;
  // assists
  toggles: Array<{label: string; desc: string; on: boolean; onToggle: () => void}>;
  // grid
  grids: Array<Option<G> & {icon: string}>;
  grid: G;
  onGrid: (g: G) => void;
  // log
  logProfiles: Array<{id: string; name: string; tagline: string; middleGreyPercent: number}>;
  logProfileId: string;
  onLogProfile: (id: string) => void;
  onReset: () => void;
}

function Section({title, children}: {title: string; children: React.ReactNode}) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      <View style={s.card}>{children}</View>
    </View>
  );
}

const ROW_ICONS: Record<string, IconName> = {
  'Self-timer': 'timer', Orientation: 'lock', Stabilization: 'scan', 'Motion-sharp exposure': 'gauge', Level: 'circle-minus',
  Histogram: 'chart-column', 'Focus peaking': 'focus', Zebras: 'contrast', 'False colour': 'palette', 'False color': 'palette',
};

function Row({label, desc, right, last}: {label: string; desc?: string; right: React.ReactNode; last?: boolean}) {
  const icon = ROW_ICONS[label] ?? (/grid|frame/i.test(label) ? 'grid-3x3' : /audio|mic/i.test(label) ? 'gauge' : 'sliders-horizontal');
  return (
    <View style={[s.row, !last && s.rowDivider]}>
      <View style={s.rowIcon}><Icon name={icon} size={16} stroke={2} color={theme.textDim} /></View>
      <View style={{flex: 1, paddingRight: 12}}>
        <Text style={s.rowLabel}>{label}</Text>
        {desc ? <Text style={s.rowDesc}>{desc}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function Segmented<T extends string | number>({options, value, onChange}: {
  options: Array<{value: T; label: string}>; value: T; onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} onPress={() => onChange(o.value)} style={[s.segBtn, on && s.segBtnOn]}>
            <Text style={[s.segText, on && s.segTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const Toggle = ({on, onToggle}: {on: boolean; onToggle: () => void}) => (
  <Switch
    value={on}
    onValueChange={onToggle}
    trackColor={{false: theme.surface3, true: 'rgba(255, 181, 52, 0.55)'}}
    thumbColor={on ? theme.accent : '#BDBDC2'}
  />
);

export function SettingsSheet<G extends string>(p: SettingsSheetProps<G>) {
  const {height} = useWindowDimensions();
  return (
    <Modal visible={p.visible} transparent animationType="slide" statusBarTranslucent onRequestClose={p.onClose}>
      <Pressable style={s.backdrop} onPress={p.onClose} />
      <View style={[s.sheet, {maxHeight: height * 0.88, paddingBottom: p.bottomInset + 12}]}>
        <View style={s.grabber} />
        <View style={s.header}>
          <Image source={require('../assets/logo_mark.png')} style={s.logo} />
          <View style={{flex: 1}}>
            <Text style={s.title}>Settings</Text>
            <Text style={s.subtitle}>CineCraft Pro</Text>
          </View>
          <Pressable onPress={p.onClose} hitSlop={10} style={s.close}>
            <Icon name="x" size={18} stroke={2.2} color="#FFFFFF" />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{paddingBottom: 8}}>
          <Section title="CAPTURE">
            <Row label="Self-timer" right={
              <Segmented
                options={[{value: 0, label: 'Off'}, {value: 3, label: '3s'}, {value: 5, label: '5s'}, {value: 10, label: '10s'}]}
                value={p.timer}
                onChange={v => p.onTimer(v as 0 | 3 | 5 | 10)}
              />
            } />
            <Row label="Orientation" desc="Lock the controls and recording orientation" right={
              <Segmented
                options={[{value: 'auto', label: 'Auto'}, {value: 'portrait', label: 'Port'}, {value: 'landscape', label: 'Land'}]}
                value={p.orientation}
                onChange={v => p.onOrientation(v as 'auto' | 'portrait' | 'landscape')}
              />
            } />
            <Row last label="Stabilization" desc="Electronic + optical where available" right={<Toggle on={p.stabilization} onToggle={p.onStabilization} />} />
          </Section>

          <Section title="ASSISTS">
            {p.toggles.map((t, i) => (
              <Row key={t.label} last={i === p.toggles.length - 1} label={t.label} desc={t.desc} right={<Toggle on={t.on} onToggle={t.onToggle} />} />
            ))}
          </Section>

          <Section title="COMPOSITION GRID">
            <View style={s.chipGrid}>
              {p.grids.map(g => {
                const on = g.value === p.grid;
                return (
                  <Pressable key={g.value} onPress={() => p.onGrid(g.value)} style={[s.gridChip, on && s.gridChipOn]}>
                    <Text numberOfLines={1} style={[s.gridLabel, on && s.gridLabelOn]}>{g.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section title="LOG PROFILE">
            {p.logProfiles.map((lp, i) => {
              const on = lp.id === p.logProfileId;
              return (
                <Pressable key={lp.id} onPress={() => p.onLogProfile(lp.id)}>
                  <Row
                    last={i === p.logProfiles.length - 1}
                    label={lp.name}
                    desc={`${lp.tagline} · grey ${lp.middleGreyPercent}%`}
                    right={<View style={[s.radio, on && s.radioOn]}>{on ? <View style={s.radioDot} /> : null}</View>}
                  />
                </Pressable>
              );
            })}
          </Section>

          <Pressable onPress={p.onReset} style={({pressed}) => [s.reset, pressed && {opacity: 0.7}]}>
            <Text style={s.resetText}>Reset all settings</Text>
          </Pressable>
          <Text style={s.version}>CineCraft Pro · v0.1</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)'},
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: theme.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong,
  },
  grabber: {alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: theme.lineStrong, marginTop: 8, marginBottom: 10},
  header: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6},
  logo: {width: 38, height: 38},
  title: {color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: 0.2},
  subtitle: {color: theme.textFaint, fontSize: 11, fontWeight: '700', letterSpacing: 1.2, marginTop: 1},
  close: {width: 34, height: 34, borderRadius: 17, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  closeText: {color: theme.text, fontSize: 14, fontWeight: '800'},
  section: {marginTop: 16},
  sectionTitle: {color: theme.textFaint, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, marginBottom: 8, marginLeft: 4},
  card: {backgroundColor: theme.surface2, borderRadius: theme.radius, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line},
  row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 12, minHeight: 56, gap: 12},
  rowIcon: {width: 32, height: 32, borderRadius: 9, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  rowDivider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line},
  rowLabel: {color: theme.text, fontSize: 15, fontWeight: '600'},
  rowDesc: {color: theme.textDim, fontSize: 12, marginTop: 2},
  seg: {flexDirection: 'row', backgroundColor: theme.surface3, borderRadius: 10, padding: 2},
  segBtn: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8},
  segBtnOn: {backgroundColor: theme.selected},
  segText: {color: theme.textDim, fontSize: 12, fontWeight: '700'},
  segTextOn: {color: '#000'},
  chipGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 12},
  gridChip: {width: '31%', flexGrow: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 6, borderRadius: 12, backgroundColor: theme.surface3, borderWidth: 1, borderColor: 'transparent'},
  gridChipOn: {backgroundColor: theme.accentSoft, borderColor: theme.accent},
  gridIcon: {color: theme.textDim, fontSize: 13, fontWeight: '800', maxWidth: 60},
  gridIconOn: {color: theme.accent},
  gridLabel: {color: theme.textDim, fontSize: 12, fontWeight: '600'},
  gridLabelOn: {color: theme.text},
  radio: {width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: theme.lineStrong, alignItems: 'center', justifyContent: 'center'},
  radioOn: {borderColor: theme.accent},
  radioDot: {width: 10, height: 10, borderRadius: 5, backgroundColor: theme.accent},
  reset: {marginTop: 20, paddingVertical: 14, borderRadius: theme.radius, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(229, 37, 42, 0.6)', backgroundColor: 'rgba(229, 37, 42, 0.08)'},
  resetText: {color: '#FF6B6B', fontSize: 14, fontWeight: '700'},
  version: {color: theme.textFaint, fontSize: 11, textAlign: 'center', marginTop: 12},
});
