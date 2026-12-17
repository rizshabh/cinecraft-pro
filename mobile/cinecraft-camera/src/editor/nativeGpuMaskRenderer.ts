import {NativeModules,Platform} from 'react-native';
import type {MaskColorGrade} from './maskEffects';

interface NativeGpuResult {rgbaBase64:string;width:number;height:number;backend:string}
export interface NativeGpuMaskRendererModule {
  getCapabilities():Promise<{platform:string;available:boolean;backend:string;maxTextureSize?:number;note:string}>;
  releaseResources?():Promise<boolean>;
  applyMaskedGrade(
    rgbaBase64:string,maskAlpha:string,width:number,height:number,maskWidth:number,maskHeight:number,
    exposure:number,contrast:number,saturation:number,temperature:number,tint:number,fade:number,maskStrength:number,invertMask:boolean,
  ):Promise<NativeGpuResult>;
}
const native=NativeModules.CineGpuMaskRenderer as NativeGpuMaskRendererModule|undefined;
function encodeBase64(bytes:Uint8Array):string {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let out='';
  for(let i=0;i<bytes.length;i+=3){const a=bytes[i],hb=i+1<bytes.length,hc=i+2<bytes.length,b=hb?bytes[i+1]:0,c=hc?bytes[i+2]:0;
    out+=alphabet[a>>2]+alphabet[((a&3)<<4)|(b>>4)]+(hb?alphabet[((b&15)<<2)|(c>>6)]:'=')+(hc?alphabet[c&63]:'=');}
  return out;
}
function decodeBase64(value:string):Uint8Array {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';const clean=value.replace(/[^A-Za-z0-9+/=]/g,'');
  const out=new Uint8Array(Math.floor(clean.length*3/4)-(clean.endsWith('==')?2:clean.endsWith('=')?1:0));let cursor=0;
  for(let i=0;i<clean.length;i+=4){const a=alphabet.indexOf(clean[i]),b=alphabet.indexOf(clean[i+1]),c=clean[i+2]==='='?0:alphabet.indexOf(clean[i+2]),d=clean[i+3]==='='?0:alphabet.indexOf(clean[i+3]),n=(a<<18)|(b<<12)|(c<<6)|d;
    if(cursor<out.length)out[cursor++]=(n>>16)&255;if(cursor<out.length)out[cursor++]=(n>>8)&255;if(cursor<out.length)out[cursor++]=n&255;}
  return out;
}
export function getNativeGpuMaskCapabilities() {
  return native?native.getCapabilities():Promise.resolve({platform:Platform.OS,available:false,backend:'none',note:'Native GPU mask renderer is not linked.'});
}
export async function applyNativeGpuMaskGrade(
  rgba:Uint8Array,width:number,height:number,maskAlpha:Uint8Array,maskWidth:number,maskHeight:number,
  grade:MaskColorGrade,maskStrength=1,invertMask=false,
):Promise<{rgba:Uint8Array;backend:string}> {
  if(!native)throw new Error('Native GPU mask renderer is not installed.');
  if(rgba.length!==width*height*4||maskAlpha.length!==maskWidth*maskHeight)throw new Error('GPU mask input buffer sizes are invalid.');
  const result=await native.applyMaskedGrade(encodeBase64(rgba),encodeBase64(maskAlpha),width,height,maskWidth,maskHeight,
    grade.exposureStops,grade.contrast,grade.saturation,grade.temperature,grade.tint,grade.fade,Math.max(0,Math.min(1,maskStrength)),invertMask);
  const output=decodeBase64(result.rgbaBase64);
  if(result.width!==width||result.height!==height||output.length!==rgba.length)throw new Error('Native GPU renderer returned an invalid output frame.');
  return {rgba:output,backend:result.backend};
}

/** Explicitly releases cached native GPU resources when leaving heavy editing work. */
export async function releaseNativeGpuMaskResources():Promise<boolean> {
  if(!native?.releaseResources) return false;
  return native.releaseResources();
}
