import type {TimelineClip} from './timeline';
import {clipDurationMs,timelineDurationMs} from './timeline';
import type {AudioTrack} from './audioTracks';
import {audioTrackDurationMs,validateAudioTrack} from './audioTracks';
import type {MaskLayer} from './masks';
import type {NativeExportConfig,NativeVideoExportModule} from './nativeVideoExport';
import {requireNativeVideoExport} from './nativeVideoExport';
import {requireNativeMediaDecode,readVideoFrames,readVideoFrameHandles,type NativeMediaDecodeModule} from './nativeMediaDecode';
import {createNativeAvExportSink} from './nativeAvExportSink';
import {resolveMaskColorGrade,type MaskEffectPreset,applyMaskedColorGradeInPlace} from './maskEffects';
import {createFrameWorkspace,resizeRgbaInto,rasterizeMaskInto} from './frameWorkspace';
import {createClipAudioCursor,createTrackCursor,mixStreamingAudioWindow,type StreamingAudioCursor} from './streamingAudioMixer';
import {planStreamingExport} from './exportOptimizer';
import {getNativeGpuMaskCapabilities,applyNativeGpuMaskGrade} from './nativeGpuMaskRenderer';
import {assertValidExportConfig} from './exportQuality';
import {createExportProgressReporter} from './exportProgress';

