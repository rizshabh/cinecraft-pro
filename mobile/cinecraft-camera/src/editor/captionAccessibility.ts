export interface CaptionStyle {fontSize:number;foreground:string;background:string;outlineWidth:number;safeBottom:number}
const HEX=/^#[0-9a-fA-F]{6}$/;
export function validateCaptionStyle(s:CaptionStyle):string[] {
  const e:string[]=[];if(s.fontSize<12||s.fontSize>96)e.push('Caption font size must be 12–96.');
  if(!HEX.test(s.foreground)||!HEX.test(s.background))e.push('Caption colours must be six-digit hex values.');
  if(s.outlineWidth<0||s.outlineWidth>12)e.push('Caption outline width must be 0–12.');
  if(s.safeBottom<0||s.safeBottom>.4)e.push('Caption safe-bottom offset must be 0–0.4.');
  return e;
}
export function contrastRatio(hexA:string,hexB:string):number {
  const lum=(h:string)=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
  if(!HEX.test(hexA)||!HEX.test(hexB))throw new Error('Colours must be six-digit hex values.');
  const a=lum(hexA),b=lum(hexB);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
export function meetsCaptionContrast(foreground:string,background:string):boolean{return contrastRatio(foreground,background)>=4.5;}
