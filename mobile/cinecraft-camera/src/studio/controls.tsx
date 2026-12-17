import React, {useMemo, useRef, useState} from 'react';
import {View, Text, StyleSheet, PanResponder, Pressable, type LayoutChangeEvent} from 'react-native';
import {theme} from '../theme';
import Svg, {Circle, Defs, Line, LinearGradient, Path, RadialGradient, Rect, Stop} from 'react-native-svg';
import type {MaskComp} from './gradeModel';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Precision slider: drag anywhere on the row (relative, so it never jumps), double-tap the label to
 * reset. `onEnd` fires once per gesture (used for undo history).
 */
const RAINBOW = ['#FF3B3B', '#FF9F1C', '#FFE14B', '#4BD06A', '#3DD6D0', '#3D7BFF', '#9B5BFF', '#FF4BC8', '#FF3B3B'];
/** Tracks that show what the slider does (like Lightroom): temperature blue→amber, tint green→magenta… */
function autoGradient(label: string): string[] | null {
  const l = label.toLowerCase();
  if (l.includes('temperature')) return ['#3B82F6', '#D9DCE3', '#F59E0B'];
  if (l === 'tint') return ['#22C55E', '#D9DCE3', '#EC4899'];
  if (l.includes('hue') && !l.includes('shift')) return RAINBOW;
  if (l.includes('satur') || l.includes('vibrance')) return ['#5E5E63', '#B98A6A', '#E2603C'];
  return null;
}

export function Slider({label, value, min = -1, max = 1, def = 0, step = 0, format, onChange, onEnd, accent, gradient}: {
  label: string; value: number; min?: number; max?: number; def?: number; step?: number;
  format?: (v: number) => string; onChange: (v: number) => void; onEnd?: () => void; accent?: string;
  /** Track colours (left → right). Defaults from the label; pass [] for a plain track. */
  gradient?: string[];
}) {
  const grad = gradient ?? autoGradient(label);
  const gid = useRef(`sg${Math.random().toString(36).slice(2, 8)}`).current;
  const [w, setW] = useState(1);
  const start = useRef(0);
  const live = useRef(value); live.current = value;
  const lastTap = useRef(0);
  const cb = useRef({onChange, onEnd, w, min, max, step}); cb.current = {onChange, onEnd, w, min, max, step};
  const pan = useMemo(() => PanResponder.create({
    // Only a sideways drag belongs to the slider: an up / down drag that starts here must scroll the panel.
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 3 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = live.current; },
    onPanResponderMove: (_e, g) => {
      const {w: width, min: lo, max: hi, step: st} = cb.current;
      let v = start.current + (g.dx / width) * (hi - lo);
      if (st > 0) v = Math.round(v / st) * st;
      cb.current.onChange(clamp(v, lo, hi));
    },
    onPanResponderRelease: () => cb.current.onEnd?.(),
    onPanResponderTerminate: () => cb.current.onEnd?.(),
  }), []);
  const frac = (value - min) / (max - min);
  const zero = (clamp(def, min, max) - min) / (max - min);
  const changed = Math.abs(value - def) > 1e-4;
  const show = (v: number) => (format ? format(v) : (v > 0 && min < 0 ? '+' : '') + (Math.abs(max - min) > 10 ? v.toFixed(0) : (v * 100).toFixed(0)));
  const txt = show(value);
  // reserve room for the longest value, so the track does not change length during a drag
  const valueW = Math.max(42, 8 * Math.max(show(min).length, show(max).length, show(def).length));
  const nudge = (dir: 1 | -1) => { onChange(clamp(value + dir * (step || (max - min) / 20), min, max)); onEnd?.(); };
  return (
    <View style={s.sliderRow}>
      {label !== '' && <Pressable onPress={() => {
        const now = Date.now();
        if (now - lastTap.current < 300) { onChange(def); onEnd?.(); }
        lastTap.current = now;
      }} hitSlop={6} style={s.sliderLabelBox} accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Double-tap quickly to reset">
        <Text style={[s.sliderLabel, changed && {color: theme.text}]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
      </Pressable>}
      <View style={s.sliderTrackBox} onLayout={(e: LayoutChangeEvent) => setW(Math.max(1, e.nativeEvent.layout.width))} {...pan.panHandlers}
        accessible accessibilityRole="adjustable" accessibilityLabel={label || 'Position'} accessibilityValue={{text: txt || `${Math.round(frac * 100)}%`}}
        accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={e => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
        {grad && grad.length > 1 ? (
          <Svg width="100%" height={6} style={s.sliderGrad}>
            <Defs>
              <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="0">
                {grad.map((c, i) => <Stop key={i} offset={i / (grad.length - 1)} stopColor={c} />)}
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="6" rx="3" fill={`url(#${gid})`} />
          </Svg>
        ) : (
          <>
            <View style={s.sliderTrack} />
            <View style={[s.sliderFill, {left: `${Math.min(zero, frac) * 100}%`, width: `${Math.abs(frac - zero) * 100}%`},
              {backgroundColor: accent ?? theme.primary}]} />
          </>
        )}
        <View style={[s.sliderZero, {left: `${zero * 100}%`}]} />
        <View style={[s.sliderKnob, {left: `${frac * 100}%`}, changed && {borderColor: accent ?? theme.primary, borderWidth: 3}]} />
        {/* Holds the touch until its direction is known, without blocking the panel's scrolling. Needed because a Modal claims
            every touch nobody else does, and then the slider above is never asked about the move. */}
        <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => true} />
      </View>
      {txt !== '' && <Text numberOfLines={1} style={[s.sliderValue, {width: valueW}, changed && {color: '#FFFFFF'}]}>{txt}</Text>}
    </View>
  );
}

