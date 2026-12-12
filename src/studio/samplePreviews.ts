import {useEffect, useState} from 'react';
import {FILTER_PRESETS} from '../camera/filterPresets';
import {DEFAULT_GRADE, gradeJson, lutPayload} from './gradeModel';
import {Studio, type ThumbVariant} from './StudioNative';

/**
 * Look previews on one real sample photo (a portrait in a landscape: skin, sky, greens, highlights, shadows),
 * rendered by the same native engine that grades photos and video, so every preview matches the result.
 */
let samplePromise: Promise<string | null> | null = null;
export function sampleImageUri(): Promise<string | null> {
  if (!samplePromise) samplePromise = Promise.resolve().then(() => Studio.sampleImage()).catch(() => { samplePromise = null; return null; });
  return samplePromise;
}

const NEUTRAL = gradeJson(DEFAULT_GRADE);
const memo = new Map<string, string>();

/** Renders the given variants on the sample photo (or on `uri` when given). Returns {key: file uri}. */
export function usePreviews(variants: ThumbVariant[], depsKey: string, opts?: {uri?: string; isVideo?: boolean; base?: string; enabled?: boolean}) {
  const [thumbs, setThumbs] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    if (!opts?.uri) for (const v of variants) { const m = memo.get(v.key); if (m) out[v.key] = m; }
    return out;
  });
  const enabled = opts?.enabled ?? true;
  useEffect(() => {
    if (!enabled || variants.length === 0) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const uri = opts?.uri ?? (await sampleImageUri());
      if (!uri || !alive) return;
      const r = await Promise.resolve().then(() => Studio.thumbs(uri, !!opts?.isVideo, opts?.base ?? NEUTRAL, variants)).catch(() => null);
      if (!r || !alive) return;
      if (!opts?.uri) for (const [k, v] of Object.entries(r)) memo.set(k, v);
      setThumbs(r);
    }, 220);  // let slider drags settle before re-rendering previews
    return () => { alive = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey, enabled, opts?.uri]);
  return thumbs;
}

/** Variants for every in-camera look (same ids as FILTER_PRESETS). */
export const CAMERA_LOOK_VARIANTS: ThumbVariant[] = FILTER_PRESETS.map(p => ({
  key: `look:${p.id}`,
  lut: p.id === 'original' ? null : JSON.stringify(lutPayload({kind: 'builtin', id: p.id, name: p.name, intensity: 1})),
}));

/** Camera / gallery look previews on the sample photo, keyed by look id. */
export function useCameraLookPreviews(enabled = true): Record<string, string> {
  const t = usePreviews(CAMERA_LOOK_VARIANTS, 'camera-looks', {enabled});
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) out[k.slice(5)] = v;
  return out;
}
