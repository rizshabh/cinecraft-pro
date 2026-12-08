/**
 * Creative grade engine.
 *
 * Filters are expressed as a small set of colourist-style parameters and compiled into
 * per-channel ISP tone curves (Camera2 TONEMAP_MODE_CONTRAST_CURVE). Because the curve runs
 * inside the camera ISP, the exact same look lands in the preview, the recorded video and the
 * still photo — with zero GPU / CPU cost and with auto white balance still running.
 *
 * The same maths is used in JS to render true-to-output filter thumbnails.
 *
 * Camera2 tone curve inputs are *linear* sensor values, so the base transform encodes to sRGB
 * and adds a gentle S-curve that approximates a stock phone "look" before the creative grade.
 */

export type RGB = [number, number, number];

export interface FilterGrade {
  /** Brightness in stops applied in linear light (-1 … +1). */
  exposure?: number;
  /** Extra S-curve contrast on top of the base look (-1 flat … +1 punchy). */
  contrast?: number;
  /** White balance shift (-1 cool/blue … +1 warm/amber). */
  temperature?: number;
  /** Tint shift (-1 green … +1 magenta). */
  tint?: number;
  /** Additive colour push into the shadows, per channel (≈ -0.12 … +0.12). */
  shadows?: RGB;
  /** Additive colour push into the highlights, per channel (≈ -0.12 … +0.12). */
  highlights?: RGB;
  /** Lifts black point for a matte / faded-film look (0 … 0.25). */
  fade?: number;
  /** Compresses white point for a soft highlight roll-off (0 … 0.25). */
  rolloff?: number;
  /** Request the ISP monochrome effect (B&W). Channel ops should stay neutral. */
  mono?: boolean;
}

export interface ToneCurves {
  r: number[];
  g: number[];
  b: number[];
}

/** Base S-curve strength approximating a stock smartphone tone map. */
export const BASE_CONTRAST = 0.18;
/** Number of control points per channel (Camera2 FULL devices guarantee ≥ 64). */
export const CURVE_POINTS = 48;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function srgbEncode(linear: number): number {
  const l = clamp01(linear);
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}

export function srgbDecode(encoded: number): number {
  const v = clamp01(encoded);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function sCurve(v: number, strength: number): number {
  const smooth = v * v * (3 - 2 * v);
  return v + strength * (smooth - v);
}

function channelGains(grade: FilterGrade): RGB {
  const t = grade.temperature ?? 0;
  const tint = grade.tint ?? 0;
  return [1 + 0.11 * t + 0.03 * tint, 1 - 0.07 * tint, 1 - 0.11 * t + 0.03 * tint];
}

/** Maps one linear channel value to a display (sRGB-encoded) value for the given grade. */
export function gradeChannel(linear: number, channel: 0 | 1 | 2, grade: FilterGrade): number {
  const gain = channelGains(grade)[channel] * Math.pow(2, grade.exposure ?? 0);
  let v = srgbEncode(linear * gain);
  const contrast = Math.max(-0.8, Math.min(1, BASE_CONTRAST + (grade.contrast ?? 0)));
  v = sCurve(v, contrast);
  const shadowWeight = (1 - v) * (1 - v);
  const highlightWeight = v * v;
  v += (grade.shadows?.[channel] ?? 0) * shadowWeight + (grade.highlights?.[channel] ?? 0) * highlightWeight;
  const fade = grade.fade ?? 0;
  const rolloff = grade.rolloff ?? 0;
  v = fade + clamp01(v) * (1 - fade - rolloff);
  return clamp01(v);
}

/**
 * Compiles a grade into Camera2-ready curves: flat [in0, out0, in1, out1, …] arrays,
 * inputs strictly increasing from 0 to 1, outputs monotonic (no tone inversions / banding).
 */
export function buildToneCurves(grade: FilterGrade, points = CURVE_POINTS): ToneCurves {
  const channels: number[][] = [[], [], []];
  const last = [0, 0, 0];
  for (let i = 0; i < points; i++) {
    // Gamma-spaced samples keep shadow precision here; native then resamples onto evenly spaced
    // points because some Qualcomm HALs ignore curve x-coordinates (see uniformCurvePoints).
    const x = i === points - 1 ? 1 : Math.pow(i / (points - 1), 2.2);
    for (let c = 0; c < 3; c++) {
      let y = gradeChannel(x, c as 0 | 1 | 2, grade);
      if (i > 0 && y < last[c]) y = last[c];
      last[c] = y;
      channels[c].push(Number(x.toFixed(6)), Number(y.toFixed(5)));
    }
  }
  return {r: channels[0], g: channels[1], b: channels[2]};
}

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function rgbToHex([r, g, b]: RGB): string {
  const to = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/**
 * Applies a grade to an sRGB colour as the camera would (decode → base look inverse-free
 * approximation → grade). `effect` mirrors the ISP colour effect for mono / sepia presets.
 */
export function gradeColor(hex: string, grade: FilterGrade, effect?: string, emphasis = 1): string {
  let rgb = hexToRgb(hex).map(srgbDecode) as RGB;
  if (grade.mono || effect === 'mono' || effect === 'sepia') {
    const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    rgb = effect === 'sepia' ? [y * 1.12, y * 0.98, y * 0.78] : [y, y, y];
  }
  // Undo the base S-curve's effect on reference swatches so "no grade" ≈ the original colour.
  const neutral: FilterGrade = {};
  const out = rgb.map((l, c) => {
    const graded = gradeChannel(l, c as 0 | 1 | 2, grade);
    const base = gradeChannel(l, c as 0 | 1 | 2, neutral);
    return srgbEncode(l) + (graded - base) * emphasis;
  }) as RGB;
  return rgbToHex(out);
}

/** Reference "scene" used for filter thumbnails: sky, skin, foliage, shadow. */
/**
 * Reference "scene" for filter thumbnails, top to bottom: highlight, sky, skin, foliage, shadow, black.
 * The highlight and black bands make fade / roll-off / contrast differences visible at thumbnail size.
 */
export const THUMBNAIL_SCENE = ['#F4EBDD', '#7FA7D6', '#D9A688', '#5E8A4E', '#5A4E48', '#121212'] as const;
/** Thumbnails are ~58 px; a mild emphasis keeps subtle looks distinguishable (direction is exact). */
export const THUMBNAIL_EMPHASIS = 1.7;
