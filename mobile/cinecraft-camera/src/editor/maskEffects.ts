import type {MaskPreviewFrame} from './maskPreview';

export type MaskEffectPreset='none'|'cinematic'|'warm'|'cool'|'monochrome';
export interface MaskColorGrade {
  exposureStops:number;
  contrast:number;
  saturation:number;
  temperature:number;
  tint:number;
  fade:number;
}
export const MASK_COLOR_GRADES:Record<MaskEffectPreset,MaskColorGrade>={
  none:{exposureStops:0,contrast:1,saturation:1,temperature:0,tint:0,fade:0},
  cinematic:{exposureStops:-0.12,contrast:1.16,saturation:0.86,temperature:0.025,tint:0.008,fade:0.025},
  warm:{exposureStops:0.08,contrast:1.05,saturation:1.12,temperature:0.09,tint:0.015,fade:0},
  cool:{exposureStops:-0.04,contrast:1.1,saturation:0.92,temperature:-0.085,tint:-0.012,fade:0},
  monochrome:{exposureStops:0,contrast:1.12,saturation:0,temperature:0,tint:0,fade:0.015},
};
export interface MutableRgbaFrame {width:number;height:number;data:Uint8Array}
export function applyMaskedColorGradeInPlace(
  frame:MutableRgbaFrame,mask:MaskPreviewFrame,grade:MaskColorGrade,strength=1,
):MutableRgbaFrame {
  if(frame.width<1||frame.height<1||frame.data.length!==frame.width*frame.height*4)
    throw new Error('Invalid RGBA frame for masked colour grading.');
  if(mask.alpha.length!==mask.width*mask.height||mask.width<1||mask.height<1)
    throw new Error('Invalid mask alpha buffer for colour grading.');
  const effectStrength=Number.isFinite(strength)?Math.max(0,Math.min(1,strength)):0;
  const exposure=Math.pow(2,grade.exposureStops);
  const contrast=Math.max(0,Math.min(3,grade.contrast));
  const saturation=Math.max(0,Math.min(3,grade.saturation));
  const temperature=Math.max(-0.25,Math.min(0.25,grade.temperature));
  const tint=Math.max(-0.25,Math.min(0.25,grade.tint));
  const fade=Math.max(0,Math.min(0.25,grade.fade));
  for(let y=0;y<frame.height;y++) {
    const my=Math.min(mask.height-1,Math.floor((y+0.5)*mask.height/frame.height));
    for(let x=0;x<frame.width;x++) {
      const mx=Math.min(mask.width-1,Math.floor((x+0.5)*mask.width/frame.width));
      const alpha=(mask.alpha[my*mask.width+mx]/255)*effectStrength;
      if(alpha<=0) continue;
      const i=(y*frame.width+x)*4;
      const r=frame.data[i],g=frame.data[i+1],b=frame.data[i+2];
      const rr=(r/255-0.5)*contrast+0.5;
      const gg=(g/255-0.5)*contrast+0.5;
      const bb=(b/255-0.5)*contrast+0.5;
      const luminance=0.2126*rr+0.7152*gg+0.0722*bb;
      const tr=(luminance+(rr-luminance)*saturation)*exposure+temperature+fade;
      const tg=(luminance+(gg-luminance)*saturation)*exposure+tint+fade;
      const tb=(luminance+(bb-luminance)*saturation)*exposure-temperature*0.85+fade;
      frame.data[i]=Math.round(r*(1-alpha)+Math.max(0,Math.min(1,tr))*255*alpha);
      frame.data[i+1]=Math.round(g*(1-alpha)+Math.max(0,Math.min(1,tg))*255*alpha);
      frame.data[i+2]=Math.round(b*(1-alpha)+Math.max(0,Math.min(1,tb))*255*alpha);
    }
  }
  return frame;
}
export function resolveMaskColorGrade(preset:MaskEffectPreset):MaskColorGrade {
  return {...MASK_COLOR_GRADES[preset]};
}
