import {exportTimelineStreaming} from './streamingExport';
import type {NativeMediaDecodeModule,NativeDecodedChunk} from './nativeMediaDecode';
import type {NativeVideoExportModule} from './nativeVideoExport';
import {createMaskLayer} from './masks';

const g=globalThis as unknown as {btoa:(s:string)=>string;atob:(s:string)=>string};
const encode=(bytes:number[])=>g.btoa(String.fromCharCode(...bytes));
describe('streaming timeline export',()=>{
  it('renders masked grade, mixes source and music audio, and closes native sessions',async()=>{
    const rgbaBytes=[100,100,100,255,100,100,100,255,100,100,100,255,100,100,100,255];
    const rgba=encode(rgbaBytes);
    const pcm=encode([0xe8,0x03,0x18,0xfc,0xd0,0x07,0x30,0xf8]);
    let openCount=0,closed=0,videoIndex=0;
    const audioIndices:Record<string,number>={};
    const decoder:NativeMediaDecodeModule={
      open:async(uri)=>{const id=`session-${++openCount}`;audioIndices[id]=0;return {
        sessionId:id,durationMs:80,hasVideo:uri.includes('video'),hasAudio:true,width:2,height:2,sampleRate:48000,channels:2,
      };},
      readNextVideo:async()=>[
        {done:false,dataBase64:rgba,presentationTimeUs:0,width:2,height:2,pixelFormat:'rgba8888'},
        {done:false,dataBase64:rgba,presentationTimeUs:40000,width:2,height:2,pixelFormat:'rgba8888'},
        {done:true},
      ][videoIndex++] as NativeDecodedChunk,
      readNextAudio:async(id)=> {
        const index=audioIndices[id]++;
        return index===0
          ? {done:false,dataBase64:pcm,presentationTimeUs:0,sampleRate:48000,channels:2,sampleFormat:'pcm16'}
          : {done:true};
      },
      close:async()=>{closed++;},
    };
    const videoOutputs:string[]=[],audioOutputs:string[]=[];
    const encoder:NativeVideoExportModule={
      getCapabilities:async()=>({platform:'test',available:true,videoCodecs:['h264'],audioCodecs:['aac'],acceptsRgbaFrames:true,acceptsPcm16Audio:true,writesMp4:true,note:''}),
      begin:async()=>({sessionId:'export',outputUri:'file:///out.mp4'}),
      writeRgbaFrame:async(_id,frame)=>{videoOutputs.push(frame);},
      writePcm16Audio:async(_id,pcm16)=>{audioOutputs.push(pcm16);},
      finish:async()=>({outputUri:'file:///out.mp4',durationMs:80,bytesWritten:1234}),
      cancel:async()=>{},
    };
    const mask=createMaskLayer('mask','ellipse');
    mask.size={x:2,y:2};mask.feather=0;
    const result=await exportTimelineStreaming({
      clips:[{id:'c',sourceUri:'file:///video.mp4',sourceDurationMs:80,inMs:0,outMs:80,startMs:0,playbackRate:1,muted:false}],
      masks:[mask],maskEffectPreset:'warm',
      audioTracks:[{id:'music',sourceUri:'file:///music.mp3',fileName:'music.mp3',sourceDurationMs:80,sourceInMs:0,sourceOutMs:80,timelineStartMs:0,volume:0.5,fadeInMs:0,fadeOutMs:0,muted:false}],
      config:{outputUri:'/tmp/out.mp4',width:2,height:2,fps:25,bitrate:1000000,codec:'h264'},
      nativeDecoder:decoder,nativeEncoder:encoder,
    });
    expect(result.status).toBe('completed');
    expect(result.framesWritten).toBe(2);
    expect(result.audioChunksWritten).toBe(4);
    expect(videoOutputs).toHaveLength(2);
    expect(g.atob(videoOutputs[0])).not.toBe(g.atob(rgba));
    expect(audioOutputs).toHaveLength(4);
    expect(openCount).toBe(2);
    expect(closed).toBe(2);
  });
  it('hands opaque native frame handles directly to the encoder when no JS effect is required',async()=>{
    let normalReads=0,handleReads=0;
    const handles:string[]=[];
    const decoder:NativeMediaDecodeModule={
      open:async()=>({sessionId:'native-frame-session',durationMs:40,hasVideo:true,hasAudio:false,width:2,height:2,sampleRate:48000,channels:2}),
      readNextVideo:async()=>{normalReads++;throw new Error('base64 frame path should not run');},
      readNextVideoHandle:async()=>handleReads++===0?({done:false,frameHandle:'native-frame-1',presentationTimeUs:0,width:2,height:2}):({done:true}),
      readNextAudio:async()=>({done:true}),
      close:async()=>{},
    };
    const encoder:NativeVideoExportModule={
      getCapabilities:async()=>({platform:'test',available:true,videoCodecs:['h264'],audioCodecs:['aac'],acceptsRgbaFrames:true,acceptsPcm16Audio:true,writesMp4:true,note:''}),
      begin:async()=>({sessionId:'handle-export',outputUri:'file:///handles.mp4'}),
      writeRgbaFrame:async()=>{throw new Error('base64 encoder path should not run');},
      writeRgbaFrameHandle:async(_id,handle)=>{handles.push(handle);},
      writePcm16Audio:async()=>{},
      finish:async()=>({outputUri:'file:///handles.mp4',durationMs:40,bytesWritten:100}),
      cancel:async()=>{},
    };
    const result=await exportTimelineStreaming({
      clips:[{id:'c',sourceUri:'file:///video.mp4',sourceDurationMs:40,inMs:0,outMs:40,startMs:0,playbackRate:1,muted:true}],
      masks:[],maskEffectPreset:'none',
      config:{outputUri:'/tmp/handles.mp4',width:2,height:2,fps:25,bitrate:1000000,codec:'h264'},
      nativeDecoder:decoder,nativeEncoder:encoder,
    });
    expect(result.status).toBe('completed');
    expect(handles).toEqual(['native-frame-1']);
    expect(normalReads).toBe(0);
  });

});
