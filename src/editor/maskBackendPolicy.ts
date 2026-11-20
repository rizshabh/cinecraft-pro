export type MaskBackend = 'gpu' | 'native-cpu' | 'javascript';
export interface MaskBackendCapabilities {
  nativeAvailable:boolean;
  gpuAvailable:boolean;
  maxTextureSize?:number;
  maxFramePixels?:number;
}
export interface MaskBackendRequest {
  width:number;
  height:number;
  preferQuality:boolean;
}
/** Conservative selector: never selects GPU unless the native runtime explicitly confirms it. */
export function selectMaskBackend(
  capabilities:MaskBackendCapabilities,
  request:MaskBackendRequest,
):MaskBackend {
  const pixels=request.width*request.height;
  if(!Number.isFinite(pixels)||request.width<1||request.height<1) return 'javascript';
  if(capabilities.gpuAvailable &&
    (!capabilities.maxTextureSize || Math.max(request.width,request.height)<=capabilities.maxTextureSize)) return 'gpu';
  if(capabilities.nativeAvailable &&
    (!capabilities.maxFramePixels || pixels<=capabilities.maxFramePixels)) return 'native-cpu';
  return 'javascript';
}
