export type Rgb=[number,number,number];
export interface CurvePoint {x:number;y:number}
const clamp=(v:number)=>Math.min(1,Math.max(0,v));
export function validateCurve(points:CurvePoint[]):CurvePoint[] {
  if(points.length<2||points.length>32)throw new Error('A curve requires 2–32 control points.');
  const p=[...points].sort((a,b)=>a.x-b.x);
  for(let i=0;i<p.length;i++)if(!Number.isFinite(p[i].x)||!Number.isFinite(p[i].y)||p[i].x<0||p[i].x>1||p[i].y<0||p[i].y>1||(i&&p[i].x<=p[i-1].x))throw new Error('Curve points must be finite, normalized and have unique increasing x values.');
  return p;
}
export function sampleCurve(points:CurvePoint[],value:number):number {
  const p=validateCurve(points),x=clamp(value);
  if(x<=p[0].x)return p[0].y;if(x>=p[p.length-1].x)return p[p.length-1].y;
  for(let i=1;i<p.length;i++)if(x<=p[i].x){const a=p[i-1],b=p[i],t=(x-a.x)/(b.x-a.x);return clamp(a.y+(b.y-a.y)*t);}
  return x;
}
export function applyRgbCurves(rgb:Rgb,curves:{master:CurvePoint[];red:CurvePoint[];green:CurvePoint[];blue:CurvePoint[]}):Rgb {
  const m=sampleCurve(curves.master,clamp((rgb[0]+rgb[1]+rgb[2])/3));
  return [sampleCurve(curves.red,m),sampleCurve(curves.green,m),sampleCurve(curves.blue,m)];
}
export function applyLiftGammaGain(rgb:Rgb,controls:{lift:Rgb;gamma:Rgb;gain:Rgb}):Rgb {
  return rgb.map((v,i)=>clamp((v+controls.lift[i])**(1/Math.max(0.05,controls.gamma[i]))*controls.gain[i])) as Rgb;
}
export function rgbToLuma(rgb:Rgb):number{return clamp(rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722);}
