import {buildToneCurves} from '../camera/filterGrade';
import {FILTER_PRESETS, type FilterPreset} from '../camera/filterPresets';
import {CINEMA_LOG_PROFILES} from '../camera/logProfiles';

/** A freehand brush stroke. Points are 0..1 of the image (y down); size = radius as a fraction of width. */
export interface Stroke {p: number[]; size: number; soft: number; flow: number; erase: boolean}

export type CompKind = 'brush' | 'linear' | 'radial' | 'rect' | 'subject' | 'background' | 'sky' | 'curve' | 'image' | 'all';
/** How a component combines with the ones before it. */
export type CompMode = 'add' | 'sub' | 'int' | 'mul' | 'diff';
/** A picture imported for an image mask (stored privately by the native side). */
export interface MaskImageRef {id: string; w: number; h: number; uri: string}
/** One building block of a mask, combined in order (add = union, sub = cut out), like desktop editors. */
export interface MaskComp {
  kind: CompKind; mode: CompMode;
  /** Curve masks: closed smooth shape through these points (x, y pairs, 0..1). */
  pts?: number[];
  x: number; y: number; angle: number; rx: number; ry: number; rot: number; round: number; feather: number;
  strokes: Stroke[]; frameMs: number;
  /** Image masks only: the picture, which channel drives the mask, black / white points, invert. */
  img: MaskImageRef | null; channel: 'luma' | 'alpha'; lo: number; hi: number; inv: boolean;
}
/** A mask: components + an optional luminance / colour range refinement + its own local correction. */
export interface Mask {
  name: string; enabled: boolean; invert: boolean;
  comps: MaskComp[];
  range: {type: 'none' | 'luma' | 'color'; lo: number; hi: number; hue: number; width: number; feather: number};
  exposure: number; contrast: number; highlights: number; shadows: number;
  saturation: number; temperature: number; tint: number;
  /** Motion tracking: [ms, dx, dy, …] keyframes that move the mask with the subject (videos). */
  track?: number[];
}
export const MAX_MASKS = 4;

/** Crop / straighten / perspective / anamorphic desqueeze. Crop is in fractions of the corrected picture. */
export interface Geo {crop: {x: number; y: number; w: number; h: number}; angle: number; persH: number; persV: number; desqueeze: number; flipH: boolean; flipV: boolean}
export interface RemapSlot {on: boolean; from: number; range: number; to: number; sat: number; lum: number}

export type LutRef =
  | {kind: 'file'; id: string; name: string; intensity: number}
  | {kind: 'builtin'; id: string; name: string; intensity: number};

/** Everything a grade is. Plain JSON: stored in projects / presets, sent to the native engine. */
export interface Grade {
  input: string;
  /** Display transform used for LOG footage. */
  tone: 'filmic' | 'neutral' | 'clip';
  /** How colours outside Rec.709 are brought in. */
  gamutMap: 'soft' | 'clip';
  /** Photo working / output colour space. Display P3 is wider than sRGB (videos always use Rec.709). */
  outSpace: 'srgb' | 'p3';
  /** HDR-only controls, used by HDR video and Ultra HDR photo exports (and the HDR preview). */
  hdr: {highlights: number; sat: number; peak: number};
  exposure: number; temperature: number; tint: number;
  contrast: number; highlights: number; shadows: number; whites: number; blacks: number;
  saturation: number; vibrance: number; fade: number;
  lift: number[]; gamma: number[]; gain: number[]; offset: number[];
  curves: {m: number[]; r: number[]; g: number[]; b: number[]};
  hsl: {hue: number[]; sat: number[]; lum: number[]; den: number[]};
  split: {shHue: number; shSat: number; hiHue: number; hiSat: number; balance: number};
  qualifier: {enabled: boolean; hue: number; width: number; satMin: number; lumMin: number; lumMax: number; soft: number;
    hueShift: number; sat: number; exposure: number};
  technicolor: number; filmSat: number;
  /** Tone extras: brightness (gamma), midtones, dehaze, film-style contrast. */
  brightness: number; midtones: number; dehaze: number; filmContrast: number;
  /** DIR couplers (film colour separation). */
  dir: number;
  /** HDR zones: exposure in stops for black, shadow, dark, light, highlight, specular. */
  zones: number[];
  /** Log wheels: shadow / midtone / highlight colour offsets with movable range boundaries. */
  logWheels: {sh: number[]; mid: number[]; hi: number[]; lo: number; hiRange: number};
  /** Colour remap: move one colour family to another. */
  remap: RemapSlot[];
  /** Skin tones: even out, hue, saturation, brightness (skin only). */
  skin: {uniform: number; hue: number; sat: number; lum: number};
  /** Channel mixer: each output channel as a mix of the input R, G, B (identity rows = no change); mono = black & white. */
  mixer: {r: number[]; g: number[]; b: number[]; mono: boolean; keepLuma: boolean};
  /** Colour separation: amount (+ spreads hues away from the target, − washes them towards it) and the target hue (°). */
  sep: {amount: number; hue: number};
  /** Colour ranges: 8 rows (all, red, skin, yellow, green, cyan, blue, magenta) of [centre, hue, saturation, density, brightness]. */
  ranges: number[][];
  /** Film look builder: a film made from stock, format, print, scene light and lens filter, blended by amount. */
  filmb: FilmBuild;
  /** Shadow toe and highlight shoulder (film-style ends of the tone curve). */
  toe: number; shoulder: number;
  /** A film look laid over the grade, blended by amount (0..1). */
  look: {id: string; amount: number} | null;
  /** Colour mix: the six corners of the colour cube (R, G, B, C, M, Y), each moved towards its two neighbours (-1..1). */
  tetra: number[][];
  /** Film density (saturated colours deeper), bleach bypass amount, foliage (greens) hue / saturation / brightness. */
  density: number; bleach: number; bleachSat: number; bleachCon: number;
  foliage: {hue: number; sat: number; lum: number};
  /** Print film simulation. */
  print: {on: boolean; paper: 'matte' | 'neutral' | 'glossy'; tint: number; rolloff: number};
  /** Tools switched off (kept but not applied). */
  off: ToolId[];
  lut: LutRef | null;
  lut2: (LutRef & {kind: 'file'}) | null;
  fx: {vignette: number; grain: number; grainSize: number; grainRough: number; grainColor: number; halation: number; bloom: number; ca: number; distort: number;
    glow: number; soft: number; vhs: number; masks: Mask[];
    /** Black mist filter, skin smoothing, tape damage, TV signal. */
    mist: number; skinSmooth: number; tape: number; tv: number;
    /** Gate weave speed and frame jitter; CRT screen amount, curvature, scanline strength and count. */
    weaveSpeed: number; jitter: number; crt: number; crtCurve: number; crtScan: number; crtLines: number;
    /** Details (sharpen, clarity), gate weave, cinematic frame (bars to this width:height, 0 = off). */
    sharpen: number; clarity: number; weave: number; frame: number; structure: number;
    /** Vignette shape and halation / bloom spread and threshold. */
    vigMid: number; vigFeather: number; vigRound: number;
    halSize: number; halThresh: number; bloomSize: number; bloomThresh: number;
    /** Camcorder date / time stamp. */
    vcr: {on: boolean; text: string};
    /** Stabilisation strength and the analysed path id (videos). */
    stab: number; stabId: string;
    geo: Geo;
  };
}

