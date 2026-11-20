export interface TextOverlay {id:string;text:string;startMs:number;endMs:number;x:number;y:number;fontSize:number;opacity:number;safeArea:boolean}
export interface SubtitleCue {id:string;startMs:number;endMs:number;text:string}
export function validateTextOverlay(o:TextOverlay):string[] {
  const e:string[]=[];if(!o.text.trim())e.push('Overlay text cannot be empty.');
  if(o.startMs<0||o.endMs<=o.startMs)e.push('Overlay time range is invalid.');
  if(o.x<0||o.x>1||o.y<0||o.y>1)e.push('Overlay position must be normalized.');
  if(o.fontSize<6||o.fontSize>240)e.push('Font size must be between 6 and 240.');
  if(o.opacity<0||o.opacity>1)e.push('Opacity must be between 0 and 1.');
  return e;
}
export function activeTextOverlays(items:TextOverlay[],timeMs:number):TextOverlay[]{return items.filter(x=>timeMs>=x.startMs&&timeMs<x.endMs);}
export function normalizeSubtitleCues(cues:SubtitleCue[]):SubtitleCue[] {
  const sorted=[...cues].sort((a,b)=>a.startMs-b.startMs);
  for(let i=0;i<sorted.length;i++){
    const c=sorted[i];if(c.startMs<0||c.endMs<=c.startMs||!c.text.trim())throw new Error(`Subtitle cue ${c.id} is invalid.`);
    if(i&&c.startMs<sorted[i-1].endMs)throw new Error('Subtitle cues overlap; resolve timing before export.');
  }
  return sorted;
}
export function toSrtTimestamp(ms:number):string {
  const n=Math.max(0,Math.floor(ms)),h=Math.floor(n/3600000),m=Math.floor(n%3600000/60000),s=Math.floor(n%60000/1000),z=n%1000;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(z).padStart(3,'0')}`;
}
export function serializeSrt(cues:SubtitleCue[]):string {
  return normalizeSubtitleCues(cues).map((c,i)=>`${i+1}\n${toSrtTimestamp(c.startMs)} --> ${toSrtTimestamp(c.endMs)}\n${c.text.replace(/\r?\n/g,' ')}`).join('\n\n');
}
