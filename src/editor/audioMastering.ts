export interface AudioFade {startMs:number;durationMs:number;curve:'linear'|'equal-power'}
export function fadeGainAt(timeMs:number,fade:AudioFade,fadeOut=false):number {
  if(fade.durationMs<=0)return fadeOut?0:1;
  const t=Math.max(0,Math.min(1,(timeMs-fade.startMs)/fade.durationMs));
  const p=fadeOut?1-t:t;
  return fade.curve==='equal-power'?Math.sin(p*Math.PI/2):p;
}
export function peakLimiter(samples:Float32Array,ceiling=0.98):Float32Array {
  if(!Number.isFinite(ceiling)||ceiling<=0||ceiling>1)throw new Error('Limiter ceiling must be between 0 and 1.');
  const out=new Float32Array(samples.length);
  for(let i=0;i<samples.length;i++)out[i]=Math.max(-ceiling,Math.min(ceiling,Number.isFinite(samples[i])?samples[i]:0));
  return out;
}
export function measurePeak(samples:Float32Array):number {
  let peak=0;for(const s of samples)if(Number.isFinite(s))peak=Math.max(peak,Math.abs(s));return peak;
}
