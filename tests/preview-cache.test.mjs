import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { PreviewCache } from '../preview-cache.mjs';
test('coalesces requests and bounds concurrent work', async () => {
 let active=0,max=0,calls=0;const pending=[];
 const cache=new PreviewCache(path=>new Promise(resolve=>{calls++;active++;max=Math.max(max,active);pending.push(()=>{active--;resolve(path)})}),2,4);
 const a=cache.get('a'),same=cache.get('a'),b=cache.get('b'),c=cache.get('c');
 assert.equal(a,same);assert.equal(calls,2);pending.shift()();await a;await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,3);
 while(pending.length)pending.shift()();assert.deepEqual(await Promise.all([same,b,c]),['a','b','c']);assert.equal(max,2);
});
test('failed previews can be retried', async ()=>{
 let calls=0;const cache=new PreviewCache(()=>++calls===1?Promise.reject(Error('failed')):Promise.resolve('ok'),1,4);
 await assert.rejects(cache.get('a'));assert.equal(await cache.get('a'),'ok');
});
test('the current photo can move ahead of queued thumbnail work', async () => {
 const started=[],finish=[];const cache=new PreviewCache(path=>new Promise(resolve=>{started.push(path);finish.push(resolve)}),1,8);
 const a=cache.get('a'), b=cache.get('b'), c=cache.get('c');cache.get('c',true);
 finish.shift()('a');await a;await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(started,['a','c']);finish.shift()('c');await c;await new Promise(resolve=>setImmediate(resolve));finish.shift()('b');await b;
});
