import type {MaskKeyframe} from './masks';
import type {MaskTrackingSample} from './maskTracking';

export interface TrackingPathPoint extends MaskKeyframe {
  confidence: number;
  interpolated: boolean;
}
const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
const shortestAngle=(a:number,b:number)=>((b-a+540)%360)-180;
function interpolateSample(a:MaskTrackingSample,b:MaskTrackingSample,timeMs:number):TrackingPathPoint {
  const t=clamp01((timeMs-a.timeMs)/(b.timeMs-a.timeMs));
  return {
    timeMs,
    x:a.x+(b.x-a.x)*t,
    y:a.y+(b.y-a.y)*t,
    scaleX:a.scaleX+(b.scaleX-a.scaleX)*t,
    scaleY:a.scaleY+(b.scaleY-a.scaleY)*t,
    rotationDeg:a.rotationDeg+shortestAngle(a.rotationDeg,b.rotationDeg)*t,
    opacity:a.opacity+(b.opacity-a.opacity)*t,
    confidence:a.confidence+(b.confidence-a.confidence)*t,
    interpolated:true,
  };
}
/** Fills temporal gaps between supplied tracking samples; does not detect objects itself. */
export function resampleTrackingPath(samples:MaskTrackingSample[], intervalMs:number):TrackingPathPoint[] {
  const ordered=[...samples].filter(s=>Number.isFinite(s.timeMs)).sort((a,b)=>a.timeMs-b.timeMs);
  if(!ordered.length || !Number.isFinite(intervalMs) || intervalMs<1) return [];
  if(ordered.length===1) return [{...ordered[0],interpolated:false}];
  const output:TrackingPathPoint[]=[];
  for(let i=0;i<ordered.length-1;i++) {
    const a=ordered[i],b=ordered[i+1];
    if(i===0) output.push({...a,interpolated:false});
    const steps=Math.max(1,Math.ceil((b.timeMs-a.timeMs)/intervalMs));
    for(let step=1;step<steps;step++)
      output.push(interpolateSample(a,b,a.timeMs+(b.timeMs-a.timeMs)*step/steps));
    output.push({...b,interpolated:false});
  }
  return output;
}
/** Confidence-weighted local smoothing of tracking centres and scales. */
export function smoothTrackingPath(
  path:TrackingPathPoint[], radius=2, strength=0.65,
):TrackingPathPoint[] {
  if(path.length<3) return path.map(p=>({...p}));
  const r=Math.max(1,Math.min(20,Math.floor(radius)));
  const amount=clamp01(strength);
  return path.map((point,index)=>{
    let sx=0,sy=0,ssx=0,ssy=0,weight=0;
    for(let j=Math.max(0,index-r);j<=Math.min(path.length-1,index+r);j++) {
      const distance=Math.abs(j-index);
      const w=(1-distance/(r+1))*Math.max(0.05,path[j].confidence);
      sx+=path[j].x*w; sy+=path[j].y*w;
      ssx+=path[j].scaleX*w; ssy+=path[j].scaleY*w; weight+=w;
    }
    if(!weight) return {...point};
    return {
      ...point,
      x:point.x*(1-amount)+(sx/weight)*amount,
      y:point.y*(1-amount)+(sy/weight)*amount,
      scaleX:point.scaleX*(1-amount)+(ssx/weight)*amount,
      scaleY:point.scaleY*(1-amount)+(ssy/weight)*amount,
    };
  });
}

/** Returns a confidence-aware tracking path with bounded temporal gaps.
 * The path is interpolated only between supplied samples; this is not object detection. */
export function resampleTrackingPathBounded(
  samples:MaskTrackingSample[], intervalMs:number, maxSamples=20000,
):TrackingPathPoint[] {
  if(!Number.isInteger(maxSamples)||maxSamples<1) return [];
  const ordered=[...samples].filter(s=>Number.isFinite(s.timeMs)).sort((a,b)=>a.timeMs-b.timeMs);
  if(!ordered.length||!Number.isFinite(intervalMs)||intervalMs<1) return [];
  const estimated=ordered.slice(1).reduce((sum,b,i)=>sum+Math.max(1,Math.ceil((b.timeMs-ordered[i].timeMs)/intervalMs)),1);
  if(estimated>maxSamples) throw new Error(`Tracking resample would create ${estimated} points; limit is ${maxSamples}. Increase the interval or reduce the time range.`);
  return resampleTrackingPath(ordered,intervalMs);
}
/** Smooths rotation over the shortest angular path as well as centre/scale.
 * The first and last samples remain anchored to avoid endpoint drift. */
