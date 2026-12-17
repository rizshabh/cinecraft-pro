import type {MaskLayer} from './masks';
import {combinedMaskCoverage} from './maskGeometry';

export interface MaskPreviewFrame {
  width: number;
  height: number;
  alpha: Uint8Array;
  activeMaskCount: number;
  timeMs: number;
}
/**
 * Builds a low-resolution CPU alpha preview of the mask stack.
 * This is useful for diagnostics and preview compositing tests; it does not modify video pixels.
 * Dimensions are deliberately capped to avoid unexpectedly large allocations on low-end phones.
 */
export function rasterizeMaskPreview(
  masks: MaskLayer[],
  width: number,
  height: number,
  timeMs: number,
  maxDimension = 256,
): MaskPreviewFrame {
  const safeWidth = Math.max(1, Math.min(maxDimension, Math.floor(width)));
  const safeHeight = Math.max(1, Math.min(maxDimension, Math.floor(height)));
  const alpha = new Uint8Array(safeWidth * safeHeight);
  for (let y = 0; y < safeHeight; y++) {
    for (let x = 0; x < safeWidth; x++) {
      const coverage = combinedMaskCoverage(masks, {
        x: (x + 0.5) / safeWidth,
        y: (y + 0.5) / safeHeight,
      }, timeMs);
      alpha[y * safeWidth + x] = Math.round(Math.max(0, Math.min(1, coverage)) * 255);
    }
  }
  return {
    width: safeWidth,
    height: safeHeight,
    alpha,
    activeMaskCount: masks.filter(mask => mask.enabled).length,
    timeMs: Math.max(0, timeMs),
  };
}
export function maskPreviewCoverageAt(frame: MaskPreviewFrame, x: number, y: number): number {
  const px = Math.max(0, Math.min(frame.width - 1, Math.floor(x)));
  const py = Math.max(0, Math.min(frame.height - 1, Math.floor(y)));
  return frame.alpha[py * frame.width + px] / 255;
}
