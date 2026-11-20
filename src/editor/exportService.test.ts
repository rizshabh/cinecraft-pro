import {createExportService, estimateExportBytes, uriToPath, type ExportServiceDeps, type QueuedExport} from './exportService';
import {adaptRecordingMetadata, verifyExportedFile} from './exportProbe';
import type {RecordingMetadata} from '../types/camera';
import type {ExportRequest} from './outputValidation';

const expected: ExportRequest = {width: 1080, height: 1920, fps: 30, codec: 'h264', bitrate: 8_000_000, durationMs: 10_000, audioSampleRate: 48000, audioChannels: 2, hasAudio: true, rotationDegrees: 0};

const androidMeta = (over: Partial<RecordingMetadata> = {}): RecordingMetadata => ({
  uri: 'file:///x.mp4', hasVideoTrack: true, hasAudioTrack: true, container: 'mp4', durationMs: 10_010, rotationDegrees: 0, fileBytes: 9_000_000,
  tracks: [
    {trackIndex: 0, mime: 'video/avc', width: 1080, height: 1920, frameRate: 30, bitRate: 8_100_000},
    {trackIndex: 1, mime: 'audio/mp4a-latm', sampleRate: 48000, channelCount: 2},
  ], ...over,
});
const iosMeta = (): RecordingMetadata => ({
  uri: 'file:///x.mp4', hasVideoTrack: true, hasAudioTrack: true, container: 'mp4', durationMs: 9_990, rotationDegrees: 0, fileBytes: 9_000_000,
  tracks: [
    {trackIndex: 0, mediaType: 'vide', naturalWidth: 1080, naturalHeight: 1920, codecFourCC: 'avc1', frameRate: 30, bitRate: 8_000_000},
    {trackIndex: 1, mediaType: 'soun', codecFourCC: 'mp4a', sampleRate: 48000, channelCount: 2},
  ],
});

describe('exportProbe', () => {
  it('accepts a matching Android file', async () => {
    const r = await verifyExportedFile(expected, 'file:///x.mp4', async () => androidMeta());
    expect(r.ok).toBe(true);
  });
  it('accepts a matching iOS file (FourCC + natural size)', async () => {
    const r = await verifyExportedFile(expected, 'file:///x.mp4', async () => iosMeta());
    expect(r.ok).toBe(true);
  });
  it('rejects a silently downgraded resolution', async () => {
    const m = androidMeta(); m.tracks[0] = {...m.tracks[0], width: 720, height: 1280};
    const r = await verifyExportedFile(expected, 'file:///x.mp4', async () => m);
    expect(r.ok).toBe(false);
    expect(r.issues.some(i => i.code === 'RESOLUTION')).toBe(true);
  });
  it('rejects the wrong codec (HEVC when H.264 requested)', async () => {
    const m = androidMeta(); m.tracks[0] = {...m.tracks[0], mime: 'video/hevc'};
    expect((await verifyExportedFile(expected, 'u', async () => m)).issues.some(i => i.code === 'VIDEO_CODEC')).toBe(true);
  });
  it('flags unreported fps/duration/size/container as warnings without failing', async () => {
    const m = androidMeta({durationMs: undefined, fileBytes: undefined, container: undefined}); delete m.tracks[0].frameRate;
    const r = await verifyExportedFile(expected, 'u', async () => m);
    expect(r.ok).toBe(true);
    const codes = r.issues.map(i => i.code);
    expect(codes).toEqual(expect.arrayContaining(['FRAME_RATE_UNVERIFIED', 'DURATION_UNVERIFIED', 'SIZE_UNVERIFIED', 'CONTAINER_UNVERIFIED']));
  });
  it('adapter reports missing audio as undefined, not a fake track', () => {
    const m = androidMeta(); m.tracks = [m.tracks[0]];
    expect(adaptRecordingMetadata(m).probe.audioCodec).toBeUndefined();
  });
});