export function smoothTrackingPathAdvanced(
  path:TrackingPathPoint[], radius=2, strength=0.65,
):TrackingPathPoint[] {
  if(path.length<3) return path.map(point=>({...point}));
  const r=Math.max(1,Math.min(20,Math.floor(radius)));
  const amount=clamp01(strength);
  return path.map((point,index)=>{
    if(index===0||index===path.length-1) return {...point};
    let total=0,x=0,y=0,sx=0,sy=0,opacity=0,rotation=0;
    for(let j=Math.max(0,index-r);j<=Math.min(path.length-1,index+r);j++) {
      const distance=Math.abs(index-j),weight=(1-distance/(r+1))*Math.max(0.05,path[j].confidence);
      total+=weight;x+=path[j].x*weight;y+=path[j].y*weight;
      sx+=path[j].scaleX*weight;sy+=path[j].scaleY*weight;
      opacity+=path[j].opacity*weight;
      rotation+=shortestAngle(point.rotationDeg,path[j].rotationDeg)*weight;
    }
    if(!total) return {...point};
    return {...point,x:point.x*(1-amount)+(x/total)*amount,y:point.y*(1-amount)+(y/total)*amount,
      scaleX:point.scaleX*(1-amount)+(sx/total)*amount,scaleY:point.scaleY*(1-amount)+(sy/total)*amount,
      opacity:point.opacity*(1-amount)+(opacity/total)*amount,rotationDeg:point.rotationDeg+(rotation/total)*amount};
  });
}
/** Reports unusually long gaps so editors can identify weakly-supported tracking spans. */
export function findTrackingGaps(samples:MaskTrackingSample[],maxGapMs:number):Array<{startMs:number;endMs:number;gapMs:number}> {
  if(!Number.isFinite(maxGapMs)||maxGapMs<0) return [];
  const ordered=[...samples].filter(s=>Number.isFinite(s.timeMs)).sort((a,b)=>a.timeMs-b.timeMs);
  const gaps:Array<{startMs:number;endMs:number;gapMs:number}>=[];
  for(let i=1;i<ordered.length;i++) {
    const gapMs=ordered[i].timeMs-ordered[i-1].timeMs;
    if(gapMs>maxGapMs) gaps.push({startMs:ordered[i-1].timeMs,endMs:ordered[i].timeMs,gapMs});
  }
  return gaps;
}

/** Resamples supplied tracking observations with smoothstep easing inside each observed interval.
 * This changes interpolation feel only; it does not synthesize detections or bridge missing observations.
 */
export function resampleTrackingPathEased(
  samples:MaskTrackingSample[],intervalMs:number,maxSamples=20000,
):TrackingPathPoint[] {
  const ordered=[...samples].filter(sample=>Number.isFinite(sample.timeMs)).sort((a,b)=>a.timeMs-b.timeMs);
  if(!ordered.length||!Number.isFinite(intervalMs)||intervalMs<1||!Number.isInteger(maxSamples)||maxSamples<1) return [];
  const estimated=ordered.slice(1).reduce((sum,b,i)=>sum+Math.max(1,Math.ceil((b.timeMs-ordered[i].timeMs)/intervalMs)),1);
  if(estimated>maxSamples) throw new Error(`Eased tracking resample exceeds the ${maxSamples}-point safety limit.`);
  const output:TrackingPathPoint[]=[];
  for(let segment=0;segment<ordered.length-1;segment++) {
    const a=ordered[segment],b=ordered[segment+1],duration=b.timeMs-a.timeMs;
    if(duration<=0) continue;
    for(let time=a.timeMs;time<b.timeMs;time+=intervalMs) {
      const raw=clamp01((time-a.timeMs)/duration),eased=raw*raw*(3-2*raw);
      const lerp=(x:number,y:number)=>x+(y-x)*eased;
      output.push({
        timeMs:time,x:lerp(a.x,b.x),y:lerp(a.y,b.y),
        scaleX:lerp(a.scaleX,b.scaleX),scaleY:lerp(a.scaleY,b.scaleY),
        rotationDeg:a.rotationDeg+shortestAngle(a.rotationDeg,b.rotationDeg)*eased,
        opacity:lerp(a.opacity,b.opacity),confidence:lerp(a.confidence,b.confidence),interpolated:raw>0,
      });
    }
  }
  const last=ordered[ordered.length-1];
  output.push({...last,interpolated:false});
  return output;
}
/** Splits samples into independent runs so smoothing never crosses a low-confidence temporal gap. */
export function splitTrackingRuns(
  samples:MaskTrackingSample[],maxGapMs:number,minConfidence=0,
):MaskTrackingSample[][] {
  const ordered=[...samples].filter(s=>Number.isFinite(s.timeMs)&&Number.isFinite(s.confidence))
    .sort((a,b)=>a.timeMs-b.timeMs);
  const runs:MaskTrackingSample[][]=[];let current:MaskTrackingSample[]=[];
  for(const sample of ordered) {
    if(sample.confidence<minConfidence) {
      if(current.length) runs.push(current);current=[];continue;
    }
    if(current.length&&sample.timeMs-current[current.length-1].timeMs>maxGapMs) {
      runs.push(current);current=[];
    }
    current.push(sample);
  }
  if(current.length) runs.push(current);
  return runs;
}
