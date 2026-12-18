import React, {useEffect, useMemo, useRef, useState} from 'react';
import {View, Text, StyleSheet, Pressable, ScrollView, TextInput, Image, PanResponder, DeviceEventEmitter, ActivityIndicator} from 'react-native';
import {theme} from '../theme';
import {Btn, Segmented, Sheet, ui} from '../components/ui';
import {Icon} from '../components/Icon';
import {ColorWheel, Histogram, Slider} from './controls';
import {Studio} from './StudioNative';
import {usePreviews} from './samplePreviews';
import {DEFAULT_GRADE, gradeJson, type Geo, type Grade, type MaskComp, type RemapSlot} from './gradeModel';

type Fn = (fn: (g: Grade) => Grade) => void;
interface P {grade: Grade; live: Fn; commit: () => void; apply: Fn}

const hueColor = (h: number) => `hsl(${Math.round(((h % 360) + 360) % 360)}, 90%, 60%)`;
const deg = (v: number) => `${v.toFixed(0)}°`;
const stops = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
const pct = (v: number) => `${Math.round(v * 100)}`;

// ───────────────────────────── colour ─────────────────────────────

export function TonePanel({grade, live, commit}: P) {
  const S = (label: string, k: 'brightness' | 'midtones' | 'dehaze' | 'filmContrast') => (
    <Slider label={label} value={grade[k]} onChange={v => live(g => ({...g, [k]: v}))} onEnd={commit} />
  );
  return <>{S('Brightness', 'brightness')}{S('Midtones', 'midtones')}{S('Dehaze', 'dehaze')}{S('Film contrast', 'filmContrast')}</>;
}

export function LogWheelsPanel({grade, live, commit}: P) {
  const lw = grade.logWheels;
  const set = (k: 'sh' | 'mid' | 'hi') => (v: number[]) => live(g => ({...g, logWheels: {...g.logWheels, [k]: [v[0], v[1], v[2], g.logWheels[k][3]]}}));
  const setM = (k: 'sh' | 'mid' | 'hi') => (v: number) => live(g => ({...g, logWheels: {...g.logWheels, [k]: [g.logWheels[k][0], g.logWheels[k][1], g.logWheels[k][2], v]}}));
  return (
    <>
      <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
        {(['sh', 'mid', 'hi'] as const).map(k => (
          <View key={k} style={{alignItems: 'center', flex: 1}}>
            <ColorWheel label={k === 'sh' ? 'SHADOW' : k === 'mid' ? 'MIDTONE' : 'HIGHLIGHT'} value={lw[k]} onChange={set(k)} onEnd={commit} size={104} />
            <View style={{width: '100%'}}>
              <Slider label="" value={lw[k][3]} onChange={setM(k)} onEnd={commit} format={() => ''} gradient={[]} />
            </View>
          </View>
        ))}
      </View>
      <Slider label="Shadow range" value={lw.lo} min={0.1} max={0.5} def={0.33} format={pct} onChange={v => live(g => ({...g, logWheels: {...g.logWheels, lo: v}}))} onEnd={commit} />
      <Slider label="Highlight range" value={lw.hiRange} min={0.45} max={0.9} def={0.6} format={pct} onChange={v => live(g => ({...g, logWheels: {...g.logWheels, hiRange: v}}))} onEnd={commit} />
    </>
  );
}

const ZONES = ['Black', 'Shadow', 'Dark', 'Light', 'Highlight', 'Specular'];
export function ZonesPanel({grade, live, commit}: P) {
  return <>{ZONES.map((z, i) => (
    <Slider key={z} label={z} value={grade.zones[i]} min={-2} max={2} format={stops} gradient={['#111', '#888', '#fff']}
      onChange={v => live(g => ({...g, zones: g.zones.map((x, k) => (k === i ? v : x))}))} onEnd={commit} />
  ))}</>;
}