const LIN = [0, 0.25, 0.5, 0.75, 1];
export const DEFAULT_GRADE: Grade = {
  input: 'standard',
  tone: 'filmic',
  gamutMap: 'soft',
  outSpace: 'srgb',
  hdr: {highlights: 0, sat: 0, peak: 1000},
  exposure: 0, temperature: 0, tint: 0,
  contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  saturation: 0, vibrance: 0, fade: 0,
  lift: [0, 0, 0, 0], gamma: [0, 0, 0, 0], gain: [0, 0, 0, 0], offset: [0, 0, 0, 0],
  curves: {m: [...LIN], r: [...LIN], g: [...LIN], b: [...LIN]},
  hsl: {hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0), den: Array(8).fill(0)},
  split: {shHue: 200, shSat: 0, hiHue: 35, hiSat: 0, balance: 0},
  qualifier: {enabled: false, hue: 25, width: 25, satMin: 0.15, lumMin: 0.1, lumMax: 0.95, soft: 0.5, hueShift: 0, sat: 0, exposure: 0},
  technicolor: 0, filmSat: 0,
  brightness: 0, midtones: 0, dehaze: 0, filmContrast: 0, dir: 0,
  zones: [0, 0, 0, 0, 0, 0],
  logWheels: {sh: [0, 0, 0, 0], mid: [0, 0, 0, 0], hi: [0, 0, 0, 0], lo: 0.33, hiRange: 0.6},
  remap: [
    {on: false, from: 120, range: 35, to: 75, sat: 0, lum: 0},
    {on: false, from: 210, range: 35, to: 185, sat: 0, lum: 0},
    {on: false, from: 30, range: 25, to: 22, sat: 0, lum: 0},
  ],
  skin: {uniform: 0, hue: 0, sat: 0, lum: 0},
  mixer: {r: [1, 0, 0], g: [0, 1, 0], b: [0, 0, 1], mono: false, keepLuma: false},
  sep: {amount: 0, hue: 25},
  ranges: Array.from({length: 8}, () => [0, 0, 0, 0, 0]),
  filmb: {on: false, stock: 'n250d', format: '35mm', print: 'none', light: 'match', filter: 'none', amount: 1, texture: false},
  toe: 0, shoulder: 0,
  look: null,
  tetra: [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]],
  density: 0, bleach: 0, bleachSat: 0.5, bleachCon: 1,
  foliage: {hue: 0, sat: 0, lum: 0},
  print: {on: false, paper: 'neutral', tint: 0, rolloff: 0.5},
  off: [],
  lut: null, lut2: null,
  fx: {vignette: 0, grain: 0, grainSize: 1, grainRough: 0.6, grainColor: 0.2, halation: 0, bloom: 0, ca: 0, distort: 0, glow: 0, soft: 0, vhs: 0, masks: [],
    mist: 0, skinSmooth: 0, tape: 0, tv: 0, weaveSpeed: 0.5, jitter: 0, crt: 0, crtCurve: 0.5, crtScan: 0.5, crtLines: 0.5, sharpen: 0, clarity: 0, weave: 0, frame: 0, structure: 0,
    vigMid: 0.5, vigFeather: 0.5, vigRound: 0, halSize: 1, halThresh: 0.5, bloomSize: 1, bloomThresh: 0.5, vcr: {on: false, text: 'PLAY ▶'}, stab: 0, stabId: '',
    geo: {crop: {x: 0, y: 0, w: 1, h: 1}, angle: 0, persH: 0, persV: 0, desqueeze: 1, flipH: false, flipV: false}},
};

export const cloneGrade = (g: Grade): Grade => JSON.parse(JSON.stringify(g));

export const newComp = (kind: CompKind, mode: CompMode = 'add', frameMs = 0): MaskComp => ({
  kind, mode, x: 0.5, y: kind === 'linear' ? 0.35 : 0.5, angle: 90,
  rx: kind === 'rect' ? 0.25 : kind === 'image' ? 0.5 : 0.28, ry: kind === 'rect' ? 0.18 : kind === 'image' ? 0.5 : 0.22,
  rot: 0, round: kind === 'image' ? 0 : 0.2, feather: kind === 'brush' || kind === 'image' ? 0 : 0.12, strokes: [], frameMs,
  img: null, channel: 'luma', lo: 0, hi: 1, inv: false,
  ...(kind === 'curve' ? {pts: [0.5, 0.25, 0.7, 0.4, 0.65, 0.72, 0.35, 0.72, 0.3, 0.4], feather: 0.1} : {}),
});

/** An image-mask component for a picture, stretched to fill the frame (move / scale / rotate it with the handles). */
export const newImageComp = (img: MaskImageRef, mode: CompMode = 'add'): MaskComp => ({...newComp('image', mode), img});

export const newMask = (kind: CompKind | 'luma' | 'color', index: number, frameMs = 0): Mask => ({
  name: `Mask ${index + 1}`, enabled: true, invert: false,
  comps: [newComp(kind === 'luma' || kind === 'color' ? 'all' : kind, 'add', frameMs)],
  range: {type: kind === 'luma' ? 'luma' : kind === 'color' ? 'color' : 'none', lo: 0.65, hi: 1, hue: 25, width: 25, feather: 0.08},
  exposure: kind === 'linear' ? -0.5 : 0, contrast: 0, highlights: 0, shadows: 0,
  saturation: 0, temperature: 0, tint: 0,
});

export const COMP_LABEL: Record<CompKind, string> = {
  brush: 'Brush', linear: 'Linear gradient', radial: 'Radial', rect: 'Rectangle', subject: 'Select subject (AI)', background: 'Background (AI)',
  sky: 'Sky', curve: 'Curve (pen)', image: 'Image mask', all: 'Whole image',
};

