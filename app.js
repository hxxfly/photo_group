import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { mergePhotos, selectedPhotos, removeCategory, removeSource, addNamedCategory, validateCategoryBatch, categoryShortcutIndex, CATEGORY_KEYS, applyMovedFiles } from './source-state.mjs';
import { PreviewCache } from './preview-cache.mjs';
import { isTextInput } from './interaction.mjs';
import { photoFileNames } from './photo-display.mjs';
import { categoryListMarkup, categoryOverlayMarkup } from './category-render.mjs';
import { visibleScroll, actualScale, zoomScale, panOffset, zoomAtPoint, wheelAction, trackSwipe, nativeSwipe, pinchScale, rotatedGeometry } from './view-math.mjs';
const $=id=>document.getElementById(id);
document.addEventListener('contextmenu',event=>{if(!isTextInput(event.target))event.preventDefault()},{capture:true});
let photos=[],cats=[],idx=0,busy=false,scanning=false,scale=1,expanded=false,panX=0,panY=0;
const sources=[],photoRegistry=new Map(); let currentSource=-1;
const rawCache=new PreviewCache(path=>invoke('preview_raw',{path}),2,8);
const thumbnailCache=new PreviewCache(path=>invoke('preview_thumbnail',{path}),navigator.userAgent.includes('Windows')?1:2,128);
let thumbnailObserver,activeJpeg;
function stopJpeg(){
  if(activeJpeg?.loader&&!activeJpeg.ready){activeJpeg.loader.onload=null;activeJpeg.loader.onerror=null;activeJpeg.loader.src=''}
  activeJpeg=null;
}
function showJpeg(photo){
  const path=photo.jpg[0];if(activeJpeg?.photo===photo&&activeJpeg.path===path)return;
  stopJpeg();const img=$('photo'),url=convertFileSrc(path),request={photo,path,ready:false,error:false,loader:new Image()};
  activeJpeg=request;img.style.display='none';
  thumbnailCache.get(path,true).then(data=>{if(activeJpeg===request&&!request.ready){img.src=data;img.style.display=''}}).catch(()=>{});
  request.loader.onload=()=>{if(activeJpeg!==request)return;request.ready=true;img.src=url;img.style.display='';render()};
  request.loader.onerror=()=>{if(activeJpeg!==request)return;request.error=true;render()};
  request.loader.src=url;
}
function jpegLoading(){return Boolean(photos[idx]?.jpg.length&&activeJpeg&&!activeJpeg.ready)}

