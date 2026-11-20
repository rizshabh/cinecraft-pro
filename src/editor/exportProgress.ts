export interface ExportProgressSnapshot {percent:number;framesWritten:number;audioChunksWritten:number;}
/** Produces monotonic progress notifications and isolates exporter work from UI callback errors. */
export function createExportProgressReporter(
  callback?: (percent:number,framesWritten:number,audioChunksWritten:number)=>void,
): (percent:number,framesWritten:number,audioChunksWritten:number)=>void {
  let lastPercent=0,lastFrames=0,lastAudio=0;
  return (percent,framesWritten,audioChunksWritten)=>{
    const nextPercent=Math.max(lastPercent,Math.min(100,Math.max(0,Number.isFinite(percent)?percent:0)));
    lastPercent=nextPercent;
    lastFrames=Math.max(lastFrames,Math.max(0,Math.floor(framesWritten)||0));
    lastAudio=Math.max(lastAudio,Math.max(0,Math.floor(audioChunksWritten)||0));
    try { callback?.(lastPercent,lastFrames,lastAudio); } catch { /* UI observers must not fail media export. */ }
  };
}