export function RemapPanel({grade, live, commit, apply}: P) {
  const setSlot = (i: number, p: Partial<RemapSlot>) => live(g => ({...g, remap: g.remap.map((r, k) => (k === i ? {...r, ...p} : r))}));
  return <>{grade.remap.map((r, i) => (
    <View key={i} style={[s.card, !r.on && {opacity: 0.75}]}>
      <View style={s.cardHead}>
        <View style={[s.swatch, {backgroundColor: hueColor(r.from)}]} />
        <Icon name="chevron-right" size={14} color={theme.textDim} />
        <View style={[s.swatch, {backgroundColor: hueColor(r.to)}]} />
        <Text style={s.cardTitle}>Slot {i + 1}</Text>
        <Pressable onPress={() => apply(g => ({...g, remap: g.remap.map((x, k) => (k === i ? {...x, on: !x.on} : x))}))} style={[s.toggle, r.on && s.toggleOn]}
          accessibilityRole="switch" accessibilityState={{checked: r.on}} accessibilityLabel={`Colour remap slot ${i + 1}`}>
          <Text style={[s.toggleText, r.on && {color: '#000'}]}>{r.on ? 'ON' : 'OFF'}</Text>
        </Pressable>
      </View>
      {r.on && <>
        <Slider label="From" value={r.from} min={0} max={360} def={DEFAULT_GRADE.remap[i].from} format={deg} accent={hueColor(r.from)} onChange={v => setSlot(i, {from: v})} onEnd={commit} />
        <Slider label="Range" value={r.range} min={8} max={90} def={35} format={deg} onChange={v => setSlot(i, {range: v})} onEnd={commit} />
        <Slider label="To" value={r.to} min={0} max={360} def={DEFAULT_GRADE.remap[i].to} format={deg} accent={hueColor(r.to)} onChange={v => setSlot(i, {to: v})} onEnd={commit} />
        <Slider label="Saturation" value={r.sat} onChange={v => setSlot(i, {sat: v})} onEnd={commit} />
        <Slider label="Brightness" value={r.lum} onChange={v => setSlot(i, {lum: v})} onEnd={commit} />
      </>}
    </View>
  ))}</>;
}

export function SkinPanel({grade, live, commit}: P) {
  const set = (k: keyof Grade['skin']) => (v: number) => live(g => ({...g, skin: {...g.skin, [k]: v}}));
  return (
    <>
      <Slider label="Even out" value={grade.skin.uniform} min={0} max={1} format={pct} onChange={set('uniform')} onEnd={commit} />
      <Slider label="Skin hue" value={grade.skin.hue} gradient={['#e0607a', '#e8a070', '#d8c060']} onChange={set('hue')} onEnd={commit} />
      <Slider label="Skin satur." value={grade.skin.sat} onChange={set('sat')} onEnd={commit} />
      <Slider label="Skin bright." value={grade.skin.lum} onChange={set('lum')} onEnd={commit} />
      <Slider label="Smoothing" value={grade.fx.skinSmooth} min={0} max={1} format={pct} onChange={v => live(g => ({...g, fx: {...g.fx, skinSmooth: v}}))} onEnd={commit} />
      <Text style={s.hint}>Only skin-coloured areas change. Smoothing keeps eyes, lips and hair sharp.</Text>
    </>
  );
}

// ───────────────────────────── film ─────────────────────────────

export function PrintPanel({grade, live, commit, apply}: P) {
  const p = grade.print;
  return (
    <>
      <Text style={ui.section}>PRINT PAPER</Text>
      <Segmented value={p.on ? p.paper : 'off'}
        onChange={v => apply(g => ({...g, print: v === 'off' ? {...g.print, on: false} : {...g.print, paper: v, on: true}}))}
        options={[{value: 'off', label: 'Off'}, {value: 'matte', label: 'Matte'}, {value: 'neutral', label: 'Neutral'}, {value: 'glossy', label: 'Glossy'}]} />
      <Slider label="Tint" value={p.tint} gradient={['#6fa8ff', '#ddd', '#ffb35c']} onChange={v => live(g => ({...g, print: {...g.print, tint: v, on: true}}))} onEnd={commit} />
      <Slider label="Roll-off" value={p.rolloff} min={0} max={1} def={0.5} format={pct} onChange={v => live(g => ({...g, print: {...g.print, rolloff: v, on: true}}))} onEnd={commit} />
    </>
  );
}

// ───────────────────────────── retro ─────────────────────────────