/** 5-point tone curve editor over a live histogram (x fixed at 0, .25, .5, .75, 1; drag points up/down). */
export function CurveEditor({points, color, onChange, onEnd, histogram}: {
  points: number[]; color: string; onChange: (p: number[]) => void; onEnd: () => void; histogram?: number[] | null;
}) {
  const [box, setBox] = useState({w: 1, h: 1});
  const dragging = useRef(-1);
  const startY = useRef(0);
  const cb = useRef({points, onChange, onEnd, box}); cb.current = {points, onChange, onEnd, box};
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      const {w} = cb.current.box;
      dragging.current = clamp(Math.round((e.nativeEvent.locationX / w) * 4), 0, 4);
      startY.current = cb.current.points[dragging.current];
    },
    onPanResponderMove: (_e, g) => {
      const i = dragging.current; if (i < 0) return;
      const next = [...cb.current.points];
      next[i] = clamp(startY.current - g.dy / cb.current.box.h, 0, 1);
      cb.current.onChange(next);
    },
    onPanResponderRelease: () => { dragging.current = -1; cb.current.onEnd(); },
    onPanResponderTerminate: () => { dragging.current = -1; cb.current.onEnd(); },
  }), []);
  const {w, h} = box;
  const path = useMemo(() => {
    const ys = points;
    const m = ys.map((_, k) => (k === 0 ? ys[1] - ys[0] : k === 4 ? ys[4] - ys[3] : (ys[k + 1] - ys[k - 1]) / 2));
    let d = '';
    for (let n = 0; n <= 64; n++) {
      const xc = (n / 64) * 4; const i = Math.min(3, Math.floor(xc)); const t = xc - i;
      const h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
      const y = clamp(h00 * ys[i] + h10 * m[i] + h01 * ys[i + 1] + h11 * m[i + 1], 0, 1);
      d += `${n === 0 ? 'M' : 'L'}${((n / 64) * w).toFixed(1)},${((1 - y) * h).toFixed(1)} `;
    }
    return d;
  }, [points, w, h]);
  const histPath = useMemo(() => {
    if (!histogram || histogram.length < 2) return null;
    const n = histogram.length;
    let d = `M0,${h} `;
    histogram.forEach((v, i) => { d += `L${((i / (n - 1)) * w).toFixed(1)},${(h - Math.min(1, v) * h * 0.85).toFixed(1)} `; });
    return d + `L${w},${h} Z`;
  }, [histogram, w, h]);
  return (
    <View style={s.curveBox} onLayout={e => setBox({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})} {...pan.panHandlers}>
      <Svg width={w} height={h}>
        {histPath && <Path d={histPath} fill={color} fillOpacity={0.14} />}
        {[0.25, 0.5, 0.75].map(g => (
          <React.Fragment key={g}>
            <Line x1={g * w} y1={0} x2={g * w} y2={h} stroke="rgba(255,255,255,0.08)" strokeWidth={1} />
            <Line x1={0} y1={g * h} x2={w} y2={g * h} stroke="rgba(255,255,255,0.08)" strokeWidth={1} />
          </React.Fragment>
        ))}
        <Line x1={0} y1={h} x2={w} y2={0} stroke="rgba(255,255,255,0.18)" strokeWidth={1} strokeDasharray="4,4" />
        <Path d={path} stroke={color} strokeWidth={2.2} fill="none" />
        {points.map((y, i) => (
          <Circle key={i} cx={(i / 4) * w} cy={(1 - y) * h} r={7} fill="#0B0B0C" stroke={color} strokeWidth={2} />
        ))}
      </Svg>
    </View>
  );
}