function updatePreviewQuality(){
  const photo=photos[idx],img=$('photo'),label=$('previewQuality');
  const cached=photo?.raw.length?rawCache.cache.get(photo.raw[0]):null;
  const low=Boolean(photo&&!photo.jpg.length&&cached&&img.currentSrc===cached&&img.naturalWidth&&img.naturalHeight&&Math.max(img.naturalWidth,img.naturalHeight)<=1024);
  label.hidden=!low;label.textContent=low?`低分辨率预览 ${img.naturalWidth}×${img.naturalHeight}`:'';
}
$('photo').addEventListener('load',updatePreviewQuality);
function prefetchRawNeighbors() {
  if(photos.length<2)return;
  const current=photos[idx];
  const ready=current&&!current.jpg.length&&current.raw.length&&!current.previewError?rawCache.get(current.raw[0],true).catch(()=>null):Promise.resolve();
  const list=photos,position=idx;
  ready.then(()=>{
    if(photos!==list||idx!==position)return;
    for(const step of [1,-1]){
      const photo=list[(position+step+list.length)%list.length];
      if(photo&&!photo.jpg.length&&photo.raw.length&&!photo.previewError)rawCache.get(photo.raw[0]).catch(()=>{});
    }
  });
}
function loadVisibleThumbnails(){
  if(thumbnailObserver)thumbnailObserver.disconnect();
  const strip=$('strip');
  thumbnailObserver=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      thumbnailObserver.unobserve(entry.target);
      const img=entry.target,photo=photos[Number(img.dataset.thumbIndex)];
      const path=photo?.jpg[0]||photo?.raw[0];if(!path)continue;
      thumbnailCache.get(path).then(data=>{if(img.isConnected)img.src=data}).catch(()=>{});
    }
  },{root:strip,rootMargin:'0px 130px'});
  strip.querySelectorAll('img[data-thumb-index]').forEach(img=>thumbnailObserver.observe(img));
}

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function name(path){return path.split(/[\\/]/).filter(Boolean).pop()||path}
function render(){
  const selected=selectedPhotos(sources);
  $('sourceList').innerHTML=sources.map((src,i)=>`<div class="source ${i===currentSource?'active':''}"><div class="source-heading"><button class="source-select" data-source="${i}" title="${esc(src.path)}" aria-pressed="${i===currentSource}"><strong>▣ &nbsp;${esc(name(src.path))}</strong><div class="muted">${src.photos.length} 组照片</div></button><button class="category-remove" data-remove-source="${i}" aria-label="移除照片来源 ${esc(name(src.path))}" title="移除照片来源">×</button></div><label class="subfolder-option"><span>展示子文件夹照片</span><input type="checkbox" data-subfolders="${i}" aria-label="${esc(name(src.path))}：展示子文件夹照片" ${src.recursive?'checked':''} ${scanning||busy?'disabled':''}><span class="switch-track" aria-hidden="true"></span></label></div>`).join('');
  $('sourceEmpty').hidden=sources.length>0;
  $('total').textContent='/ '+String(photos.length).padStart(2,'0');$('position').textContent=String(photos.length?idx+1:0).padStart(2,'0');
  const p=photos[idx]; let rawPreview=p?.raw.length?rawCache.cache.get(p.raw[0]):null; if(p?.jpg.length)showJpeg(p);else{stopJpeg();$('photo').style.display='none';if(p?.raw.length){if(rawPreview){$('photo').src=rawPreview;$('photo').style.display=''}else if(!p.loading&&!p.previewError){p.loading=true;rawCache.get(p.raw[0],true).catch(e=>{p.previewError=String(e)}).finally(()=>{p.loading=false;if(photos[idx]===p)render()})}}}
  updatePreviewQuality();
  $('filename').textContent=p?photoFileNames(p).join('\n'):'请选择照片来源';
  const previewState=$('previewState');previewState.hidden=!(p&&!p.jpg.length&&p.raw.length&&p.previewError);previewState.textContent=previewState.hidden?'':'该 RAW 暂无法预览，仍可分类、复制或移动。';
  $('badge').textContent=p?(p.jpg.length&&p.raw.length?'JPG + RAW':p.jpg.length?'JPG':'RAW'):'尚未打开';
  $('selection').textContent=p?(p.selected.length?'已选择：'+p.selected.map(i=>cats[i].name).join('、'):p.jpg.length?(activeJpeg?.error?'高清照片加载失败，正在显示缩略图':jpegLoading()?'正在加载高清照片…':'点击右侧文件夹，选择照片分类'):(p.previewError?'RAW 预览失败：'+p.previewError:rawPreview?'点击右侧文件夹，选择照片分类':'正在读取 RAW 预览…')):'选择本地文件夹或外接硬盘';
  $('sideCats').innerHTML=categoryListMarkup(cats,selected);
  syncCategoryEditor();
  const columns=Math.min(3,cats.length);
  $('floatcats').classList.remove('cols-1','cols-2','cols-3');if(columns)$('floatcats').classList.add(`cols-${columns}`);
  for(let n=1;n<=3;n++)$('stage').classList.toggle(`categories-${n}`,columns===n);
  $('floatcats').innerHTML=categoryOverlayMarkup(cats,p);
  $('strip').innerHTML=photos.map((x,i)=>`<button class="thumb ${i===idx?'active':''}" data-index="${i}" aria-label="第 ${i+1} 张">${x.jpg.length?'JPG':'RAW'}<img data-thumb-index="${i}" alt="">${x.selected.length?'<span class="mark"></span>':''}</button>`).join('');
  const strip=$('strip'), active=strip.querySelector('.thumb.active');
  if(active) strip.scrollLeft=visibleScroll(active.offsetLeft,active.offsetWidth,strip.scrollLeft,strip.clientWidth);
  loadVisibleThumbnails();if(p)prefetchRawNeighbors();
}
function imageGeometry(){const img=$('photo'),stage=$('stage');return rotatedGeometry(stage.clientWidth,stage.clientHeight,img.naturalWidth,img.naturalHeight,photos[idx]?.rotation||0)}
function setScale(value,anchor){let img=$('photo'),stage=$('stage');const turns=photos[idx]?.rotation||0,geometry=imageGeometry();img.style.width=`${geometry.boxWidth}px`;img.style.height=`${geometry.boxHeight}px`;let p=anchor?zoomAtPoint(panX,panY,scale,value,anchor.x,anchor.y,stage.clientWidth,stage.clientHeight,geometry.viewImageWidth,geometry.viewImageHeight):panOffset(panX,panY,0,0,value,stage.clientWidth,stage.clientHeight,geometry.viewImageWidth,geometry.viewImageHeight);scale=value;panX=p.x;panY=p.y;img.style.transform=`translate(${panX}px, ${panY}px) scale(${scale}) rotate(${turns*90}deg)`;let fit=Math.min(stage.clientWidth/geometry.viewImageWidth,stage.clientHeight/geometry.viewImageHeight);$('zoomInfo').textContent=scale===1?'适应窗口':`${Math.round(scale*fit*100)}%`;}
function move(n){
  if(photos.length<2)return;
  const img=$('photo'),stage=$('stage');
  const animate=img.style.display!=='none'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let previous;
  if(animate){
    stage.querySelectorAll('.photo-transition-old').forEach(el=>el.remove());
    img.getAnimations().forEach(animation=>animation.cancel());
    previous=img.cloneNode();previous.removeAttribute('id');previous.classList.add('photo-transition-old');previous.setAttribute('aria-hidden','true');previous.style.pointerEvents='none';stage.insertBefore(previous,img);
  }
  idx=(idx+n+photos.length)%photos.length;setScale(1);render();
  if(previous){
    const direction=n>0?1:-1;
    const outgoing=previous.animate([{transform:'translateX(0)',opacity:1},{transform:`translateX(${-direction*28}%)`,opacity:0}],{duration:240,easing:'ease-out'});
    outgoing.onfinish=()=>previous.remove();outgoing.oncancel=()=>previous.remove();
    if(img.style.display!=='none')img.animate([{transform:`translateX(${direction*28}%)`,opacity:0},{transform:'translateX(0)',opacity:1}],{duration:240,easing:'ease-out'});
  }
}
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);document.addEventListener('keydown',e=>{if(document.querySelector('dialog[open]')||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName||''))return;if(e.key==='Escape'&&expanded){toggleFullscreen();return}if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1);if(!e.repeat){const index=categoryShortcutIndex(e.key,cats.length);if(index>=0&&photos[idx]){e.preventDefault();toggleCategory(index)}}});
function toggleCategory(n){if(busy||scanning||!photos[idx]||!cats[n])return;let a=photos[idx].selected;photos[idx].selected=a.includes(n)?a.filter(x=>x!==n):[...a,n];render()}
$('floatcats').onclick=e=>{let b=e.target.closest('button');if(b)toggleCategory(+b.dataset.cat)};$('strip').onclick=e=>{let b=e.target.closest('button');if(b){idx=+b.dataset.index;setScale(1);render()}};
let start=0,multiTouch=false;$('stage').addEventListener('touchstart',e=>{if(e.touches.length===1){start=e.touches[0].clientX;multiTouch=false}else multiTouch=true},{passive:true});$('stage').addEventListener('touchend',e=>{if(multiTouch||e.touches.length||!e.changedTouches.length)return;let d=e.changedTouches[0].clientX-start;if(Math.abs(d)>60)move(d<0?1:-1)},{passive:true});let swipeState={distance:0,consumed:false,lastAt:0},gestureActive=false,gestureBase=1,pinchActivated=false,ctrlDistance=0,ctrlActivated=false,ctrlTimer,nativeScroll=false,nativeState={distance:0,consumed:false};const stage=$('stage');
let lastPointer=null,pinchAnchor=null;
function zoomAnchor(event){
  const rect=stage.getBoundingClientRect();
  const inside=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
  if(inside(event.clientX,event.clientY))return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  if(lastPointer&&inside(lastPointer.x,lastPointer.y))return {x:lastPointer.x-rect.left,y:lastPointer.y-rect.top};
  return {x:rect.width/2,y:rect.height/2};
}
listen('native-scroll', ({payload:e})=>{if(e.phase & (8|16)){nativeState={distance:0,consumed:false};return}if(!nativeScroll||!photos.length||scale!==1||e.control||gestureActive||!stage.matches(':hover')||Math.abs(e.dx)<Math.abs(e.dy))return;const result=nativeSwipe(nativeState,e);nativeState=result.state;if(result.direction)move(result.direction)}).then(()=>invoke('start_native_scroll')).then(enabled=>{nativeScroll=enabled}).catch(error=>console.error('Native scroll unavailable:',error));
stage.addEventListener('wheel',e=>{if(!photos.length)return;const filenames=e.target.closest?.('#filename');if(filenames&&filenames.scrollHeight>filenames.clientHeight&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.stopPropagation();return}const action=wheelAction(e,scale);if(action==='zoom'){e.preventDefault();if(jpegLoading())return;if(!gestureActive){if(e.ctrlKey){clearTimeout(ctrlTimer);ctrlTimer=setTimeout(()=>{ctrlDistance=0;ctrlActivated=false;if(Math.abs(scale-1)<0.04)setScale(1)},180);if(!ctrlActivated){ctrlDistance+=e.deltaY;if(Math.abs(ctrlDistance)<25)return;ctrlActivated=true;setScale(zoomScale(scale,ctrlDistance),zoomAnchor(e));ctrlDistance=0}else setScale(zoomScale(scale,e.deltaY),zoomAnchor(e))}else setScale(zoomScale(scale,e.deltaY),zoomAnchor(e));}}else if(action==='pan'){e.preventDefault();let geometry=imageGeometry();let p=panOffset(panX,panY,-e.deltaX,-e.deltaY,scale,stage.clientWidth,stage.clientHeight,geometry.viewImageWidth,geometry.viewImageHeight);panX=p.x;panY=p.y;setScale(scale)}else if(action==='ignore'){e.preventDefault()}else{e.preventDefault();if(!nativeScroll){const swipe=trackSwipe(swipeState,e.deltaX,performance.now());swipeState=swipe.state;if(swipe.direction)move(swipe.direction)}}},{passive:false});
stage.addEventListener('gesturestart',e=>{e.preventDefault();gestureActive=true;gestureBase=scale;pinchActivated=false;pinchAnchor=zoomAnchor(e)},{passive:false});stage.addEventListener('gesturechange',e=>{e.preventDefault();if(jpegLoading())return;const result=pinchScale(gestureBase,e.scale,pinchActivated);pinchActivated=result.active;if(result.active)setScale(result.scale,pinchAnchor)},{passive:false});stage.addEventListener('gestureend',e=>{e.preventDefault();gestureActive=false;if(Math.abs(scale-1)<0.04)setScale(1)},{passive:false});$('zoomInfo').onclick=()=>setScale(1);
stage.addEventListener('dblclick',e=>{if(e.target.closest('button')||!photos.length||jpegLoading())return;const img=$('photo');if(!img.naturalWidth||img.style.display==='none')return;setScale(scale===1?actualScale(stage.clientWidth,stage.clientHeight,imageGeometry().viewImageWidth,imageGeometry().viewImageHeight):1)});
async function toggleFullscreen(){try{await getCurrentWindow().setFullscreen(!expanded);expanded=!expanded;stage.classList.toggle('expanded',expanded);$('fullscreen').textContent=expanded?'⛶':'⛶';$('fullscreen').title=expanded?'退出全屏':'全屏查看';$('fullscreen').setAttribute('aria-label',$('fullscreen').title);setScale(1)}catch(e){alert('切换全屏失败：'+e)}}
$('fullscreen').onclick=toggleFullscreen;
$('rotate').onclick=()=>{const photo=photos[idx];if(!photo)return;photo.rotation=((photo.rotation||0)+1)%4;setScale(1)};
window.addEventListener('resize',()=>setScale(scale));
stage.addEventListener('pointermove',event=>{
  lastPointer={x:event.clientX,y:event.clientY};
  const rect=stage.getBoundingClientRect(),panel=$('floatcats');
  const rightZone=Math.max(180,panel.offsetWidth+44);
  stage.classList.toggle('hovering-categories',cats.length>0&&event.clientX>=rect.right-rightZone);
});
stage.addEventListener('pointerleave',()=>stage.classList.remove('hovering-categories'));
function switchSource(next){
  if(scanning||busy||next===currentSource)return;
  if(currentSource>=0)sources[currentSource].index=idx;
  currentSource=next;const source=sources[next];photos=source.photos;idx=Math.min(source.index,Math.max(photos.length-1,0));setScale(1);render();
}
async function addSource(){
  if(busy||scanning)return;
  try{
    const path=await open({directory:true,multiple:false,title:'选择照片来源'});if(!path)return;
    const existing=sources.findIndex(source=>source.path===path);if(existing>=0){switchSource(existing);return}
    scanning=true;render();
    const result=await invoke('scan_source',{path,recursive:false});
    const source={path,recursive:false,photos:[],index:0,known:new Map()};
    source.photos=mergePhotos(source,result,photoRegistry);sources.push(source);
    scanning=false;switchSource(sources.length-1);
  }catch(e){alert('打开来源失败：'+e)}finally{scanning=false;render()}
}
$('open').onclick=addSource;$('addSource').onclick=addSource;
$('sourceList').onclick=e=>{
  const remove=e.target.closest('[data-remove-source]');
  if(remove){
    if(scanning||busy)return;
    const index=Number(remove.dataset.removeSource),source=sources[index];if(!source)return;
    const otherKeys=new Set(sources.flatMap((item,i)=>i===index?[]:[...item.known.keys()]));
    const count=[...source.known].filter(([key,photo])=>!otherKeys.has(key)&&photo.selected.length).length;
    if(count&&!confirm(`移除“${name(source.path)}”后，${count} 张仅属于此来源的照片将取消分类。不会删除磁盘上的文件。继续吗？`))return;
    removeSource(sources,photoRegistry,index);
    if(index===currentSource){
      currentSource=sources.length?Math.min(index,sources.length-1):-1;
      if(currentSource>=0){const current=sources[currentSource];photos=current.photos;idx=Math.min(current.index,Math.max(photos.length-1,0))}else{photos=[];idx=0}
      setScale(1);
    }else if(index<currentSource)currentSource--;
    render();return;
  }
  const button=e.target.closest('[data-source]');if(button)switchSource(+button.dataset.source);
};
$('sourceList').onchange=async e=>{
  const input=e.target.closest('[data-subfolders]');
  if(!input||scanning||busy)return;
  const sourceIndex=Number(input.dataset.subfolders),source=sources[sourceIndex],wanted=input.checked;
  if(!source)return;
  const old=source.photos[sourceIndex===currentSource?idx:source.index];
  scanning=true;render();
  try{
    const result=await invoke('scan_source',{path:source.path,recursive:wanted});
    source.photos=mergePhotos(source,result,photoRegistry);source.recursive=wanted;
    const retained=source.photos.indexOf(old);source.index=retained>=0?retained:0;
    if(sourceIndex===currentSource){photos=source.photos;idx=source.index;setScale(1)}
  }catch(error){alert('扫描照片来源失败：'+error)}finally{scanning=false;render()}
};
$('sideCats').onclick=e=>{
  if(busy||scanning)return;
  const button=e.target.closest('[data-remove-category]');if(!button)return;
  const index=Number(button.dataset.removeCategory),category=cats[index];if(!category)return;
  const count=selectedPhotos(sources).filter(photo=>photo.selected.includes(index)).length;
  if(count&&!confirm(`移除“${category.name}”后，${count} 张照片将取消此分类。文件夹和已复制的文件不会删除。继续吗？`))return;
  removeCategory(cats,photoRegistry,index);render();
};
function syncCategoryEditor(){
  const editing=!$('categoryEditor').hidden,rows=$('categoryEditorRows').querySelectorAll('input').length,available=CATEGORY_KEYS.length-cats.length;
  const full=editing?rows>=available:available<=0;
  $('add').disabled=full||busy||scanning;$('add').title=full?'最多创建 12 个分类':editing?'添加输入行':'添加分类';
  $('categoryAddRow').disabled=full||busy||scanning;
}
function addCategoryRow(){
  if(busy||scanning||$('categoryEditorRows').children.length>=CATEGORY_KEYS.length-cats.length)return;
  const input=document.createElement('input');input.type='text';input.maxLength=18;input.placeholder='分类名称（可留空）';input.setAttribute('aria-label','新分类名称');
  $('categoryEditorRows').append(input);syncCategoryEditor();return input;
}
function closeCategoryEditor(){
  $('categoryEditor').hidden=true;$('categoryEditorRows').replaceChildren();$('categoryEditorError').hidden=true;$('categoryEditorError').textContent='';syncCategoryEditor();
}
$('add').onclick=()=>{
  if(busy||scanning||cats.length>=CATEGORY_KEYS.length)return;
  if(!$('categoryEditor').hidden){addCategoryRow()?.focus();return}
  $('categoryEditor').hidden=false;const count=Math.min(3,CATEGORY_KEYS.length-cats.length);let first;
  for(let i=0;i<count;i++){const input=addCategoryRow();if(i===0)first=input}
  syncCategoryEditor();first?.focus();
};
$('categoryAddRow').onclick=()=>addCategoryRow()?.focus();
$('categoryCancel').onclick=()=>closeCategoryEditor();
function confirmCategoryBatch(){
  if(busy||scanning)return;
  const values=[...$('categoryEditorRows').querySelectorAll('input')].map(input=>input.value);
  const result=validateCategoryBatch(cats,values);
  if(result.error){$('categoryEditorError').textContent=result.error;$('categoryEditorError').hidden=false;return}
  for(const name of result.names)addNamedCategory(cats,name);
  closeCategoryEditor();render();
}
$('categoryConfirm').onclick=confirmCategoryBatch;
$('categoryEditor').addEventListener('input',()=>{$('categoryEditorError').hidden=true});
$('categoryEditor').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();confirmCategoryBatch()}else if(e.key==='Escape'){e.preventDefault();closeCategoryEditor()}});
function updateMoveMode(){const moving=$('moveMode').checked;$('modeHelp').textContent=moving?'当前：移动。所有目标复制并校验成功后，才移除源文件；重名或失败时保留源文件。':'当前：复制。原照片会保留。';$('simulate').textContent=moving?'选择目录并移动':'选择目录并复制'}
$('moveMode').onchange=updateMoveMode;
$('finish').onclick=()=>{let selected=selectedPhotos(sources);$('summary').innerHTML=`所有来源已分类 <span class="tag">${selected.length}</span> 张<br>`+cats.map((c,i)=>`${esc(c.name)}：${selected.filter(p=>p.selected.includes(i)).length} 张`).join('<br>');$('moveMode').checked=false;updateMoveMode();$('review').showModal()};
$('simulate').onclick=async()=>{
  if(busy||scanning)return;
  const pending=selectedPhotos(sources);
  if(!pending.length){alert('请先为照片选择分类。');return}
  const moving=$('moveMode').checked;busy=true;$('simulate').disabled=true;$('moveMode').disabled=true;
  if(currentSource>=0)sources[currentSource].index=idx;
  try{
    const root=await open({directory:true,multiple:false,title:'选择分类结果的总目录'});if(!root)return;
    const used=cats.map((category,index)=>({category,index})).filter(({index})=>pending.some(photo=>photo.selected.includes(index)));
    const targets=used.map(({category,index})=>({name:category.name,needs_raw:pending.some(photo=>photo.selected.includes(index)&&photo.raw.length>0)}));
    const directories=await invoke('prepare_category_targets',{root,targets});
    const dest=new Map(used.map(({index},position)=>[index,directories[position]]));
    let copied=0,skipped=0,removed=0,retainedGroups=0,errors=[];
    for(const p of pending)for(const i of p.selected){
      try{await invoke('check_group',{photo:{name:p.name,jpg:p.jpg,raw:p.raw},target:dest.get(i)})}
      catch(e){errors.push(p.name+' → '+cats[i].name+'：'+e)}
    }
    if(errors.length){alert('复制前检查未通过：\n'+errors.join('\n'));return}
    for(const p of pending){
      if(moving){
        const originalCount=p.jpg.length+p.raw.length;
        try{
          const r=await invoke('move_group',{photo:{name:p.name,jpg:p.jpg,raw:p.raw},targets:p.selected.map(i=>dest.get(i))});
          copied+=r.copied;skipped+=r.skipped;removed+=r.removed.length;
          if(r.removed.length<originalCount)retainedGroups++;
          errors.push(...r.errors.map(error=>p.name+'：'+error));
          if(r.removed.length)applyMovedFiles(p,r.removed,sources,photoRegistry);
        }catch(e){retainedGroups++;errors.push(p.name+'：'+e)}
      }else{
        for(const i of p.selected){
          try{const r=await invoke('copy_group',{photo:{name:p.name,jpg:p.jpg,raw:p.raw},target:dest.get(i)});copied+=r.copied;skipped+=r.skipped;errors.push(...r.errors)}
          catch(e){errors.push(p.name+' → '+cats[i].name+'：'+e)}
        }
      }
      $('summary').textContent=moving?`已复制 ${copied} 个目标文件，已移除 ${removed} 个源文件，保留 ${retainedGroups} 组源照片`:`已复制 ${copied} 个文件，跳过 ${skipped} 个，失败 ${errors.length} 项`;
    }
    if(moving&&currentSource>=0){photos=sources[currentSource].photos;idx=sources[currentSource].index;setScale(1);render()}
    $('review').close();
    const result=moving?`移动处理完成：已复制 ${copied} 个目标文件，已移除 ${removed} 个源文件，保留 ${retainedGroups} 组源照片，跳过 ${skipped} 个同名文件。`:`复制完成：成功 ${copied}，跳过 ${skipped}，失败 ${errors.length} 项。`;
    alert(result+(errors.length?'\n'+errors.join('\n'):''));
  }catch(error){alert('准备分类目录或复制失败：'+error+'\n已创建的目录会保留，请检查后重试。')}
  finally{busy=false;$('simulate').disabled=false;$('moveMode').disabled=false;render()}
};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());render();
