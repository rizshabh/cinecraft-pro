import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {subscribeHorizon} from '../native/CameraNative';
import {SHOTS, type Shot} from '../camera/shotLibrary';
import {theme} from '../theme';
import {Sheet, Btn, ui, CloseButton} from './ui';

/* ─────────────── Picker ─────────────── */

export function ShotPicker({visible, onClose, onPick, bottomInset}: {
  visible: boolean; onClose: () => void; onPick: (s: Shot) => void; bottomInset: number;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Shot Guide" subtitle="Pick a cinematic move — the app coaches you live" bottomInset={bottomInset}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {SHOTS.map(s => (
          <Pressable key={s.id} onPress={() => onPick(s)} style={({pressed}) => [p.card, pressed && {opacity: 0.75}]}>
            <View style={p.cueBadge}><Text style={p.cueText}>{CUE_GLYPH[s.cue]}</Text></View>
            <View style={{flex: 1}}>
              <View style={p.nameRow}>
                <Text style={p.name}>{s.name}</Text>
                <Text style={[p.level, s.level === 'Pro' && {color: theme.rec}, s.level === 'Medium' && {color: theme.accent}]}>{s.level.toUpperCase()}</Text>
              </View>
              <Text style={p.summary}>{s.summary}</Text>
              <Text style={p.why}>{s.why}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

// Plain text arrows only (no emoji-presentation characters).
const CUE_GLYPH: Record<Shot['cue'], string> = {
  forward: '↑', backward: '↓', left: '←', right: '→', up: '↑', down: '↓', orbit: '↻', still: '+', whip: '→',
};

/* ─────────────── Live coaching overlay ─────────────── */

type Phase = 'setup' | 'countdown' | 'take' | 'done';
type Kind = 'pace' | 'speed' | 'steady' | 'roll';
interface Score {stability: number; pace: number | null; level: number | null; peak: number}

const smoother = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
const wrap = (d: number) => ((d + 540) % 360) - 180;

/** What the tracker shows for a shot. */
function kindOf(shot: Shot): Kind {
  const m = shot.metric;
  if (m.kind === 'roll') return 'roll';
  if (m.kind === 'pan' && m.min >= 100) return 'speed';
  if (m.kind === 'pan' || m.kind === 'tilt') return 'pace';
  return 'steady';
}

export function ShotGuideOverlay({shot, recording, onToggleRecord, onZoom, zoom, maxZoom, onExit}: {
  shot: Shot;
  recording: boolean;
  onToggleRecord: () => void;
  onZoom: (target: number, ms: number) => void;
  zoom: number;
  maxZoom: number;
  onExit: () => void;
}) {
  const kind = kindOf(shot);
  const m = shot.metric;
  // Planned total move for pace shots: middle of the target speed range over the take (eased start/stop).
  const targetDeg = m.kind === 'pan' || m.kind === 'tilt' ? ((m.min + m.max) / 2) * shot.durationSec * 0.85 : 0;
  const steadyMax = m.kind === 'steady' ? m.max : m.kind === 'roll' ? 12 : 20;

  const [phase, setPhase] = useState<Phase>('setup');
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState({progress: 0, rateX: 0, rateY: 0, shake: 0, roll: 0, speed: 0});
  const [score, setScore] = useState<Score | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const startedRecordingRef = useRef(false);
  const phaseRef = useRef<Phase>('setup'); phaseRef.current = phase;
  const takeStart = useRef(0);
  const acc = useRef({progress: 0, samples: 0, stable: 0, paceN: 0, paceOk: 0, levelN: 0, levelOk: 0, peak: 0});

  // ── live tracking from the motion sensor (20 Hz) ──
  useEffect(() => {
    let prev: {yaw?: number; pitch: number; roll: number; t: number} | null = null;
    let rx = 0, ry = 0, sp = 0;
    const sub = subscribeHorizon(r => {
      const now = r.timestampMs ?? Date.now();
      if (prev && now > prev.t) {
        const dt = Math.min(0.25, (now - prev.t) / 1000);
        const dyaw = r.yawDegrees != null && prev.yaw != null ? wrap(r.yawDegrees - prev.yaw) : 0;
        const dpitch = r.pitchDegrees - prev.pitch;
        rx = rx * 0.6 + (dyaw / dt) * 0.4;
        ry = ry * 0.6 + (dpitch / dt) * 0.4;
        const moveRate = m.kind === 'tilt' ? Math.abs(ry) : Math.abs(rx);
        sp = sp * 0.6 + moveRate * 0.4;
        const a = acc.current;
        if (phaseRef.current === 'take') {
          a.progress += Math.abs(m.kind === 'tilt' ? dpitch : dyaw);
          a.samples++;
          // shake = rotation on the axes the shot is NOT meant to move on
          const shake = kind === 'pace' ? (m.kind === 'tilt' ? Math.abs(rx) : Math.abs(ry)) : Math.hypot(rx, ry);
          if (shake <= steadyMax) a.stable++;
          if (kind === 'pace') {
            const t = (Date.now() - takeStart.current) / 1000 / shot.durationSec;
            const ideal = smoother(t) * targetDeg;
            a.paceN++;
            if (Math.abs(a.progress - ideal) <= Math.max(6, targetDeg * 0.25)) a.paceOk++;
          }
          if (kind !== 'roll') { a.levelN++; if (Math.abs(r.rollDegrees) <= 3) a.levelOk++; }
          if (kind === 'roll') { a.levelN++; const ar = Math.abs(r.rollDegrees); if (m.kind === 'roll' && ar >= m.min && ar <= m.max) a.levelOk++; }
          a.peak = Math.max(a.peak, sp);
        }
        setLive({
          progress: acc.current.progress,
          rateX: rx, rateY: ry,
          shake: kind === 'pace' ? (m.kind === 'tilt' ? Math.abs(rx) : Math.abs(ry)) : Math.hypot(rx, ry),
          roll: r.rollDegrees, speed: sp,
        });
      }
      prev = {yaw: r.yawDegrees, pitch: r.pitchDegrees, roll: r.rollDegrees, t: now};
    });
    return () => sub.remove();
  }, [shot, kind, m, steadyMax, targetDeg]);

  // ── animated direction cue (plain shapes, no glyphs) ──
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, {toValue: 1, duration: 1400, easing: Easing.inOut(Easing.cubic), useNativeDriver: true}));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => () => clearTimers(), []);

  const finish = () => {
    const a = acc.current;
    setScore({
      stability: a.samples ? a.stable / a.samples : 1,
      pace: kind === 'pace' && a.paceN ? a.paceOk / a.paceN : kind === 'speed' && m.kind === 'pan' ? Math.min(1, a.peak / m.min) : null,
      level: a.levelN ? a.levelOk / a.levelN : null,
      peak: a.peak,
    });
    setPhase('done');
  };

  const startTake = () => {
    clearTimers();
    setScore(null);
    setPhase('countdown');
    setCount(3);
    [2, 1].forEach((n, i) => timers.current.push(setTimeout(() => setCount(n), (i + 1) * 1000)));
    timers.current.push(setTimeout(() => {
      acc.current = {progress: 0, samples: 0, stable: 0, paceN: 0, paceOk: 0, levelN: 0, levelOk: 0, peak: 0};
      takeStart.current = Date.now();
      setPhase('take');
      setElapsed(0);
      if (!recording) { startedRecordingRef.current = true; onToggleRecord(); }
      if (shot.zoom) onZoom(Math.min(maxZoom, zoom * shot.zoom.factor), shot.durationSec * 1000);
      const tick = () => {
        const e = (Date.now() - takeStart.current) / 1000;
        setElapsed(Math.min(e, shot.durationSec));
        if (e < shot.durationSec) timers.current.push(setTimeout(tick, 100));
        else {
          if (startedRecordingRef.current) { startedRecordingRef.current = false; onToggleRecord(); }
          finish();
        }
      };
      tick();
    }, 3000));
  };
  const cancel = () => {
    clearTimers();
    if (phase === 'take' && startedRecordingRef.current) { startedRecordingRef.current = false; onToggleRecord(); }
    setPhase('setup');
  };

  const steps = shot.steps;
  const stepIdx = phase === 'take' ? Math.min(steps.length - 1, Math.floor((elapsed / shot.durationSec) * steps.length)) : 0;
  const t = elapsed / shot.durationSec;
  const ideal = smoother(t) * targetDeg;

  // ── coaching line, computed from what the sensor sees right now ──
  let coach: {text: string; good: boolean} | null = null;
  if (phase === 'take') {
    if (kind === 'pace') {
      const tol = Math.max(6, targetDeg * 0.25);
      const diff = live.progress - ideal;
      coach = live.shake > steadyMax * 1.5 ? {text: 'Keep it level, only turn', good: false}
        : diff < -tol ? {text: m.kind === 'tilt' ? 'Tilt a little faster' : 'Turn a little faster', good: false}
        : diff > tol ? {text: 'Slow down', good: false} : {text: 'On pace', good: true};
    } else if (kind === 'speed') {
      coach = m.kind === 'pan' && live.speed >= m.min ? {text: 'Fast enough', good: true} : {text: 'Snap it faster', good: false};
    } else if (kind === 'roll') {
      const ar = Math.abs(live.roll);
      coach = m.kind === 'roll' && ar < m.min ? {text: 'Tilt the phone more', good: false}
        : m.kind === 'roll' && ar > m.max ? {text: 'A little less tilt', good: false} : {text: 'Hold that angle', good: true};
    } else {
      coach = live.shake <= steadyMax ? {text: 'Smooth', good: true} : live.shake <= steadyMax * 2 ? {text: 'A bit shaky, soften your steps', good: false}
        : {text: 'Too shaky, slow down', good: false};
    }
  }

  const instruction = phase === 'setup' ? shot.setup.join('  ') :
    phase === 'countdown' ? 'Get into position. Recording starts on 0.' :
    phase === 'take' ? steps[stepIdx] : '';
  const nextStep = phase === 'take' && stepIdx < steps.length - 1 ? steps[stepIdx + 1] : null;

  return (
    <View style={o.root} pointerEvents="box-none">
      <View style={o.card}>
        <View style={o.cardHead}>
          <Text style={o.kicker}>SHOT GUIDE</Text>
          <Text style={o.name}>{shot.name}</Text>
          {phase === 'take' && <Text style={o.stepCount}>STEP {stepIdx + 1}/{steps.length}</Text>}
          <CloseButton small onPress={() => { cancel(); onExit(); }} />
        </View>
        {phase !== 'done' && <Text style={o.instruction}>{instruction}</Text>}
        {nextStep && <Text style={o.next}>Next: {nextStep}</Text>}
        {phase === 'setup' && shot.tip ? <Text style={o.tip}>Tip: {shot.tip}</Text> : null}
        {phase === 'take' && (
          <View style={o.timeline}>
            {steps.map((_, i) => {
              const segStart = i / steps.length, segEnd = (i + 1) / steps.length;
              const fill = Math.max(0, Math.min(1, (t - segStart) / (segEnd - segStart)));
              return <View key={i} style={o.seg}><View style={[o.segFill, {width: `${fill * 100}%`}]} /></View>;
            })}
          </View>
        )}
      </View>

      <View style={o.center} pointerEvents="none">
        {phase === 'countdown' ? (
          <Text style={o.count}>{count}</Text>
        ) : phase === 'done' ? null : (
          <Tracker kind={kind} shot={shot} live={live} ideal={ideal} target={targetDeg} steadyMax={steadyMax} pulse={pulse} active={phase === 'take'} />
        )}
        {coach && <View style={[o.coach, {borderColor: coach.good ? theme.ok : theme.accent}]}>
          <View style={[o.coachDot, {backgroundColor: coach.good ? theme.ok : theme.accent}]} />
          <Text style={o.coachText}>{coach.text}</Text>
        </View>}
      </View>

      <View style={o.bottom}>
        {phase === 'done' && score && <ScoreCard shot={shot} score={score} kind={kind} />}
        <View style={o.actions}>
          {phase === 'setup' || phase === 'done' ? (
            <Btn variant="primary" grow label={phase === 'done' ? 'Record again' : `Record take · ${shot.durationSec}s`} onPress={startTake} />
          ) : (
            <Btn variant="danger" grow label="Stop" onPress={cancel} />
          )}
        </View>
      </View>
    </View>
  );
}

