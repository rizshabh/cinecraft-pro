/**
 * Non-destructive mask model for the CineCraft timeline.
 * Geometry is normalized to the 0..1 frame coordinate space.
 * Rendering/export integration is a later native/GPU stage.
 */
export type MaskShape = 'rectangle' | 'ellipse' | 'polygon' | 'brush';
export type MaskCombine = 'add' | 'subtract' | 'intersect';
export type MaskFeatherMode = 'linear' | 'smooth' | 'gaussian';
export interface Point2D { x: number; y: number; }
export interface MaskKeyframe {
  timeMs: number;
  x: number; y: number;
  scaleX: number; scaleY: number;
  rotationDeg: number;
  opacity: number;
}
export interface MaskLayer {
  id: string;
  name: string;
  enabled: boolean;
  shape: MaskShape;
  combine: MaskCombine;
  invert: boolean;
  feather: number;       // normalized frame fraction, 0..0.25
  featherMode?: MaskFeatherMode; // optional for compatibility with schema v4 projects
  expansion: number;     // normalized frame fraction, -0.25..0.25
  opacity: number;       // 0..1
  center: Point2D;
  size: Point2D;
  rotationDeg: number;
  points: Point2D[];     // polygon vertices or brush stroke samples
  brushSize: number;     // normalized frame fraction
  keyframes: MaskKeyframe[];
}
export function createMaskLayer(id: string, shape: MaskShape, name?: string): MaskLayer {
  return {
    id, name: name ?? `${shape[0].toUpperCase()}${shape.slice(1)} Mask`,
    enabled: true, shape, combine: 'add', invert: false, feather: 0.015, featherMode: 'smooth',
    expansion: 0, opacity: 1, center: {x: 0.5, y: 0.5}, size: {x: 0.5, y: 0.5},
    rotationDeg: 0, points: [], brushSize: 0.025, keyframes: [],
  };
}
export function validateMask(mask: MaskLayer): string[] {
  const errors: string[] = [];
  if (!mask.id || !mask.name) errors.push('Mask identity and name are required.');
  if (!['rectangle','ellipse','polygon','brush'].includes(mask.shape)) errors.push('Unsupported mask shape.');
  if (!['add','subtract','intersect'].includes(mask.combine)) errors.push('Unsupported mask combine mode.');
  if (mask.featherMode !== undefined && !['linear','smooth','gaussian'].includes(mask.featherMode)) errors.push('Unsupported feather profile.');
  if (![mask.center.x, mask.center.y, mask.size.x, mask.size.y, mask.opacity,
    mask.feather, mask.expansion, mask.rotationDeg, mask.brushSize].every(Number.isFinite)) errors.push('Mask geometry contains non-finite values.');
  if (mask.center.x < -2 || mask.center.x > 3 || mask.center.y < -2 || mask.center.y > 3) errors.push('Mask centre is outside supported bounds.');
  if (mask.size.x <= 0 || mask.size.x > 4 || mask.size.y <= 0 || mask.size.y > 4) errors.push('Mask size is invalid.');
  if (mask.opacity < 0 || mask.opacity > 1 || mask.feather < 0 || mask.feather > 0.25 ||
      mask.expansion < -0.25 || mask.expansion > 0.25 || mask.brushSize <= 0 || mask.brushSize > 0.5) errors.push('Mask softness, expansion, opacity or brush size is out of range.');
  if (mask.shape === 'polygon' && mask.points.length < 3) errors.push('Polygon masks require at least three points.');
  if (mask.shape === 'brush' && mask.points.length < 1) errors.push('Brush masks require at least one stroke point.');
  if (mask.points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < -2 || p.x > 3 || p.y < -2 || p.y > 3)) errors.push('Mask path contains invalid points.');
  if (mask.keyframes.some(k => ![k.timeMs,k.x,k.y,k.scaleX,k.scaleY,k.rotationDeg,k.opacity].every(Number.isFinite) ||
    k.timeMs < 0 || k.scaleX <= 0 || k.scaleY <= 0 || k.opacity < 0 || k.opacity > 1)) errors.push('Mask keyframes are invalid.');
  return errors;
}
export function normalizeMasks(masks: MaskLayer[]): MaskLayer[] {
  return masks.filter(mask => validateMask(mask).length === 0)
    .map(mask => ({...mask, keyframes: [...mask.keyframes].sort((a,b) => a.timeMs-b.timeMs)}));
}
export function updateMask(masks: MaskLayer[], id: string, patch: Partial<MaskLayer>): MaskLayer[] {
  return masks.map(mask => {
    if (mask.id !== id) return mask;
    const next = {...mask, ...patch};
    return validateMask(next).length === 0 ? next : mask;
  });
}