/** Upgrades grades saved by older versions (simple masks) to the current mask model. */
export function normalizeGrade(g: any): Grade {
  const out: Grade = {...cloneGrade(DEFAULT_GRADE), ...(g ?? {})};
  out.fx = {...DEFAULT_GRADE.fx, ...(g?.fx ?? {})};
  out.hdr = {...DEFAULT_GRADE.hdr, ...(g?.hdr ?? {})};
  out.logWheels = {...cloneGrade(DEFAULT_GRADE).logWheels, ...(g?.logWheels ?? {})};
  out.skin = {...DEFAULT_GRADE.skin, ...(g?.skin ?? {})};
  out.print = {...DEFAULT_GRADE.print, ...(g?.print ?? {})};
  out.mixer = {...cloneGrade(DEFAULT_GRADE).mixer, ...(g?.mixer ?? {})};
  out.sep = {...DEFAULT_GRADE.sep, ...(g?.sep ?? {})};
  out.ranges = Array.from({length: 8}, (_, k) => Array.from({length: 5}, (__, i) => Number(g?.ranges?.[k]?.[i] ?? 0)));
  out.filmb = {...DEFAULT_GRADE.filmb, ...(g?.filmb ?? {})};
  out.hsl = {...cloneGrade(DEFAULT_GRADE).hsl, ...(g?.hsl ?? {})};
  out.look = g?.look && typeof g.look.id === 'string' ? {id: g.look.id, amount: Number(g.look.amount ?? 1)} : null;
  out.foliage = {...DEFAULT_GRADE.foliage, ...(g?.foliage ?? {})};
  out.tetra = DEFAULT_GRADE.tetra.map((d, i) => (Array.isArray(g?.tetra?.[i]) ? [Number(g.tetra[i][0]) || 0, Number(g.tetra[i][1]) || 0] : [...d]));
  out.remap = DEFAULT_GRADE.remap.map((d, i) => ({...d, ...(g?.remap?.[i] ?? {})}));
  out.zones = DEFAULT_GRADE.zones.map((d, i) => (typeof g?.zones?.[i] === 'number' ? g.zones[i] : d));
  out.off = Array.isArray(g?.off) ? g.off : [];
  out.fx.vcr = {...DEFAULT_GRADE.fx.vcr, ...(g?.fx?.vcr ?? {})};
  out.fx.geo = {...cloneGrade(DEFAULT_GRADE).fx.geo, ...(g?.fx?.geo ?? {})};
  out.fx.masks = (out.fx.masks ?? []).slice(0, MAX_MASKS).map((m: any, i: number) => {
    if (m && Array.isArray(m.comps)) return {...newMask('brush', i), ...m, comps: m.comps.map((c: any) => ({...newComp(c.kind), ...c}))};
    const old = m ?? {};
    const kind: CompKind = old.type === 'linear' ? 'linear' : old.type === 'radial' ? 'radial' : 'all';
    const nm = newMask(kind, i);
    nm.comps = [{...newComp(kind), x: old.x ?? 0.5, y: old.y ?? 0.5, angle: old.angle ?? 90, rx: old.rx ?? 0.28, ry: old.ry ?? 0.22, feather: old.feather ?? 0.12}];
    if (old.type === 'luma') nm.range = {...nm.range, type: 'luma', lo: old.lo ?? 0.65, hi: old.hi ?? 1};
    return {...nm, invert: !!old.invert, exposure: old.exposure ?? 0, saturation: old.saturation ?? 0, temperature: old.temperature ?? 0, contrast: old.contrast ?? 0};
  });
  return out;
}

/** Inputs for the Colour Space Transform (LOG → Rec.709). */
export const INPUTS: Array<{value: string; label: string; group: string}> = [
  {value: 'standard', label: 'Rec.709 / normal', group: 'Standard'},
  ...CINEMA_LOG_PROFILES.map(p => ({value: `app:${p.nativeParams.logProfile}`, label: `CineCraft ${p.name}`, group: 'This app'})),
  {value: 'applelog', label: 'Apple Log', group: 'Cameras'},
  {value: 'slog3', label: 'Sony S-Log3 / SGamut3.Cine', group: 'Cameras'},
  {value: 'slog3_sg3', label: 'Sony S-Log3 / SGamut3', group: 'Cameras'},
  {value: 'logc3', label: 'ARRI LogC3', group: 'Cameras'},
  {value: 'logc4', label: 'ARRI LogC4', group: 'Cameras'},
  {value: 'vlog', label: 'Panasonic V-Log', group: 'Cameras'},
  {value: 'clog', label: 'Canon C-Log', group: 'Cameras'},
  {value: 'bmdfilm', label: 'Blackmagic Film (BMPCC)', group: 'Cameras'},
  {value: 'flog', label: 'Fujifilm F-Log', group: 'Cameras'},
  {value: 'flog2', label: 'Fujifilm F-Log2', group: 'Cameras'},
  {value: 'nlog', label: 'Nikon N-Log', group: 'Cameras'},
  {value: 'log3g10', label: 'RED Log3G10', group: 'Cameras'},
  {value: 'dlog', label: 'DJI D-Log', group: 'Drones & action'},
  {value: 'dlogm', label: 'DJI D-Log M (approx.)', group: 'Drones & action'},
  {value: 'ilog', label: 'Insta360 I-Log (approx.)', group: 'Drones & action'},
  {value: 'olog2', label: 'OPPO O-Log2 (approx.)', group: 'Drones & action'},
];

const neutralCurves = buildToneCurves({});
const curveCache = new Map<string, ReturnType<typeof buildToneCurves>>();
export const BUILTIN_LOOKS: FilterPreset[] = FILTER_PRESETS.filter(p => p.id !== 'original');

/** The JSON the native engine expects for a LUT slot. */
export function lutPayload(l: LutRef | null): object | null {
  if (!l) return null;
  if (l.kind === 'file') return {kind: 'file', id: l.id, intensity: l.intensity};
  const p = FILTER_PRESETS.find(f => f.id === l.id);
  if (!p) return null;
  let c = curveCache.get(p.id);
  if (!c) { c = buildToneCurves(p.grade); curveCache.set(p.id, c); }
  return {kind: 'builtin', curves: c, neutral: neutralCurves, effect: p.nativeParams.filterEffect, intensity: l.intensity};
}

/** Serialises a grade for the native side (resolves built-in looks to curves). */
/** What each switchable tool owns: switching a tool off resets these to their defaults in what the engine sees. */
const TOOL_RESET: Partial<Record<ToolId, (g: Grade, d: Grade) => Grade>> = {
  lut: g => ({...g, lut: null, lut2: null}),
  light: (g, d) => ({...g, exposure: d.exposure, contrast: d.contrast, highlights: d.highlights, shadows: d.shadows, whites: d.whites, blacks: d.blacks,
    brightness: d.brightness, midtones: d.midtones, filmContrast: d.filmContrast, toe: d.toe, shoulder: d.shoulder}),
  tone: (g, d) => ({...g, brightness: d.brightness, midtones: d.midtones, dehaze: d.dehaze, filmContrast: d.filmContrast}),
  wb: (g, d) => ({...g, temperature: d.temperature, tint: d.tint, saturation: d.saturation, vibrance: d.vibrance}),
  wheels: (g, d) => ({...g, lift: d.lift, gamma: d.gamma, gain: d.gain, offset: d.offset}),
  logwheels: (g, d) => ({...g, logWheels: d.logWheels}),
  zones: (g, d) => ({...g, zones: d.zones}),
  curves: (g, d) => ({...g, curves: d.curves}),
  hsl: (g, d) => ({...g, hsl: d.hsl}),
  remap: (g, d) => ({...g, remap: d.remap}),
  skin: (g, d) => ({...g, skin: d.skin, fx: {...g.fx, skinSmooth: 0}}),
  qualifier: (g, d) => ({...g, qualifier: d.qualifier}),
  split: (g, d) => ({...g, split: d.split}),
  masks: g => ({...g, fx: {...g.fx, masks: []}}),
  hdr: (g, d) => ({...g, hdr: d.hdr}),
  film: g => ({...g, technicolor: 0, filmSat: 0, fade: 0, dir: 0, density: 0, bleach: 0}),
  details: (g, d) => ({...g, dehaze: d.dehaze, fx: {...g.fx, sharpen: 0, clarity: 0, structure: 0}}),
  separation: (g, d) => ({...g, sep: d.sep}),
  filmlooks: g => ({...g, look: null}),
  ranges: (g, d) => ({...g, ranges: cloneGrade(d).ranges}),
  filmbuild: g => ({...g, filmb: {...g.filmb, on: false}}),
  mixer: (g, d) => ({...g, mixer: d.mixer}),
  colormix: (g, d) => ({...g, tetra: d.tetra}),
  foliage: (g, d) => ({...g, foliage: d.foliage}),
  frame: g => ({...g, fx: {...g.fx, frame: 0}}),
  print: (g, d) => ({...g, print: d.print}),
  grain: g => ({...g, fx: {...g.fx, grain: 0, weave: 0, jitter: 0}}),
  halation: g => ({...g, fx: {...g.fx, halation: 0, bloom: 0}}),
  lens: g => ({...g, fx: {...g.fx, ca: 0, distort: 0}}),
  glow: g => ({...g, fx: {...g.fx, glow: 0, soft: 0, mist: 0}}),
  vhs: (g, d) => ({...g, fx: {...g.fx, vhs: 0, tape: 0, tv: 0, crt: 0, vcr: d.fx.vcr}}),
  vignette: g => ({...g, fx: {...g.fx, vignette: 0}}),
  crop: (g, d) => ({...g, fx: {...g.fx, geo: d.fx.geo}}),
  stab: g => ({...g, fx: {...g.fx, stab: 0}}),
};
export const canSwitchOff = (t: ToolId) => !!TOOL_RESET[t];
/** Puts one tool back to its defaults (and switches it on again); everything else in the grade stays. */
export function resetTool(g: Grade, t: ToolId): Grade {
  const f = TOOL_RESET[t];
  return f ? {...f(g, cloneGrade(DEFAULT_GRADE)), off: g.off.filter(x => x !== t)} : g;
}
/** The grade as the engine should see it: tools that are switched off are reset. */
export type FilmBuild = {on: boolean; stock: string; format: string; print: string; light: string; filter: string; amount: number; texture: boolean};

