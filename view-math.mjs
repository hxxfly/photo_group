export function visibleScroll(left, itemWidth, scrollLeft, viewWidth) {
  if (left < scrollLeft) return left;
  if (left + itemWidth > scrollLeft + viewWidth) return left + itemWidth - viewWidth;
  return scrollLeft;
}
export function actualScale(viewWidth, viewHeight, imageWidth, imageHeight) {
  if (!viewWidth || !viewHeight || !imageWidth || !imageHeight) return 1;
  return 1 / Math.min(viewWidth / imageWidth, viewHeight / imageHeight);
}
export function zoomScale(scale, delta) {
  return Math.max(0.1, Math.min(10, scale * Math.exp(-delta * 0.002)));
}
export function panOffset(x, y, dx, dy, scale, vw, vh, iw, ih) {
  if (!iw || !ih || !vw || !vh) return { x: 0, y: 0 };
  const fit = Math.min(vw / iw, vh / ih);
  const maxX = Math.max(0, (iw * fit * scale - vw) / 2);
  const maxY = Math.max(0, (ih * fit * scale - vh) / 2);
  return { x: Math.max(-maxX, Math.min(maxX, x + dx)), y: Math.max(-maxY, Math.min(maxY, y + dy)) };
}
export function wheelAction(event, scale) {
  if (event.ctrlKey) return 'zoom';
  const discrete = event.deltaMode !== 0 || (event.wheelDeltaY && Math.abs(event.wheelDeltaY) >= 120 && event.wheelDeltaY % 120 === 0 && event.deltaX === 0 && Number.isInteger(event.deltaY));
  if (discrete) return 'zoom';
  if (scale > 1) return 'pan';
  return Math.abs(event.deltaX) > Math.abs(event.deltaY) ? 'navigate' : 'ignore';
}
export function accumulateSwipe(distance, delta) {
  const next = distance && Math.sign(distance) !== Math.sign(delta) ? delta : distance + delta;
  return Math.abs(next) >= 60 ? { distance: 0, direction: Math.sign(next) } : { distance: next, direction: 0 };
}
export function trackSwipe(state, delta, time) {
  const magnitude = Math.abs(delta);
  const idle = time - state.lastAt > 180;
  const reverse = state.direction && Math.sign(delta) !== state.direction && magnitude >= 12;
  const renewed = state.lastMagnitude <= 8 && magnitude >= 15 && magnitude >= state.lastMagnitude * 3;
  if (magnitude < 2) return { state: { ...state, lastMagnitude: magnitude }, direction: 0 };
  if (state.consumed && !idle && !reverse && !renewed) {
    return { state: { ...state, lastAt: time, lastMagnitude: magnitude }, direction: 0 };
  }
  const fresh = state.consumed || idle;
  const swipe = accumulateSwipe(fresh ? 0 : state.distance, delta);
  return { state: { distance: swipe.distance, lastAt: time, lastMagnitude: magnitude,
    consumed: Boolean(swipe.direction), direction: swipe.direction || (fresh ? 0 : state.direction) }, direction: swipe.direction };
}
export function nativeSwipe(state, event) {
  if (event.momentum) return {state, direction:0};
  if (event.phase & (8 | 16)) return {state:{distance:0,consumed:false}, direction:0};
  if (event.phase & 1) state = {distance:0,consumed:false};
  if (state.consumed || !event.dx) return {state,direction:0};
  const swipe=accumulateSwipe(state.distance,event.dx);
  return {state:{distance:swipe.distance,consumed:Boolean(swipe.direction)}, direction:swipe.direction};
}

export function pinchScale(base, factor, active) {
  const started = active || Math.abs(factor - 1) >= 0.05;
  return { scale: started ? Math.max(0.1, Math.min(10, base * factor)) : base, active: started };
}
export function zoomAtPoint(x, y, oldScale, newScale, pointerX, pointerY, vw, vh, iw, ih) {
  if (!oldScale || !Number.isFinite(oldScale)) return panOffset(x,y,0,0,newScale,vw,vh,iw,ih);
  const ratio=newScale/oldScale, anchorX=pointerX-vw/2, anchorY=pointerY-vh/2;
  const nextX=anchorX-(anchorX-x)*ratio, nextY=anchorY-(anchorY-y)*ratio;
  return panOffset(nextX,nextY,0,0,newScale,vw,vh,iw,ih);
}
export function rotatedGeometry(viewWidth,viewHeight,imageWidth,imageHeight,quarterTurns) {
  const sideways=((quarterTurns%2)+2)%2===1;
  return sideways
    ? {viewImageWidth:imageHeight,viewImageHeight:imageWidth,boxWidth:viewHeight,boxHeight:viewWidth}
    : {viewImageWidth:imageWidth,viewImageHeight:imageHeight,boxWidth:viewWidth,boxHeight:viewHeight};
}
