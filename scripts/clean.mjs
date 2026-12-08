import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE_DIRS=['deps','build','incremental','examples','.fingerprint'];
function isDirectory(path) {
  try { const stat=lstatSync(path);return stat.isDirectory()&&!stat.isSymbolicLink(); }
  catch(error) { if(error.code==='ENOENT')return false;throw error; }
}
function fileBytes(path) {
  let bytes=0;const pending=[path];
  while(pending.length){
    const current=pending.pop(),stat=lstatSync(current);
    if(stat.isSymbolicLink())continue;
    if(stat.isDirectory())for(const entry of readdirSync(current))pending.push(join(current,entry));
    else if(stat.isFile())bytes+=stat.size;
  }
  return bytes;
}
function formatSize(bytes) {
  const units=['B','KB','MB','GB','TB'];let value=bytes,index=0;
  while(value>=1024&&index<units.length-1){value/=1024;index++}
  return `${value.toFixed(index?1:0)} ${units[index]}`;
}
export function cleanBuildCache(root, {dryRun=false,log=console.log}={}) {
  const targets=[];
  const add=path=>{if(isDirectory(path))targets.push(path)};
  add(join(root,'dist'));
  if(isDirectory(join(root,'node_modules')))add(join(root,'node_modules','.vite'));
  const target=join(root,'src-tauri','target');
  if(isDirectory(join(root,'src-tauri'))&&isDirectory(target)){
    const profiles=[];
    for(const entry of readdirSync(target,{withFileTypes:true})){
      if(!entry.isDirectory()||entry.isSymbolicLink())continue;
      const dir=join(target,entry.name);
      if(entry.name==='debug'||entry.name==='release')profiles.push(dir);
      else for(const profile of ['debug','release']){const path=join(dir,profile);if(isDirectory(path))profiles.push(path)}
    }
    for(const profile of profiles)for(const name of CACHE_DIRS)add(join(profile,name));
  }
  let total=0;
  for(const path of targets){const bytes=fileBytes(path);total+=bytes;log(`${dryRun?'将清理':'清理'} ${relative(root,path)} (${formatSize(bytes)})`);if(!dryRun)rmSync(path,{recursive:true,force:true});}
  log(`${dryRun?'预计可清理':'已清理'} ${formatSize(total)}（文件逻辑大小；磁盘占用可能不同）`);
  log('已保留应用包、可执行文件、node_modules 依赖及源文件。');
  return {paths:targets,totalBytes:total};
}
const here=fileURLToPath(import.meta.url);
if(process.argv[1]&&resolve(process.argv[1])===here){
  const args=process.argv.slice(2);
  if(args.some(arg=>arg!=='--dry-run')){console.error('用法：npm run clean [-- --dry-run]');process.exitCode=1;}
  else cleanBuildCache(resolve(dirname(here),'..'),{dryRun:args.includes('--dry-run')});
}