type FilmStock = {id: string; name: string; note: string; kind: 'T' | 'D' | 'BW'; grain: number; hal: number; colour: (g: Grade) => void};
/** Our own film stocks, each built from the engine's tools. */
export const FILM_STOCKS: FilmStock[] = [
  {id: 'n500t', name: '500T', note: 'Fast night film', kind: 'T', grain: 1.3, hal: 0.55, colour: g => {
    g.contrast -= 0.05; g.shadows += 0.08; g.highlights -= 0.15; g.filmSat += 0.1; g.toe += 0.1; g.shoulder += 0.25;
    g.split = {shHue: 190, shSat: 0.3, hiHue: 32, hiSat: 0.22, balance: 0};
  }},
  {id: 'n250d', name: '250D', note: 'Soft daylight film', kind: 'D', grain: 1, hal: 0.3, colour: g => {
    g.contrast -= 0.08; g.highlights -= 0.2; g.saturation -= 0.12; g.filmSat += 0.18; g.shoulder += 0.3; g.temperature += 0.04;
    g.hsl = {...g.hsl, sat: g.hsl.sat.map((v, i) => v + [-0.05, 0, -0.1, -0.2, -0.05, 0, 0, 0][i]), hue: g.hsl.hue.map((v, i) => v + [0, 0, 0, 0.12, 0, 0, 0, 0][i])};
  }},
  {id: 'n50d', name: '50D', note: 'Fine, rich daylight film', kind: 'D', grain: 0.55, hal: 0.15, colour: g => {
    g.contrast += 0.08; g.vibrance += 0.12; g.filmSat += 0.15; g.dir += 0.25; g.shoulder += 0.2;
  }},
  {id: 'r100', name: '100R', note: 'Slide film: punchy, deep blacks', kind: 'D', grain: 0.7, hal: 0.1, colour: g => {
    g.contrast += 0.25; g.blacks -= 0.12; g.saturation += 0.18; g.density += 0.3; g.toe += 0.25; g.temperature -= 0.04;
  }},
  {id: 'p400', name: '400P', note: 'Pastel portrait film', kind: 'D', grain: 1.1, hal: 0.2, colour: g => {
    g.contrast -= 0.1; g.shadows += 0.12; g.saturation -= 0.15; g.fade += 0.1; g.temperature += 0.07;
    g.hsl = {...g.hsl, hue: g.hsl.hue.map((v, i) => v + [0, 0.08, 0, 0.15, 0, 0, 0, 0][i]), sat: g.hsl.sat.map((v, i) => v + [0, -0.1, -0.05, -0.25, 0, 0, 0, 0][i])};
  }},
  {id: 'm400', name: '400 Mono', note: 'Black-and-white film', kind: 'BW', grain: 1.3, hal: 0.2, colour: g => {
    g.saturation = -1; g.contrast += 0.2; g.toe += 0.15; g.mixer = {...g.mixer, r: [0.45, 0.45, 0.1], mono: true};
  }},
];
export const FILM_FORMATS = [
  {id: '8mm', name: '8mm', note: 'home movie', grain: 0.6, size: 2.2, soft: 0.25, weave: 0.55, jitter: 0.25, vignette: 0.4},
  {id: '16mm', name: '16mm', note: 'documentary', grain: 0.4, size: 1.5, soft: 0.1, weave: 0.25, jitter: 0, vignette: 0.2},
  {id: '35mm', name: '35mm', note: 'cinema', grain: 0.22, size: 1, soft: 0, weave: 0.08, jitter: 0, vignette: 0.1},
  {id: '65mm', name: '65mm', note: 'epic, fine', grain: 0.1, size: 0.7, soft: 0, weave: 0, jitter: 0, vignette: 0.05},
];
export const FILM_PRINTS = [{id: 'none', name: 'None'}, {id: 'neutral', name: 'Neutral'}, {id: 'warm', name: 'Warm'}, {id: 'cool', name: 'Cool'}, {id: 'matte', name: 'Matte'}];
export const FILM_LIGHTS = [{id: 'match', name: 'Matches film'}, {id: 'daylight', name: 'Daylight'}, {id: 'tungsten', name: 'Lamps'}];
export const FILM_FILTERS = [{id: 'none', name: 'None'}, {id: 'warm', name: 'Warm'}, {id: 'cool', name: 'Cool'}, {id: 'mist', name: 'Black mist'}, {id: 'diffuse', name: 'Diffusion'}];

/** Applies the film builder on top of the grade, blended by its amount. */
export function withFilmBuild(g: Grade): Grade {
  const b = g.filmb;
  if (!b?.on || b.amount <= 0) return g;
  const stock = FILM_STOCKS.find(x => x.id === b.stock) ?? FILM_STOCKS[1];
  const fmt = FILM_FORMATS.find(x => x.id === b.format) ?? FILM_FORMATS[2];
  const f = cloneGrade(g);
  if (!b.texture) {
    stock.colour(f);
    if (b.light === 'daylight' && stock.kind === 'T') f.temperature -= 0.3;
    if (b.light === 'tungsten' && stock.kind === 'D') f.temperature += 0.35;
    if (b.print !== 'none') f.print = {on: true, paper: b.print === 'matte' ? 'matte' : 'glossy', tint: b.print === 'warm' ? 0.3 : b.print === 'cool' ? -0.3 : 0, rolloff: 0.6};
    if (b.filter === 'warm') f.temperature += 0.15;
    if (b.filter === 'cool') f.temperature -= 0.15;
  }
  if (b.filter === 'mist') f.fx.mist = Math.min(1, f.fx.mist + 0.35);
  if (b.filter === 'diffuse') { f.fx.soft = Math.min(1, f.fx.soft + 0.2); f.fx.glow = Math.min(1, f.fx.glow + 0.15); }
  f.fx.grain = Math.min(1, f.fx.grain + fmt.grain * stock.grain);
  f.fx.grainSize = Math.max(f.fx.grainSize, fmt.size * (0.8 + 0.2 * stock.grain));
  f.fx.halation = Math.min(1, f.fx.halation + stock.hal);
  f.fx.soft = Math.min(1, f.fx.soft + fmt.soft);
  f.fx.weave = Math.min(1, f.fx.weave + fmt.weave);
  f.fx.jitter = Math.min(1, f.fx.jitter + fmt.jitter);
  f.fx.vignette = Math.min(1, f.fx.vignette + fmt.vignette);
  return blendDeep({...g}, f, Math.min(1, b.amount));
}