/** Live tracker: a pace rail (you vs. the ideal move), a speed gauge, a stability reticle or a roll gauge. */
function Tracker({kind, shot, live, ideal, target, steadyMax, pulse, active}: {
  kind: Kind; shot: Shot; live: {progress: number; rateX: number; rateY: number; shake: number; roll: number; speed: number};
  ideal: number; target: number; steadyMax: number; pulse: Animated.Value; active: boolean;
}) {
  const m = shot.metric;
  if (kind === 'pace') {
    const vertical = m.kind === 'tilt';
    const L = 240;
    const you = Math.min(1.1, target > 0 ? live.progress / target : 0);
    const ghost = target > 0 ? ideal / target : 0;
    const reverse = shot.cue === 'left';
    const pos = (f: number) => (reverse ? 1 - f : f) * L;
    const along = (f: number) => (vertical ? {bottom: f * L - 9, left: 11} : {left: pos(f) - 9, top: 11});
    const arrowShift = pulse.interpolate({inputRange: [0, 1], outputRange: [0, 14]});
    return (
      <View style={{alignItems: 'center', gap: 10}}>
        <View style={[vertical ? {width: 40, height: L} : {width: L, height: 40}]}>
          <View style={[o.rail, vertical ? {left: 18, top: 0, bottom: 0, width: 4} : {top: 18, left: 0, right: 0, height: 4}]} />
          <View style={[o.railFill, vertical ? {left: 18, bottom: 0, width: 4, height: Math.min(1, you) * L}
            : {top: 18, height: 4, width: Math.min(1, you) * L, ...(reverse ? {right: 0} : {left: 0})}]} />
          <View style={[o.endTick, vertical ? {top: -2, left: 8, width: 24, height: 3} : {[reverse ? 'left' : 'right']: -2, top: 8, width: 3, height: 24} as any]} />
          {active && <View style={[o.ghost, along(ghost)]} />}
          <View style={[o.you, along(Math.min(1, you))]} />
        </View>
        <View style={o.legend}>
          <View style={o.legendItem}><View style={[o.legendDot, {backgroundColor: theme.accent}]} /><Text style={o.legendText}>You</Text></View>
          <View style={o.legendItem}><View style={[o.legendDot, o.legendGhost]} /><Text style={o.legendText}>Ideal pace</Text></View>
          <Text style={o.legendText}>{Math.round(live.progress)}° of {Math.round(target)}°</Text>
        </View>
        {!active && (
          <Animated.View style={{transform: [vertical ? {translateY: Animated.multiply(arrowShift, -1)} : {translateX: reverse ? Animated.multiply(arrowShift, -1) : arrowShift}]}}>
            <Arrow dir={vertical ? 'up' : reverse ? 'left' : 'right'} />
          </Animated.View>
        )}
      </View>
    );
  }
  if (kind === 'speed' && m.kind === 'pan') {
    const scale = 400;
    return (
      <View style={[o.gaugeBox]}>
        <Text style={o.gaugeLabel}>SNAP SPEED</Text>
        <View style={o.track}>
          <View style={[o.zone, {left: `${(m.min / scale) * 100}%`, right: 0}]} />
          <View style={[o.marker, {left: `${Math.min(1, live.speed / scale) * 100}%`, backgroundColor: live.speed >= m.min ? theme.ok : theme.accent}]} />
        </View>
        <Text style={o.gaugeValue}>{Math.round(live.speed)}°/s  ·  aim for {m.min}+</Text>
      </View>
    );
  }
  if (kind === 'roll' && m.kind === 'roll') {
    const ar = Math.abs(live.roll);
    const good = ar >= m.min && ar <= m.max;
    return (
      <View style={{alignItems: 'center', gap: 10}}>
        <View style={o.rollBox}>
          <View style={[o.rollTarget, {transform: [{rotate: `${(m.min + m.max) / 2}deg`}]}]} />
          <View style={[o.rollTarget, {transform: [{rotate: `${-(m.min + m.max) / 2}deg`}]}]} />
          <View style={[o.rollLine, {backgroundColor: good ? theme.ok : theme.accent, transform: [{rotate: `${-live.roll}deg`}]}]} />
        </View>
        <Text style={o.gaugeValue}>{Math.round(ar)}°  ·  target {m.min}–{m.max}°</Text>
      </View>
    );
  }
  // steady: reticle — the dot shows rotation shake; keep it inside the ring. The line shows level.
  const R = 54;
  const k = R / Math.max(1, steadyMax);
  const dx = Math.max(-R * 1.6, Math.min(R * 1.6, live.rateX * k));
  const dy = Math.max(-R * 1.6, Math.min(R * 1.6, -live.rateY * k));
  const inside = live.shake <= steadyMax;
  const level = Math.abs(live.roll) <= 2;
  return (
    <View style={{alignItems: 'center'}}>
      <View style={o.reticle}>
        <View style={[o.ring, {borderColor: inside ? theme.ok : theme.accent}]} />
        <View style={[o.levelLine, {backgroundColor: level ? theme.ok : 'rgba(255,255,255,0.7)', transform: [{rotate: `${-live.roll}deg`}]}]} />
        <View style={[o.shakeDot, {transform: [{translateX: dx}, {translateY: dy}], backgroundColor: inside ? theme.ok : theme.accent}]} />
      </View>
      {!active && (shot.cue === 'forward' || shot.cue === 'backward' || shot.cue === 'right') && (
        <Animated.View style={{marginTop: 8, transform: [shot.cue === 'right'
          ? {translateX: pulse.interpolate({inputRange: [0, 1], outputRange: [0, 14]})}
          : {scale: pulse.interpolate({inputRange: [0, 1], outputRange: shot.cue === 'forward' ? [0.85, 1.15] : [1.15, 0.85]})}]}}>
          <Arrow dir={shot.cue === 'right' ? 'right' : shot.cue === 'forward' ? 'up' : 'down'} />
        </Animated.View>
      )}
      <Text style={o.gaugeValue}>
        {shot.cue === 'forward' ? 'Walk towards the subject' : shot.cue === 'backward' ? 'Walk backwards slowly' : shot.cue === 'right' ? 'Move sideways with the subject' : 'Hold perfectly still'}
        {'  ·  '}keep the dot in the ring
      </Text>
    </View>
  );
}

