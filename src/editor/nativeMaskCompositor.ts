import {NativeModules, Platform} from 'react-native';
import type {RgbaFrame} from './maskCompositor';
import type {MaskPreviewFrame} from './maskPreview';

interface NativeCompositorResult {
  rgbaBase64: string;
  width: number;
  height: number;
  backend: string;
}
interface NativeCompositorModule {
  compositeRgba(
    baseRgba: string, effectRgba: string, maskAlpha: string,
    width: number, height: number, effectOpacity: number,
  ): Promise<NativeCompositorResult>;
  getBackendInfo(): Promise<{platform:string;backend:string;gpuAvailable:boolean;note:string}>;
}
const nativeModule = NativeModules.CineMaskCompositor as NativeCompositorModule | undefined;
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function encodeBase64(bytes:Uint8Array):string {
  let output='';
  for(let i=0;i<bytes.length;i+=3) {
    const a=bytes[i], hasB=i+1<bytes.length, hasC=i+2<bytes.length;
    const b=hasB?bytes[i+1]:0, c=hasC?bytes[i+2]:0;
    output+=alphabet[a>>2]+alphabet[((a&3)<<4)|(b>>4)]+(hasB?alphabet[((b&15)<<2)|(c>>6)]:'=')+(hasC?alphabet[c&63]:'=');
  }
  return output;
}
function decodeBase64(value:string):Uint8Array {
  const clean=value.replace(/[^A-Za-z0-9+/=]/g,'');
  const output:number[]=[];
  for(let i=0;i<clean.length;i+=4) {
    const a=alphabet.indexOf(clean[i]), b=alphabet.indexOf(clean[i+1]);
    const c=clean[i+2]==='='?-1:alphabet.indexOf(clean[i+2]);
    const d=clean[i+3]==='='?-1:alphabet.indexOf(clean[i+3]);
    if(a<0||b<0) throw new Error('Native compositor returned invalid base64.');
    output.push((a<<2)|(b>>4));
    if(c>=0) output.push(((b&15)<<4)|(c>>2));
    if(d>=0&&c>=0) output.push(((c&3)<<6)|d);
  }
  return new Uint8Array(output);
}
export interface NativeMaskCompositeResult {
  frame:RgbaFrame;
  backend:'native-cpu';
}
/** Calls the platform CPU compositor. Large per-frame base64 transfers are intentionally explicit. */
export async function compositeRgbaFrameNative(
  base:RgbaFrame,effect:RgbaFrame,mask:MaskPreviewFrame,effectOpacity=1,
):Promise<NativeMaskCompositeResult> {
  if(!nativeModule) throw new Error(`Native mask compositor is not installed on ${Platform.OS}.`);
  if(base.width!==effect.width||base.height!==effect.height) throw new Error('Base and effect frames must have identical dimensions.');
  if(mask.width<1||mask.height<1||mask.alpha.length!==mask.width*mask.height) throw new Error('Mask alpha buffer is invalid.');
  const scaledMask=new Uint8Array(base.width*base.height);
  for(let y=0;y<base.height;y++) for(let x=0;x<base.width;x++) {
    const mx=Math.min(mask.width-1,Math.floor((x+0.5)*mask.width/base.width));
    const my=Math.min(mask.height-1,Math.floor((y+0.5)*mask.height/base.height));
    scaledMask[y*base.width+x]=mask.alpha[my*mask.width+mx];
  }
  const result=await nativeModule.compositeRgba(
    encodeBase64(base.data),encodeBase64(effect.data),encodeBase64(scaledMask),
    base.width,base.height,Math.max(0,Math.min(1,effectOpacity)),
  );
  if(result.width!==base.width||result.height!==base.height) throw new Error('Native compositor returned unexpected dimensions.');
  const data=decodeBase64(result.rgbaBase64);
  if(data.length!==base.width*base.height*4) throw new Error('Native compositor returned an incomplete RGBA buffer.');
  return {frame:{width:result.width,height:result.height,data},backend:'native-cpu'};
}
export async function getNativeMaskCompositorInfo() {
  if(!nativeModule) return {platform:Platform.OS,backend:'javascript',gpuAvailable:false,note:'Native compositor is not linked in this build.'};
  return nativeModule.getBackendInfo();
}
