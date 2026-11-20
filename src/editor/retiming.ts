export interface TimeRemapPoint {timelineMs:number;sourceMs:number}
export function validateTimeRemap(points:TimeRemapPoint[],sourceDurationMs:number):TimeRemapPoint[] {
  const p=[...points].sort((a,b)=>a.timelineMs-b.timelineMs);
  if(p.length<2)throw new Error('Time remap requires at least two points.');
  for(let i=0;i<p.length;i++){
    if(!Number.isFinite(p[i].timelineMs)||p[i].timelineMs<0||!Number.isFinite(p[i].sourceMs)||p[i].sourceMs<0||p[i].sourceMs>sourceDurationMs)throw new Error('Time remap point is outside media bounds.');
    if(i&&(p[i].timelineMs<=p[i-1].timelineMs||p[i].sourceMs<p[i-1].sourceMs))throw new Error('Time remap must be time-ordered and non-reversing.');
  }return p;
}
export function sourceTimeAt(points:TimeRemapPoint[],timelineMs:number):number {
  if(!points.length)throw new Error('No time remap curve.');
  const p=[...points].sort((a,b)=>a.timelineMs-b.timelineMs);
  if(timelineMs<=p[0].timelineMs)return p[0].sourceMs;if(timelineMs>=p[p.length-1].timelineMs)return p[p.length-1].sourceMs;
  for(let i=1;i<p.length;i++)if(timelineMs<=p[i].timelineMs){const a=p[i-1],b=p[i],t=(timelineMs-a.timelineMs)/(b.timelineMs-a.timelineMs);return a.sourceMs+(b.sourceMs-a.sourceMs)*t;}
  return p[p.length-1].sourceMs;
}
export function estimateAverageSpeed(points:TimeRemapPoint[]):number {
  if(points.length<2)return 1;const a=points[0],b=points[points.length-1],dt=b.timelineMs-a.timelineMs;
  return dt>0?(b.sourceMs-a.sourceMs)/dt:0;
}
