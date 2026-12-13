import React, {useEffect, useState} from 'react';
import {View, Text, StyleSheet, Pressable, ScrollView, TextInput} from 'react-native';
import {theme} from '../theme';
import {Segmented, ui} from '../components/ui';
import {Slider} from './controls';
import {FILM_FORMATS, FILM_FILTERS, FILM_LIGHTS, FILM_PRINTS, FILM_STOCKS, type Grade} from './gradeModel';

type Fn = (fn: (g: Grade) => Grade) => void;
interface P {grade: Grade; live: Fn; commit: () => void; apply: Fn}

const pct = (v: number) => `${Math.round(v * 100)}`;

// ───────────────────────────── colour ranges ─────────────────────────────

export const RANGE_NAMES = ['All', 'Red', 'Skin', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta'];
const RANGE_HUES = [-1, 0, 25, 58, 120, 185, 228, 300];
const RANGE_PARAMS: Array<[string, number]> = [['Centre', 0], ['Hue', 1], ['Saturation', 2], ['Density', 3], ['Brightness', 4]];

export function RangesPanel({grade, live, commit, apply, sel, setSel, show, setShow}: P & {
  sel: number; setSel: (k: number) => void; show: boolean; setShow: (v: boolean) => void;
}) {
  const row = grade.ranges[sel];
  const h = RANGE_HUES[sel];
  const grads: Record<number, string[] | undefined> = h < 0 ? {} : {
    0: [`hsl(${h - 30}, 85%, 55%)`, `hsl(${h}, 85%, 55%)`, `hsl(${h + 30}, 85%, 55%)`],
    1: [`hsl(${h - 30}, 85%, 55%)`, `hsl(${h}, 85%, 55%)`, `hsl(${h + 30}, 85%, 55%)`],
    2: [`hsl(${h}, 10%, 55%)`, `hsl(${h}, 95%, 55%)`],
    3: [`hsl(${h}, 60%, 75%)`, `hsl(${h}, 85%, 50%)`, `hsl(${h}, 90%, 22%)`],
    4: ['#111', `hsl(${h}, 85%, 50%)`, `hsl(${h}, 85%, 88%)`],
  };
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingBottom: 6}}>
        {RANGE_NAMES.map((n, k) => {
          const on = k === sel; const moved = grade.ranges[k].some(v => v !== 0);
          return (
            <Pressable key={n} onPress={() => setSel(k)} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{selected: on}} accessibilityLabel={`${n} range`}>
              <View style={[s.dot, {backgroundColor: k === 0 ? '#ddd' : `hsl(${RANGE_HUES[k]}, 85%, 55%)`}]} />
              <Text style={[s.chipText, on && {color: '#000'}]}>{n}</Text>
              {moved && <View style={[s.moved, on && {backgroundColor: '#000'}]} />}
            </Pressable>
          );
        })}
      </ScrollView>
      {RANGE_PARAMS.filter(([, i]) => !(sel === 0 && i === 0)).map(([label, i]) => (
        <Slider key={label} label={label} value={row[i]} gradient={grads[i]} accent={h >= 0 ? `hsl(${h}, 85%, 60%)` : undefined}
          format={i === 0 ? v => `${v > 0 ? '+' : ''}${Math.round(v * 30)}°` : undefined}
          onChange={v => live(g => ({...g, ranges: g.ranges.map((r, k) => (k === sel ? r.map((x, j) => (j === i ? v : x)) : r))}))} onEnd={commit} />
      ))}
      <View style={s.rowBetween}>
        {sel > 0 ? (
          <Pressable onPress={() => setShow(!show)} style={[s.toggle, show && s.toggleOn]} accessibilityRole="switch" accessibilityState={{checked: show}}>
            <Text style={[s.toggleText, show && {color: '#000'}]}>{show ? 'SHOWING RANGE' : 'SHOW RANGE'}</Text>
          </Pressable>
        ) : <View />}
        <Pressable onPress={() => apply(g => ({...g, ranges: g.ranges.map((r, k) => (k === sel ? [0, 0, 0, 0, 0] : r))}))} style={s.toggle} accessibilityRole="button">
          <Text style={s.toggleText}>RESET {RANGE_NAMES[sel].toUpperCase()}</Text>
        </Pressable>
      </View>
      <Text style={s.hint}>Make a colour pop: lower its density a little and raise saturation. Show range greys out everything this range leaves alone.</Text>
    </>
  );
}

// ───────────────────────────── film builder ─────────────────────────────