export function RetroPanel({grade, live, commit, apply}: P) {
  const FX = (label: string, k: 'vhs' | 'tape' | 'tv' | 'crt' | 'crtCurve' | 'crtScan' | 'crtLines', def = 0) => (
    <Slider label={label} value={grade.fx[k]} min={0} max={1} def={def} format={pct} onChange={v => live(g => ({...g, fx: {...g.fx, [k]: v}}))} onEnd={commit} />
  );
  const vcr = grade.fx.vcr;
  return (
    <>
      {FX('Tape (VHS)', 'vhs')}{FX('Tape damage', 'tape')}{FX('TV signal', 'tv')}
      <Text style={[ui.section, {marginTop: 10}]}>CRT SCREEN</Text>
      {FX('Amount', 'crt')}
      {grade.fx.crt > 0 && <>{FX('Curvature', 'crtCurve', 0.5)}{FX('Scanlines', 'crtScan', 0.5)}{FX('Line count', 'crtLines', 0.5)}</>}
      <View style={[s.rowBetween, {marginTop: 6}]}>
        <Text style={ui.section}>DATE STAMP (VCR TEXT)</Text>
        <Pressable onPress={() => apply(g => ({...g, fx: {...g.fx, vcr: {...g.fx.vcr, on: !g.fx.vcr.on}}}))} style={[s.toggle, vcr.on && s.toggleOn]}
          accessibilityRole="switch" accessibilityState={{checked: vcr.on}} accessibilityLabel="Date stamp">
          <Text style={[s.toggleText, vcr.on && {color: '#000'}]}>{vcr.on ? 'ON' : 'OFF'}</Text>
        </Pressable>
      </View>
      {vcr.on && <TextInput value={vcr.text} onChangeText={t => live(g => ({...g, fx: {...g.fx, vcr: {...g.fx.vcr, text: t.slice(0, 24)}}}))}
        onEndEditing={commit} placeholder="PLAY ▶" placeholderTextColor={theme.textDim} style={s.input} accessibilityLabel="Date stamp text" />}
      {vcr.on && <Text style={s.hint}>The date and time are burned into the export, camcorder style, and keep running in videos.</Text>}
    </>
  );
}

/** Live preview of the camcorder date stamp over the picture (the export draws it natively). */
export function VcrOverlay({rect, text}: {rect: {x: number; y: number; w: number; h: number}; text: string}) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const fs = Math.max(9, rect.h * 0.055);
  const time = now.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', second: '2-digit'}).toUpperCase();
  const date = now.toLocaleDateString('en-US', {month: 'short', day: '2-digit', year: 'numeric'}).toUpperCase().replace(' ', '. ').replace(',', '');
  const m = rect.h * 0.07;
  const t = {color: '#f2f2f2', fontSize: fs, fontFamily: 'monospace', fontWeight: '700' as const, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: {width: 1, height: 1}, textShadowRadius: 1};
  return (
    <View pointerEvents="none" style={{position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h}}>
      {!!text && <Text style={[t, {position: 'absolute', left: m, top: m * 0.6}]}>{text}</Text>}
      <Text style={[t, {position: 'absolute', left: m, bottom: m}]}>{time}{'\n'}{date}</Text>
    </View>
  );
}

// ───────────────────────────── frame: crop / straighten / perspective ─────────────────────────────

export const ASPECTS: Array<{label: string; r: number}> = [
  {label: 'Original', r: 0}, {label: '1:1', r: 1}, {label: '4:5', r: 4 / 5}, {label: '9:16', r: 9 / 16}, {label: '3:4', r: 3 / 4},
  {label: '16:9', r: 16 / 9}, {label: '4:3', r: 4 / 3}, {label: '1.85:1', r: 1.85}, {label: '2:1', r: 2}, {label: '2.39:1', r: 2.39},
  {label: '21:9', r: 21 / 9},
];
export type Guide = 'none' | 'thirds' | 'golden' | 'center' | 'grid' | 'diagonal';

/** Crop rect (fractions) for an aspect ratio, a zoom (1 = largest) and a position (-1..1 each way). */
export function cropFor(srcAspect: number, desq: number, r: number, zoom: number, px: number, py: number): Geo['crop'] {
  const base = srcAspect * desq;
  let w = 1; let h = 1;
  if (r > 0) { if (r < base) w = r / base; else h = base / r; }
  w /= zoom; h /= zoom;
  const x = ((1 - w) / 2) * (1 + px); const y = ((1 - h) / 2) * (1 + py);
  return {x, y, w, h};
}

