export interface ScopeSample {r:number;g:number;b:number}
export function rgbHistogram(samples:ScopeSample[],bins=256):{red:number[];green:number[];blue:number[]} {
  if(!Number.isInteger(bins)||bins<2||bins>1024)throw new Error('Histogram bins must be 2–1024.');
  const red=Array(bins).fill(0),green=Array(bins).fill(0),blue=Array(bins).fill(0);
  for(const s of samples)for(const [channel,value] of [[red,s.r],[green,s.g],[blue,s.b]] as [number[],number][]) {
    if(!Number.isFinite(value))continue;channel[Math.max(0,Math.min(bins-1,Math.round(value*(bins-1))))]++;
  }return {red,green,blue};
}
export function waveformLuma(samples:ScopeSample[],columns=256):number[] {
  if(!Number.isInteger(columns)||columns<1||columns>2048)throw new Error('Waveform columns must be 1–2048.');
  const sums=Array(columns).fill(0),counts=Array(columns).fill(0);
  samples.forEach((s,i)=>{const x=i%columns,l=s.r*.2126+s.g*.7152+s.b*.0722;sums[x]+=Math.max(0,Math.min(1,l));counts[x]++;});
  return sums.map((v,i)=>counts[i]?v/counts[i]:0);
}
export function rgbToYcbcr709(s:ScopeSample):[number,number,number] {
  const y=.2126*s.r+.7152*s.g+.0722*s.b;
  return [y,.5+(s.b-y)/1.8556,.5+(s.r-y)/1.5748];
}
