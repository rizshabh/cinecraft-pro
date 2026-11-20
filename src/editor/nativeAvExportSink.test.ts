
import {createNativeAvExportSink} from './nativeAvExportSink';
import type {NativeVideoExportModule} from './nativeVideoExport';

describe('native AV export sink',()=>{
  test('opens session, writes RGBA and PCM16, then finishes',async()=>{
    const calls:string[]=[];
    const native:NativeVideoExportModule={
      getCapabilities:async()=>({platform:'test',available:true,videoCodecs:['h264'],audioCodecs:['aac'],acceptsRgbaFrames:true,acceptsPcm16Audio:true,writesMp4:true,note:''}),
      begin:async()=>({sessionId:'s1',outputUri:'file:///out.mp4'}),
      writeRgbaFrame:async(_id,_rgba,w,h,pts)=>{calls.push(`v:${w}x${h}:${pts}`);},
      writePcm16Audio:async(_id,pcm,sr,ch,pts)=>{calls.push(`a:${sr}:${ch}:${pts}:${pcm.length}`);},
      finish:async()=>({outputUri:'file:///out.mp4',durationMs:100,bytesWritten:42}),
      cancel:async()=>{calls.push('cancel');},
    };
    const sink=createNativeAvExportSink({outputUri:'/tmp/out.mp4',width:2,height:2,fps:30,bitrate:1000000,codec:'h264'},native);
    await sink.begin();
    await sink.writeVideo({width:2,height:2,data:new Uint8Array(16)},1234,0);
    await sink.writeAudio({startTimeMs:0,sampleRate:48000,channels:2,samples:new Float32Array([0,-1,1,0])},0);
    const result=await sink.finish();
    expect(result.bytesWritten).toBe(42);
    expect(calls[0]).toBe('v:2x2:1234');
    expect(calls[1]).toContain('a:48000:2:0:');
  });
});