/**
 * Colour wheel (lift / gamma / gain / offset), drawn like a desktop grading panel: a real hue ring with
 * a desaturated centre. Drag the puck to push colour (distance = strength), double-tap to reset.
 * Value is [r, g, b, master]; master is the slider under the wheels.
 */
export function ColorWheel({label, value, onChange, onEnd, scale = 1, size = 132}: {
  label: string; value: number[]; onChange: (v: number[]) => void; onEnd: () => void; scale?: number; size?: number;
}) {
  const R = size / 2 - 4;
  const toXY = (v: number[]) => {
    // r, g, b axes at 0°, 120°, 240° counter-clockwise from the right (red right, green upper-left, blue lower-left)
    const x = v[0] - 0.5 * v[1] - 0.5 * v[2];
    const y = (Math.sqrt(3) / 2) * (v[1] - v[2]);
    return {x: (x / scale) * R, y: -(y / scale) * R};
  };
  const fromXY = (x: number, y: number) => {
    const len = Math.hypot(x, y); const k = len > R ? R / len : 1;
    const px = (x * k) / R * scale, py = (-y * k) / R * scale;
    return [(2 / 3) * px, -px / 3 + py / Math.sqrt(3), -px / 3 - py / Math.sqrt(3)];
  };
  const start = useRef({x: 0, y: 0});
  const cb = useRef({value, onChange, onEnd}); cb.current = {value, onChange, onEnd};
  const lastTap = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      const now = Date.now();
      if (now - lastTap.current < 300) { cb.current.onChange([0, 0, 0, cb.current.value[3]]); cb.current.onEnd(); }
      lastTap.current = now;
      start.current = toXY(cb.current.value);
    },
    onPanResponderMove: (_e, g) => {
      // 0.5× drag ratio: fine control, like a trackball
      const [r, gg, b] = fromXY(start.current.x + g.dx * 0.5, start.current.y + g.dy * 0.5);
      cb.current.onChange([r, gg, b, cb.current.value[3]]);
    },
    onPanResponderRelease: () => cb.current.onEnd(),
    onPanResponderTerminate: () => cb.current.onEnd(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const p = toXY(value);
  const c = size / 2;
  const id = `w${label.replace(/[^A-Za-z]/g, '')}`;
  const wedges = useMemo(() => {
    const out: Array<{d: string; color: string}> = [];
    const n = 72;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / n; const a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / n + 0.01;
      const x0 = c + Math.cos(a0) * R, y0 = c - Math.sin(a0) * R, x1 = c + Math.cos(a1) * R, y1 = c - Math.sin(a1) * R;
      out.push({d: `M${c},${c} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 0,0 ${x1.toFixed(2)},${y1.toFixed(2)} Z`, color: `hsl(${(i / n) * 360}, 85%, 52%)`});
    }
    return out;
  }, [c, R]);
  const changed = value.slice(0, 3).some(v => Math.abs(v) > 1e-4);
  return (
    <View style={{alignItems: 'center', gap: 6}}>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
        <Text style={[s.wheelLabel, changed && {color: '#FFFFFF'}]}>{label}</Text>
      </View>
      <View style={{width: size, height: size}} {...pan.panHandlers}>
        <Svg width={size} height={size}>
          <Defs>
            <RadialGradient id={id} cx={c} cy={c} r={R} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#3A3A3E" stopOpacity="1" />
              <Stop offset="0.55" stopColor="#3A3A3E" stopOpacity="0.55" />
              <Stop offset="1" stopColor="#3A3A3E" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          {wedges.map((w, i) => <Path key={i} d={w.d} fill={w.color} />)}
          <Circle cx={c} cy={c} r={R} fill={`url(#${id})`} />
          <Circle cx={c} cy={c} r={R} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={2} />
          <Line x1={c - R + 10} y1={c} x2={c + R - 10} y2={c} stroke="rgba(255,255,255,0.18)" strokeWidth={1} />
          <Line x1={c} y1={c - R + 10} x2={c} y2={c + R - 10} stroke="rgba(255,255,255,0.18)" strokeWidth={1} />
          {changed && <Line x1={c} y1={c} x2={c + p.x} y2={c + p.y} stroke="#FFFFFF" strokeWidth={1.5} />}
          <Circle cx={c + p.x} cy={c + p.y} r={8} fill="#FFFFFF" stroke="#000" strokeWidth={2} />
        </Svg>
      </View>
      <Text style={s.wheelValues}>
        <Text style={{color: '#FF6B6B'}}>{fmt(value[0])}</Text>{'  '}
        <Text style={{color: '#5BE37A'}}>{fmt(value[1])}</Text>{'  '}
        <Text style={{color: '#6B9BFF'}}>{fmt(value[2])}</Text>
      </Text>
    </View>
  );
}
const fmt = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;

