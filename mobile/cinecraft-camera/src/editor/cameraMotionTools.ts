export interface FocusPullPoint {timeMs:number;distance:number}
export interface AnamorphicSettings {squeeze:number;enabled:boolean}
export function validateFocusPull(points:FocusPullPoint[],minDistance:number,maxDistance:number):FocusPullPoint[] {
  const p=[...points].sort((a,b)=>a.timeMs-b.timeMs);
  if(p.length<2)throw new Error('A focus pull needs at least two points.');
  for(let i=0;i<p.length;i++){
    if(!Number.isFinite(p[i].timeMs)||p[i].timeMs<0||!Number.isFinite(p[i].distance)||p[i].distance<minDistance||p[i].distance>maxDistance)throw new Error('Focus pull point is outside the lens-reported range.');
    if(i&&p[i].timeMs<=p[i-1].timeMs)throw new Error('Focus pull times must be strictly increasing.');
  }return p;
}
export function focusDistanceAt(points:FocusPullPoint[],timeMs:number):number {
  if(!points.length)throw new Error('No focus pull points are available.');
  const p=[...points].sort((a,b)=>a.timeMs-b.timeMs);
  if(timeMs<=p[0].timeMs)return p[0].distance;if(timeMs>=p[p.length-1].timeMs)return p[p.length-1].distance;
  for(let i=1;i<p.length;i++)if(timeMs<=p[i].timeMs){const a=p[i-1],b=p[i],t=(timeMs-a.timeMs)/(b.timeMs-a.timeMs);return a.distance+(b.distance-a.distance)*t;}
  return p[p.length-1].distance;
}
export function desqueezedDimensions(width:number,height:number,s:AnamorphicSettings):{width:number;height:number} {
  if(!Number.isFinite(s.squeeze)||s.squeeze<1||s.squeeze>2.5)throw new Error('Anamorphic squeeze must be 1.0× to 2.5×.');
  return s.enabled?{width:Math.round(width*s.squeeze),height}:{width,height};
}