/** Blends every number of `a` towards `b` (strings / booleans switch at the half-way point). */
function blendDeep(a: any, b: any, t: number): any {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((x, i) => blendDeep(x, b[i], t));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
    const o: any = {...a};
    for (const k of Object.keys(b)) o[k] = k in a ? blendDeep(a[k], b[k], t) : b[k];
    return o;
  }
  return t >= 0.5 ? b : a;
}

/** The grade with its film look layer applied at the look's amount. */
export function withLook(g: Grade): Grade {
  const p = g.look && FILM_PRESETS.find(x => x.id === g.look!.id);
  if (!p || !g.look || g.look.amount <= 0) return g;
  const base: Grade = {...g, look: null};
  const full = p.apply(cloneGrade(base));
  return blendDeep(base, {...full, look: null, fx: {...full.fx, masks: base.fx.masks}}, Math.min(1, g.look.amount));
}

export function effectiveGrade(g: Grade, opts?: {noGeo?: boolean}): Grade {
  let out = g;
  for (const t of g.off ?? []) { const f = TOOL_RESET[t]; if (f) out = f(out, DEFAULT_GRADE); }
  out = withLook(out);
  out = withFilmBuild(out);
  // mask editing works on the plain source frame: no crop or stabilisation, so the handles line up with the picture
  if (opts?.noGeo) out = {...out, fx: {...out.fx, geo: DEFAULT_GRADE.fx.geo, stab: 0}};
  return out;
}

export function gradeJson(g0: Grade, extra?: {showMask?: number; noGeo?: boolean; rangeShow?: number}): string {
  const g = effectiveGrade(g0, {noGeo: extra?.noGeo});
  return JSON.stringify({
    ...g,
    rangeShow: extra?.rangeShow ?? -1,
    lut: lutPayload(g.lut),
    lut2: g.lut2 ? {kind: 'file', id: g.lut2.id, intensity: g.lut2.intensity} : null,
    fx: {...g.fx, showMask: extra?.showMask ?? -1, masks: g.fx.masks.map(m => ({
      ...m,
      comps: m.comps.map(c => (c.kind === 'brush' ? {kind: c.kind, mode: c.mode, strokes: c.strokes} : {...c, strokes: undefined})),
    }))},
  });
}

export function isDefault(g: Grade) { return JSON.stringify(g) === JSON.stringify(DEFAULT_GRADE); }

