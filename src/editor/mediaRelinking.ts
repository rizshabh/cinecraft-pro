export interface MediaReference {assetId:string;uri:string;fileName:string;sizeBytes?:number;durationMs?:number}
export interface RelinkCandidate {uri:string;fileName:string;sizeBytes?:number;durationMs?:number}
export function matchRelinkCandidates(ref:MediaReference,candidates:RelinkCandidate[]):RelinkCandidate[] {
  const normalized=(s:string)=>s.trim().toLowerCase().replace(/\\/g,'/').split('/').pop()??'';
  return candidates.filter(c=>normalized(c.fileName)===normalized(ref.fileName))
    .sort((a,b)=>{
      const score=(x:RelinkCandidate)=>(ref.sizeBytes!==undefined&&x.sizeBytes===ref.sizeBytes?2:0)+(ref.durationMs!==undefined&&x.durationMs!==undefined&&Math.abs(ref.durationMs-x.durationMs)<100?1:0);
      return score(b)-score(a);
    });
}
export function validateRelink(ref:MediaReference,candidate:RelinkCandidate):string[] {
  const e:string[]=[];if(!candidate.uri.trim())e.push('Replacement URI is empty.');
  if(ref.sizeBytes!==undefined&&candidate.sizeBytes!==undefined&&ref.sizeBytes!==candidate.sizeBytes)e.push('Replacement file size differs from the original.');
  if(ref.durationMs!==undefined&&candidate.durationMs!==undefined&&Math.abs(ref.durationMs-candidate.durationMs)>1000)e.push('Replacement duration differs by more than one second.');
  return e;
}