/** Drawn chevron (no text glyphs). */
function Arrow({dir}: {dir: 'up' | 'down' | 'left' | 'right'}) {
  const rot = {up: '0deg', right: '90deg', down: '180deg', left: '270deg'}[dir];
  return (
    <View style={{width: 44, height: 44, alignItems: 'center', justifyContent: 'center', transform: [{rotate: rot}]}}>
      <View style={o.chev} />
    </View>
  );
}

function ScoreCard({shot, score, kind}: {shot: Shot; score: Score; kind: Kind}) {
  const rows: Array<{label: string; v: number}> = [{label: 'Smoothness', v: score.stability}];
  if (score.pace != null) rows.push({label: kind === 'speed' ? 'Snap speed' : 'Pace', v: score.pace});
  if (score.level != null) rows.push({label: kind === 'roll' ? 'Angle held' : 'Level horizon', v: score.level});
  const overall = rows.reduce((a, r) => a + r.v, 0) / rows.length;
  const worst = rows.reduce((a, r) => (r.v < a.v ? r : a), rows[0]);
  const verdict = overall >= 0.85 ? 'Cinematic take' : overall >= 0.65 ? 'Good take' : 'Keep practising';
  const tips: Record<string, string> = {
    Smoothness: 'Bend your knees, tuck your elbows and move slower: the phone should glide.',
    Pace: 'Follow the outlined marker: start slowly, keep an even speed, ease out at the end.',
    'Snap speed': 'Flick your wrist harder: the blur is what hides the cut.',
    'Level horizon': 'Watch the line in the middle: keep it straight while you move.',
    'Angle held': 'Find the angle first, then lock your wrist before recording.',
  };
  return (
    <View style={o.scoreCard}>
      <View style={o.cardHead}>
        <Text style={o.scoreTitle}>{verdict}</Text>
        <Text style={o.scoreBig}>{Math.round(overall * 100)}</Text>
      </View>
      {rows.map(r => (
        <View key={r.label} style={o.scoreRow}>
          <Text style={o.scoreLabel}>{r.label}</Text>
          <View style={o.scoreTrack}><View style={[o.scoreFill, {width: `${Math.round(r.v * 100)}%`, backgroundColor: r.v >= 0.8 ? theme.ok : theme.accent}]} /></View>
          <Text style={o.scorePct}>{Math.round(r.v * 100)}%</Text>
        </View>
      ))}
      {worst.v < 0.85 && <Text style={o.tip}>{tips[worst.label] ?? shot.tip}</Text>}
      <Text style={o.saved}>The take was saved to your media.</Text>
    </View>
  );
}

