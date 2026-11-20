export interface ExposureRequest {iso:number;shutterSeconds:number;frameRate:number;compensationEv?:number}
export interface ExposurePlan {iso:number;shutterSeconds:number;shutterAngle:number;ev100:number;warnings:string[]}
const finite=(v:number)=>Number.isFinite(v);
export function planExposure(r:ExposureRequest,limits:{minIso:number;maxIso:number;minShutter:number;maxShutter:number}):ExposurePlan {
  const warnings:string[]=[];
  if(!finite(r.frameRate)||r.frameRate<=0)throw new Error('Frame rate must be positive.');
  const iso=Math.min(limits.maxIso,Math.max(limits.minIso,r.iso));
  const shutterSeconds=Math.min(limits.maxShutter,Math.max(limits.minShutter,r.shutterSeconds));
  if(iso!==r.iso)warnings.push('ISO was clamped to the camera-reported range.');
  if(shutterSeconds!==r.shutterSeconds)warnings.push('Shutter time was clamped to the camera-reported range.');
  if(shutterSeconds>1/r.frameRate)warnings.push('Shutter time exceeds one frame interval and may cause frame overlap or device-specific limits.');
  const shutterAngle=shutterSeconds*r.frameRate*360;
  const ev100=Math.log2(iso/100)-Math.log2(shutterSeconds);
  return {iso,shutterSeconds,shutterAngle,ev100,warnings};
}
export function shutterFromAngle(frameRate:number,angle:number):number {
  if(!finite(frameRate)||frameRate<=0||!finite(angle)||angle<=0||angle>360)throw new Error('Frame rate and shutter angle must be valid.');
  return angle/360/frameRate;
}
export function exposureCompensationSteps(value:number,min:number,max:number,step:number):number {
  if(![value,min,max,step].every(finite)||step<=0||min>max)throw new Error('Invalid exposure compensation range.');
  return Math.min(max,Math.max(min,Math.round(value/step)*step));
}
