import type {MaskLayer} from './masks';
import type {RgbaFrame} from './maskCompositor';
import {rasterizeMaskPreview} from './maskPreview';
import {compositeRgbaFrame} from './maskCompositor';

export interface MaskRenderInputFrame {
  base:RgbaFrame;
  effect:RgbaFrame;
  timeMs:number;
}
export interface MaskFrameSink {
  writeFrame(frame:RgbaFrame,timeMs:number,index:number):Promise<void>;
  finish():Promise<void>;
  abort(reason:string):Promise<void>;
}
export interface MaskRenderOptions {
  masks:MaskLayer[];
  frames:MaskRenderInputFrame[];
  sink:MaskFrameSink;
  effectOpacity?:number;
  maxMaskDimension?:number;
  isCancelled?:()=>boolean;
  onProgress?:(completed:number,total:number)=>void;
}
export interface MaskRenderResult {
  framesWritten:number;
  durationMs:number;
  status:'completed'|'cancelled';
}
/**
 * Sequential render coordinator. The sink must be backed by a real platform encoder
 * before this produces a video file; this module itself writes composited RGBA frames.
 */
export async function renderMaskedFrames(options:MaskRenderOptions):Promise<MaskRenderResult> {
  const {frames,sink}=options;
  let completed=0;
  const start=frames[0]?.timeMs ?? 0;
  try {
    for(let index=0;index<frames.length;index++) {
      if(options.isCancelled?.()) {
        await sink.abort('Render cancelled by user.');
        return {framesWritten:completed,durationMs:Math.max(0,(frames[index-1]?.timeMs ?? start)-start),status:'cancelled'};
      }
      const input=frames[index];
      if(input.base.width!==input.effect.width||input.base.height!==input.effect.height)
        throw new Error(`Frame ${index} base/effect dimensions do not match.`);
      const mask=rasterizeMaskPreview(
        options.masks,input.base.width,input.base.height,input.timeMs,
        options.maxMaskDimension ?? 256,
      );
      const output=compositeRgbaFrame(input.base,input.effect,mask,{effectOpacity:options.effectOpacity});
      await sink.writeFrame(output,input.timeMs,index);
      completed++;
      options.onProgress?.(completed,frames.length);
    }
    await sink.finish();
    const end=frames[frames.length-1]?.timeMs ?? start;
    return {framesWritten:completed,durationMs:Math.max(0,end-start),status:'completed'};
  } catch(error) {
    await sink.abort(error instanceof Error?error.message:'Unknown render error');
    throw error;
  }
}
