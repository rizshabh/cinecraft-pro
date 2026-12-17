import type {MaskLayer} from './masks';
import type {MaskKeyframe} from './masks';

export type KeyframeInterpolation='hold'|'linear'|'smooth'|'ease-in'|'ease-out';
export interface TimedMaskRange {startMs:number;endMs:number;enabled:boolean}
export interface TemporalMaskLayer {mask:MaskLayer;range:TimedMaskRange;interpolation:KeyframeInterpolation}
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
export function validateTimedMaskRange(range:TimedMaskRange):string[] {
  const e:string[]=[];
  if(!Number.isFinite(range.startMs)||range.startMs<0)e.push('Mask range start must be a non-negative time.');
  if(!Number.isFinite(range.endMs)||range.endMs<=range.startMs)e.push('Mask range end must be later than its start.');
  return e;
}
export function isMaskActiveAt(range:TimedMaskRange,timeMs:number):boolean {
  return range.enabled&&Number.isFinite(timeMs)&&timeMs>=range.startMs&&timeMs<range.endMs;
}
export function evaluateKeyframeProgress(t:number,mode:KeyframeInterpolation):number {
  const x=clamp(t,0,1);
  switch(mode){case 'hold':return 0;case 'ease-in':return x*x;case 'ease-out':return 1-(1-x)*(1-x);case 'smooth':return x*x*(3-2*x);default:return x;}
}
export function interpolateMaskKeyframes(a:MaskKeyframe,b:MaskKeyframe,timeMs:number,mode:KeyframeInterpolation):MaskKeyframe {
  const span=b.timeMs-a.timeMs;if(span<=0)return {...b,timeMs};
  const t=evaluateKeyframeProgress((timeMs-a.timeMs)/span,mode);
  const lerp=(x:number,y:number)=>x+(y-x)*t;
  const delta=((b.rotationDeg-a.rotationDeg+540)%360)-180;
  return {timeMs,x:lerp(a.x,b.x),y:lerp(a.y,b.y),scaleX:lerp(a.scaleX,b.scaleX),scaleY:lerp(a.scaleY,b.scaleY),
    rotationDeg:a.rotationDeg+delta*t,opacity:lerp(a.opacity,b.opacity)};
}
export function clampMaskTransform(input:{x:number;y:number;scaleX:number;scaleY:number;rotationDeg:number;opacity:number}) {
  return {x:clamp(input.x,0,1),y:clamp(input.y,0,1),scaleX:clamp(input.scaleX,0.01,20),
    scaleY:clamp(input.scaleY,0.01,20),rotationDeg:Number.isFinite(input.rotationDeg)?input.rotationDeg%360:0,
    opacity:clamp(input.opacity,0,1)};
}
export function masksActiveForFrame(layers:TemporalMaskLayer[],timeMs:number):MaskLayer[] {
  return layers.filter(item=>isMaskActiveAt(item.range,timeMs)).map(item=>item.mask);
}
