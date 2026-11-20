import type {MaskLayer} from './masks';
import {combinedMaskCoverage} from './maskGeometry';
import type {MaskPreviewFrame} from './maskPreview';
import type {MutableRgbaFrame} from './maskEffects';

export interface FrameWorkspace {
  width:number;height:number;
  data:Uint8Array;
  maskAlpha:Uint8Array;
  maskWidth:number;maskHeight:number;
}
export function createFrameWorkspace(width:number,height:number):FrameWorkspace {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096)
    throw new Error('Frame workspace dimensions are invalid or exceed 4K bounds.');
  const scale=Math.min(1,1024/Math.max(width,height));
  const maskWidth=Math.max(1,Math.floor(width*scale)),maskHeight=Math.max(1,Math.floor(height*scale));
  return {width,height,data:new Uint8Array(width*height*4),maskAlpha:new Uint8Array(maskWidth*maskHeight),maskWidth,maskHeight};
}
export function resizeRgbaInto(
  source:{width:number;height:number;data:Uint8Array},target:MutableRgbaFrame,
):MutableRgbaFrame {
  if(source.data.length!==source.width*source.height*4||target.data.length!==target.width*target.height*4)
    throw new Error('RGBA resize buffers do not match their dimensions.');
  if(source.width===target.width&&source.height===target.height) {
    target.data.set(source.data);return target;
  }
  const scale=Math.max(target.width/source.width,target.height/source.height);
  const cropX=(source.width*scale-target.width)/2,cropY=(source.height*scale-target.height)/2;
  for(let y=0;y<target.height;y++) {
    const sy=Math.min(source.height-1,Math.max(0,Math.floor((y+cropY)/scale)));
    for(let x=0;x<target.width;x++) {
      const sx=Math.min(source.width-1,Math.max(0,Math.floor((x+cropX)/scale)));
      const si=(sy*source.width+sx)*4,di=(y*target.width+x)*4;
      target.data[di]=source.data[si];target.data[di+1]=source.data[si+1];
      target.data[di+2]=source.data[si+2];target.data[di+3]=source.data[si+3];
    }
  }
  return target;
}
export function rasterizeMaskInto(
  masks:MaskLayer[],width:number,height:number,timeMs:number,alpha:Uint8Array,
):MaskPreviewFrame {
  if(alpha.length!==width*height) throw new Error('Reusable mask buffer has the wrong size.');
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const coverage=combinedMaskCoverage(masks,{x:(x+0.5)/width,y:(y+0.5)/height},timeMs);
    alpha[y*width+x]=Math.round(Math.max(0,Math.min(1,coverage))*255);
  }
  return {width,height,alpha,activeMaskCount:masks.filter(m=>m.enabled).length,timeMs:Math.max(0,timeMs)};
}
