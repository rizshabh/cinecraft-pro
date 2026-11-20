export interface DynamicsSettings {thresholdDb:number;ratio:number;attackMs:number;releaseMs:number;makeupDb:number}
export function validateDynamics(s:DynamicsSettings):string[] {
  const e:string[]=[];if(s.thresholdDb<-60||s.thresholdDb>0)e.push('Threshold must be -60 to 0 dB.');
  if(s.ratio<1||s.ratio>20)e.push('Ratio must be 1:1 to 20:1.');
  if(s.attackMs<0.1||s.attackMs>200)e.push('Attack must be 0.1–200 ms.');
  if(s.releaseMs<5||s.releaseMs>2000)e.push('Release must be 5–2000 ms.');
  if(s.makeupDb<-24||s.makeupDb>24)e.push('Make-up gain must be -24 to +24 dB.');return e;
}
export function compressorGainDb(inputDb:number,s:DynamicsSettings):number {
  const over=inputDb-s.thresholdDb;
  return over<=0?0:over*(1-1/s.ratio);
}
export function dbToLinear(db:number):number{return Math.pow(10,db/20);}
export function duckingGainAt(timeMs:number,events:{startMs:number;endMs:number;depthDb:number;attackMs:number;releaseMs:number}[]):number {
  let gain=1;
  for(const e of events){
    if(timeMs<e.startMs||timeMs>=e.endMs+e.releaseMs)continue;
    const attack=Math.max(0,Math.min(1,(timeMs-e.startMs)/Math.max(1,e.attackMs)));
    const release=timeMs<=e.endMs?1:Math.max(0,Math.min(1,(e.endMs+e.releaseMs-timeMs)/Math.max(1,e.releaseMs)));
    gain=Math.min(gain,dbToLinear(-Math.abs(e.depthDb)*Math.min(attack,release)));
  }return gain;
}
