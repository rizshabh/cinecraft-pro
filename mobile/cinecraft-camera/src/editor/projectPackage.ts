export interface ProjectPackageAsset {assetId:string;relativePath:string;sizeBytes:number;checksum:string}
export interface ProjectPackageManifest {formatVersion:1;projectId:string;createdAt:number;assets:ProjectPackageAsset[]}
export function validateProjectPackage(m:ProjectPackageManifest):string[] {
  const e:string[]=[];if(m.formatVersion!==1)e.push('Unsupported project package format.');
  if(!m.projectId.trim())e.push('Project ID is required.');
  if(!Number.isFinite(m.createdAt)||m.createdAt<=0)e.push('Package timestamp is invalid.');
  const ids=new Set<string>(),paths=new Set<string>();
  for(const a of m.assets){
    if(ids.has(a.assetId))e.push(`Duplicate asset ID: ${a.assetId}`);ids.add(a.assetId);
    if(paths.has(a.relativePath))e.push(`Duplicate asset path: ${a.relativePath}`);paths.add(a.relativePath);
    if(!a.relativePath||a.relativePath.startsWith('/')||a.relativePath.split('/').includes('..'))e.push(`Unsafe relative asset path: ${a.relativePath}`);
    if(!Number.isSafeInteger(a.sizeBytes)||a.sizeBytes<0)e.push(`Invalid asset size: ${a.assetId}`);
    if(!/^[0-9a-f]{8}$/i.test(a.checksum))e.push(`Invalid asset checksum: ${a.assetId}`);
  }return e;
}
export function estimatePackageBytes(m:ProjectPackageManifest):number{return m.assets.reduce((n,a)=>n+Math.max(0,a.sizeBytes),0);}
