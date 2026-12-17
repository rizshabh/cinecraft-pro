export type TransitionKind='cut'|'cross-dissolve'|'dip-black'|'dip-white'|'wipe-left'|'wipe-right';
export interface TimelineTransition {id:string;fromClipId:string;toClipId:string;kind:TransitionKind;durationMs:number}
export function validateTransition(t:TimelineTransition,clipA:{id:string;durationMs:number},clipB:{id:string;durationMs:number}):string[] {
  const e:string[]=[];
  if(t.fromClipId!==clipA.id||t.toClipId!==clipB.id)e.push('Transition clip references do not match adjacent clips.');
  if(!Number.isFinite(t.durationMs)||t.durationMs<0)e.push('Transition duration must be non-negative.');
  if(t.durationMs>Math.min(clipA.durationMs,clipB.durationMs)/2)e.push('Transition exceeds half the duration of an adjacent clip.');
  if(t.kind==='cut'&&t.durationMs!==0)e.push('A cut transition must have zero duration.');
  return e;
}
export function transitionProgress(timeMs:number,startMs:number,durationMs:number):number {
  if(durationMs<=0)return timeMs<startMs?0:1;
  return Math.max(0,Math.min(1,(timeMs-startMs)/durationMs));
}
export function transitionAlpha(kind:TransitionKind,progress:number):{outgoing:number;incoming:number;wipe:number} {
  const p=Math.max(0,Math.min(1,progress));
  if(kind==='cut')return {outgoing:p<1?1:0,incoming:p<1?0:1,wipe:p};
  if(kind==='dip-black'||kind==='dip-white')return {outgoing:1-Math.min(1,p*2),incoming:Math.max(0,(p-0.5)*2),wipe:p};
  return {outgoing:1-p,incoming:p,wipe:p};
}
