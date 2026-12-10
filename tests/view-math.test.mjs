import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { visibleScroll, actualScale, zoomScale } from '../view-math.mjs';
test('selected thumbnail stays inside strip', () => {
  assert.equal(visibleScroll(500, 100, 80, 300), 300);
  assert.equal(visibleScroll(500, 100, 300, 300), 300);
  assert.equal(visibleScroll(100, 100, 280, 300), 100);
});
test('100 percent means original image pixels', () => {
  assert.equal(actualScale(1000, 500, 4000, 2000), 4);
  assert.equal(actualScale(1000, 1000, 500, 500), 0.5);
});
test('zoom remains bounded', () => {
  assert.equal(zoomScale(1, -10000), 10);
  assert.equal(zoomScale(1, 10000), 0.1);
});
test('pan stays within the enlarged image boundaries', async () => {
  const { panOffset } = await import('../view-math.mjs');
  assert.deepEqual(panOffset(0, 0, 900, -900, 2, 1000, 500, 4000, 2000), {x:500,y:-250});
  assert.deepEqual(panOffset(10, 10, 40, 40, 1, 1000, 500, 4000, 2000), {x:0,y:0});
});
test('pinch, wheel and trackpad scroll have distinct actions', async () => {
  const { wheelAction } = await import('../view-math.mjs');
  assert.equal(wheelAction({ctrlKey:true, deltaMode:0, deltaX:0, deltaY:5}, 2), 'zoom');
  assert.equal(wheelAction({deltaMode:0, deltaX:10, deltaY:5}, 2), 'pan');
  assert.equal(wheelAction({deltaMode:1, deltaX:0, deltaY:3}, 2), 'zoom');
  assert.equal(wheelAction({deltaMode:0, deltaX:60, deltaY:0}, 1), 'navigate');
});
test('small trackpad deltas accumulate to one directional swipe', async () => {
  const { accumulateSwipe } = await import('../view-math.mjs');
  assert.deepEqual(accumulateSwipe(0, 25), { distance:25, direction:0 });
  assert.deepEqual(accumulateSwipe(25, 45), { distance:0, direction:1 });
  assert.deepEqual(accumulateSwipe(-30, -40), { distance:0, direction:-1 });
  assert.deepEqual(accumulateSwipe(40, -10), { distance:-10, direction:0 });
});
test('a later swipe can navigate without a click even after continuous momentum events', async () => {
  const { trackSwipe } = await import('../view-math.mjs');
  let state = {distance: 0, consumed: false, lastAt: 0};
  let result = trackSwipe(state, 65, 1000); assert.equal(result.direction, 1); state=result.state;
  result = trackSwipe(state, 10, 1100); assert.equal(result.direction, 0); state=result.state;
  result = trackSwipe(state, 10, 1250); assert.equal(result.direction, 0); state=result.state;
  result = trackSwipe(state, 65, 1450); assert.equal(result.direction, 1);
});
test('one long momentum sequence switches only once', async () => {
  const { trackSwipe } = await import('../view-math.mjs');
  let state = {distance: 0, consumed: false, lastAt: 0};
  let directions = [];
  for (const [time, delta] of [[1000,65],[1100,35],[1250,30],[1400,45],[1550,35]]) {
    const result = trackSwipe(state, delta, time); state = result.state; directions.push(result.direction);
  }
  assert.deepEqual(directions, [1,0,0,0,0]);
  const next = trackSwipe(state, -65, 1800);
  assert.equal(next.direction, -1);
});
test('a renewed quick swipe triggers after momentum decays without waiting for silence', async () => {
  const { trackSwipe } = await import('../view-math.mjs');
  let state = { distance: 0, consumed: false, lastAt: 0 };
  let directions = [];
  for (const [time, delta] of [[1000, 70], [1040, 20], [1080, 8], [1120, 3], [1160, 30], [1200, 35]]) {
    const result = trackSwipe(state, delta, time); state = result.state; directions.push(result.direction);
  }
  assert.deepEqual(directions, [1, 0, 0, 0, 0, 1]);
});
test('a quick reverse swipe can switch back immediately', async () => {
  const { trackSwipe } = await import('../view-math.mjs');
  let first = trackSwipe({ distance: 0, consumed: false, lastAt: 0 }, 65, 1000);
  let next = trackSwipe(first.state, -65, 1050);
  assert.equal(next.direction, -1);
});
test('native gesture phases permit rapid swipes and ignore inertia', async () => {
  const { nativeSwipe } = await import('../view-math.mjs');
  let state={distance:0, consumed:false};
  const step=(dx,phase,momentum=0)=>{const result=nativeSwipe(state,{dx,phase,momentum});state=result.state;return result.direction};
  assert.equal(step(35,1),0); assert.equal(step(30,4),1);
  assert.equal(step(80,4),0); assert.equal(step(0,8),0);
  assert.equal(step(100,0,2),0); assert.equal(step(-35,1),0);
  assert.equal(step(-30,4),-1); assert.equal(step(0,8),0);
  assert.equal(step(70,1),1);
});
test('trackpad vertical scrolling at fit does not zoom', async () => {
  const { wheelAction }=await import('../view-math.mjs');
  assert.equal(wheelAction({deltaMode:0,deltaX:2,deltaY:12},1),'ignore');
  assert.equal(wheelAction({deltaMode:0,deltaX:12,deltaY:3},1),'navigate');
});
test('small pinch movement is ignored until a deliberate zoom', async () => {
  const { pinchScale }=await import('../view-math.mjs');
  assert.deepEqual(pinchScale(1,1.03,false),{scale:1,active:false});
  assert.deepEqual(pinchScale(1,1.08,false),{scale:1.08,active:true});
  assert.deepEqual(pinchScale(1,1.02,true),{scale:1.02,active:true});
});
test('zoom keeps the image point under the pointer stationary', async () => {
 const { zoomAtPoint }=await import('../view-math.mjs');
 const zoomed=zoomAtPoint(0,0,1,2,750,250,1000,500,4000,2000);
 assert.deepEqual(zoomed,{x:-250,y:0});
 const restored=zoomAtPoint(zoomed.x,zoomed.y,2,1,750,250,1000,500,4000,2000);
 assert.deepEqual(restored,{x:0,y:0});
});
test('pointer-centered zoom respects image boundaries', async () => {
 const { zoomAtPoint }=await import('../view-math.mjs');
 assert.deepEqual(zoomAtPoint(0,0,1,2,1000,500,1000,500,4000,2000),{x:-500,y:-250});
 assert.deepEqual(zoomAtPoint(0,0,1,2,1000,0,1000,1000,4000,1000),{x:-500,y:0});
});
test('quarter turns swap displayed image and fitting-box dimensions', async () => {
 const { rotatedGeometry }=await import('../view-math.mjs');
 assert.deepEqual(rotatedGeometry(1000,600,4000,3000,0),{viewImageWidth:4000,viewImageHeight:3000,boxWidth:1000,boxHeight:600});
 assert.deepEqual(rotatedGeometry(1000,600,4000,3000,1),{viewImageWidth:3000,viewImageHeight:4000,boxWidth:600,boxHeight:1000});
 assert.deepEqual(rotatedGeometry(1000,600,4000,3000,2),{viewImageWidth:4000,viewImageHeight:3000,boxWidth:1000,boxHeight:600});
});
