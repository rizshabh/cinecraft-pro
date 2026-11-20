import {NativeModules, Platform} from 'react-native';

export interface NativeDecodedMediaInfo {
  sessionId:string; durationMs:number; hasVideo:boolean; hasAudio:boolean;
  width:number; height:number; sampleRate:number; channels:number;
  videoMime?:string; audioMime?:string;
}
export interface NativeDecodedChunk {
  done:boolean; dataBase64?:string; presentationTimeUs?:number;
  width?:number; height?:number; pixelFormat?:string;
  sampleRate?:number; channels?:number; sampleFormat?:string; frameHandle?:string;
}
export interface NativeMediaDecodeOptions {video?:boolean;audio?:boolean}
export interface NativeMediaDecodeModule {
  open(uri:string,options?:NativeMediaDecodeOptions):Promise<NativeDecodedMediaInfo>;
  readNextVideo(sessionId:string):Promise<NativeDecodedChunk>;
  readNextVideoHandle?(sessionId:string):Promise<NativeDecodedChunk>;
  releaseVideoFrameHandle?(frameHandle:string):Promise<void>;
  readNextAudio(sessionId:string):Promise<NativeDecodedChunk>;
  close(sessionId:string):Promise<void>;
}
const native=NativeModules.CineMediaDecode as NativeMediaDecodeModule|undefined;
export function requireNativeMediaDecode():NativeMediaDecodeModule {
  if(!native) throw new Error(`Native media decoding is not installed on ${Platform.OS}.`);
  return native;
}
function decodeBase64(value:string):Uint8Array {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean=value.replace(/[^A-Za-z0-9+/=]/g,'');
  const out=new Uint8Array(Math.floor(clean.length*3/4)-(clean.endsWith('==')?2:clean.endsWith('=')?1:0));
  let cursor=0;
  for(let i=0;i<clean.length;i+=4) {
    const a=alphabet.indexOf(clean[i]),b=alphabet.indexOf(clean[i+1]);
    const c=clean[i+2]==='='?0:alphabet.indexOf(clean[i+2]);
    const d=clean[i+3]==='='?0:alphabet.indexOf(clean[i+3]);
    const n=(a<<18)|(b<<12)|(c<<6)|d;
    if(cursor<out.length) out[cursor++]=(n>>16)&255;
    if(cursor<out.length) out[cursor++]=(n>>8)&255;
    if(cursor<out.length) out[cursor++]=n&255;
  }
  return out;
}
export interface DecodedVideoFrame {timeMs:number;width:number;height:number;rgba:Uint8Array}
export interface DecodedAudioChunk {timeMs:number;sampleRate:number;channels:1|2;samples:Int16Array}
export async function* readVideoFrames(sessionId:string,module=requireNativeMediaDecode()):AsyncGenerator<DecodedVideoFrame> {
  while(true) {
    const item=await module.readNextVideo(sessionId);
    if(item.done) return;
    if(!item.dataBase64||!item.width||!item.height||!Number.isFinite(item.presentationTimeUs))
      throw new Error('Native decoder returned an incomplete video frame.');
    const rgba=decodeBase64(item.dataBase64);
    if(rgba.length!==item.width*item.height*4) throw new Error('Decoded RGBA frame length does not match its dimensions.');
    yield {timeMs:(item.presentationTimeUs as number)/1000,width:item.width,height:item.height,rgba};
  }
}

export interface DecodedVideoFrameHandle {timeMs:number;width:number;height:number;handle:string}
export async function* readVideoFrameHandles(
  sessionId:string,module=requireNativeMediaDecode(),
):AsyncGenerator<DecodedVideoFrameHandle> {
  if(!module.readNextVideoHandle) throw new Error('Native opaque frame handles are unavailable on this platform.');
  while(true) {
    const item=await module.readNextVideoHandle(sessionId);
    if(item.done) return;
    if(!item.frameHandle||!item.width||!item.height||!Number.isFinite(item.presentationTimeUs))
      throw new Error('Native decoder returned an incomplete opaque frame handle.');
    yield {timeMs:(item.presentationTimeUs as number)/1000,width:item.width,height:item.height,handle:item.frameHandle};
  }
}

export async function* readAudioChunks(sessionId:string,module=requireNativeMediaDecode()):AsyncGenerator<DecodedAudioChunk> {
  while(true) {
    const item=await module.readNextAudio(sessionId);
    if(item.done) return;
    if(!item.dataBase64||!Number.isFinite(item.presentationTimeUs)||!item.sampleRate||!item.channels)
      throw new Error('Native decoder returned an incomplete audio chunk.');
    if(item.sampleFormat!=='pcm16') throw new Error(`Unsupported decoded audio format: ${item.sampleFormat??'unknown'}.`);
    const bytes=decodeBase64(item.dataBase64);
    if(bytes.length%(2*item.channels)!==0) throw new Error('Decoded PCM chunk is not channel-aligned.');
    const samples=new Int16Array(bytes.length/2);
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let i=0;i<samples.length;i++) samples[i]=view.getInt16(i*2,true);
    yield {timeMs:(item.presentationTimeUs as number)/1000,sampleRate:item.sampleRate,channels:item.channels as 1|2,samples};
  }
}
export async function withDecodedMedia<T>(
  uri:string,
  work:(info:NativeDecodedMediaInfo,module:NativeMediaDecodeModule)=>Promise<T>,
  module=requireNativeMediaDecode(),
):Promise<T> {
  const info=await module.open(uri);
  try{return await work(info,module);}
  finally{await module.close(info.sessionId).catch(()=>undefined);}
}
