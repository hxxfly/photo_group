function photoKey(photo) {
  const path = (photo.jpg[0] || photo.raw[0] || '').replace(/\\/g, '/');
  return path.slice(0, path.lastIndexOf('/') + 1) + photo.name.toLocaleLowerCase();
}
export function mergePhotos(source, items, registry) {
  return items.map(item => {
    const key = photoKey(item);
    let photo = registry.get(key);
    if (photo) { photo.name = item.name; photo.jpg = item.jpg; photo.raw = item.raw; }
    else { photo = {...item, selected: []}; registry.set(key, photo); }
    source.known.set(key, photo);
    return photo;
  });
}
export function selectedPhotos(sources) {
  const photos = new Map();
  for (const source of sources) for (const [key, photo] of source.known) {
    if (photo.selected.length) photos.set(key, photo);
  }
  return [...photos.values()];
}
export function removeCategory(categories, registry, index) {
  if (index < 0 || index >= categories.length) return;
  categories.splice(index, 1);
  for (const photo of registry.values()) {
    photo.selected = photo.selected.filter(i => i !== index).map(i => i > index ? i - 1 : i);
  }
}
export function removeSource(sources, registry, index) {
  if (index < 0 || index >= sources.length) return;
  const [removed] = sources.splice(index, 1);
  const remaining = new Set(sources.flatMap(source => [...source.known.keys()]));
  for (const key of removed.known.keys()) if (!remaining.has(key)) registry.delete(key);
}
export function addCategories(categories, paths) {
  for (const path of paths) {
    if (!categories.some(category => category.path === path)) {
      const name = path.split(/[\\/]/).filter(Boolean).pop() || path;
      categories.push({ path, name });
    }
  }
}
export const CATEGORY_KEYS=Object.freeze(['1','2','3','q','w','e','a','s','d','z','x','c']);
export function categoryShortcutIndex(key,count) { const index=CATEGORY_KEYS.indexOf(String(key).toLowerCase());return index>=0&&index<count?index:-1; }
export const CATEGORY_COLORS=['#e4b78d','#b7d69d','#d0b3df','#a5cce1','#e3a99a','#e1d19a','#9fd3c8','#e6b4ca','#b5bce6','#d0d8a1','#e8c4a4','#a8c7b0'];
export function addNamedCategory(categories, value, random=Math.random) {
  const name = value.trim();
  if (!validCategoryName(name) || categories.length >= CATEGORY_KEYS.length || categories.some(category => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
  const used=new Set(categories.map(category=>category.color));
  const available=CATEGORY_COLORS.filter(color=>!used.has(color));
  const pool=available.length?available:CATEGORY_COLORS;
  const color=pool[Math.min(pool.length-1,Math.floor(random()*pool.length))];
  categories.push({name,color});return true;
}
export function validCategoryName(name) {
  if(!name||name.trim()!==name||name.endsWith('.')||/[<>:"/\\|?*\x00-\x1f\x7f]/.test(name))return false;
  return !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name);
}

export function categoryColorClass(color) {
  const index=CATEGORY_COLORS.indexOf(color);return `category-theme-${index < 0 ? 0 : index}`;
}
export function applyMovedFiles(photo, removedPaths, sources, registry) {
  const removed=new Set(removedPaths);
  photo.jpg=photo.jpg.filter(path=>!removed.has(path));
  photo.raw=photo.raw.filter(path=>!removed.has(path));
  if(photo.jpg.length||photo.raw.length)return false;
  for(const source of sources){
    const viewed=source.photos[source.index];
    source.photos=source.photos.filter(item=>item!==photo);
    const retained=source.photos.indexOf(viewed);
    source.index=retained>=0?retained:Math.min(source.index,Math.max(0,source.photos.length-1));
    for(const [key,value] of source.known)if(value===photo)source.known.delete(key);
  }
  for(const [key,value] of registry)if(value===photo)registry.delete(key);
  return true;
}
export function validateCategoryBatch(categories, values) {
  const names=values.map(value=>value.trim()).filter(Boolean);
  if(categories.length+names.length>CATEGORY_KEYS.length)return {names:[],error:'最多只能创建 12 个分类。'};
  const seen=new Set(categories.map(category=>category.name.toLocaleLowerCase()));
  for(const name of names){
    if(!validCategoryName(name))return {names:[],error:`分类名称“${name}”无效，不能包含文件路径或系统保留字符。`};
    const key=name.toLocaleLowerCase();
    if(seen.has(key))return {names:[],error:`分类“${name}”已存在，请修改重复名称。`};
    seen.add(key);
  }
  return {names,error:''};
}
