import type {MaskLayer} from './masks';
import type {RgbaFrame} from './maskCompositor';
import {rasterizeMaskPreview} from './maskPreview';
import {compositeRgbaFrame} from './maskCompositor';
import {mixAudioTracks, type DecodedPcmTrack} from './audioMixer';

export interface ExportVideoFrame {
  base: RgbaFrame;
  effect: RgbaFrame;
  timeMs: number;
}
export interface ExportAudioPacket {
  startTimeMs: number;
  sampleRate: number;
  channels: 2;
  samples: Float32Array;
}
export interface AvExportSink {
  begin(): Promise<void>;
  writeVideo(frame: RgbaFrame, presentationTimeUs: number, frameIndex: number): Promise<void>;
  writeVideoHandle?(frameHandle:string,presentationTimeUs:number):Promise<void>;
  writeAudio(packet: ExportAudioPacket, presentationTimeUs: number): Promise<void>;
  finish(): Promise<{outputUri: string; durationMs: number; bytesWritten: number}>;
  abort(reason: string): Promise<void>;
}
export interface FullExportOptions {
  masks: MaskLayer[];
  frames: ExportVideoFrame[];
  audioTracks: DecodedPcmTrack[];
  sink: AvExportSink;
  audioSampleRate?: number;
  audioChunkMs?: number;
  effectOpacity?: number;
  isCancelled?: () => boolean;
  onProgress?: (completedEvents: number, totalEvents: number) => void;
}
export interface FullExportResult {
  status: 'completed' | 'cancelled';
  videoFramesWritten: number;
  audioPacketsWritten: number;
  output?: {outputUri: string; durationMs: number; bytesWritten: number};
}
type Event = {timeMs:number; kind:'video'; index:number} | {timeMs:number; kind:'audio'; index:number};
export async function exportMaskedVideoWithAudio(options: FullExportOptions): Promise<FullExportResult> {
  const frames = options.frames;
  if (!frames.length) throw new Error('Cannot export an empty video timeline.');
  for (let i=0;i<frames.length;i++) {
    if (!Number.isFinite(frames[i].timeMs) || frames[i].timeMs < 0 || (i>0 && frames[i].timeMs <= frames[i-1].timeMs))
      throw new Error('Video frame timestamps must be non-negative and strictly increasing.');
    if (frames[i].base.width!==frames[i].effect.width || frames[i].base.height!==frames[i].effect.height)
      throw new Error(`Frame ${i} base/effect dimensions do not match.`);
  }
  const start=frames[0].timeMs;
  const end=frames[frames.length-1].timeMs;
  const chunkMs=options.audioChunkMs ?? 20;
  if (!Number.isFinite(chunkMs) || chunkMs < 5 || chunkMs > 100) throw new Error('Audio chunk size must be between 5 and 100 ms.');
  const audioCount=options.audioTracks.length ? Math.ceil((end-start)/chunkMs) : 0;
  const events:Event[]=[];
  frames.forEach((_,index)=>events.push({timeMs:frames[index].timeMs,kind:'video',index}));
  for(let i=0;i<audioCount;i++) events.push({timeMs:start+i*chunkMs,kind:'audio',index:i});
  events.sort((a,b)=>a.timeMs-b.timeMs || (a.kind==='audio'?-1:1));
  let videoFramesWritten=0, audioPacketsWritten=0, completed=0, begun=false;
  try {
    await options.sink.begin(); begun=true;
    for(const event of events) {
      if(options.isCancelled?.()) {
        await options.sink.abort('Export cancelled by user.');
        return {status:'cancelled',videoFramesWritten,audioPacketsWritten};
      }
      if(event.kind==='video') {
        const input=frames[event.index];
        const mask=rasterizeMaskPreview(options.masks,input.base.width,input.base.height,input.timeMs,256);
        const composited=compositeRgbaFrame(input.base,input.effect,mask,{effectOpacity:options.effectOpacity});
        await options.sink.writeVideo(composited,Math.round(input.timeMs*1000),event.index);
        videoFramesWritten++;
      } else {
        const packet=mixAudioTracks(options.audioTracks,start+event.index*chunkMs,chunkMs,options.audioSampleRate ?? 48000);
        await options.sink.writeAudio(packet,Math.round(packet.startTimeMs*1000));
        audioPacketsWritten++;
      }
      completed++;
      options.onProgress?.(completed,events.length);
    }
    const output=await options.sink.finish();
    return {status:'completed',videoFramesWritten,audioPacketsWritten,output};
  } catch(error) {
    if(begun) await options.sink.abort(error instanceof Error?error.message:'Unknown export error');
    throw error;
  }
}