function Chips<T extends {id: string; name: string; note?: string}>({items, value, onPick}: {items: T[]; value: string; onPick: (id: string) => void}) {
  return (
    <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6}}>
      {items.map(it => {
        const on = it.id === value;
        return (
          <Pressable key={it.id} onPress={() => onPick(it.id)} style={[s.card, on && s.chipOn]} accessibilityRole="button" accessibilityState={{selected: on}}
            accessibilityLabel={`${it.name}${it.note ? `, ${it.note}` : ''}`}>
            <Text style={[s.cardName, on && {color: '#000'}]}>{it.name}</Text>
            {!!it.note && <Text style={[s.cardNote, on && {color: '#000'}]}>{it.note}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

export function FilmBuilderPanel({grade, live, commit, apply}: P) {
  const b = grade.filmb;
  const [tab, setTab] = useState<'stock' | 'format' | 'colour'>('stock');
  const set = (patch: Partial<Grade['filmb']>) => apply(g => ({...g, filmb: {...g.filmb, ...patch, on: true}}));
  return (
    <>
      <View style={s.rowBetween}>
        <Pressable onPress={() => apply(g => ({...g, filmb: {...g.filmb, on: !g.filmb.on}}))} style={[s.toggle, b.on && s.toggleOn]}
          accessibilityRole="switch" accessibilityState={{checked: b.on}} accessibilityLabel="Film builder">
          <Text style={[s.toggleText, b.on && {color: '#000'}]}>{b.on ? 'FILM ON' : 'FILM OFF'}</Text>
        </Pressable>
        <Pressable onPress={() => set({texture: !b.texture})} style={[s.toggle, b.texture && s.toggleOn]} accessibilityRole="switch" accessibilityState={{checked: b.texture}}>
          <Text style={[s.toggleText, b.texture && {color: '#000'}]}>TEXTURE ONLY</Text>
        </Pressable>
      </View>
      {b.on && <Slider label="Amount" value={b.amount} min={0} max={1} def={1} format={v => `${Math.round(v * 100)}%`}
        onChange={v => live(g => ({...g, filmb: {...g.filmb, amount: v}}))} onEnd={commit} />}
      <View style={{marginVertical: 8}}>
        <Segmented grow value={tab} onChange={setTab} options={[{value: 'stock', label: 'Stock'}, {value: 'format', label: 'Format'}, {value: 'colour', label: 'Print & light'}]} />
      </View>
      {tab === 'stock' && <Chips items={FILM_STOCKS} value={b.stock} onPick={id => set({stock: id})} />}
      {tab === 'format' && <Chips items={FILM_FORMATS} value={b.format} onPick={id => set({format: id})} />}
      {tab === 'colour' && <>
        <Text style={ui.section}>PRINT</Text>
        <Chips items={FILM_PRINTS} value={b.print} onPick={id => set({print: id})} />
        <Text style={[ui.section, {marginTop: 10}]}>SCENE LIGHT</Text>
        <Chips items={FILM_LIGHTS} value={b.light} onPick={id => set({light: id})} />
        <Text style={[ui.section, {marginTop: 10}]}>LENS FILTER</Text>
        <Chips items={FILM_FILTERS} value={b.filter} onPick={id => set({filter: id})} />
      </>}
      <Text style={s.hint}>{b.texture ? 'Texture only: your colours stay; the film adds grain, halation, softness and weave.'
        : 'Picking anything turns the film on. It sits on top of your own grade; Amount blends it in.'}</Text>
    </>
  );
}

// ───────────────────────────── typed wheel values ─────────────────────────────

function NumField({label, value, color, onSet}: {label: string; value: number; color: string; onSet: (v: number) => void}) {
  const [text, setText] = useState(value.toFixed(2));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(value.toFixed(2)); }, [value, editing]);
  const done = () => {
    setEditing(false);
    const v = parseFloat(text.replace(',', '.'));
    if (Number.isFinite(v)) onSet(Math.max(-1, Math.min(1, v))); else setText(value.toFixed(2));
  };
  return (
    <View style={s.num}>
      <Text style={[s.numLabel, {color}]}>{label}</Text>
      <TextInput value={text} onChangeText={setText} onFocus={() => setEditing(true)} onEndEditing={done} onSubmitEditing={done}
        keyboardType="numbers-and-punctuation" selectTextOnFocus style={s.numInput} accessibilityLabel={`${label} value`} />
    </View>
  );
}

/** R / G / B / Y fields under a colour wheel: type exact values (−1..1). */
export function WheelNumbers({value, onSet}: {value: number[]; onSet: (v: number[]) => void}) {
  const L: Array<[string, string]> = [['R', '#FF6B6B'], ['G', '#6BE38A'], ['B', '#6BA8FF'], ['Y', theme.text]];
  return (
    <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2}}>
      {L.map(([l, c], i) => <NumField key={l} label={l} color={c} value={value[i]} onSet={v => onSet(value.map((x, j) => (j === i ? v : x)))} />)}
    </View>
  );
}


const s = StyleSheet.create({
  chip: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: theme.surface2,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  chipOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  chipText: {color: theme.text, fontSize: 13, fontWeight: '700'},
  dot: {width: 10, height: 10, borderRadius: 5},
  moved: {width: 5, height: 5, borderRadius: 3, backgroundColor: theme.accent},
  rowBetween: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 8},
  toggle: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, borderWidth: 1, borderColor: theme.lineStrong, alignItems: 'center'},
  toggleOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  toggleText: {color: theme.textDim, fontSize: 11, fontWeight: '800', letterSpacing: 0.8},
  hint: {color: theme.textDim, fontSize: 12, lineHeight: 17, marginTop: 8},
  card: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: theme.surface2, minWidth: 72, alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  cardName: {color: theme.text, fontSize: 14, fontWeight: '700'},
  cardNote: {color: theme.textDim, fontSize: 10, marginTop: 1},
  num: {width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface2, borderRadius: 8, paddingLeft: 8, height: 32},
  numLabel: {fontSize: 11, fontWeight: '800', width: 12},
  numInput: {flex: 1, color: theme.text, fontSize: 13, paddingVertical: 0, paddingHorizontal: 0, fontFamily: 'monospace', textAlign: 'center',
    includeFontPadding: false},
});
