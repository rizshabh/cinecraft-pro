import {buildToneCurves} from '../camera/filterGrade';
import {FILTER_PRESETS, type FilterPreset} from '../camera/filterPresets';
import {CINEMA_LOG_PROFILES} from '../camera/logProfiles';

/** A freehand brush stroke. Points are 0..1 of the image (y down); size = radius as a fraction of width. */
export interface Stroke {p: number[]; size: number; soft: number; flow: number; erase: boolean}

export type CompKind = 'brush' | 'linear' | 'radial' | 'rect' | 'subject' | 'image' | 'all';
/** A picture imported for an image mask (stored privately by the native side). */
export interface MaskImageRef {id: string; w: number; h: number; uri: string}
/** One building block of a mask, combined in order (add = union, sub = cut out), like desktop editors. */
export interface MaskComp {
  kind: CompKind; mode: 'add' | 'sub';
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
}
export const MAX_MASKS = 4;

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
  hsl: {hue: number[]; sat: number[]; lum: number[]};
  split: {shHue: number; shSat: number; hiHue: number; hiSat: number; balance: number};
  qualifier: {enabled: boolean; hue: number; width: number; satMin: number; lumMin: number; lumMax: number; soft: number;
    hueShift: number; sat: number; exposure: number};
  technicolor: number; filmSat: number;
  lut: LutRef | null;
  lut2: (LutRef & {kind: 'file'}) | null;
  fx: {vignette: number; grain: number; grainSize: number; grainRough: number; grainColor: number; halation: number; bloom: number; ca: number; distort: number;
    glow: number; soft: number; vhs: number; masks: Mask[]};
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
  hsl: {hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0)},
  split: {shHue: 200, shSat: 0, hiHue: 35, hiSat: 0, balance: 0},
  qualifier: {enabled: false, hue: 25, width: 25, satMin: 0.15, lumMin: 0.1, lumMax: 0.95, soft: 0.5, hueShift: 0, sat: 0, exposure: 0},
  technicolor: 0, filmSat: 0,
  lut: null, lut2: null,
  fx: {vignette: 0, grain: 0, grainSize: 1, grainRough: 0.6, grainColor: 0.2, halation: 0, bloom: 0, ca: 0, distort: 0, glow: 0, soft: 0, vhs: 0, masks: []},
};

export const cloneGrade = (g: Grade): Grade => JSON.parse(JSON.stringify(g));

export const newComp = (kind: CompKind, mode: 'add' | 'sub' = 'add', frameMs = 0): MaskComp => ({
  kind, mode, x: 0.5, y: kind === 'linear' ? 0.35 : 0.5, angle: 90,
  rx: kind === 'rect' ? 0.25 : kind === 'image' ? 0.5 : 0.28, ry: kind === 'rect' ? 0.18 : kind === 'image' ? 0.5 : 0.22,
  rot: 0, round: kind === 'image' ? 0 : 0.2, feather: kind === 'brush' || kind === 'image' ? 0 : 0.12, strokes: [], frameMs,
  img: null, channel: 'luma', lo: 0, hi: 1, inv: false,
});

/** An image-mask component for a picture, stretched to fill the frame (move / scale / rotate it with the handles). */
export const newImageComp = (img: MaskImageRef, mode: 'add' | 'sub' = 'add'): MaskComp => ({...newComp('image', mode), img});

export const newMask = (kind: CompKind | 'luma' | 'color', index: number, frameMs = 0): Mask => ({
  name: `Mask ${index + 1}`, enabled: true, invert: false,
  comps: [newComp(kind === 'luma' || kind === 'color' ? 'all' : kind, 'add', frameMs)],
  range: {type: kind === 'luma' ? 'luma' : kind === 'color' ? 'color' : 'none', lo: 0.65, hi: 1, hue: 25, width: 25, feather: 0.08},
  exposure: kind === 'linear' ? -0.5 : 0, contrast: 0, highlights: 0, shadows: 0,
  saturation: 0, temperature: 0, tint: 0,
});

