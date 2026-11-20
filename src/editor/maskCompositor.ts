import type {MaskLayer} from './masks';
import {rasterizeMaskPreview, type MaskPreviewFrame} from './maskPreview';

export interface RgbaFrame {
  width: number;
  height: number;
  data: Uint8Array;
}
export interface CompositeOptions {
  /** Rows per processing batch. Smaller values reduce temporary working memory. */
  tileRows?: number;
  /** Multiply mask coverage by this effect opacity (0..1). */
  effectOpacity?: number;
}
function validateFrame(frame:RgbaFrame):void {
  if(!Number.isInteger(frame.width)||!Number.isInteger(frame.height)||frame.width<1||frame.height<1)
    throw new Error('RGBA frame dimensions must be positive integers.');
  if(frame.data.length!==frame.width*frame.height*4)
    throw new Error('RGBA frame data length does not match its dimensions.');
}
function sampleAlpha(mask:MaskPreviewFrame,x:number,y:number,width:number,height:number):number {
  const mx=Math.min(mask.width-1,Math.floor((x+0.5)*mask.width/width));
  const my=Math.min(mask.height-1,Math.floor((y+0.5)*mask.height/height));
  return mask.alpha[my*mask.width+mx]/255;
}
/** Blends an effect RGBA frame over a base frame through the mask alpha.
 * This is a real raw-pixel compositing primitive; decoding/encoding video containers
 * and connecting native frame buffers are separate platform integration work.
 */
export function compositeRgbaFrame(
  base:RgbaFrame,
  effect:RgbaFrame,
  mask:MaskPreviewFrame,
  options:CompositeOptions={},
):RgbaFrame {
  validateFrame(base); validateFrame(effect);
  if(base.width!==effect.width||base.height!==effect.height)
    throw new Error('Base and effect frames must have identical dimensions.');
  if(mask.width<1||mask.height<1||mask.alpha.length!==mask.width*mask.height)
    throw new Error('Mask alpha dimensions are invalid.');
  const opacity=Math.max(0,Math.min(1,options.effectOpacity ?? 1));
  const rows=Math.max(1,Math.min(base.height,Math.floor(options.tileRows ?? 32)));
  const output=new Uint8Array(base.data.length);
  for(let startY=0;startY<base.height;startY+=rows) {
    const endY=Math.min(base.height,startY+rows);
    for(let y=startY;y<endY;y++) for(let x=0;x<base.width;x++) {
      const i=(y*base.width+x)*4;
      const a=sampleAlpha(mask,x,y,base.width,base.height)*opacity;
      for(let c=0;c<3;c++) output[i+c]=Math.round(base.data[i+c]*(1-a)+effect.data[i+c]*a);
      output[i+3]=Math.round(base.data[i+3]*(1-a)+effect.data[i+3]*a);
    }
  }
  return {width:base.width,height:base.height,data:output};
}
/** Convenience path: rasterizes masks at frame size, subject to the caller's chosen cap. */
export function compositeWithMaskLayers(
  base:RgbaFrame,
  effect:RgbaFrame,
  masks:MaskLayer[],
  timeMs:number,
  options:CompositeOptions & {maxMaskDimension?:number}={},
):RgbaFrame {
  const mask=rasterizeMaskPreview(masks,base.width,base.height,timeMs,options.maxMaskDimension ?? 256);
  return compositeRgbaFrame(base,effect,mask,options);
}
