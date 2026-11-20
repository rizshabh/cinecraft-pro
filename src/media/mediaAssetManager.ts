import RNFS from 'react-native-fs';

export interface ManagedMediaAsset {
  uri: string;
  fileName: string;
  sizeBytes: number;
  importedAt: number;
}
const MEDIA_DIRECTORY = `${RNFS.DocumentDirectoryPath}/CineCraftMedia`;

function safeFileName(input: string): string {
  const cleaned = input.replace(/[^\w.-]+/g, '_').replace(/^[_\.]+/, '').slice(-96);
  return cleaned || 'media.bin';
}
function sourcePath(uri: string): string {
  // RNFS expects filesystem paths for file:// URLs. Keep content:// URIs intact
  // so Android's content resolver can attempt the copy.
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : uri;
}
export async function copyMediaIntoAppStorage(uri: string, originalName?: string): Promise<ManagedMediaAsset> {
  if (!uri) throw new Error('The selected video has no readable URI.');
  await RNFS.mkdir(MEDIA_DIRECTORY);
  const name = safeFileName(originalName || uri.split(/[\\/]/).pop() || 'media.bin');
  const destination = `${MEDIA_DIRECTORY}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${name}`;
  const source = sourcePath(uri);
  try {
    await RNFS.copyFile(source, destination);
    const stat = await RNFS.stat(destination);
    if (!stat.isFile() || Number(stat.size) <= 0) throw new Error('Copied media file is empty.');
    return {
      uri: `file://${destination}`,
      fileName: name,
      sizeBytes: Number(stat.size),
      importedAt: Date.now(),
    };
  } catch (error) {
    try { if (await RNFS.exists(destination)) await RNFS.unlink(destination); } catch { /* best-effort cleanup */ }
    const message = error instanceof Error ? error.message : 'Unknown file-copy error';
    throw new Error(`Could not copy this media file into CineCraft storage. The picker URI may not grant file access. ${message}`);
  }
}
export async function getManagedMediaBytes(uri: string): Promise<number> {
  if (!uri.startsWith(`file://${MEDIA_DIRECTORY}/`)) return 0;
  try {
    const stat = await RNFS.stat(uri.slice(7));
    return Number(stat.size) || 0;
  } catch { return 0; }
}
export function isManagedMediaUri(uri: string): boolean {
  return uri.startsWith(`file://${MEDIA_DIRECTORY}/`);
}

export const copyVideoIntoAppStorage = copyMediaIntoAppStorage;
