import type {RecordingMetadata} from '../types/camera';

export interface MediaAsset {
  id: string;
  uri: string;
  displayName: string;
  createdAt: number;
  durationMs?: number;
  width?: number;
  height?: number;
  frameRate?: number;
  codec?: string;
  hasAudio?: boolean;
  hdrEvidence: 'tagged' | 'not-tagged' | 'unknown';
  tags: string[];
}

export function assetFromRecording(metadata: RecordingMetadata, displayName: string, createdAt = Date.now()): MediaAsset {
  const video = metadata.tracks.find(t => t.mediaType === 'vide' || t.mediaType === 'video' || t.mime?.startsWith('video/'));
  const transfer = video?.transferFunction ?? (video?.colorTransfer !== undefined ? `transfer-${video.colorTransfer}` : '');
  const tagged = /HLG|2084|SMPTE.*ST.*2084|ARIB|ITU.?R.?2100.?PQ|transfer-[67]/i.test(transfer);
  return {
    id: `${createdAt}-${metadata.uri}`,
    uri: metadata.uri,
    displayName,
    createdAt,
    width: video?.naturalWidth ?? video?.width,
    height: video?.naturalHeight ?? video?.height,
    frameRate: video?.frameRate,
    codec: video?.codecFourCC ?? video?.mime,
    hasAudio: metadata.hasAudioTrack,
    hdrEvidence: tagged ? 'tagged' : video ? 'not-tagged' : 'unknown',
    tags: [metadata.hasAudioTrack ? 'audio' : 'silent', tagged ? 'hdr-tagged' : 'no-hdr-tag'],
  };
}

export function sortAssets(assets: MediaAsset[], order: 'newest' | 'oldest' = 'newest'): MediaAsset[] {
  return [...assets].sort((a, b) => order === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt);
}
