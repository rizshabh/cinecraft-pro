import type {MaskLayer, Point2D} from './masks';
import {evaluateMaskAtTime} from './maskAnimation';

/** CPU-side signed-distance helpers for mask previews, hit testing and future GPU parity. */
const rotate = (p: Point2D, radians: number): Point2D =>
  ({x:p.x*Math.cos(radians)-p.y*Math.sin(radians), y:p.x*Math.sin(radians)+p.y*Math.cos(radians)});
const length = (p: Point2D) => Math.sqrt(p.x*p.x+p.y*p.y);
function segmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx=b.x-a.x, dy=b.y-a.y, denom=dx*dx+dy*dy;
  const t=denom ? Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/denom)) : 0;
  return length({x:p.x-(a.x+t*dx),y:p.y-(a.y+t*dy)});
}
function polygonContains(p: Point2D, points: Point2D[]): boolean {
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[i], b=points[j];
    if(((a.y>p.y)!==(b.y>p.y)) && p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}
export function maskSignedDistance(mask: MaskLayer, point: Point2D, timeMs=0): number {
  const animated=evaluateMaskAtTime(mask,timeMs);
  const dx=point.x-animated.center.x, dy=point.y-animated.center.y;
  const local=rotate({x:dx/animated.scaleX,y:dy/animated.scaleY},-animated.rotationDeg*Math.PI/180);
  const hx=mask.size.x/2, hy=mask.size.y/2;
  if(mask.shape==='rectangle') {
    const qx=Math.abs(local.x)-hx, qy=Math.abs(local.y)-hy;
    return Math.hypot(Math.max(qx,0),Math.max(qy,0))+Math.min(Math.max(qx,qy),0)-mask.expansion;
  }
  if(mask.shape==='ellipse') {
    const k0=Math.hypot(local.x/hx,local.y/hy);
    const k1=Math.hypot(local.x/(hx*hx),local.y/(hy*hy));
    return (k1 ? (k0*(k0-1)/k1) : -Math.min(hx,hy))-mask.expansion;
  }
  const pts=mask.points.map(p=>rotate({x:(p.x-animated.center.x)/animated.scaleX,y:(p.y-animated.center.y)/animated.scaleY},-animated.rotationDeg*Math.PI/180));
  if(mask.shape==='polygon') {
    let min=Infinity;
    for(let i=0;i<pts.length;i++) min=Math.min(min,segmentDistance(local,pts[i],pts[(i+1)%pts.length]));
    return (polygonContains(local,pts)?-min:min)-mask.expansion;
  }
  let min=Infinity;
  if (pts.length === 1) min = segmentDistance(local, pts[0], pts[0]);
  else for(let i=0;i<pts.length-1;i++) min=Math.min(min,segmentDistance(local,pts[i],pts[i+1]));
  return min-mask.brushSize/2-mask.expansion;
}
export function sampleMaskCoverage(mask: MaskLayer, point: Point2D, timeMs=0): number {
  if(!mask.enabled) return 0;
  const distance=maskSignedDistance(mask,point,timeMs);
  const evaluated=evaluateMaskAtTime(mask,timeMs);
  const softness=Math.max(0.0001,mask.feather);
  const linear=Math.max(0,Math.min(1,0.5-distance/softness));
  const mode=mask.featherMode ?? 'linear';
  let coverage=linear;
  if(mode==='smooth') coverage=linear*linear*(3-2*linear);
  else if(mode==='gaussian') {
    const signed=Math.max(-1,Math.min(1,distance/softness));
    coverage=distance<=-softness/2 ? 1 : distance>=softness/2 ? 0 : Math.exp(-4.5*signed*signed);
  }
  if(mask.feather===0) coverage=distance<=0?1:0;
  coverage*=mask.opacity*evaluated.opacity;
  return mask.invert?1-coverage:coverage;
}

/** Combines enabled mask layers in list order using each layer's add/subtract/intersect mode. */
export function combinedMaskCoverage(masks: MaskLayer[], point: Point2D, timeMs=0): number {
  let result=0;
  let initialized=false;
  for(const mask of masks) {
    if(!mask.enabled) continue;
    const coverage=sampleMaskCoverage(mask,point,timeMs);
    if(!initialized) {
      result=mask.combine==='subtract' ? 1-coverage : coverage;
      initialized=true;
    } else if(mask.combine==='add') result=Math.max(result,coverage);
    else if(mask.combine==='subtract') result*=1-coverage;
    else result*=coverage;
  }
  return initialized ? Math.max(0,Math.min(1,result)) : 0;
}
