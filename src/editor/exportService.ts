import {ExportQueue, type ExportJob} from './exportQueue';
import type {StreamingExportRequest} from './streamingExport';
import type {ExportRequest, ValidationResult} from './outputValidation';
import {verifyExportedFile} from './exportProbe';
import type {RecordingMetadata} from '../types/camera';

export interface QueuedExport {
  /** What the exporter should render. */
  stream: StreamingExportRequest;
  /** What the finished file must satisfy (display size, fps, codec, audio, duration). */
  expected: ExportRequest;
  /** Optional UI progress hook: percent 0-100. */
  onProgress?: (percent: number, framesWritten: number, audioChunksWritten: number) => void;
}
export interface ExportOutcome {
  outputUri: string; bytesWritten: number; framesWritten: number; validation: ValidationResult;
}
export type ExportRunFn = (req: StreamingExportRequest) => Promise<{
  status: 'completed' | 'cancelled'; outputUri?: string; bytesWritten?: number; framesWritten: number; audioChunksWritten: number;
}>;
export interface ExportServiceDeps {
  run: ExportRunFn;
  inspect: (uri: string) => Promise<RecordingMetadata>;
  /** Free bytes on the volume that holds the export directory. */
  freeBytes: () => Promise<number>;
  /** Removes a file if it exists; must not throw for a missing file. */
  deleteFile: (path: string) => Promise<void>;
  onChange?: (jobs: ReadonlyArray<ExportJob<QueuedExport, ExportOutcome>>, pausedReason?: string) => void;
}

/** Conservative on-disk size estimate: video + audio payload plus 10% container/VBR overshoot. */
export function estimateExportBytes(bitrate: number, durationMs: number, audioBitrate = 192_000): number {
  return Math.ceil(((bitrate + audioBitrate) * (Math.max(0, durationMs) / 1000) / 8) * 1.1);
}
export function uriToPath(uri: string): string { return uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : uri; }

export function createExportService(deps: ExportServiceDeps) {
  return new ExportQueue<QueuedExport, ExportOutcome>({
    maxAttempts: 2,
    onChange: deps.onChange,
    runner: async (job, ctx) => {
      const {stream, expected, onProgress} = job.request;
      const need = estimateExportBytes(expected.bitrate, expected.durationMs);
      const free = await deps.freeBytes();
      if (free < need) throw new Error(`Not enough free storage: export needs about ${(need / 1048576).toFixed(0)} MB, ${(free / 1048576).toFixed(0)} MB available.`);
      const result = await deps.run({
        ...stream,
        isCancelled: () => ctx.isCancelled() || (stream.isCancelled?.() ?? false),
        onProgress: (p, f, a) => { ctx.onProgress(p / 100); try { onProgress?.(p, f, a); } catch { /* UI errors must not fail the export */ } },
      });
      if (result.status === 'cancelled') return 'cancelled';
      if (!result.outputUri) throw new Error('Exporter reported completion without an output file.');
      const validation = await verifyExportedFile(expected, result.outputUri, deps.inspect);
      if (!validation.ok) {
        throw new Error(`Exported file does not match the requested settings: ${validation.issues.filter(i => i.severity === 'error').map(i => i.message).join(' ')}`);
      }
      return {outputUri: result.outputUri, bytesWritten: result.bytesWritten ?? 0, framesWritten: result.framesWritten, validation};
    },
    // Failed/cancelled/invalid exports never leave a partial or wrong-format file behind.
    cleanup: async job => { await deps.deleteFile(uriToPath(job.request.stream.config.outputUri)); },
  });
}