describe('exportService', () => {
  const stream = (uri = 'file:///exports/a.mp4') => ({clips: [], masks: [], config: {outputUri: uri, width: 1080, height: 1920, fps: 30, bitrate: 8_000_000, codec: 'h264' as const}});
  const job = (uri?: string): QueuedExport => ({stream: stream(uri) as never, expected});
  function setup(over: Partial<ExportServiceDeps> = {}) {
    const deleted: string[] = [];
    const deps: ExportServiceDeps = {
      run: async r => { r.onProgress?.(50, 10, 5); r.onProgress?.(100, 20, 10); return {status: 'completed', outputUri: r.config.outputUri, bytesWritten: 9_000_000, framesWritten: 20, audioChunksWritten: 10}; },
      inspect: async () => androidMeta(),
      freeBytes: async () => 10 * 1024 ** 3,
      deleteFile: async p => { deleted.push(p); },
      ...over,
    };
    return {deps, deleted, queue: createExportService(deps)};
  }

  it('completes, reports progress and returns a validated outcome', async () => {
    const {queue, deleted} = setup(); const seen: number[] = [];
    const id = queue.enqueue({...job(), onProgress: p => seen.push(p)});
    await queue.idle();
    const j = queue.list().find(x => x.id === id)!;
    expect(j.state).toBe('completed'); expect(j.result?.validation.ok).toBe(true);
    expect(seen).toEqual([50, 100]); expect(deleted).toEqual([]);
  });
  it('fails and deletes the file when output does not match the request', async () => {
    const m = androidMeta(); m.tracks[0] = {...m.tracks[0], width: 1280, height: 720};
    const {queue, deleted} = setup({inspect: async () => m});
    const id = queue.enqueue(job()); await queue.idle();
    const j = queue.list().find(x => x.id === id)!;
    expect(j.state).toBe('failed'); expect(j.error).toMatch(/does not match/);
    expect(deleted).toEqual(['/exports/a.mp4']);
  });
  it('refuses to start when storage is insufficient and does not run the exporter', async () => {
    const run = jest.fn();
    const {queue} = setup({run, freeBytes: async () => 1024});
    const id = queue.enqueue(job()); await queue.idle();
    const j = queue.list().find(x => x.id === id)!;
    expect(j.state).toBe('failed'); expect(j.error).toMatch(/Not enough free storage/); expect(run).not.toHaveBeenCalled();
  });
  it('cancels a running export and cleans up the partial file', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = () => r(); });
    const {queue, deleted} = setup({run: async r => { await gate; return r.isCancelled?.() ? {status: 'cancelled', framesWritten: 3, audioChunksWritten: 0} : {status: 'completed', outputUri: r.config.outputUri, framesWritten: 1, audioChunksWritten: 0}; }});
    const id = queue.enqueue(job());
    await new Promise<void>(r => setTimeout(() => r(), 5));
    queue.cancel(id); release(); await queue.idle();
    expect(queue.list().find(x => x.id === id)!.state).toBe('cancelled');
    expect(deleted).toEqual(['/exports/a.mp4']);
  });
  it('runs queued jobs one at a time in order', async () => {
    const order: string[] = []; let active = 0, maxActive = 0;
    const {queue} = setup({run: async r => { active++; maxActive = Math.max(maxActive, active); order.push(r.config.outputUri); await new Promise<void>(x => setTimeout(() => x(), 2)); active--; return {status: 'completed', outputUri: r.config.outputUri, framesWritten: 1, audioChunksWritten: 0}; }});
    queue.enqueue(job('file:///a.mp4')); queue.enqueue(job('file:///b.mp4')); await queue.idle();
    expect(order).toEqual(['file:///a.mp4', 'file:///b.mp4']); expect(maxActive).toBe(1);
  });
  it('estimates size and decodes file URIs', () => {
    expect(estimateExportBytes(8_000_000, 10_000)).toBeGreaterThan(10_000_000);
    expect(estimateExportBytes(8_000_000, -5)).toBe(0);
    expect(uriToPath('file:///a%20b/c.mp4')).toBe('/a b/c.mp4');
  });
});