/** Film presets: original looks built from the engine's own tools (grade + texture). */
export const FILM_PRESETS: Array<{id: string; name: string; note: string; apply: (g: Grade) => Grade}> = [
  {id: 'tungsten', name: 'Tungsten 500', note: 'Night film: cool, glowing highlights, grain', apply: g => ({...g,
    temperature: -0.35, contrast: 0.15, shadows: 0.1, fade: 0.15, filmSat: 0.1,
    split: {shHue: 195, shSat: 0.45, hiHue: 30, hiSat: 0.3, balance: 0},
    fx: {...g.fx, halation: 0.55, grain: 0.35, grainSize: 1.2, vignette: 0.25}})},
  {id: 'daylight', name: 'Daylight 250', note: 'Warm, soft contrast daylight stock', apply: g => ({...g,
    temperature: 0.18, contrast: 0.08, highlights: -0.2, fade: 0.12, vibrance: 0.15, filmSat: 0.12,
    fx: {...g.fx, halation: 0.25, grain: 0.25, grainSize: 1, vignette: 0.15}})},
  {id: 'portrait', name: 'Portrait 160', note: 'Gentle skin, pastel colour', apply: g => ({...g,
    contrast: -0.05, highlights: -0.25, shadows: 0.15, saturation: -0.12, fade: 0.18, temperature: 0.08,
    hsl: {...g.hsl, sat: [0, -0.15, -0.1, -0.3, 0, 0, 0, 0], hue: [0, 0.1, 0, 0.15, 0, 0, 0, 0], lum: g.hsl.lum},
    fx: {...g.fx, grain: 0.18, halation: 0.15}})},
  {id: 'super8', name: 'Super 8', note: 'Home movie: warm, faded, grainy, wobbling frame', apply: g => ({...g,
    temperature: 0.22, contrast: 0.1, highlights: -0.15, fade: 0.3, saturation: -0.08, filmSat: 0.15, density: 0.25,
    split: {shHue: 25, shSat: 0.2, hiHue: 45, hiSat: 0.25, balance: 0},
    fx: {...g.fx, grain: 0.55, grainSize: 1.8, grainRough: 0.9, grainColor: 0.35, weave: 0.6, vignette: 0.45, halation: 0.3, soft: 0.2, frame: 4 / 3}})},
  {id: 'technicolor', name: '3-Strip', note: 'Saturated dye-transfer colour', apply: g => ({...g,
    technicolor: 0.75, contrast: 0.12, filmSat: 0.2, fx: {...g.fx, grain: 0.12, vignette: 0.2}})},
  {id: 'bleach', name: 'Bleach Bypass', note: 'Silver retained: harsh, desaturated', apply: g => ({...g,
    saturation: -0.5, contrast: 0.45, highlights: -0.15, blacks: -0.2, fx: {...g.fx, grain: 0.3, vignette: 0.3}})},
  {id: 'tealorange', name: 'Teal & Orange', note: 'Blockbuster complementary grade', apply: g => ({...g,
    contrast: 0.2, split: {shHue: 190, shSat: 0.6, hiHue: 28, hiSat: 0.45, balance: 0.1}, vibrance: 0.2,
    hsl: {...g.hsl, hue: [0, 0, 0, 0.3, 0.2, -0.15, 0, 0], sat: g.hsl.sat, lum: g.hsl.lum}})},
  {id: 'homemovie', name: 'Home Movie', note: 'Home movie: faded, warm, heavy grain', apply: g => ({...g,
    fade: 0.4, temperature: 0.3, contrast: 0.1, saturation: -0.1, filmSat: 0.15,
    fx: {...g.fx, grain: 0.7, grainSize: 2.2, vignette: 0.55, halation: 0.3, ca: 0.4, distort: 0.25}})},
  {id: 'noir', name: 'Noir', note: 'High-contrast black and white', apply: g => ({...g,
    saturation: -1, contrast: 0.5, blacks: -0.2, fx: {...g.fx, grain: 0.35, vignette: 0.45}})},
  {id: 'golden', name: 'Golden Hour', note: 'Warm sun, rich skin', apply: g => ({...g,
    temperature: 0.4, tint: 0.05, vibrance: 0.25, highlights: -0.15, fx: {...g.fx, bloom: 0.35, halation: 0.2}})},
  {id: 'matrix', name: 'Green Code', note: 'Green-tinted cyber thriller', apply: g => ({...g,
    tint: -0.4, contrast: 0.25, saturation: -0.25, split: {shHue: 140, shSat: 0.5, hiHue: 90, hiSat: 0.25, balance: 0}})},
  {id: 'vhs', name: 'Camcorder', note: 'Retro tape: soft, bleeding colour', apply: g => ({...g,
    saturation: 0.15, contrast: -0.1, fade: 0.25, fx: {...g.fx, ca: 1, grain: 0.45, grainSize: 2.5, bloom: 0.25, vignette: 0.3, vhs: 0.7, soft: 0.25}})},
  {id: 'clean', name: 'Clean Commercial', note: 'Bright, crisp, true colour', apply: g => ({...g,
    exposure: 0.15, contrast: 0.12, shadows: 0.15, highlights: -0.1, vibrance: 0.2})},
  // Cinema stock emulations: our own grades built from the engine's tools, in the spirit of each stock.
  {id: 'cine250d', name: 'Cine 250D', note: 'Soft, muted cinema negative with gentle greens', apply: g => ({...g,
    contrast: -0.12, highlights: -0.25, shadows: 0.12, saturation: -0.22, fade: 0.08, temperature: 0.04, filmSat: 0.2,
    split: {shHue: 175, shSat: 0.18, hiHue: 40, hiSat: 0.12, balance: 0},
    hsl: {...g.hsl, sat: [-0.1, -0.05, -0.15, -0.25, -0.1, -0.1, 0, 0], hue: [0, 0, 0, 0.12, 0, 0, 0, 0], lum: g.hsl.lum},
    fx: {...g.fx, grain: 0.15, grainSize: 0.9, halation: 0.12}})},
  {id: 'cine50d', name: 'Cine 50D', note: 'Clean daylight stock: fine grain, rich true colour (Vision3-style)', apply: g => ({...g,
    contrast: 0.08, highlights: -0.15, shadows: 0.05, vibrance: 0.18, temperature: 0.06, filmSat: 0.25,
    split: {shHue: 200, shSat: 0.1, hiHue: 35, hiSat: 0.12, balance: 0},
    fx: {...g.fx, grain: 0.08, grainSize: 0.7, halation: 0.1}})},
  {id: 'print2393', name: 'Print Film', note: 'Theatrical print look: deep blacks, warm skin, cool shadows (2393-style)', apply: g => ({...g,
    contrast: 0.3, blacks: -0.15, highlights: -0.1, saturation: 0.08, filmSat: 0.3, temperature: 0.05,
    curves: {...g.curves, m: [0, 0.2, 0.5, 0.8, 0.97]},
    split: {shHue: 190, shSat: 0.3, hiHue: 32, hiSat: 0.25, balance: -0.05},
    hsl: {...g.hsl, sat: [0.12, 0.05, -0.1, -0.15, -0.05, 0, 0, 0], hue: g.hsl.hue, lum: g.hsl.lum},
    fx: {...g.fx, halation: 0.18, vignette: 0.15}})},
  {id: 'negative', name: 'Film Negative', note: 'Uninverted colour negative with orange base', apply: g => ({...g,
    curves: {m: [0, 0.25, 0.5, 0.75, 1], r: [1, 0.8, 0.58, 0.38, 0.2], g: [0.85, 0.62, 0.42, 0.25, 0.1], b: [0.7, 0.48, 0.3, 0.16, 0.05]},
    contrast: -0.1, fx: {...g.fx, grain: 0.3, grainSize: 1.2}})},
  {id: 'grunge', name: 'Grunge', note: 'Dirty, crushed and desaturated with sick greens', apply: g => ({...g,
    contrast: 0.35, blacks: -0.25, saturation: -0.45, tint: -0.12, fade: 0.1,
    split: {shHue: 110, shSat: 0.35, hiHue: 55, hiSat: 0.2, balance: 0},
    fx: {...g.fx, grain: 0.55, grainSize: 1.8, vignette: 0.5, ca: 0.5, soft: 0.1}})},
  // More stock-inspired looks: our own grades, named by character rather than by brand.
  {id: 'soft400', name: 'Portrait 400', note: 'Pastel, airy portrait stock with soft greens and more grain', apply: g => ({...g,
    exposure: 0.1, contrast: -0.12, highlights: -0.3, shadows: 0.2, saturation: -0.15, fade: 0.14, temperature: 0.05, tint: 0.04,
    hsl: {...g.hsl, sat: [0, -0.1, -0.15, -0.35, -0.1, -0.05, 0, 0], hue: [0, 0.08, 0, 0.2, 0, 0, 0, 0], lum: [0, 0.05, 0, 0.1, 0, 0, 0, 0]},
    skin: {uniform: 0.3, hue: 0, sat: -0.05, lum: 0.1},
    fx: {...g.fx, grain: 0.28, grainSize: 1.2, halation: 0.12}})},
  {id: 'sunny200', name: 'Sunny 200', note: 'Warm consumer print film: sunny yellows, punchy blues', apply: g => ({...g,
    temperature: 0.22, contrast: 0.12, vibrance: 0.2, highlights: -0.1, filmSat: 0.2, dir: 0.3,
    hsl: {...g.hsl, sat: [0.05, 0.1, 0.2, 0, 0, 0.15, 0, 0], hue: [0, 0, -0.1, -0.15, 0, -0.05, 0, 0], lum: g.hsl.lum},
    print: {on: true, paper: 'glossy', tint: 0.3, rolloff: 0.6},
    fx: {...g.fx, grain: 0.25, grainSize: 1.1, vignette: 0.15}})},
  {id: 'vivid100', name: 'Vivid Slide 100', note: 'Slide film: deep blacks, saturated colour, clean whites', apply: g => ({...g,
    contrast: 0.3, blacks: -0.15, saturation: 0.25, filmSat: 0.3, dir: 0.5, filmContrast: 0.3, temperature: -0.04,
    fx: {...g.fx, grain: 0.08, grainSize: 0.7, vignette: 0.2}})},
  {id: 'richneg', name: 'Rich Negative', note: 'Cinema negative with strong colour separation and soft print roll-off', apply: g => ({...g,
    contrast: 0.05, highlights: -0.2, filmSat: 0.2, dir: 0.7,
    print: {on: true, paper: 'neutral', tint: 0.1, rolloff: 0.7},
    split: {shHue: 190, shSat: 0.15, hiHue: 38, hiSat: 0.12, balance: 0},
    fx: {...g.fx, grain: 0.15, grainSize: 1, halation: 0.18}})},
  {id: 'mattedream', name: 'Matte Dream', note: 'Matte paper print, lifted blacks and black-mist highlights', apply: g => ({...g,
    contrast: -0.1, dehaze: -0.2, fade: 0.1, temperature: 0.08,
    print: {on: true, paper: 'matte', tint: 0.2, rolloff: 0.8},
    fx: {...g.fx, mist: 0.45, grain: 0.18, halation: 0.15}})},
  {id: 'hazecut', name: 'Clear Air', note: 'Landscape: haze removed, rich skies, crisp detail', apply: g => ({...g,
    dehaze: 0.45, vibrance: 0.25, highlights: -0.2, shadows: 0.1,
    remap: g.remap.map((r, i) => (i === 1 ? {...r, on: true, from: 215, to: 205, sat: 0.2, lum: -0.1} : r))})},
];