export function CropPanel({grade, live, commit, apply, srcAspect, media, frameMs, guide, setGuide, flash, drawLevel, setDrawLevel}: P & {
  srcAspect: number; media: {uri: string; isVideo: boolean}; frameMs: number; guide: Guide; setGuide: (g: Guide) => void; flash: (m: string) => void;
  drawLevel: boolean; setDrawLevel: (v: boolean) => void;
}) {
  const geo = grade.fx.geo;
  // the UI keeps aspect / zoom / position; the crop rect is derived from them
  const [ui2, setUi2] = useState(() => {
    const base = srcAspect * geo.desqueeze;
    const r = Math.abs(geo.crop.w - 1) < 1e-3 && Math.abs(geo.crop.h - 1) < 1e-3 ? 0 : (geo.crop.w * base) / geo.crop.h;
    const near = ASPECTS.find(a => a.r > 0 && Math.abs(a.r - r) < 0.02)?.r ?? (r > 0 ? r : 0);
    const w0 = near > 0 && near < base ? near / base : 1;
    const zoom = Math.max(1, w0 / Math.max(geo.crop.w, 0.05));
    const px = geo.crop.w < 1 ? (geo.crop.x / ((1 - geo.crop.w) / 2)) - 1 : 0;
    const py = geo.crop.h < 1 ? (geo.crop.y / ((1 - geo.crop.h) / 2)) - 1 : 0;
    return {r: near, zoom, px, py};
  });
  const setGeo = (p: Partial<Geo>, how: 'live' | 'apply' = 'live') => (how === 'live' ? live : apply)(g => ({...g, fx: {...g.fx, geo: {...g.fx.geo, ...p}}}));
  const reCrop = (u: typeof ui2, desq = geo.desqueeze, how: 'live' | 'apply' = 'live') => {
    setUi2(u); setGeo({crop: cropFor(srcAspect, desq, u.r, u.zoom, u.px, u.py), desqueeze: desq}, how);
  };
  const [busy, setBusy] = useState(false);
  const auto = () => {
    setBusy(true);
    Studio.autoUpright(media.uri, media.isVideo, frameMs)
      .then(a => { setGeo({angle: Math.round(a * 10) / 10}, 'apply'); flash(Math.abs(a) < 0.15 ? 'Already level' : `Straightened by ${a.toFixed(1)}°`); })
      .catch(e => flash(e?.message ?? 'Could not straighten automatically'))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Text style={ui.section}>ASPECT RATIO</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6, paddingVertical: 6}}>
        {ASPECTS.map(a => (
          <Pressable key={a.label} onPress={() => reCrop({...ui2, r: a.r, px: 0, py: 0}, geo.desqueeze, 'apply')}
            style={[s.chip, Math.abs(ui2.r - a.r) < 1e-3 && s.chipOn]} accessibilityRole="button" accessibilityLabel={`Aspect ${a.label}`}>
            <Text style={[s.chipText, Math.abs(ui2.r - a.r) < 1e-3 && {color: '#000'}]}>{a.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Slider label="Zoom" value={ui2.zoom} min={1} max={3} def={1} format={v => `${v.toFixed(2)}×`} onChange={v => reCrop({...ui2, zoom: v})} onEnd={commit} />
      <Slider label="Position X" value={ui2.px} format={pct} gradient={[]} onChange={v => reCrop({...ui2, px: v})} onEnd={commit} />
      <Slider label="Position Y" value={ui2.py} format={pct} gradient={[]} onChange={v => reCrop({...ui2, py: v})} onEnd={commit} />
      <View style={s.rowBetween}>
        <Text style={ui.section}>STRAIGHTEN</Text>
        <Pressable onPress={() => setDrawLevel(!drawLevel)} style={[s.smallBtn, drawLevel && s.chipOn]} accessibilityRole="button" accessibilityLabel="Draw a level line">
          <Icon name="ruler" size={14} color={drawLevel ? '#000' : theme.accent} />
          <Text style={[s.smallBtnText, drawLevel && {color: '#000'}]}>{drawLevel ? 'Drawing…' : 'Draw level'}</Text>
        </Pressable>
        <Pressable onPress={auto} disabled={busy} style={s.smallBtn} accessibilityRole="button" accessibilityLabel="Auto upright">
          {busy ? <ActivityIndicator size="small" color={theme.accent} /> : <Icon name="wand-sparkles" size={14} color={theme.accent} />}
          <Text style={s.smallBtnText}>Auto upright</Text>
        </Pressable>
      </View>
      <Slider label="Angle" value={geo.angle} min={-45} max={45} def={0} step={0.1} format={v => `${v.toFixed(1)}°`} gradient={[]}
        onChange={v => setGeo({angle: v})} onEnd={commit} />
      <Text style={[ui.section, {marginTop: 6}]}>PERSPECTIVE</Text>
      <Slider label="Vertical" value={geo.persV} gradient={[]} onChange={v => setGeo({persV: v})} onEnd={commit} />
      <Slider label="Horizontal" value={geo.persH} gradient={[]} onChange={v => setGeo({persH: v})} onEnd={commit} />
      <View style={{flexDirection: 'row', gap: 8, marginTop: 6}}>
        <Btn grow label="Flip ↔" active={geo.flipH} onPress={() => setGeo({flipH: !geo.flipH}, 'apply')} />
        <Btn grow label="Flip ↕" active={geo.flipV} onPress={() => setGeo({flipV: !geo.flipV}, 'apply')} />
      </View>
      <Text style={[ui.section, {marginTop: 12}]}>ANAMORPHIC DESQUEEZE</Text>
      <Segmented value={geo.desqueeze} onChange={v => reCrop(ui2, v, 'apply')}
        options={[1, 1.33, 1.5, 1.8, 2].map(v => ({value: v, label: v === 1 ? 'Off' : `${v}×`}))} />
      <Text style={[ui.section, {marginTop: 12}]}>COMPOSITION GUIDES</Text>
      <Segmented value={guide} onChange={setGuide}
        options={[{value: 'none', label: 'Off'}, {value: 'thirds', label: 'Thirds'}, {value: 'golden', label: 'Golden'}, {value: 'grid', label: 'Grid'},
          {value: 'diagonal', label: 'Diag.'}, {value: 'center', label: 'Centre'}]} />
      <Pressable onPress={() => { setUi2({r: 0, zoom: 1, px: 0, py: 0}); apply(g => ({...g, fx: {...g.fx, geo: DEFAULT_GRADE.fx.geo}})); }} style={{marginTop: 10, alignSelf: 'flex-start'}}>
        <Text style={s.link}>Reset crop & rotation</Text>
      </Pressable>
    </>
  );
}

/** Composition guides drawn over the picture. */
/**
 * Draw along the horizon or an edge on the picture: on release, reports how far (degrees, clockwise on screen)
 * the line is from level (or from upright, for steep lines).
 */
export function LevelDrawer({rect, onLine}: {rect: {x: number; y: number; w: number; h: number}; onLine: (deg: number) => void}) {
  const [line, setLine] = useState<{x0: number; y0: number; x1: number; y1: number} | null>(null);
  const ref = useRef(line); ref.current = line;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: e => { const {locationX: x, locationY: y} = e.nativeEvent; setLine({x0: x, y0: y, x1: x, y1: y}); },
    onPanResponderMove: e => { const {locationX: x, locationY: y} = e.nativeEvent; setLine(l => (l ? {...l, x1: x, y1: y} : l)); },
    onPanResponderRelease: () => {
      const l = ref.current; setLine(null);
      if (!l || Math.hypot(l.x1 - l.x0, l.y1 - l.y0) < 30) return;
      let a = (Math.atan2(l.y1 - l.y0, l.x1 - l.x0) * 180) / Math.PI;
      if (a > 90) a -= 180; if (a < -90) a += 180;
      if (a > 45) a -= 90; else if (a < -45) a += 90;
      onLine(a);
    },
  }), [onLine]);
  const len = line ? Math.hypot(line.x1 - line.x0, line.y1 - line.y0) : 0;
  const ang = line ? Math.atan2(line.y1 - line.y0, line.x1 - line.x0) : 0;
  return (
    <View {...pan.panHandlers} style={{position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h}}>
      {!line && <View pointerEvents="none" style={s.levelHint}><Text style={s.levelHintText}>Draw along the horizon or a straight edge</Text></View>}
      {line && <View pointerEvents="none" style={{position: 'absolute', left: (line.x0 + line.x1) / 2 - len / 2, top: (line.y0 + line.y1) / 2 - 1.5, width: len, height: 3,
        backgroundColor: theme.accent, borderRadius: 2, transform: [{rotate: `${ang}rad`}]}} />}
    </View>
  );
}

