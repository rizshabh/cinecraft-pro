export interface StreamingExportPlan {
  windowMs:number; estimatedRgbaFrameBytes:number; estimatedWorkingSetBytes:number;
  highResolution:boolean; recommendation:string; memoryBudgetBytes:number;
}
export interface StreamingExportOptions { memoryBudgetBytes?:number; }
const DEFAULT_MEMORY_BUDGET=384*1024*1024;
export function planStreamingExport(width:number,height:number,fps:number,options:StreamingExportOptions={}):StreamingExportPlan {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||
     !Number.isFinite(fps)||fps<1||fps>120) throw new Error('Export dimensions or frame rate are invalid.');
  const budget=options.memoryBudgetBytes??DEFAULT_MEMORY_BUDGET;
  if(!Number.isSafeInteger(budget)||budget<32*1024*1024) throw new Error('Export memory budget must be an integer of at least 32 MiB.');
  const pixels=width*height,frameBytes=pixels*4,highResolution=pixels>=3840*2160;
  const fixedBytes=frameBytes*5+Math.ceil(pixels/4)*2;
  if(fixedBytes>budget) throw new Error(`Export needs an estimated ${Math.ceil(fixedBytes/1024/1024)} MiB working set, above the configured ${Math.floor(budget/1024/1024)} MiB budget. Choose a smaller output size.`);
  const available=budget-fixedBytes,framesInWindow=Math.max(0,Math.floor(available/frameBytes));
  const windowMs=Math.max(5,Math.min(highResolution?10:20,Math.floor(framesInWindow/Math.max(1,fps)*1000)||5));
  const estimatedWorkingSetBytes=fixedBytes+Math.min(framesInWindow,Math.ceil(fps*windowMs/1000))*frameBytes;
  return {windowMs,estimatedRgbaFrameBytes:frameBytes,estimatedWorkingSetBytes,highResolution,memoryBudgetBytes:budget,
    recommendation:highResolution?'4K-class export uses a conservative bounded working set; native GPU readback and bridge copies still consume memory.':'Bounded streaming window selected from the configured memory budget.'};
}
