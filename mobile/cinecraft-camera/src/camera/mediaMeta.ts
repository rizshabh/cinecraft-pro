import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Remembers which LOG curve each capture was recorded with (on this phone only, in app storage),
 * so "Apply look" can convert LOG footage to Rec.709 automatically. Only the gallery item id and a
 * profile id are stored; nothing about the content.
 */
const KEY = 'cinecraft.mediaMeta.v1';
type Meta = Record<string, {log?: string}>;
let cache: Meta | null = null;

async function load(): Promise<Meta> {
  if (cache) return cache;
  try { cache = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Meta; } catch { cache = {}; }
  return cache!;
}

export async function rememberLog(uri: string | undefined, logProfileId: string | null) {
  if (!uri || !logProfileId) return;
  const m = await load();
  m[uri] = {log: logProfileId};
  AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
}

export async function logProfileFor(uri: string): Promise<string | null> {
  const m = await load();
  return m[uri]?.log ?? null;
}

/** Drops entries for items that no longer exist (deleted in the app or in the phone's gallery). */
export async function pruneMeta(existing: string[]) {
  const m = await load();
  const keep = new Set(existing);
  let changed = false;
  for (const k of Object.keys(m)) if (!keep.has(k)) { delete m[k]; changed = true; }
  if (changed) AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
}