export interface StreamingExportRequest {
  clips:TimelineClip[]; masks:MaskLayer[]; audioTracks?:AudioTrack[];
  maskEffectPreset?:MaskEffectPreset;
  maskEffectStrength?:number;
  config:NativeExportConfig;
  isCancelled?:()=>boolean;
  onProgress?:(percent:number,framesWritten:number,audioChunksWritten:number)=>void;
  nativeDecoder?:NativeMediaDecodeModule;
  nativeEncoder?:NativeVideoExportModule;
}
async function closeCursor(cursor:StreamingAudioCursor|null,decoder:NativeMediaDecodeModule,sessionId:string|null):Promise<void> {
  if(cursor) await cursor.close();
  if(sessionId) await decoder.close(sessionId).catch(()=>undefined);
}
export async function exportTimelineStreaming(request:StreamingExportRequest):Promise<{
  status:'completed'|'cancelled';outputUri?:string;durationMs?:number;bytesWritten?:number;
  framesWritten:number;audioChunksWritten:number;
}> {
  if(!request.clips.length) throw new Error('Add at least one video clip before exporting.');
  assertValidExportConfig(request.config);
  for(const clip of request.clips) {
    if(clip.playbackRate!==1) throw new Error('Streaming export currently requires 1.0× clip speed. Set clip speed to normal before exporting.');
  }
  const tracks=(request.audioTracks??[]).filter(track=>!track.muted);
  for(const track of tracks) {
    const errors=validateAudioTrack(track);
    if(errors.length) throw new Error(`Audio track ${track.id} is invalid: ${errors.join(' ')}`);
  }
  if(tracks.length>4) throw new Error('This export path currently supports up to four unmuted music tracks at once. Mute or remove extra tracks and retry.');
  const decoder=request.nativeDecoder??requireNativeMediaDecode();
  const nativeEncoder=request.nativeEncoder??requireNativeVideoExport();
  const sink=createNativeAvExportSink(request.config,nativeEncoder);
  const reportProgress=createExportProgressReporter(request.onProgress);
  const totalDuration=Math.max(timelineDurationMs(request.clips),...tracks.map(track=>track.timelineStartMs+audioTrackDurationMs(track)));
  const sampleRate=request.config.audioSampleRate??48000;
  const executionPlan=planStreamingExport(request.config.width,request.config.height,request.config.fps);
  const workspace=createFrameWorkspace(request.config.width,request.config.height);
  const preset=request.maskEffectPreset??'cinematic';
  const grade=resolveMaskColorGrade(preset);
  const effectStrength=request.maskEffectStrength??1;
  const effectEnabled=preset!=='none'&&request.masks.some(mask=>mask.enabled);
  let framesWritten=0,audioChunksWritten=0,opened=false;
  let gpuMaskAvailable=false;
  const musicSessions:{id:string;cursor:StreamingAudioCursor}[]=[];
  let activeClipSession:string|null=null,activeClipCursor:StreamingAudioCursor|null=null;
  const closeActiveClip=async()=>{await closeCursor(activeClipCursor,decoder,activeClipSession);activeClipSession=null;activeClipCursor=null;};
  const closeMusic=async()=>{for(const entry of musicSessions.splice(0)) await closeCursor(entry.cursor,decoder,entry.id);};
  try {
    if(request.isCancelled?.()) return {status:'cancelled',framesWritten,audioChunksWritten};
    if(effectEnabled) {
      try { const gpu=await getNativeGpuMaskCapabilities(); gpuMaskAvailable=gpu.available; } catch { gpuMaskAvailable=false; }
    }
    await sink.begin();opened=true;
    if(request.isCancelled?.()) {
      await sink.abort('Cancelled');opened=false;
      return {status:'cancelled',framesWritten,audioChunksWritten};
    }

    // Music decoders remain pull-based and bounded; source clip video/audio share one session.
    for(const track of tracks) {
      if(request.isCancelled?.()) {
        await closeActiveClip();await closeMusic();await sink.abort('Cancelled');opened=false;
        return {status:'cancelled',framesWritten,audioChunksWritten};
      }
      const info=await decoder.open(track.sourceUri,{video:false,audio:true});
      if(!info.hasAudio) {await decoder.close(info.sessionId).catch(()=>undefined);throw new Error(`Music track "${track.fileName}" has no decodable audio stream.`);}
      musicSessions.push({id:info.sessionId,cursor:createTrackCursor(track,info.sessionId,decoder)});
    }

    // Process each clip in short timeline windows. Audio packets and video frames are
    // submitted incrementally so native muxers do not need the whole video before audio.
    const windowMs=executionPlan.windowMs;
    let audioTimelineCursor=0;
    const writeMusicGap=async(startMs:number,endMs:number)=>{
      for(let gapTime=startMs;gapTime<endMs-0.0001;) {
        if(request.isCancelled?.()) {const cancelledError=new Error('CINECRAFT_EXPORT_CANCELLED');throw cancelledError;}
        const durationMs=Math.max(0.001,Math.min(windowMs,endMs-gapTime));
        if(musicSessions.length) {
          const samples=await mixStreamingAudioWindow(musicSessions.map(item=>item.cursor),gapTime,durationMs,sampleRate);
          await sink.writeAudio({startTimeMs:gapTime,sampleRate,channels:2,samples},Math.round(gapTime*1000));
          audioChunksWritten++;
        }
        gapTime+=durationMs;
      }
    };
    for(const clip of request.clips) {
      if(clip.startMs>audioTimelineCursor+0.0001) await writeMusicGap(audioTimelineCursor,clip.startMs);
      if(request.isCancelled?.()) {
        await closeActiveClip();await closeMusic();await sink.abort('Cancelled');opened=false;
        return {status:'cancelled',framesWritten,audioChunksWritten};
      }
      const info=await decoder.open(clip.sourceUri,{video:true,audio:!clip.muted});
      activeClipSession=info.sessionId;
      if(request.isCancelled?.()) { await closeActiveClip();throw new Error('CINECRAFT_EXPORT_CANCELLED'); }
      if(!info.hasVideo) throw new Error(`Clip ${clip.id} has no decodable video track.`);
      activeClipCursor=info.hasAudio&&!clip.muted?createClipAudioCursor(clip,info.sessionId,decoder):null;
      const canHandoffFrames=!effectEnabled && info.width===request.config.width && info.height===request.config.height &&
        !!decoder.readNextVideoHandle && !!nativeEncoder.writeRgbaFrameHandle && !!sink.writeVideoHandle;
      const videoIterator=canHandoffFrames
        ? readVideoFrameHandles(info.sessionId,decoder)
        : readVideoFrames(info.sessionId,decoder);
      let nextVideo=await videoIterator.next();
      const clipEnd=clip.startMs+clipDurationMs(clip);
      for(let timeMs=clip.startMs;timeMs<clipEnd-0.0001;) {
        if(request.isCancelled?.()) {
          try{await videoIterator.return?.(undefined as never);}catch{}
          await closeActiveClip();await closeMusic();await sink.abort('Cancelled');opened=false;
          return {status:'cancelled',framesWritten,audioChunksWritten};
        }
        const durationMs=Math.max(0.001,Math.min(windowMs,clipEnd-timeMs));
        const cursors=[...musicSessions.map(item=>item.cursor),...(activeClipCursor?[activeClipCursor]:[])];
        if(cursors.length) {
          const samples=await mixStreamingAudioWindow(cursors,timeMs,durationMs,sampleRate);
          await sink.writeAudio({startTimeMs:timeMs,sampleRate,channels:2,samples},Math.round(timeMs*1000));
          audioChunksWritten++;
        }
        const windowEnd=timeMs+durationMs+0.0001;
        while(!nextVideo.done) {
          const frame=nextVideo.value;
          if(frame.timeMs+0.5<clip.inMs) {
            if('handle' in frame) await decoder.releaseVideoFrameHandle?.(frame.handle);
            nextVideo=await videoIterator.next();continue;
          }
          if(frame.timeMs>clip.outMs+0.5) {
            if('handle' in frame) await decoder.releaseVideoFrameHandle?.(frame.handle);
            nextVideo={done:true,value:undefined as never};break;
          }
          const timelineMs=clip.startMs+(frame.timeMs-clip.inMs);
          if(timelineMs>windowEnd) break;
          if('handle' in frame) {
            try {
              await sink.writeVideoHandle!(frame.handle,Math.round(timelineMs*1000));
            } finally {
              await decoder.releaseVideoFrameHandle?.(frame.handle);
            }
          } else {
            const outputFrame=resizeRgbaInto({width:frame.width,height:frame.height,data:frame.rgba},workspace);
            if(effectEnabled) {
              const mask=rasterizeMaskInto(request.masks,workspace.maskWidth,workspace.maskHeight,timelineMs,workspace.maskAlpha);
              let renderedOnGpu=false;
              if(gpuMaskAvailable) {
                try {
                  const gpuResult=await applyNativeGpuMaskGrade(outputFrame.data,outputFrame.width,outputFrame.height,
                    mask.alpha,mask.width,mask.height,grade,effectStrength,false);
                  outputFrame.data.set(gpuResult.rgba);renderedOnGpu=true;
                } catch { gpuMaskAvailable=false; }
              }
              if(!renderedOnGpu) applyMaskedColorGradeInPlace(outputFrame,mask,grade,effectStrength);
            }
            await sink.writeVideo(outputFrame,Math.round(timelineMs*1000),framesWritten);
          }
          framesWritten++;
          nextVideo=await videoIterator.next();
        }
        timeMs+=durationMs;
        reportProgress(Math.min(99,Math.round(timeMs/Math.max(1,totalDuration)*99)),framesWritten,audioChunksWritten);
      }
      try{await videoIterator.return?.(undefined as never);}catch{}
      if(!nextVideo.done && 'handle' in nextVideo.value) await decoder.releaseVideoFrameHandle?.(nextVideo.value.handle);
      await closeActiveClip();
      audioTimelineCursor=Math.max(audioTimelineCursor,clipEnd);
    }
    if(totalDuration>audioTimelineCursor+0.0001) await writeMusicGap(audioTimelineCursor,totalDuration);
    await closeMusic();
    const result=await sink.finish();opened=false;
    reportProgress(100,framesWritten,audioChunksWritten);
    return {status:'completed',outputUri:result.outputUri,durationMs:result.durationMs,bytesWritten:result.bytesWritten,framesWritten,audioChunksWritten};
  } catch(error) {
    await closeActiveClip();await closeMusic();
    if(opened) await sink.abort(error instanceof Error?error.message:'Streaming export failed').catch(()=>undefined);
    if(error instanceof Error && error.message==='CINECRAFT_EXPORT_CANCELLED')
      return {status:'cancelled',framesWritten,audioChunksWritten};
    throw error;
  }
}