/** Tool sections, grouped like a desktop grading app: Colour / Film / Effects. */
export type ToolId =
  | 'cst' | 'hdr' | 'lut' | 'light' | 'tone' | 'wb' | 'wheels' | 'logwheels' | 'zones' | 'curves' | 'hsl' | 'remap' | 'skin'
  | 'qualifier' | 'split' | 'masks' | 'details' | 'mixer' | 'separation' | 'ranges' | 'filmbuild'
  | 'filmlooks' | 'film' | 'colormix' | 'foliage' | 'print' | 'grain' | 'halation'
  | 'lens' | 'glow' | 'vhs' | 'vignette' | 'presets'
  | 'crop' | 'frame' | 'stab';

export const TOOL_GROUPS: Array<{id: string; label: string; tools: Array<{id: ToolId; label: string}>}> = [
  {id: 'color', label: 'Colour', tools: [
    {id: 'light', label: 'Light'}, {id: 'wb', label: 'White bal.'}, {id: 'lut', label: 'LUTs'}, {id: 'curves', label: 'Curves'},
    {id: 'hsl', label: 'HSL'}, {id: 'wheels', label: 'Wheels'}, {id: 'details', label: 'Details'}, {id: 'masks', label: 'Masks'},
    {id: 'split', label: 'Split tone'}, {id: 'logwheels', label: 'Tone wheels'}, {id: 'zones', label: 'HDR zones'},
    {id: 'ranges', label: 'Ranges'}, {id: 'mixer', label: 'Channel mix'}, {id: 'separation', label: 'Separation'}, {id: 'remap', label: 'Colour remap'}, {id: 'skin', label: 'Skin'}, {id: 'qualifier', label: 'Qualifier'},
    {id: 'cst', label: 'Colour mgmt'}, {id: 'hdr', label: 'HDR'},
  ]},
  {id: 'film', label: 'Film', tools: [
    {id: 'filmlooks', label: 'Film looks'}, {id: 'filmbuild', label: 'Film builder'}, {id: 'film', label: 'Film colour'}, {id: 'colormix', label: 'Colour mix'}, {id: 'foliage', label: 'Foliage'},
    {id: 'print', label: 'Print'}, {id: 'grain', label: 'Grain'}, {id: 'halation', label: 'Halation'},
  ]},
  {id: 'fx', label: 'Effects', tools: [
    {id: 'lens', label: 'Lens'}, {id: 'glow', label: 'Glow & mist'}, {id: 'vhs', label: 'Retro'}, {id: 'vignette', label: 'Vignette'},
    {id: 'presets', label: 'My looks'},
  ]},
  {id: 'frame', label: 'Frame', tools: [
    {id: 'crop', label: 'Crop & rotate'}, {id: 'frame', label: 'Cinema bars'}, {id: 'stab', label: 'Stabilise'},
  ]},
];