export function Guides({rect, guide}: {rect: {x: number; y: number; w: number; h: number}; guide: Guide}) {
  if (guide === 'none') return null;
  const lines: Array<{x?: number; y?: number}> = [];
  if (guide === 'thirds') lines.push({x: 1 / 3}, {x: 2 / 3}, {y: 1 / 3}, {y: 2 / 3});
  if (guide === 'golden') lines.push({x: 0.382}, {x: 0.618}, {y: 0.382}, {y: 0.618});
  if (guide === 'grid') for (let i = 1; i < 6; i++) lines.push({x: i / 6}, {y: i / 6});
  if (guide === 'center') lines.push({x: 0.5}, {y: 0.5});
  const diag = guide === 'diagonal';
  const len = Math.hypot(rect.w, rect.h); const ang = (Math.atan2(rect.h, rect.w) * 180) / Math.PI;
  return (
    <View pointerEvents="none" style={{position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)'}}>
      {lines.map((l, i) => (
        <View key={i} style={l.x !== undefined
          ? {position: 'absolute', left: l.x * rect.w, top: 0, bottom: 0, width: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(255,255,255,0.55)'}
          : {position: 'absolute', top: (l.y ?? 0) * rect.h, left: 0, right: 0, height: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(255,255,255,0.55)'}} />
      ))}
      {diag && [ang, -ang].map((a, i) => (
        <View key={`d${i}`} style={{position: 'absolute', left: (rect.w - len) / 2, top: rect.h / 2, width: len, height: 1.2, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{rotate: `${a}deg`}]}} />
      ))}
    </View>
  );
}

// ───────────────────────────── stabilise ─────────────────────────────

export function StabPanel({grade, live, commit, apply, media, flash}: P & {media: {uri: string; isVideo: boolean}; flash: (m: string) => void}) {
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('CineStudioAnalysis', (e: {progress: number}) => setProg(e.progress));
    return () => sub.remove();
  }, []);
  if (!media.isVideo) return <Text style={s.hint}>Stabilisation is for videos.</Text>;
  const run = () => {
    setBusy(true); setProg(0);
    Studio.stabilize(media.uri)
      .then(id => { apply(g => ({...g, fx: {...g.fx, stabId: id, stab: g.fx.stab || 0.7}})); flash('Stabilised'); })
      .catch(e => flash(e?.message ?? 'Could not stabilise'))
      .finally(() => setBusy(false));
  };
  const has = !!grade.fx.stabId;
  return (
    <>
      <Text style={s.hint}>{has ? 'This clip has been analysed. Adjust the strength, or analyse again after trimming.' : 'Analyse the clip once (on your phone) to measure the shake.'}</Text>
      {busy ? (
        <View style={s.progressRow}>
          <View style={s.progressTrack}><View style={[s.progressFill, {width: `${Math.round(prog * 100)}%`}]} /></View>
          <Text style={s.progressText}>{Math.round(prog * 100)}%</Text>
          <Pressable onPress={() => Studio.cancelAnalysis()} accessibilityRole="button"><Text style={s.link}>Cancel</Text></Pressable>
        </View>
      ) : <Btn label={has ? 'Analyse again' : 'Analyse & stabilise'} variant={has ? 'secondary' : 'primary'} onPress={run} />}
      {has && <Slider label="Strength" value={grade.fx.stab} min={0} max={1} def={0.7} format={pct} onChange={v => live(g => ({...g, fx: {...g.fx, stab: v}}))} onEnd={commit} />}
      <Text style={s.hint}>Beta: corrects shift and small rotation. Stronger settings zoom in more to hide the edges.</Text>
    </>
  );
}

// ───────────────────────────── masks: curve points, tracking ─────────────────────────────

/** Draggable points for a curve (pen) mask. */
export function CurveHandles({comp, rect, onChange, onEnd}: {
  comp: MaskComp; rect: {x: number; y: number; w: number; h: number}; onChange: (c: MaskComp) => void; onEnd: () => void;
}) {
  const pts = comp.pts ?? [];
  const cb = useRef({comp, rect, onChange, onEnd}); cb.current = {comp, rect, onChange, onEnd};
  const start = useRef<number[]>([]);
  const pans = useMemo(() => Array.from({length: 24}, (_, i) => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = (cb.current.comp.pts ?? []).slice(); },
    onPanResponderMove: (_e, g) => {
      const p = start.current.slice(); const r = cb.current.rect;
      p[i * 2] = Math.min(1, Math.max(0, p[i * 2] + g.dx / r.w)); p[i * 2 + 1] = Math.min(1, Math.max(0, p[i * 2 + 1] + g.dy / r.h));
      cb.current.onChange({...cb.current.comp, pts: p});
    },
    onPanResponderRelease: () => cb.current.onEnd(),
    onPanResponderTerminate: () => cb.current.onEnd(),
  })), []);
  const n = Math.min(24, Math.floor(pts.length / 2));
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {Array.from({length: n}, (_, i) => {
        const j = (i + 1) % n;
        const x1 = rect.x + pts[i * 2] * rect.w, y1 = rect.y + pts[i * 2 + 1] * rect.h;
        const x2 = rect.x + pts[j * 2] * rect.w, y2 = rect.y + pts[j * 2 + 1] * rect.h;
        const len = Math.hypot(x2 - x1, y2 - y1); const a = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
        return <View key={`l${i}`} pointerEvents="none" style={{position: 'absolute', left: (x1 + x2) / 2 - len / 2, top: (y1 + y2) / 2, width: len, height: 1.5,
          backgroundColor: theme.accent, opacity: 0.8, transform: [{rotate: `${a}deg`}]}} />;
      })}
      {Array.from({length: n}, (_, i) => (
        <View key={i} {...pans[i].panHandlers} style={[s.pt, {left: rect.x + pts[i * 2] * rect.w - 15, top: rect.y + pts[i * 2 + 1] * rect.h - 15}]}>
          <View style={s.ptDot} />
        </View>
      ))}
    </View>
  );
}