type Box = {x: number; y: number; w: number; h: number};

/**
 * On-image handles for a shape mask component (desktop-editor style):
 *  centre dot = move · edge dot = size (radial / rectangle) · ring dot = rotate (all shapes).
 * Coordinates are 0..1 of the image rect, y down.
 */
export function CompHandles({comp, rect, onChange, onEnd}: {
  comp: MaskComp; rect: Box; onChange: (c: MaskComp) => void; onEnd: () => void;
}) {
  const cb = useRef({comp, rect, onChange, onEnd}); cb.current = {comp, rect, onChange, onEnd};
  const start = useRef(comp);
  const mk = (kind: 'move' | 'size' | 'rot') => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = cb.current.comp; },
    onPanResponderMove: (e, g) => {
      const c0 = start.current; const r = cb.current.rect;
      if (kind === 'move') {
        cb.current.onChange({...c0, x: clamp(c0.x + g.dx / r.w, -0.2, 1.2), y: clamp(c0.y + g.dy / r.h, -0.2, 1.2)});
      } else if (kind === 'size') {
        const a = (c0.rot * Math.PI) / 180;
        // project the drag onto the shape's own axes
        const lx = g.dx * Math.cos(a) + g.dy * Math.sin(a); const ly = -g.dx * Math.sin(a) + g.dy * Math.cos(a);
        cb.current.onChange({...c0, rx: clamp(c0.rx + lx / r.w, 0.02, 1.2), ry: clamp(c0.ry - ly / r.h, 0.02, 1.2)});
      } else {
        const cx = r.x + c0.x * r.w; const cy = r.y + c0.y * r.h;
        const px = e.nativeEvent.pageX - (cb.current as any).origin.x; const py = e.nativeEvent.pageY - (cb.current as any).origin.y;
        const ang = (Math.atan2(py - cy, px - cx) * 180) / Math.PI;
        if (c0.kind === 'linear') cb.current.onChange({...c0, angle: ang});
        else cb.current.onChange({...c0, rot: ang + 90});
      }
    },
    onPanResponderRelease: () => cb.current.onEnd(),
    onPanResponderTerminate: () => cb.current.onEnd(),
  });
  const viewRef = useRef<View>(null);
  const origin = useRef({x: 0, y: 0});
  (cb.current as any).origin = origin.current;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const movePan = useMemo(() => mk('move'), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sizePan = useMemo(() => mk('size'), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rotPan = useMemo(() => mk('rot'), []);
  if (comp.kind === 'brush' || comp.kind === 'subject' || comp.kind === 'all') return null;
  const cx = rect.x + comp.x * rect.w; const cy = rect.y + comp.y * rect.h;
  const sub = comp.mode === 'sub';
  const lineColor = sub ? '#FF7A6B' : 'rgba(255,255,255,0.9)';
  let shape: React.ReactNode = null; let sx = cx; let sy = cy; let rx2 = cx; let ry2 = cy;
  if (comp.kind === 'linear') {
    const a = (comp.angle * Math.PI) / 180;
    const fpx = comp.feather * rect.h;
    shape = [-1, 0, 1].map(k => (
      <View key={k} pointerEvents="none" style={[s.maskLine, {left: cx + Math.cos(a) * fpx * k - 700, top: cy + Math.sin(a) * fpx * k - 1,
        backgroundColor: k === 0 ? lineColor : 'rgba(255,255,255,0.35)', transform: [{rotate: `${comp.angle + 90}deg`}]}]} />
    ));
    rx2 = cx + Math.cos(a) * 70; ry2 = cy + Math.sin(a) * 70;
  } else {
    const w = comp.rx * rect.w * 2; const h = comp.ry * rect.h * 2;
    const a = (comp.rot * Math.PI) / 180;
    shape = (
      <View pointerEvents="none" style={[s.maskShape, {borderColor: lineColor, left: cx - w / 2, top: cy - h / 2, width: w, height: h,
        borderRadius: comp.kind === 'radial' ? Math.max(w, h) : Math.min(w, h) * comp.round * 0.5, transform: [{rotate: `${comp.rot}deg`}]}]} />
    );
    // size handle at the shape's top-right corner (in its own rotated frame)
    const lx = comp.rx * rect.w; const ly = -comp.ry * rect.h;
    sx = cx + lx * Math.cos(a) - ly * Math.sin(a); sy = cy + lx * Math.sin(a) + ly * Math.cos(a);
    const d = comp.ry * rect.h + 34;
    rx2 = cx + d * Math.sin(a); ry2 = cy - d * Math.cos(a);
  }
  return (
    <View ref={viewRef} style={StyleSheet.absoluteFill} pointerEvents="box-none"
      onLayout={() => viewRef.current?.measure((_x, _y, _w, _h, px, py) => { origin.current = {x: px, y: py}; })}>
      {shape}
      <View {...movePan.panHandlers} style={[s.handle, {left: cx - 18, top: cy - 18}]}><View style={[s.handleDot, sub && {backgroundColor: '#FF7A6B'}]} /></View>
      {comp.kind !== 'linear' && <View {...sizePan.panHandlers} style={[s.handleSmall, {left: sx - 14, top: sy - 14}]} />}
      <View {...rotPan.panHandlers} style={[s.handleRot, {left: rx2 - 14, top: ry2 - 14}]} />
    </View>
  );
}

/**
 * Freehand brush painting over the preview. Calls onStroke with the growing stroke (0..1 image coords),
 * then onEnd when the finger lifts. Shows a brush-size cursor.
 */
export function BrushPainter({rect, size, onStroke, onEnd}: {
  rect: Box; size: number; onStroke: (pts: number[], done: boolean) => void; onEnd: () => void;
}) {
  const [cursor, setCursor] = useState<{x: number; y: number} | null>(null);
  const pts = useRef<number[]>([]);
  const last = useRef(0);
  const cb = useRef({rect, onStroke, onEnd}); cb.current = {rect, onStroke, onEnd};
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      const {locationX: x, locationY: y} = e.nativeEvent; const r = cb.current.rect;
      pts.current = [(x - r.x) / r.w, (y - r.y) / r.h];
      setCursor({x, y}); last.current = Date.now();
      cb.current.onStroke(pts.current, false);
    },
    onPanResponderMove: e => {
      const {locationX: x, locationY: y} = e.nativeEvent; const r = cb.current.rect;
      const u = (x - r.x) / r.w; const v = (y - r.y) / r.h;
      const n = pts.current.length;
      if (Math.hypot(u - pts.current[n - 2], v - pts.current[n - 1]) < 0.004) return;
      pts.current = [...pts.current, Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4];
      setCursor({x, y});
      const now = Date.now();
      if (now - last.current > 60) { last.current = now; cb.current.onStroke(pts.current, false); }
    },
    onPanResponderRelease: () => { cb.current.onStroke(pts.current, true); setCursor(null); cb.current.onEnd(); },
    onPanResponderTerminate: () => { cb.current.onStroke(pts.current, true); setCursor(null); cb.current.onEnd(); },
  }), []);
  const rPx = size * rect.w;
  return (
    <View style={StyleSheet.absoluteFill} {...pan.panHandlers}>
      {cursor && <View pointerEvents="none" style={[s.brushCursor, {left: cursor.x - rPx, top: cursor.y - rPx, width: rPx * 2, height: rPx * 2, borderRadius: rPx}]} />}
    </View>
  );
}

