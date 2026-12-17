#!/usr/bin/env node
/* Cross-checks TS native-module interfaces against Kotlin @ReactMethod and iOS RCT_EXTERN_METHOD.
   Usage: node scripts/audit-bridges.js   (exit 1 on any mismatch) */
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const MODULES={
  CineCamera:{ts:['src/native/CameraNative.ts'],iface:'NativeCameraModule',kt:'CineCameraModule.kt',m:'CineCameraBridge.m'},
  CineMediaDecode:{ts:['src/editor/nativeMediaDecode.ts'],iface:'NativeMediaDecodeModule',kt:'CineMediaDecodeModule.kt',m:'CineMediaDecodeBridge.m'},
  CineVideoExport:{ts:['src/editor/nativeVideoExport.ts'],iface:'NativeVideoExportModule',kt:'CineVideoExportModule.kt',m:'CineVideoExportBridge.m'},
  CineMaskCompositor:{ts:['src/editor/nativeMaskCompositor.ts'],iface:'NativeCompositorModule',kt:'CineMaskCompositorModule.kt',m:'CineMaskCompositorBridge.m'},
  CineGpuMaskRenderer:{ts:['src/editor/nativeGpuMaskRenderer.ts'],iface:'NativeGpuMaskRendererModule',kt:'CineGpuMaskRendererModule.kt',m:'CineGpuMaskRendererBridge.m'},
};
function splitTop(s){const out=[];let d=0,cur='';for(const c of s){if('(<{['.includes(c))d++;if(')>}]'.includes(c))d--;if(c===','&&d===0){out.push(cur);cur='';}else cur+=c;}if(cur.trim())out.push(cur);return out.map(x=>x.trim()).filter(Boolean);}
function tsMethods(src,iface){
  const i=src.indexOf('interface '+iface);if(i<0)return null;
  const start=src.indexOf('{',i);let d=0,end=start;
  for(let k=start;k<src.length;k++){if(src[k]==='{')d++;if(src[k]==='}'){d--;if(!d){end=k;break;}}}
  const body=src.slice(start+1,end),res={};
  const re=/(\w+)(\?)?\s*(?::\s*\(|\()/g;let m;
  while((m=re.exec(body))){
    let p=body.indexOf('(',m.index+m[1].length),d2=0,q=p;
    for(;q<body.length;q++){if(body[q]==='(')d2++;if(body[q]===')'){d2--;if(!d2)break;}}
    res[m[1]]={arity:splitTop(body.slice(p+1,q)).length,optional:!!m[2]};
    re.lastIndex=q;
  }
  return res;
}
function balanced(src,openIdx){let d=0;for(let q=openIdx;q<src.length;q++){if(src[q]==='(')d++;if(src[q]===')'){d--;if(!d)return q;}}return -1;}
function ktMethods(src){
  const res={},re=/@ReactMethod(?:\([^)]*\))?\s+fun\s+(\w+)\s*\(/g;let m;
  while((m=re.exec(src))){
    const open=m.index+m[0].length-1,close=balanced(src,open);
    const params=splitTop(src.slice(open+1,close));
    res[m[1]]={arity:params.length,lastPromise:/Promise\s*$/.test(params[params.length-1]||'')};
  }
  return res;
}
function iosMethods(src){
  const res={},re=/RCT_EXTERN_METHOD\(/g;let m;
  while((m=re.exec(src))){
    const open=m.index+m[0].length-1,close=balanced(src,open);
    const sig=src.slice(open+1,close).replace(/\s+/g,' ').trim();
    const name=sig.match(/^(\w+)/)[1];
    const argCount=(sig.match(/:\s*\(/g)||[]).length;
    res[name]={arity:argCount,resolver:/RCTPromiseResolveBlock/.test(sig)};
  }
  return res;
}
let problems=0;const report=[];
for(const [mod,cfg] of Object.entries(MODULES)){
  const src=cfg.ts.map(read).join('\n');
  const ts=tsMethods(src,cfg.iface);
  if(!ts){report.push(`[${mod}] interface ${cfg.iface} not found in TS`);problems++;continue;}
  const kt=ktMethods(read('android/app/src/main/java/com/cinecraftpro/'+cfg.kt));
  const ios=iosMethods(read('ios/'+cfg.m));
  for(const [name,t] of Object.entries(ts)){
    // JS promise methods take N args; native takes N + promise(1) on Android; iOS counts N + resolve + reject.
    const expectKt=t.arity+1;
    const k=kt[name],i=ios[name];
    if(!k){report.push(`[${mod}] ${name}: MISSING on Android${t.optional?' (optional in TS)':''}`);if(!t.optional)problems++;}
    else if(k.arity!==expectKt){report.push(`[${mod}] ${name}: Android arity ${k.arity} != TS ${t.arity}+promise`);problems++;}
    if(!i){report.push(`[${mod}] ${name}: MISSING on iOS${t.optional?' (optional in TS)':''}`);if(!t.optional)problems++;}
    else if(i.arity!==t.arity+2){report.push(`[${mod}] ${name}: iOS arity ${i.arity} != TS ${t.arity}+resolve+reject`);problems++;}
  }
  for(const n of Object.keys(kt))if(!ts[n])report.push(`[${mod}] ${n}: Android-only method (not in TS interface)`);
  for(const n of Object.keys(ios))if(!ts[n])report.push(`[${mod}] ${n}: iOS-only method (not in TS interface)`);
  console.log(`${mod}: TS=${Object.keys(ts).length} Android=${Object.keys(kt).length} iOS=${Object.keys(ios).length}`);
}
console.log(report.join('\n')||'No bridge mismatches.');
console.log(`\n${problems} blocking mismatch(es).`);
process.exit(problems?1:0);