const p = StyleSheet.create({
  backdrop: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)'},
  sheet: {position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '86%', backgroundColor: theme.surface,
    borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.lineStrong},
  grabber: {alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: theme.lineStrong, marginTop: 8, marginBottom: 10},
  header: {flexDirection: 'row', alignItems: 'center', marginBottom: 10},
  title: {color: theme.text, fontSize: 20, fontWeight: '800'},
  subtitle: {color: theme.textDim, fontSize: 12, marginTop: 2},
  close: {width: 34, height: 34, borderRadius: 17, backgroundColor: theme.surface3, alignItems: 'center', justifyContent: 'center'},
  closeText: {color: theme.text, fontSize: 14, fontWeight: '800'},
  card: {flexDirection: 'row', gap: 12, backgroundColor: theme.surface2, borderRadius: theme.radius, padding: 12, marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line},
  cueBadge: {width: 44, height: 44, borderRadius: 12, backgroundColor: theme.primarySoft, alignItems: 'center', justifyContent: 'center'},
  cueText: {color: theme.accent, fontSize: 22, fontWeight: '800'},
  nameRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  name: {color: theme.text, fontSize: 15, fontWeight: '700'},
  level: {color: theme.ok, fontSize: 10, fontWeight: '800', letterSpacing: 0.8},
  summary: {color: theme.textDim, fontSize: 12.5, marginTop: 3},
  why: {color: theme.textFaint, fontSize: 11.5, marginTop: 3, fontStyle: 'italic'},
});

