import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import { mergePhotos, selectedPhotos } from '../source-state.mjs';
test('rescanning and overlapping sources preserve selections without duplicate copy',()=>{
 const registry=new Map(),first={known:new Map()},second={known:new Map()};
 let [a]=mergePhotos(first,[{name:'one',jpg:['/src/a/one.jpg'],raw:[]}],registry);a.selected.push(0);
 let [same]=mergePhotos(first,[{name:'one',jpg:['/src/a/one.jpg'],raw:[]}],registry);
 let [overlap]=mergePhotos(second,[{name:'one',jpg:['/src/a/one.jpg'],raw:[]}],registry);
 assert.equal(same,a);assert.equal(overlap,a);assert.deepEqual(selectedPhotos([first,second]),[a]);
});
test('same names in different directories stay separate and hidden selections are kept',()=>{
 const registry=new Map(), source={known:new Map()};
 const [a,b]=mergePhotos(source,[{name:'one',jpg:['/src/a/one.jpg'],raw:[]},{name:'one',jpg:['/src/b/one.jpg'],raw:[]}],registry);
 b.selected.push(1);mergePhotos(source,[{name:'one',jpg:['/src/a/one.jpg'],raw:[]}],registry);
 assert.notEqual(a,b);assert.deepEqual(selectedPhotos([source]),[b]);
});
test('removing a category clears its selections and preserves later categories', async () => {
 const { removeCategory } = await import('../source-state.mjs');
 const cats=[{name:'A'},{name:'B'},{name:'C'}];
 const p={selected:[0,1,2]}, hidden={selected:[1,2]}, registry=new Map([['p',p],['h',hidden]]);
 removeCategory(cats,registry,1);
 assert.deepEqual(cats.map(c=>c.name),['A','C']);
 assert.deepEqual(p.selected,[0,1]);
 assert.deepEqual(hidden.selected,[1]);
});
test('removing a source preserves shared photos but clears only its unique photos', async () => {
 const { removeSource } = await import('../source-state.mjs');
 const shared={selected:[0]}, onlyA={selected:[1]}, onlyB={selected:[2]};
 const registry=new Map([['shared',shared],['a',onlyA],['b',onlyB]]);
 const sources=[{known:new Map([['shared',shared],['a',onlyA]])},{known:new Map([['shared',shared],['b',onlyB]])}];
 removeSource(sources,registry,0);
 assert.equal(sources.length,1);assert.equal(registry.get('shared'),shared);assert.equal(registry.has('a'),false);
 assert.deepEqual(selectedPhotos(sources),[shared,onlyB]);
});
test('batch category addition keeps order and skips existing or repeated paths', async () => {
 const { addCategories } = await import('../source-state.mjs');
 const cats=[{path:'/a',name:'a'}];addCategories(cats,['/b','/a','/c','/b']);
 assert.deepEqual(cats.map(c=>c.path),['/a','/b','/c']);
});
test('named categories have a maximum of twelve and reject duplicate names', async () => {
 const { addNamedCategory }=await import('../source-state.mjs');const cats=[];
 for(let i=1;i<=12;i++)assert.equal(addNamedCategory(cats,'分类'+i),true);
 assert.equal(addNamedCategory(cats,'第十三类'),false);assert.equal(cats.length,12);
 const other=[];assert.equal(addNamedCategory(other,'风景'),true);assert.equal(addNamedCategory(other,' 风景 '),false);
});
test('category names can safely be used as directories on Windows and macOS', async () => {
 const { validCategoryName }=await import('../source-state.mjs');
 for(const bad of ['..','../escape','bad:name','CON','lpt1.txt','end.','a\\b'])assert.equal(validCategoryName(bad),false,bad);
 for(const good of ['风景','2026 人像','RAW'])assert.equal(validCategoryName(good),true,good);
});
test('new categories have distinct colors that remain after deleting another category', async () => {
 const { addNamedCategory, removeCategory }=await import('../source-state.mjs');
 const cats=[];addNamedCategory(cats,'人像',()=>0);addNamedCategory(cats,'风景',()=>0);
 assert.match(cats[0].color,/^#[0-9a-f]{6}$/i);assert.notEqual(cats[0].color,cats[1].color);
 const remainingColor=cats[1].color;removeCategory(cats,new Map(),0);
 assert.equal(cats[0].name,'风景');assert.equal(cats[0].color,remainingColor);
});
test('each category theme color maps to a matching stable CSS class', async () => {
 const { CATEGORY_COLORS, categoryColorClass }=await import('../source-state.mjs');
 assert.equal(CATEGORY_COLORS.length,12);
 assert.equal(categoryColorClass(CATEGORY_COLORS[0]),'category-theme-0');
 assert.equal(categoryColorClass(CATEGORY_COLORS[7]),'category-theme-7');
});
test('right-side theme classes use the same colors as the category palette', async () => {
 const { CATEGORY_COLORS }=await import('../source-state.mjs');
 const {readFile}=await import('node:fs/promises');const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 CATEGORY_COLORS.forEach((color,i)=>{
   assert.ok(html.includes(`.floatcats button.category-theme-${i} i,.category .dot.category-theme-${i}{background:${color}}`));
   assert.ok(html.includes(`.floatcats button.category-theme-${i}.selected{background:${color};border-color:${color}}`));
 });
});
test('category UI does not expose manual reordering', async () => {
 const {readFile}=await import('node:fs/promises');
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.equal(app.includes('data-move-category'),false);
 assert.equal(html.includes('调整快捷键'),false);
});
test('moved source files are removed from every overlapping source without disturbing other photos', async () => {
 const { applyMovedFiles }=await import('../source-state.mjs');
 const photo={name:'a',jpg:['/x/a.jpg'],raw:['/x/a.nef'],selected:[0]},other={name:'b',jpg:['/x/b.jpg'],raw:[],selected:[]};
 const first={known:new Map([['a',photo],['b',other]]),photos:[photo,other],index:1};
 const second={known:new Map([['a',photo]]),photos:[photo],index:0},registry=new Map([['a',photo],['b',other]]);
 assert.equal(applyMovedFiles(photo,['/x/a.jpg'],[first,second],registry),false);
 assert.deepEqual(photo.jpg,[]);assert.deepEqual(photo.raw,['/x/a.nef']);assert.equal(first.photos.length,2);
 assert.equal(applyMovedFiles(photo,['/x/a.nef'],[first,second],registry),true);
 assert.deepEqual(first.photos,[other]);assert.equal(first.index,0);assert.deepEqual(second.photos,[]);assert.equal(registry.has('a'),false);
});
test('inline category batch ignores blank fields and preserves input order', async () => {
 const { validateCategoryBatch }=await import('../source-state.mjs');
 assert.deepEqual(validateCategoryBatch([{name:'已建'}],[' 人像 ','  ','风景','']),{names:['人像','风景'],error:''});
 assert.deepEqual(validateCategoryBatch([],['','  ']),{names:[],error:''});
});
test('inline category batch rejects duplicates, invalid names and exceeding twelve atomically', async () => {
 const { validateCategoryBatch }=await import('../source-state.mjs');
 assert.ok(validateCategoryBatch([{name:'风景'}],['风景']).error);
 assert.ok(validateCategoryBatch([],['人像','人像']).error);
 assert.ok(validateCategoryBatch([],['../bad']).error);
 assert.ok(validateCategoryBatch(Array.from({length:11},(_,i)=>({name:`分类${i}`})),['甲','乙']).error);
});
test('a newly created category renders its theme class immediately without changing photos', async () => {
 const { addNamedCategory, categoryColorClass }=await import('../source-state.mjs');
 const { categoryListMarkup }=await import('../category-render.mjs');
 const categories=[];addNamedCategory(categories,'风景',()=>0);
 const html=categoryListMarkup(categories,[]);
 assert.match(html,new RegExp(`class="dot ${categoryColorClass(categories[0].color)}"`));
 assert.match(html,/风景/);
});
test('up to twelve categories use the requested keyboard layout', async () => {
 const { CATEGORY_KEYS, addNamedCategory, categoryShortcutIndex }=await import('../source-state.mjs');
 assert.deepEqual(CATEGORY_KEYS,['1','2','3','q','w','e','a','s','d','z','x','c']);
 const categories=[];for(let i=0;i<12;i++)assert.equal(addNamedCategory(categories,`分类${i+1}`),true);
 assert.equal(addNamedCategory(categories,'第十三类'),false);
 assert.equal(categoryShortcutIndex('q',12),3);assert.equal(categoryShortcutIndex('W',12),4);assert.equal(categoryShortcutIndex('c',12),11);
 assert.equal(categoryShortcutIndex('4',12),-1);assert.equal(categoryShortcutIndex('z',8),-1);
});
test('floating categories render only existing items in keyboard order and their assigned colors', async () => {
 const { addNamedCategory, CATEGORY_KEYS, categoryColorClass }=await import('../source-state.mjs');
 const { categoryOverlayMarkup }=await import('../category-render.mjs');const cats=[];
 for(let i=0;i<12;i++)addNamedCategory(cats,`分类${i+1}`,()=>0);
 const html=categoryOverlayMarkup(cats,{selected:[3]});
 assert.equal((html.match(/data-cat=/g)||[]).length,12);
 cats.forEach((category,index)=>{assert.ok(html.includes(`data-cat="${index}"`));assert.ok(html.includes(`class="${categoryColorClass(category.color)}`));assert.ok(html.includes(`class="float-key">${CATEGORY_KEYS[index].toUpperCase()}</span>`));});
 assert.equal((categoryOverlayMarkup(cats.slice(0,2),{selected:[]}).match(/data-cat=/g)||[]).length,2);
});