/** RGB + luma histogram (filled areas, like a desktop scope). */
export function Histogram({data}: {data: {r: number[]; g: number[]; b: number[]; l: number[]} | null}) {
  const [w, setW] = useState(150);
  const h = 64;
  if (!data) return <View style={s.histo} />;
  const area = (arr: number[]) => {
    const n = arr.length; let d = `M0,${h} `;
    arr.forEach((v, i) => { d += `L${((i / (n - 1)) * w).toFixed(1)},${(h - Math.min(1, v) * h).toFixed(1)} `; });
    return d + `L${w},${h} Z`;
  };
  return (
    <View style={s.histo} pointerEvents="none" onLayout={e => setW(e.nativeEvent.layout.width)}>
      <Svg width={w} height={h}>
        <Path d={area(data.l)} fill="#FFFFFF" fillOpacity={0.18} />
        <Path d={area(data.r)} fill="#FF4545" fillOpacity={0.45} />
        <Path d={area(data.g)} fill="#45E06A" fillOpacity={0.4} />
        <Path d={area(data.b)} fill="#4D86FF" fillOpacity={0.45} />
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  sliderRow: {flexDirection: 'row', alignItems: 'center', height: 40, gap: 10},
  sliderLabelBox: {width: 96},
  sliderLabel: {color: theme.textDim, fontSize: 12, fontWeight: '700'},
  sliderTrackBox: {flex: 1, height: 40, justifyContent: 'center'},
  sliderTrack: {height: 4, borderRadius: 2, backgroundColor: theme.surface3},
  sliderFill: {position: 'absolute', height: 4, borderRadius: 2, backgroundColor: theme.primary},
  sliderGrad: {opacity: 0.9},
  sliderZero: {position: 'absolute', width: 2, height: 9, marginLeft: -1, backgroundColor: theme.lineStrong},
  sliderKnob: {position: 'absolute', width: 20, height: 20, borderRadius: 10, marginLeft: -10, backgroundColor: '#fff',
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.6)', elevation: 3},
  sliderValue: {textAlign: 'right', color: theme.textDim, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums']},
  curveBox: {height: 200, backgroundColor: theme.surface2, borderRadius: 10, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  grid: {position: 'absolute', backgroundColor: theme.line},
  diag: {position: 'absolute', left: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: theme.lineStrong, transformOrigin: 'left center' as any},
  curveDot: {position: 'absolute', width: 3, height: 3, borderRadius: 1.5},
  curvePoint: {position: 'absolute', width: 16, height: 16, borderRadius: 8, borderWidth: 2, backgroundColor: '#000'},
  wheelLabel: {color: theme.textDim, fontSize: 11, fontWeight: '800', letterSpacing: 1.2},
  wheelValues: {fontSize: 10.5, fontWeight: '700', fontVariant: ['tabular-nums']},
  maskShape: {position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed'},
  maskLine: {position: 'absolute', width: 1400, height: 1.5},
  handle: {position: 'absolute', width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 2, borderColor: '#fff'},
  handleDot: {width: 10, height: 10, borderRadius: 5, backgroundColor: theme.accent},
  handleSmall: {position: 'absolute', width: 28, height: 28, borderRadius: 14, backgroundColor: '#fff', borderWidth: 2, borderColor: '#000'},
  handleRot: {position: 'absolute', width: 28, height: 28, borderRadius: 14, backgroundColor: theme.accent, borderWidth: 2, borderColor: '#000'},
  brushCursor: {position: 'absolute', borderWidth: 1.5, borderColor: '#fff', backgroundColor: 'rgba(255,181,52,0.16)'},
  histo: {height: 64, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.15)'},
});
