import { CATEGORY_KEYS, categoryColorClass } from './source-state.mjs';
const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function categoryListMarkup(categories,selected) {
  return categories.map((category,index)=>`<div class="category"><span class="category-key">${CATEGORY_KEYS[index].toUpperCase()}</span><i class="dot ${categoryColorClass(category.color)}"></i><span class="category-name" title="${escapeHtml(category.name)}">${escapeHtml(category.name)}</span><span class="category-count">${selected.filter(photo=>photo.selected.includes(index)).length}</span><button class="category-remove" data-remove-category="${index}" aria-label="移除分类 ${escapeHtml(category.name)}" title="移除分类">×</button></div>`).join('');
}
export function categoryOverlayMarkup(categories,photo) {
  return categories.map((category,index)=>{
    const key=CATEGORY_KEYS[index].toUpperCase(),selected=photo?.selected.includes(index);
    return `<button data-cat="${index}" class="${categoryColorClass(category.color)} ${selected?'selected':''}" title="${escapeHtml(category.name)}（${key}）" ${!photo?'disabled':''}><i></i><span class="float-key">${key}</span><span class="float-name">${escapeHtml(category.name)}</span><em>${selected?'✓':'＋'}</em></button>`;
  }).join('');
}
