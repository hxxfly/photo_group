import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
test('macOS bundle enables system framework localizations and has a Chinese development region',async()=>{
 const plist=await readFile(new URL('../src-tauri/Info.plist',import.meta.url),'utf8');
 assert.match(plist,/<key>CFBundleAllowMixedLocalizations<\/key>\s*<true\s*\/>/);
 assert.match(plist,/<key>CFBundleDevelopmentRegion<\/key>\s*<string>zh-Hans<\/string>/);
});