const o = StyleSheet.create({
  root: {...StyleSheet.absoluteFillObject, zIndex: 35, justifyContent: 'space-between', padding: 8},
  card: {...ui.panel, marginTop: 52, gap: 4},
  cardHead: {flexDirection: 'row', alignItems: 'center', gap: 8},
  kicker: {color: theme.accent, fontSize: 9, fontWeight: '800', letterSpacing: 1.2},
  name: {flex: 1, color: theme.text, fontSize: 14, fontWeight: '800'},
  stepCount: {color: theme.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 1},
  instruction: {color: theme.text, fontSize: 15, fontWeight: '700', marginTop: 5, lineHeight: 20},
  next: {color: theme.textFaint, fontSize: 12, marginTop: 2},
  tip: {color: theme.textDim, fontSize: 11.5, marginTop: 4, fontStyle: 'italic'},
  timeline: {flexDirection: 'row', gap: 4, marginTop: 8},
  seg: {flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden'},
  segFill: {height: '100%', backgroundColor: theme.rec},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 14},
  count: {color: '#FFFFFF', fontSize: 96, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 10},
  coach: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(14,14,16,0.9)', borderRadius: 18,
    paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1},
  coachDot: {width: 8, height: 8, borderRadius: 4},
  coachText: {color: theme.text, fontSize: 14, fontWeight: '800'},
  rail: {position: 'absolute', borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)'},
  railFill: {position: 'absolute', borderRadius: 2, backgroundColor: theme.accent},
  endTick: {position: 'absolute', backgroundColor: '#fff', borderRadius: 1.5},
  ghost: {position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#fff', backgroundColor: 'rgba(0,0,0,0.25)'},
  you: {position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: theme.accent, borderWidth: 2, borderColor: '#000'},
  legend: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(14,14,16,0.8)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5},
  legendItem: {flexDirection: 'row', alignItems: 'center', gap: 5},
  legendDot: {width: 10, height: 10, borderRadius: 5},
  legendGhost: {borderWidth: 2, borderColor: '#fff'},
  legendText: {color: theme.text, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums']},
  gaugeBox: {...ui.panel, width: 260, gap: 8},
  gaugeLabel: {color: theme.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1.2},
  gaugeValue: {color: theme.text, fontSize: 12, fontWeight: '700', marginTop: 8, backgroundColor: 'rgba(14,14,16,0.8)',
    borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, overflow: 'hidden', fontVariant: ['tabular-nums']},
  track: {height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'visible'},
  zone: {position: 'absolute', top: 0, bottom: 0, borderRadius: 4, backgroundColor: 'rgba(61, 220, 132, 0.35)'},
  marker: {position: 'absolute', top: -3, width: 4, height: 14, borderRadius: 2, marginLeft: -2},
  rollBox: {width: 200, height: 200, alignItems: 'center', justifyContent: 'center'},
  rollTarget: {position: 'absolute', width: 200, height: 2, backgroundColor: 'rgba(61, 220, 132, 0.45)'},
  rollLine: {position: 'absolute', width: 180, height: 3, borderRadius: 1.5},
  reticle: {width: 180, height: 180, alignItems: 'center', justifyContent: 'center'},
  ring: {position: 'absolute', width: 108, height: 108, borderRadius: 54, borderWidth: 2},
  levelLine: {position: 'absolute', width: 170, height: 2, borderRadius: 1},
  shakeDot: {width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#000'},
  chev: {width: 22, height: 22, borderLeftWidth: 4, borderTopWidth: 4, borderColor: theme.accent, transform: [{rotate: '45deg'}], marginTop: 10},
  bottom: {gap: 6},
  actions: {flexDirection: 'row'},
  scoreCard: {...ui.panel, gap: 6},
  scoreTitle: {flex: 1, color: theme.text, fontSize: 16, fontWeight: '800'},
  scoreBig: {color: theme.accent, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums']},
  scoreRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  scoreLabel: {width: 96, color: theme.textDim, fontSize: 12, fontWeight: '700'},
  scoreTrack: {flex: 1, height: 6, borderRadius: 3, backgroundColor: theme.surface3, overflow: 'hidden'},
  scoreFill: {height: 6, borderRadius: 3},
  scorePct: {width: 38, textAlign: 'right', color: theme.text, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums']},
  saved: {color: theme.textFaint, fontSize: 11},
});