/** Adds a point after the longest edge (keeps the shape). */
export function addCurvePoint(pts: number[]): number[] {
  const n = pts.length / 2; if (n >= 24) return pts;
  let best = 0; let bl = -1;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; const l = Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1]); if (l > bl) { bl = l; best = i; } }
  const j = (best + 1) % n;
  const mid = [(pts[best * 2] + pts[j * 2]) / 2, (pts[best * 2 + 1] + pts[j * 2 + 1]) / 2];
  return [...pts.slice(0, (best + 1) * 2), ...mid, ...pts.slice((best + 1) * 2)];
}

/** Bounding centre / half-size of a mask component, for tracking. */
export function compArea(c: MaskComp): {x: number; y: number; rx: number; ry: number} {
  if (c.kind === 'curve' && c.pts && c.pts.length >= 6) {
    const xs = c.pts.filter((_, i) => i % 2 === 0); const ys = c.pts.filter((_, i) => i % 2 === 1);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return {x: (x0 + x1) / 2, y: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2};
  }
  return {x: c.x, y: c.y, rx: c.rx || 0.15, ry: c.ry || 0.15};
}

// ───────────────────────────── scopes ─────────────────────────────

export type ScopeMode = 'hist' | 'wave' | 'parade' | 'vector';
/** Draggable scopes panel: histogram (live curves), waveform, RGB parade or vectorscope (rendered natively). */
/** False-colour key (matches the preview shader's luma bands, in % of signal). */
const FC_KEY: Array<[string, string]> = [
  ['#5a0080', 'Crushed <2'], ['#0033d9', 'Deep 2–10'], ['#1a80f2', 'Shadow 10–20'], ['#33bf40', 'Mid grey 38–48'],
  ['#f299b3', 'Skin 48–55'], ['#ffd900', 'Bright 80–93'], ['#ff7300', 'Near clip 93–98'], ['#ff0000', 'Clipped'],
];
const zebraLevel = 0.95;

