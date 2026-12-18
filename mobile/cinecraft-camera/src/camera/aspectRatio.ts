/**
 * Frame ratios for the camera. A ratio is width / height of the picture as it is viewed (the way the
 * phone was held), so 9:16 is tall and 2.39 is wide. The camera always records the full sensor frame;
 * the ratio is saved with the capture and applied as a crop when the photo or clip is opened in LUT
 * Studio, where it can be changed or removed at any time without losing any of the picture.
 */
export interface FrameRatio {label: string; r: number}

/** null = the full frame (no crop). */
export type RatioChoice = number | null;

export const FRAME_RATIOS: FrameRatio[] = [
  {label: '16:9', r: 16 / 9}, {label: '9:16', r: 9 / 16}, {label: '4:3', r: 4 / 3}, {label: '3:4', r: 3 / 4},
  {label: '1:1', r: 1}, {label: '4:5', r: 4 / 5}, {label: '1.85', r: 1.85}, {label: '2:1', r: 2},
  {label: '2.39', r: 2.39}, {label: '21:9', r: 21 / 9},
];

export function ratioLabel(r: RatioChoice): string {
  if (r == null) return 'FULL';
  return FRAME_RATIOS.find(x => Math.abs(x.r - r) < 0.005)?.label ?? r.toFixed(2);
}

/** Keeps only ratios the picker offers (a stored value from an older version may not be one). */
export function validRatio(r: unknown): RatioChoice {
  if (typeof r !== 'number' || !isFinite(r)) return null;
  return FRAME_RATIOS.find(x => Math.abs(x.r - r) < 0.005)?.r ?? null;
}

/**
 * The matte for a ratio over the viewfinder. frameW × frameH is the frame on screen, which stays
 * portrait; `sideways` is true when the phone is held on its side, so the picture is viewed rotated.
 * Returns the size of each of the two bars and which way they run, or null when nothing is masked.
 */
export function matte(frameW: number, frameH: number, r: RatioChoice, sideways: boolean):
  {bar: number; axis: 'vertical' | 'horizontal'} | null {
  if (r == null || frameW <= 0 || frameH <= 0) return null;
  // The picture as viewed: upright it is frameW wide, sideways it is frameH wide.
  const viewW = sideways ? frameH : frameW;
  const viewH = sideways ? frameW : frameH;
  const native = viewW / viewH;
  if (Math.abs(native - r) < 0.01) return null;
  if (r > native) {
    // Wider than the frame: bars above and below the picture as viewed.
    const bar = (viewH - viewW / r) / 2;
    return {bar, axis: sideways ? 'vertical' : 'horizontal'};
  }
  // Narrower: bars at the picture's sides.
  const bar = (viewW - viewH * r) / 2;
  return {bar, axis: sideways ? 'horizontal' : 'vertical'};
}
