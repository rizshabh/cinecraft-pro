import {mixAudioTracks,floatPcmToInt16} from './audioMixer';
import {exportMaskedVideoWithAudio} from './exportPipeline';
import type {AudioTrack} from './audioTracks';

const track:AudioTrack={id:'a',sourceUri:'memory://a',fileName:'a.wav',sourceDurationMs:1000,sourceInMs:0,sourceOutMs:1000,timelineStartMs:0,volume:1,fadeInMs:0,fadeOutMs:0,muted:false};
describe('CineCraft export audio and orchestration',()=>{
  test('mixes mono PCM to stereo and converts to int16',()=>{
    const mixed=mixAudioTracks([{track,samples:new Float32Array([0.5,0.5,0.5,0.5]),sampleRate:48000,channels:1}],0,2,48000);
    expect(mixed.channels).toBe(2);
    expect(mixed.samples[0]).toBeCloseTo(1/3,5);
    expect(floatPcmToInt16(new Float32Array([-1,0,1]))).toEqual(new Int16Array([-32768,0,32767]));
  });
  test('writes timestamp-ordered masked video and audio, then finishes',async()=>{
    const calls:string[]=[];
    const frame={width:1,height:1,data:new Uint8Array([10,20,30,255])};
    const sink={
      begin:async()=>{calls.push('begin');},
      writeVideo:async(_f:any,t:number)=>{calls.push(`v${t}`);},
      writeAudio:async(_p:any,t:number)=>{calls.push(`a${t}`);},
      finish:async()=>({outputUri:'file:///out.mp4',durationMs:40,bytesWritten:100}),
      abort:async(r:string)=>{calls.push(`abort:${r}`);},
    };
    const result=await exportMaskedVideoWithAudio({masks:[],frames:[{base:frame,effect:frame,timeMs:0},{base:frame,effect:frame,timeMs:40}],audioTracks:[{track,samples:new Float32Array(4800),sampleRate:48000,channels:1}],audioChunkMs:20,sink});
    expect(result.status).toBe('completed');
    expect(result.videoFramesWritten).toBe(2);
    expect(result.audioPacketsWritten).toBe(2);
    expect(calls[0]).toBe('begin');
    expect(calls[calls.length-1]).toBe('v40000');
  });
  test('aborts on cancellation',async()=>{
    let aborted=false;
    const frame={width:1,height:1,data:new Uint8Array([0,0,0,255])};
    const sink={begin:async()=>{},writeVideo:async()=>{},writeAudio:async()=>{},finish:async()=>({outputUri:'',durationMs:0,bytesWritten:0}),abort:async()=>{aborted=true;}};
    const result=await exportMaskedVideoWithAudio({masks:[],frames:[{base:frame,effect:frame,timeMs:0}],audioTracks:[],sink,isCancelled:()=>true});
    expect(result.status).toBe('cancelled'); expect(aborted).toBe(true);
  });
});
