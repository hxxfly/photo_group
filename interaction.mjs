export function isTextInput(target) {
  if (!target || typeof target.tagName !== 'string') return false;
  const tag=target.tagName.toUpperCase();
  if (tag==='TEXTAREA') return true;
  return tag==='INPUT' && ['text','search','password','email','url','tel','number'].includes((target.type||'text').toLowerCase());
}
