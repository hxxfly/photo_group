import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cleanBuildCache} from '../scripts/clean.mjs';
test('cleans generated caches but preserves app bundles, source and dependencies',()=>{
 const root=mkdtempSync(join(tmpdir(),'photo-clean-test-'));
 try{
  for(const p of ['dist','node_modules/.vite','node_modules/keep','src-tauri/target/debug/deps','src-tauri/target/debug/build','src-tauri/target/debug/.fingerprint','src-tauri/target/debug/bundle','src-tauri/target/aarch64-apple-darwin/release/incremental'])mkdirSync(join(root,p),{recursive:true});
  writeFileSync(join(root,'src-tauri/target/debug/bundle/app'),'built');writeFileSync(join(root,'node_modules/keep/package'),'x');writeFileSync(join(root,'app.js'),'source');
  cleanBuildCache(root,{dryRun:true,log:()=>{}});assert.ok(existsSync(join(root,'dist')));
  cleanBuildCache(root,{log:()=>{}});assert.ok(!existsSync(join(root,'dist')));assert.ok(!existsSync(join(root,'src-tauri/target/debug/deps')));
  assert.ok(!existsSync(join(root,'src-tauri/target/aarch64-apple-darwin/release/incremental')));
  assert.ok(existsSync(join(root,'src-tauri/target/debug/bundle/app')));assert.ok(existsSync(join(root,'node_modules/keep/package')));assert.ok(existsSync(join(root,'app.js')));
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('does not follow symlinked build directories', {skip:process.platform==='win32'},()=>{
 const root=mkdtempSync(join(tmpdir(),'photo-clean-links-')),outside=mkdtempSync(join(tmpdir(),'photo-clean-outside-'));
 try{mkdirSync(join(outside,'deps'));writeFileSync(join(outside,'deps/keep'),'safe');mkdirSync(join(root,'src-tauri/target'),{recursive:true});
 symlinkSync(outside,join(root,'src-tauri/target/debug'));cleanBuildCache(root,{log:()=>{}});
 assert.ok(existsSync(join(outside,'deps/keep')));
 }finally{rmSync(root,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true})}
});