export const COMP_LABEL: Record<CompKind, string> = {
  brush: 'Brush', linear: 'Linear gradient', radial: 'Radial', rect: 'Rectangle', subject: 'Select subject (AI)', image: 'Image mask', all: 'Whole image',
};

/** Upgrades grades saved by older versions (simple masks) to the current mask model. */
export function normalizeGrade(g: any): Grade {
  const out: Grade = {...cloneGrade(DEFAULT_GRADE), ...(g ?? {})};
  out.fx = {...DEFAULT_GRADE.fx, ...(g?.fx ?? {})};
  out.hdr = {...DEFAULT_GRADE.hdr, ...(g?.hdr ?? {})};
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
export function gradeJson(g: Grade, extra?: {showMask?: number}): string {
  return JSON.stringify({
    ...g,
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
  {id: 'technicolor', name: '3-Strip', note: 'Saturated dye-transfer colour', apply: g => ({...g,
    technicolor: 0.75, contrast: 0.12, filmSat: 0.2, fx: {...g.fx, grain: 0.12, vignette: 0.2}})},
  {id: 'bleach', name: 'Bleach Bypass', note: 'Silver retained: harsh, desaturated', apply: g => ({...g,
    saturation: -0.5, contrast: 0.45, highlights: -0.15, blacks: -0.2, fx: {...g.fx, grain: 0.3, vignette: 0.3}})},
  {id: 'tealorange', name: 'Teal & Orange', note: 'Blockbuster complementary grade', apply: g => ({...g,
    contrast: 0.2, split: {shHue: 190, shSat: 0.6, hiHue: 28, hiSat: 0.45, balance: 0.1}, vibrance: 0.2,
    hsl: {...g.hsl, hue: [0, 0, 0, 0.3, 0.2, -0.15, 0, 0], sat: g.hsl.sat, lum: g.hsl.lum}})},
  {id: 'super8', name: 'Super 8', note: 'Home movie: faded, warm, heavy grain', apply: g => ({...g,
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
  {id: 'cine250d', name: 'Cine 250D', note: 'Soft, muted cinema negative with gentle greens (Eterna-style)', apply: g => ({...g,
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
];

/** Tool sections, grouped like a desktop grading app: Colour / Film / Effects. */
export type ToolId =
  | 'cst' | 'hdr' | 'lut' | 'light' | 'wb' | 'wheels' | 'curves' | 'hsl' | 'qualifier' | 'split' | 'masks'
  | 'filmlooks' | 'film' | 'grain' | 'halation'
  | 'lens' | 'glow' | 'vhs' | 'vignette' | 'presets';

export const TOOL_GROUPS: Array<{id: string; label: string; tools: Array<{id: ToolId; label: string}>}> = [
  {id: 'color', label: 'Colour', tools: [
    {id: 'cst', label: 'Colour mgmt'}, {id: 'lut', label: 'LUTs'}, {id: 'light', label: 'Light'}, {id: 'wb', label: 'White bal.'},
    {id: 'wheels', label: 'Wheels'}, {id: 'curves', label: 'Curves'}, {id: 'hsl', label: 'HSL'},
    {id: 'qualifier', label: 'Qualifier'}, {id: 'split', label: 'Split tone'}, {id: 'masks', label: 'Masks'}, {id: 'hdr', label: 'HDR'},
  ]},
  {id: 'film', label: 'Film', tools: [
    {id: 'filmlooks', label: 'Film looks'}, {id: 'film', label: 'Film colour'}, {id: 'grain', label: 'Grain'}, {id: 'halation', label: 'Halation'},
  ]},
  {id: 'fx', label: 'Effects', tools: [
    {id: 'lens', label: 'Lens'}, {id: 'glow', label: 'Glow'}, {id: 'vhs', label: 'Tape'}, {id: 'vignette', label: 'Vignette'},
    {id: 'presets', label: 'My looks'},
  ]},
];

/** Plain-language help for every tool: what it does, and a tip for using it well. */
export const TOOL_INFO: Record<ToolId, {what: string; tip: string}> = {
  cst: {what: 'Tells the app how your footage was recorded. LOG footage looks flat and grey; choosing the right camera profile converts it to normal Rec.709 colour before any other tool runs.',
    tip: 'Set this first. If footage is already normal (not LOG), leave it on Rec.709.'},
  lut: {what: 'A LUT (look-up table) is a saved colour look. Import .cube or HaldCLUT files, or use the built-in looks. A second LUT slot lets you stack a creative look on top of a technical one.',
    tip: 'Lower the intensity to blend a strong LUT with your own grade.'},
  light: {what: 'Overall brightness and contrast. Highlights and shadows recover detail at either end; whites and blacks set the brightest and darkest points.',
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
  masks: {what: 'Correct only part of the frame. Build a mask from a brush, linear, radial or rectangle shapes, the AI subject, or a picture (image mask). Refine by brightness or colour, then apply its own correction.',
    tip: 'Use Add and Subtract to combine pieces, and Show to see exactly what is selected.'},
  filmlooks: {what: 'Ready-made film-inspired grades built from the tools in this app. Applying one sets several tools at once, which you can then fine-tune.',
    tip: 'Apply a stock, then adjust exposure and white balance for your shot.'},
  film: {what: 'Film-style colour response. Technicolor 3-strip recreates rich dye-transfer colour; film saturation shapes colour like film instead of digital; fade lifts the blacks.',
    tip: 'A little film saturation helps digital footage feel less harsh.'},
  grain: {what: 'Adds film grain that moves frame to frame in video. Size sets how coarse it is, Emulsion turns even digital noise into film-like clumps that sit in the shadows and mids, and Colour grain gives each colour layer its own grain.',
    tip: 'Grain hides banding and makes heavy grades feel organic. Keep it subtle for phones.'},
  halation: {what: 'Halation is the red-orange glow film produces around bright highlights. Bloom spreads light from bright areas.',
    tip: 'Most visible on lights, windows and the sun. Pair with grain for a film look.'},
  lens: {what: 'The character of the lens. Pick a lens look to set everything at once, then fine-tune: chromatic aberration splits colour at the edges, distortion bends the frame (barrel or pincushion), softness and glow bloom the highlights, halation adds the red glow around bright edges, vignette darkens the corners.',
    tip: 'Small amounts add character; large amounts look like a cheap or broken lens.'},
  glow: {what: 'Glow lays a soft, light version of the image on top, like a diffusion filter. Softness reduces harsh detail and lifts the blacks a little, like a mist filter.',
    tip: 'Great for portraits and night lights. Lower contrast in Light if it gets milky.'},
  vhs: {what: 'Imitates video tape: colour smeared sideways, scanlines, a slightly unstable picture and a tinted tone.',
    tip: 'Combine with grain and a soft vignette, or use the Camcorder film look as a start.'},
  vignette: {what: 'Darkens (or brightens, when negative) the edges of the frame to draw the eye to the centre.',
    tip: 'Keep it low enough that viewers do not notice it is there.'},
  presets: {what: 'Your saved looks. Save the current grade to reuse it on other photos and videos, or export it as a .cube LUT for other apps.',
    tip: 'Save a look once per project so every clip matches.'},
};

export const HSL_BANDS = [
  {label: 'Red', color: '#FF4B4B'}, {label: 'Orange', color: '#FF9A3D'}, {label: 'Yellow', color: '#FFE14B'},
  {label: 'Green', color: '#4BD06A'}, {label: 'Aqua', color: '#3DD6D0'}, {label: 'Blue', color: '#3D7BFF'},
  {label: 'Purple', color: '#9B5BFF'}, {label: 'Magenta', color: '#FF4BC8'},
];
