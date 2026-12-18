import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * What the app remembers about each of its own captures (on this phone only, in app storage):
 * the LOG curve it was recorded with, so "Apply look" can convert it to Rec.709; the frame ratio
 * chosen in the camera, so LUT Studio opens it cropped to that shape; and the slate (scene, shot,
 * take) when it was filmed from the shot list. Keyed by the gallery item; nothing about the content.
 */
const KEY = 'cinecraft.mediaMeta.v1';
export interface Slate {scene: string; shot: string; take: number}
export interface CaptureMeta {log?: string; ratio?: number; slate?: Slate}
type Meta = Record<string, CaptureMeta>;
let cache: Meta | null = null;

async function load(): Promise<Meta> {
  if (cache) return cache;
  try { cache = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Meta; } catch { cache = {}; }
  return cache!;
}

/** Adds to what is known about a capture; fields left out keep their value. */
export async function rememberCapture(uri: string | undefined, info: CaptureMeta) {
  if (!uri) return;
  const add = Object.fromEntries(Object.entries(info).filter(([, v]) => v != null)) as CaptureMeta;
  if (!Object.keys(add).length) return;
  const m = await load();
  m[uri] = {...m[uri], ...add};
  AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
}

export async function rememberLog(uri: string | undefined, logProfileId: string | null) {
  if (logProfileId) await rememberCapture(uri, {log: logProfileId});
}

export async function captureMeta(uri: string): Promise<CaptureMeta> {
  const m = await load();
  return m[uri] ?? {};
}

export async function logProfileFor(uri: string): Promise<string | null> {
  return (await captureMeta(uri)).log ?? null;
}

/**
 * Drops entries for gallery items that no longer exist (deleted in the app or in the phone's gallery).
 * `existing` is the gallery's list, so only gallery (content://) entries are judged by it; entries for
 * the app's own files (the last-shot thumbnail's) are left alone.
 */
export async function pruneMeta(existing: string[]) {
  const m = await load();
  const keep = new Set(existing);
  let changed = false;
  for (const k of Object.keys(m)) if (k.startsWith('content://') && !keep.has(k)) { delete m[k]; changed = true; }
  if (changed) AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
}

/** For tests: forget the in-memory copy. */
export function _resetMetaCache() { cache = null; }
