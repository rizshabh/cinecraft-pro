export interface ProjectRevision<T> {revision:number;updatedAt:number;payload:T;checksum:string}
export function stableSerialize(value:unknown):string {
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return `[${value.map(stableSerialize).join(',')}]`;
  const obj=value as Record<string,unknown>;
  return `{${Object.keys(obj).sort().map(k=>`${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(',')}}`;
}
export function checksumText(text:string):string {
  let hash=2166136261;for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return (hash>>>0).toString(16).padStart(8,'0');
}
export function createProjectRevision<T>(payload:T,revision:number,now=Date.now()):ProjectRevision<T> {
  if(!Number.isInteger(revision)||revision<1)throw new Error('Revision must be a positive integer.');
  const serialized=stableSerialize(payload);
  return {revision,updatedAt:now,payload,checksum:checksumText(serialized)};
}
export function validateProjectRevision<T>(r:ProjectRevision<T>):boolean {
  return Number.isInteger(r.revision)&&r.revision>0&&Number.isFinite(r.updatedAt)&&checksumText(stableSerialize(r.payload))===r.checksum;
}
export function chooseNewestValidRevision<T>(items:ProjectRevision<T>[]):ProjectRevision<T>|null {
  return items.filter(validateProjectRevision).sort((a,b)=>b.revision-a.revision||b.updatedAt-a.updatedAt)[0]??null;
}
export function nextAutosaveDelayMs(editFrequencyPerMinute:number):number {
  if(!Number.isFinite(editFrequencyPerMinute)||editFrequencyPerMinute<0)throw new Error('Edit frequency must be non-negative.');
  return Math.max(500,Math.min(10000,Math.round(60000/Math.max(6,editFrequencyPerMinute*2))));
}
