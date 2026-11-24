/**
 * Filter grade engine: turns a FilterGrade description into per-channel tone
 * curves for the native camera pipeline, and into graded swatch colours for
 * the filter picker thumbnails.
 *
 * NOTE: recovered from the compiled Hermes bundle of the installed app
 * (2026-11-23 build). The original file name was not preserved.
 */

export type FilterEffect = 'none' | 'mono' | 'sepia';

export interface FilterGrade {
  /** Exposure offset in stops. */
  exposure?: number;
  /** Added to BASE_CONTRAST to drive the S-curve strength. */
  contrast?: number;
  /** Warm (+) / cool (-) white-balance shift. */
  temperature?: number;
  /** Magenta (+) / green (-) shift. */
  tint?: number;
  /** Per-channel [r, g, b] lift applied mostly to the shadows. */
  shadows?: [number, number, number];
  /** Per-channel [r, g, b] offset applied mostly to the highlights. */
  highlights?: [number, number, number];
  /** Raises the black point (matte look). */
  fade?: number;
  /** Lowers the white point (soft highlight roll-off). */
  rolloff?: number;
  /** Render in monochrome. */
  mono?: boolean;
}

export interface ToneCurves {
  r: number[];
  g: number[];
  b: number[];
}

export const BASE_CONTRAST = 0.18;
export const CURVE_POINTS = 48;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Reference colours (sky, skin, foliage, shadow) used for filter swatches. */
export const THUMBNAIL_SCENE = ['#7FA7D6', '#D9A688', '#5E8A4E', '#2E2A2B'];

export function srgbEncode(linear: number): number {
  const v = clamp01(linear);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function srgbDecode(encoded: number): number {
  const v = clamp01(encoded);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function sCurve(x: number, amount: number): number {
  return x + amount * (x * x * (3 - 2 * x) - x);
}

function channelGains(grade: FilterGrade): [number, number, number] {
  const temperature = grade.temperature ?? 0;
  const tint = grade.tint ?? 0;
  return [
    1 + 0.11 * temperature + 0.03 * tint,
    1 - 0.07 * tint,
    1 - 0.11 * temperature + 0.03 * tint,
  ];
}

/**
 * Grades one channel.
 * @param linear  linear-light input value 0..1
 * @param channel 0 = r, 1 = g, 2 = b
 * @returns sRGB-encoded output value 0..1
 */
export function gradeChannel(linear: number, channel: number, grade: FilterGrade): number {
  const gain = channelGains(grade)[channel] * Math.pow(2, grade.exposure ?? 0);
  const encoded = srgbEncode(linear * gain);
  const contrast = Math.max(-0.8, Math.min(1, BASE_CONTRAST + (grade.contrast ?? 0)));
  let y = sCurve(encoded, contrast);
  const inv = 1 - y;
  const sq = y * y;
  y += (grade.shadows?.[channel] ?? 0) * (inv * inv) + (grade.highlights?.[channel] ?? 0) * sq;
  const fade = grade.fade ?? 0;
  const rolloff = grade.rolloff ?? 0;
  const out = fade + clamp01(y) * (1 - fade - rolloff);
  return clamp01(out);
}

/**
 * Samples the grade into monotonic per-channel tone curves, as flat
 * [x0, y0, x1, y1, ...] arrays. Sample positions are spaced on a 2.2 power
 * curve so the shadows get more resolution.
 */
export function buildToneCurves(grade: FilterGrade, points: number = CURVE_POINTS): ToneCurves {
  const curves: number[][] = [[], [], []];
  const prev = [0, 0, 0];
  for (let i = 0; i < points; i++) {
    const x = i === points - 1 ? 1 : Math.pow(i / (points - 1), 2.2);
    for (let c = 0; c < 3; c++) {
      const graded = gradeChannel(x, c, grade);
      const y = i > 0 && graded < prev[c] ? prev[c] : graded;
      prev[c] = y;
      curves[c].push(Number(x.toFixed(6)), Number(y.toFixed(5)));
    }
  }
  return {r: curves[0], g: curves[1], b: curves[2]};
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

function rgbToHex(rgb: number[]): string {
  const [r, g, b] = rgb;
  const to = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Applies a grade to a hex colour (used for filter swatch previews). */
export function gradeColor(hex: string, grade: FilterGrade, effect?: FilterEffect): string {
  const linear = hexToRgb(hex).map(srgbDecode);
  let source = linear;
  if (grade.mono || effect === 'mono' || effect === 'sepia') {
    const luma = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    source = effect === 'sepia' ? [luma * 1.12, luma * 0.98, luma * 0.78] : [luma, luma, luma];
  }
  const neutral: FilterGrade = {};
  // Apply only the grade's difference from neutral, so swatches keep the scene's own contrast.
  const out = source.map((v, c) => {
    const graded = gradeChannel(v, c, grade);
    const base = gradeChannel(v, c, neutral);
    return srgbEncode(v) + (graded - base);
  });
  return rgbToHex(out);
}