/** Plain-language help for every tool: what it does, and a tip for using it well. */
export const TOOL_INFO: Record<ToolId, {what: string; tip: string}> = {
  cst: {what: 'Tells the app how your footage was recorded. LOG footage looks flat and grey; choosing the right camera profile converts it to normal Rec.709 colour before any other tool runs.',
    tip: 'Set this first. If footage is already normal (not LOG), leave it on Rec.709.'},
  lut: {what: 'A LUT (look-up table) is a saved colour look. Import .cube or HaldCLUT files, or use the built-in looks. A second LUT slot lets you stack a creative look on top of a technical one.',
    tip: 'Lower the intensity to blend a strong LUT with your own grade.'},
  light: {what: 'Everything about brightness in one place. Exposure and contrast first; highlights and shadows recover detail at either end; whites and blacks set the end points. Fine tone: brightness lifts the mids without clipping, midtones moves only the middle greys, film contrast is a soft film S-curve, shadow toe deepens (or lifts) the darkest tones and highlight shoulder rolls the brightest ones off gently.',
    tip: 'Fix exposure here before you touch colour.'},
  wb: {what: 'White balance and saturation. Temperature moves blue ↔ amber, tint moves green ↔ magenta. Vibrance boosts muted colours more than already-strong ones.',
    tip: 'Make something white in the shot look neutral, then add warmth or coolness for mood.'},
  wheels: {what: 'Colour wheels like a desktop grading suite: Lift for shadows, Gamma for midtones, Gain for highlights, Offset for everything. Drag the dot to tint, the slider to brighten or darken.',
    tip: 'Small moves go a long way. A classic look is cool lift with warm gain.'},
  curves: {what: 'Tone curves give precise control of contrast and colour at every brightness level. The white curve changes brightness; red, green and blue curves change each channel.',
    tip: 'A gentle S-shape adds contrast. Raising the left end fades the blacks for a film look.'},
  hdr: {what: 'Grades the extra brightness of HDR video and Ultra HDR photos (the part above normal white). Highlights makes that range brighter or calmer, Highlight colour changes its saturation (HDR video), and Peak limits how bright highlights may get. Use "View in HDR" to see the result on this screen in real HDR.',
    tip: 'Only HDR sources have this range. Normal photos and SDR video are not changed by these sliders.'},
  hsl: {what: 'Change one colour family at a time: its hue (shift it), saturation (strength) and luminance (brightness).',
    tip: 'Pull orange towards red and lower blue saturation for natural-looking skin and skies.'},
  qualifier: {what: 'Selects pixels by colour, saturation and brightness, then corrects only those, like a secondary qualifier in pro software.',
    tip: 'Turn on the mask view while you narrow the selection, then switch it off to judge the result.'},
  split: {what: 'Split toning adds one colour to the shadows and another to the highlights. Balance moves the boundary between them.',
    tip: 'Teal shadows with warm highlights is the blockbuster look; keep the amounts low.'},
  masks: {what: 'Correct only part of the frame. Build a mask from a brush, linear, radial, rectangle or curve (pen) shapes, the AI subject or background, the sky, or a picture (image mask). Combine pieces with Add, Subtract, Intersect, Multiply or Difference, refine by brightness or colour, then apply its own correction. On video, Track makes a mask follow the subject.',
    tip: 'Use Show to see exactly what is selected. Track works best on a clear, textured area.'},
  details: {what: 'Sharpen brings out fine edges. Structure adds punch to fine texture (skin pores, bark, fabric). Clarity adds contrast to mid-sized detail (faces, clouds) without changing overall brightness; negative values soften. Dehaze cuts haze and fog (or adds it when negative).',
    tip: 'Sharpen a little for phone screens; heavy sharpening shows halos around edges.'},
  ranges: {what: 'Colour ranges adjust one family of colours at a time: reds, skin, yellows, greens, cyans, blues or magentas (or all of them). Each range fades softly into its neighbours. Centre moves which hues count as that colour; Hue turns them; Saturation and Density make them richer or paler (density also darkens, like film dye); Brightness lightens or darkens them without changing their colour. Show range greys out everything the range does not touch.',
    tip: 'Make a colour pop: lower its density a little and raise saturation. Undo a LUT that turned skin orange: pick Skin and turn Hue back.'},
  filmbuild: {what: 'Build a film look from its parts. Stock sets the colour and contrast of the film; Format sets how big the frame was (smaller = more grain, softness and weave); Print adds the look of a projected print; Scene light says what light it was shot in (a tungsten film in daylight goes blue, a daylight film under lamps goes orange); Lens filter adds a warm, cool or misty filter. Texture only keeps your colours and adds just grain, halation and weave.',
    tip: 'Start with 250D on 35mm, then try 16mm for a documentary feel or 8mm for a home movie.'},
  separation: {what: 'Colour separation builds contrast between colours. Pick a target colour (often skin): it stays where it is while every other hue moves further away from it, so the picture gets the clean complementary colour of a graded film. Negative values do the opposite and wash all colours towards the target, for a unified tint.',
    tip: 'Target skin (about 25°) and add a little: faces stay natural while backgrounds turn cooler and cleaner.'},
  mixer: {what: 'Builds each output channel from a mix of the red, green and blue input channels. Mono turns the picture black and white using the red row, so you choose how each colour turns grey, like a coloured filter on black-and-white film.',
    tip: 'For dramatic skies in black and white, raise red and lower blue in Mono.'},
  colormix: {what: 'Moves each of the six main colours (red, green, blue, cyan, magenta, yellow) towards its neighbours. Everything in between follows smoothly, so the colour palette shifts without hard edges.',
    tip: 'Push red slightly towards yellow and cyan towards blue for a classic cinema palette.'},
  foliage: {what: 'Changes only greens and yellow-greens: hue (towards olive/yellow or towards teal), saturation and brightness. Skin and sky stay as they are.',
    tip: 'Many film looks move greens towards olive and lower their saturation.'},
  frame: {what: 'Adds black cinema bars for a widescreen (or taller) shape, without cutting off the picture like a crop does.',
    tip: '2.39:1 is the classic widescreen cinema shape.'},
  filmlooks: {what: 'Ready-made film-inspired grades built from the tools in this app. Applying one sets several tools at once, which you can then fine-tune.',
    tip: 'Apply a stock, then adjust exposure and white balance for your shot.'},
  film: {what: 'Film-style colour response. Technicolor 3-strip recreates rich dye-transfer colour; film saturation shapes colour like film instead of digital; DIR couplers give the cleaner colour separation of film; density makes saturated colours deeper and darker, like film dyes; bleach bypass lays a black-and-white layer over the colour for a harsh, silvery look; fade lifts the blacks.',
    tip: 'A little film saturation helps digital footage feel less harsh.'},
  grain: {what: 'Adds film grain that moves frame to frame in video. Size sets how coarse it is, Emulsion turns even digital noise into film-like clumps that sit in the shadows and mids, and Colour grain gives each colour layer its own grain.',
    tip: 'Grain hides banding and makes heavy grades feel organic. Keep it subtle for phones.'},
  halation: {what: 'Halation is the red-orange glow film produces around bright highlights. Bloom spreads light from bright areas.',
    tip: 'Most visible on lights, windows and the sun. Pair with grain for a film look.'},
  lens: {what: 'The character of the lens. Pick a lens look to set everything at once, then fine-tune: chromatic aberration splits colour at the edges, distortion bends the frame (barrel or pincushion), softness and glow bloom the highlights, halation adds the red glow around bright edges, vignette darkens the corners.',
    tip: 'Small amounts add character; large amounts look like a cheap or broken lens.'},
  glow: {what: 'Glow lays a soft, light version of the image on top, like a diffusion filter. Softness reduces harsh detail. Black mist makes highlights bleed softly into the shadows and lifts the blacks, like a mist filter on a cinema lens.',
    tip: 'Great for portraits and night lights. Lower contrast in Light if it gets milky.'},
  vhs: {what: 'Retro video. Tape imitates VHS (colour smear, scanlines, wobble); Tape damage adds tearing, dropouts and head-switching noise; TV signal adds a ghost image, phosphor stripes and a rolling bar; CRT screen shows the picture on a curved tube with scanlines (Line count sets how fine they are); Date stamp burns in a camcorder-style date and time.',
    tip: 'Combine with grain and a soft vignette, or use the Camcorder film look as a start.'},
  vignette: {what: 'Darkens (or brightens, when negative) the edges of the frame to draw the eye to the centre.',
    tip: 'Keep it low enough that viewers do not notice it is there.'},
  tone: {what: 'More tone shaping. Brightness lifts or lowers the mids without clipping; Midtones changes only the middle greys; Dehaze cuts haze and fog (or adds it when negative); Film contrast is a film-style S-curve that keeps highlights soft.',
    tip: 'Dehaze is great for landscapes and windows; a little negative dehaze gives a dreamy look.'},
  logwheels: {what: 'Log-style colour wheels: tint the shadows, midtones and highlights separately, with movable boundaries between them, like a desktop grading suite\'s log mode. More precise than Lift / Gamma / Gain because each wheel only touches its own range.',
    tip: 'Move the Shadow / Highlight range sliders to choose exactly where each wheel works.'},
  zones: {what: 'HDR zones set exposure per brightness zone, measured in stops from mid grey: Black, Shadow, Dark, Light, Highlight and Specular. Each zone blends smoothly into the next.',
    tip: 'Lift Shadow and lower Highlight to fit a high-contrast scene without touching the mids.'},
  remap: {what: 'Colour remap moves one colour family to another hue, with its own saturation and brightness: turn green leaves golden, blue skies teal, or make orange skin warmer.',
    tip: 'Turn a slot on, pick the From colour, then drag To. Keep Range narrow to avoid touching skin.'},
  skin: {what: 'Skin editing. Even out makes blotchy or mixed skin colours more uniform; Hue / Saturation / Brightness change only skin tones; Smoothing softens skin texture while keeping edges (eyes, lips, hair) sharp.',
    tip: 'Small amounts look natural. Use Hue to fix skin that went too red or too yellow.'},
  print: {what: 'Print film simulation: how a print stock and paper would show your image. Paper sets the black level and contrast (matte = soft, glossy = deep blacks), Tint warms or cools the whites, Roll-off sets how gently highlights fade to white.',
    tip: 'Combine with a film look and grain for a printed, analogue finish.'},
  crop: {what: 'Crop, straighten and fix perspective. Pick an aspect ratio (including 2:1, 2.39:1 and 21:9), rotate with the straighten dial or Auto upright, correct converging lines with vertical / horizontal perspective, and unsqueeze anamorphic footage.',
    tip: 'The picture zooms in automatically so no empty corners appear. Guides help you compose.'},
  stab: {what: 'Stabilise (beta) smooths shaky handheld video. The clip is analysed once on your phone, then the camera path is smoothed and the frame zoomed in slightly to hide the moving edges.',
    tip: 'Works best on small shakes. Higher strength looks smoother but zooms in more.'},
  presets: {what: 'Your saved looks. Save the current grade to reuse it on other photos and videos, or export it as a .cube LUT for other apps.',
    tip: 'Save a look once per project so every clip matches.'},
};

export const HSL_BANDS = [
  {label: 'Red', color: '#FF4B4B'}, {label: 'Orange', color: '#FF9A3D'}, {label: 'Yellow', color: '#FFE14B'},
  {label: 'Green', color: '#4BD06A'}, {label: 'Aqua', color: '#3DD6D0'}, {label: 'Blue', color: '#3D7BFF'},
  {label: 'Purple', color: '#9B5BFF'}, {label: 'Magenta', color: '#FF4BC8'},
];