export function ScopeBox({data, mode, setMode, view, setView, bounds}: {
  data: {r: number[]; g: number[]; b: number[]; l: number[]; image?: string} | null;
  mode: ScopeMode; setMode: (m: ScopeMode) => void; view: number; setView: (v: number) => void; bounds: {w: number; h: number};
}) {
  const [pos, setPos] = useState({x: 8, y: 8});
  const start = useRef(pos);
  const posRef = useRef(pos); posRef.current = pos;
  const bRef = useRef(bounds); bRef.current = bounds;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = posRef.current; },
    onPanResponderMove: (_e, g) => setPos({
      x: Math.min(Math.max(0, start.current.x + g.dx), Math.max(0, bRef.current.w - 190)),
      y: Math.min(Math.max(0, start.current.y + g.dy), Math.max(0, bRef.current.h - 130)),
    }),
  }), []);
  const vec = mode === 'vector';
  return (
    <View style={[s.scope, {left: pos.x, top: pos.y, width: vec ? 150 : 190}]}>
      <View {...pan.panHandlers} style={s.scopeGrip} accessibilityLabel="Move scopes">
        <View style={s.gripBar} />
      </View>
      {mode === 'hist' || !data?.image
        ? <Histogram data={data} />
        : <Image source={{uri: data.image}} style={{width: '100%', aspectRatio: vec ? 1 : 2, borderRadius: 6}} resizeMode="stretch" />}
      <View style={s.scopeTabs}>
        {([['hist', 'Hist'], ['wave', 'Wave'], ['parade', 'RGB'], ['vector', 'Vec']] as const).map(([m, l]) => (
          <Pressable key={m} onPress={() => setMode(m)} style={[s.scopeTab, mode === m && s.scopeTabOn]} accessibilityRole="button" accessibilityLabel={`Scope ${l}`}>
            <Text style={[s.scopeTabText, mode === m && {color: '#000'}]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.scopeTabs}>
        {([[0, 'Normal'], [1, 'False col.'], [2, 'Zebras']] as const).map(([v, l]) => (
          <Pressable key={v} onPress={() => setView(v)} style={[s.scopeTab, view === v && s.scopeTabOn]} accessibilityRole="button" accessibilityLabel={l}>
            <Text style={[s.scopeTabText, view === v && {color: '#000'}]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      {view === 1 && (
        <View style={s.fcLegend} accessibilityLabel="False colour key">
          {FC_KEY.map(([c, l]) => (
            <View key={l} style={s.fcItem}><View style={[s.fcSwatch, {backgroundColor: c}]} /><Text style={s.fcText}>{l}</Text></View>
          ))}
        </View>
      )}
      {view === 2 && <Text style={s.fcText}>Stripes: above {Math.round(zebraLevel * 100)}% (near clipping)</Text>}
    </View>
  );
}

// ───────────────────────────── history ─────────────────────────────

/** Edit history with thumbnails: tap a step to go back to it (later steps stay available for redo). */
export function HistorySheet({visible, onClose, media, past, current, onJump}: {
  visible: boolean; onClose: () => void; media: {uri: string; isVideo: boolean}; past: Grade[]; current: Grade; onJump: (index: number) => void;
}) {
  const items = useMemo(() => [...past, current].map((g, i) => ({key: `h${i}`, grade: gradeJson({...g, fx: {...g.fx, masks: []}})})), [past, current]);
  const thumbs = usePreviews(items, `hist:${media.uri}:${items.length}:${items[items.length - 1]?.grade.length}`, {uri: media.uri, isVideo: media.isVideo, enabled: visible});
  return (
    <Sheet visible={visible} onClose={onClose} title="History" bottomInset={20}>
      <ScrollView horizontal contentContainerStyle={{gap: 10, paddingHorizontal: 18, paddingBottom: 12}}>
        {items.map((it, i) => (
          <Pressable key={it.key} onPress={() => { onJump(i); onClose(); }} style={s.histItem} accessibilityRole="button"
            accessibilityLabel={i === items.length - 1 ? 'Current state' : `Step ${i + 1}`}>
            {thumbs[it.key] ? <Image source={{uri: thumbs[it.key]}} style={s.histImg} /> : <View style={[s.histImg, {alignItems: 'center', justifyContent: 'center'}]}><ActivityIndicator color={theme.textDim} /></View>}
            <Text style={[s.histText, i === items.length - 1 && {color: theme.accent}]}>{i === 0 ? 'Start' : i === items.length - 1 ? 'Now' : `Step ${i}`}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Text style={[s.hint, {paddingHorizontal: 18}]}>The last 50 steps are kept while this photo or video is open.</Text>
    </Sheet>
  );
}

const s = StyleSheet.create({
  levelHint: {position: 'absolute', left: 0, right: 0, top: 10, alignItems: 'center'},
  levelHintText: {color: '#000', backgroundColor: theme.accent, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden'},
  fcLegend: {flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingHorizontal: 2, paddingBottom: 2},
  fcItem: {flexDirection: 'row', alignItems: 'center', gap: 3, width: '47%'},
  fcSwatch: {width: 9, height: 9, borderRadius: 2},
  fcText: {color: theme.textDim, fontSize: 9.5, fontWeight: '600'},
  hint: {color: theme.textDim, fontSize: 12, lineHeight: 17, marginTop: 6},
  card: {backgroundColor: theme.surface2, borderRadius: 12, padding: 10, marginBottom: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line},
  cardHead: {flexDirection: 'row', alignItems: 'center', gap: 6},
  cardTitle: {flex: 1, color: theme.text, fontSize: 13, fontWeight: '700', marginLeft: 4},
  swatch: {width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(0,0,0,0.5)'},
  toggle: {paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: theme.lineStrong, minWidth: 52, alignItems: 'center'},
  toggleOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  toggleText: {color: theme.textDim, fontSize: 11, fontWeight: '800', letterSpacing: 0.8},
  rowBetween: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4},
  input: {backgroundColor: theme.surface2, color: theme.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong, fontFamily: 'monospace'},
  chip: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: theme.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  chipOn: {backgroundColor: theme.accent, borderColor: theme.accent},
  chipText: {color: theme.text, fontSize: 12, fontWeight: '700'},
  smallBtn: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: theme.lineStrong},
  smallBtnText: {color: theme.text, fontSize: 12, fontWeight: '700'},
  link: {color: theme.accent, fontSize: 13, fontWeight: '700'},
  progressRow: {flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10},
  progressTrack: {flex: 1, height: 6, borderRadius: 3, backgroundColor: theme.surface3, overflow: 'hidden'},
  progressFill: {height: 6, backgroundColor: theme.accent},
  progressText: {color: theme.textDim, fontSize: 12, fontWeight: '700', width: 40, textAlign: 'right'},
  pt: {position: 'absolute', width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center'},
  ptDot: {width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff', borderWidth: 2, borderColor: theme.accent},
  scope: {position: 'absolute', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: 10, padding: 6, gap: 5,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)'},
  scopeGrip: {height: 16, alignItems: 'center', justifyContent: 'center'},
  gripBar: {width: 34, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)'},
  scopeTabs: {flexDirection: 'row', gap: 3},
  scopeTab: {flex: 1, paddingVertical: 4, borderRadius: 6, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)'},
  scopeTabOn: {backgroundColor: theme.accent},
  scopeTabText: {color: '#ddd', fontSize: 10, fontWeight: '800'},
  histItem: {alignItems: 'center', gap: 4},
  histImg: {width: 96, height: 72, borderRadius: 8, backgroundColor: theme.surface2},
  histText: {color: theme.textDim, fontSize: 11, fontWeight: '700'},
});
