import type {AudioTrack} from './audioTracks';
import type {TimelineClip} from './timeline';
import type {DecodedAudioChunk,NativeMediaDecodeModule} from './nativeMediaDecode';
import {readAudioChunks} from './nativeMediaDecode';

export interface AudioSourceCursorOptions {
  id:string;sessionId:string;iterator:AsyncGenerator<DecodedAudioChunk>;
  sourceInMs:number;sourceOutMs:number;timelineStartMs:number;
  volume:number;fadeInMs:number;fadeOutMs:number;muted:boolean;
}
export class StreamingAudioCursor {
  private current:DecodedAudioChunk|null=null;
  private done=false;
  private readonly iterator:AsyncGenerator<DecodedAudioChunk>;
  constructor(readonly options:AudioSourceCursorOptions) {this.iterator=options.iterator;}
  private async ensure(timeMs:number):Promise<void> {
    while(!this.done) {
      if(!this.current) {
        const next=await this.iterator.next();
        if(next.done){this.done=true;return;}
        this.current=next.value;continue;
      }
      const end=this.current.timeMs+(this.current.samples.length/this.current.channels)*1000/this.current.sampleRate;
      if(timeMs<end-0.0001) return;
      const next=await this.iterator.next();
      if(next.done){this.current=null;this.done=true;return;}
      this.current=next.value;
    }
  }
  async sampleAt(sourceTimeMs:number):Promise<[number,number]> {
    if(this.options.muted||sourceTimeMs<this.options.sourceInMs||sourceTimeMs>=this.options.sourceOutMs) return [0,0];
    await this.ensure(sourceTimeMs);
    const chunk=this.current;
    if(!chunk||sourceTimeMs<chunk.timeMs) return [0,0];
    const frames=chunk.samples.length/chunk.channels;
    const position=(sourceTimeMs-chunk.timeMs)*chunk.sampleRate/1000;
    if(position<0||position>=frames) return [0,0];
    const a=Math.floor(position),b=Math.min(frames-1,a+1),t=position-a;
    const left0=chunk.samples[a*chunk.channels]/32768,left1=chunk.samples[b*chunk.channels]/32768;
    const right0=chunk.channels===1?left0:chunk.samples[a*2+1]/32768;
    const right1=chunk.channels===1?left1:chunk.samples[b*2+1]/32768;
    return [left0+(left1-left0)*t,right0+(right1-right0)*t];
  }
  async addToWindow(output:Float32Array,startTimeMs:number,frameCount:number,sampleRate:number):Promise<void> {
    if(output.length!==frameCount*2) throw new Error('Audio mix destination does not match its frame count.');
    for(let frame=0;frame<frameCount;frame++) {
      const timelineMs=startTimeMs+frame*1000/sampleRate;
      const gain=this.gainAt(timelineMs);
      if(gain<=0) continue;
      const sourceTimeMs=this.sourceTimeAt(timelineMs);
      const current=this.current;
      if(!current || sourceTimeMs>=current.timeMs+(current.samples.length/current.channels)*1000/current.sampleRate-0.0001)
        await this.ensure(sourceTimeMs);
      const chunk=this.current;
      if(!chunk||sourceTimeMs<chunk.timeMs) continue;
      const sourceFrames=chunk.samples.length/chunk.channels;
      const position=(sourceTimeMs-chunk.timeMs)*chunk.sampleRate/1000;
      if(position<0||position>=sourceFrames) continue;
      const a=Math.floor(position),b=Math.min(sourceFrames-1,a+1),t=position-a;
      const left0=chunk.samples[a*chunk.channels]/32768,left1=chunk.samples[b*chunk.channels]/32768;
      const right0=chunk.channels===1?left0:chunk.samples[a*2+1]/32768;
      const right1=chunk.channels===1?left1:chunk.samples[b*2+1]/32768;
      output[frame*2]+=(left0+(left1-left0)*t)*gain;
      output[frame*2+1]+=(right0+(right1-right0)*t)*gain;
    }
  }
  gainAt(timelineMs:number):number {
    const o=this.options;
    if(o.muted) return 0;
    const local=timelineMs-o.timelineStartMs,duration=o.sourceOutMs-o.sourceInMs;
    if(local<0||local>=duration) return 0;
    let gain=o.volume;
    if(o.fadeInMs>0&&local<o.fadeInMs) gain*=local/o.fadeInMs;
    const remaining=duration-local;
    if(o.fadeOutMs>0&&remaining<o.fadeOutMs) gain*=Math.max(0,remaining/o.fadeOutMs);
    return Math.max(0,Math.min(1,gain));
  }
  sourceTimeAt(timelineMs:number):number {
    return this.options.sourceInMs+(timelineMs-this.options.timelineStartMs);
  }
  async close():Promise<void> {try{await this.iterator.return?.(undefined as never);}catch{}}
}
export function createTrackCursor(track:AudioTrack,sessionId:string,decoder:NativeMediaDecodeModule):StreamingAudioCursor {
  return new StreamingAudioCursor({
    id:track.id,sessionId,iterator:readAudioChunks(sessionId,decoder),
    sourceInMs:track.sourceInMs,sourceOutMs:track.sourceOutMs,timelineStartMs:track.timelineStartMs,
    volume:track.volume,fadeInMs:track.fadeInMs,fadeOutMs:track.fadeOutMs,muted:track.muted,
  });
}
export function createClipAudioCursor(clip:TimelineClip,sessionId:string,decoder:NativeMediaDecodeModule):StreamingAudioCursor {
  return new StreamingAudioCursor({
    id:clip.id,sessionId,iterator:readAudioChunks(sessionId,decoder),
    sourceInMs:clip.inMs,sourceOutMs:clip.outMs,timelineStartMs:clip.startMs,
    volume:1,fadeInMs:0,fadeOutMs:0,muted:clip.muted,
  });
}
export async function mixStreamingAudioWindow(
  cursors:StreamingAudioCursor[],startTimeMs:number,durationMs:number,sampleRate:number,
):Promise<Float32Array> {
  const frames=Math.max(1,Math.round(durationMs*sampleRate/1000));
  const output=new Float32Array(frames*2);
  for(const cursor of cursors) await cursor.addToWindow(output,startTimeMs,frames,sampleRate);
  // Transparent soft-knee limiter: bit-exact below the knee, smooth saturation above it.
  for(let i=0;i<output.length;i++) output[i]=softKneeLimit(output[i]);
  return output;
}
export const LIMITER_KNEE=0.8;
/** Identity for |x| <= knee; tanh-shaped, C1-continuous saturation toward +/-1 above it. Non-finite input -> 0. */
export function softKneeLimit(x:number,knee:number=LIMITER_KNEE):number {
  if(!Number.isFinite(x)) return 0;
  const a=Math.abs(x);
  if(a<=knee) return x;
  const headroom=1-knee;
  return Math.sign(x)*(knee+headroom*Math.tanh((a-knee)/headroom));
}
export function nextClipBoundary(clips:TimelineClip[],timeMs:number,endMs:number):number {
  let boundary=endMs;
  for(const clip of clips) {
    const start=clip.startMs;
    const end=clip.startMs+Math.max(0,clip.outMs-clip.inMs);
    if(start>timeMs+0.0001) boundary=Math.min(boundary,start);
    if(end>timeMs+0.0001) boundary=Math.min(boundary,end);
  }
  return boundary;
}
