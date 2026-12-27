// The quick conditions beside "Indoors" in the list, and the numbers beside categories and formats in its panel.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const today='2026-12-27',quickOf=html=>[...html.matchAll(/data-quick="([^"]+)"/g)].map(m=>m[1]),removeOf=html=>[...html.matchAll(/data-remove="([^"]+)"/g)].map(m=>m[1]);
test('the list offers group and no booking beside indoors, never over a choice already made',()=>{
  const {C,K}=loadStack({today}),offered=change=>{const f=K.defaultFilters();change?.(f);return [...C.quickFilters(f)];};
  assert.deepEqual(offered(),['indoor','fmt:group','preset:walkin']);
  assert.deepEqual(offered(f=>{f.indoor=true;}),['fmt:group','preset:walkin']);
  for(const format of K.FORMAT_KEYS)assert.deepEqual(offered(f=>f.formats.add(format)),['indoor','preset:walkin'],format);
  for(const preset of K.PRESET_KEYS.filter(Boolean))assert.deepEqual(offered(f=>{f.preset=preset;}),['indoor','fmt:group'],preset);
  assert.deepEqual(offered(f=>{f.indoor=true;f.formats.add('group');f.preset='walkin';}),[]);
  assert.deepEqual(offered(f=>{f.categories.add('music');f.query='x';f.place='d:sense';}),['indoor','fmt:group','preset:walkin']);
});
test('each offered condition has its existing words; one that is on is only a chip that removes it',()=>{
  for(const lang of ['en','de','fr']){
    const {V,t}=withViews(lang);
    const html=V.filterChips([],['indoor','fmt:group','preset:walkin']);
    assert.deepEqual(quickOf(html),['indoor','fmt:group','preset:walkin']);
    for(const key of ['filter.indoor','format.group','preset.walkin'])assert.ok(html.includes(V.esc(t(key))),`${lang} ${key}`);
    const on=V.filterChips([{key:'fmt:group',label:t('format.group')},{key:'preset',label:t('preset.walkin')}],['indoor']);
    assert.deepEqual([quickOf(on),removeOf(on)],[['indoor'],['fmt:group','preset']]);
  }
  // Every other view keeps the one switch it has.
  assert.deepEqual(quickOf(withViews('en').V.filterChips([])),['indoor']);
});
function withViews(lang){
  const s=loadStack({today,lang});
  return {t:s.t,V:s.window.MinitandemViews.create({t:s.t,C:s.C,P:s.P,X:s.X,F:s.F,store:s.store,state:()=>s.state,shown:a=>a,inEnglish:()=>'',lang:()=>lang,origin:'https://minitandem.ch',syncConnected:()=>false})};
}
test('the numbers follow the search, the age, the place and the other conditions, but not their own group',()=>{
  const {C,K}=loadStack({today}),near=C.centreTowns().length?{...C.townCentre('Murten'),kind:'town',name:'Murten'}:null;
  const cases=[['nothing',{},{}],['search',{query:'animals'},{}],['age',{},{age:2}],['known age only',{includeUnknownAge:false},{age:2}],['place',{place:'d:sense'},{}],['indoors and no booking',{indoor:true,preset:'walkin'},{}],
    ['category',{categories:new Set(['music'])},{}],['two formats',{formats:new Set(['group','self'])},{}],['both groups',{categories:new Set(['music','nature']),formats:new Set(['group'])},{age:3}],
    ['all at once',{query:'e',place:'d:sense',indoor:true,categories:new Set(['play']),formats:new Set(['dropin']),days:new Set([3])},{age:3}],['radius',{radius:10},{near}],['no card',{query:'zebra platypus'},{}]];
  for(const [name,change,context] of cases){
    const f={...K.defaultFilters(),...change},list=C.filter(f,context),counts=C.facetCounts(f,context,list);
    for(const [part,set,keys] of [['category','categories',K.CATEGORY_KEYS],['format','formats',K.FORMAT_KEYS]])for(const key of keys)
      assert.equal(counts[part][key],C.filter({...f,[set]:new Set([key])},context).length,`${name}: ${part} ${key}`);
    assert.deepEqual(JSON.stringify(C.facetCounts(f,context)),JSON.stringify(counts),name);
  }
  const none=C.facetCounts({...K.defaultFilters(),query:'zebra platypus'},{});
  assert.ok([...Object.values(none.category),...Object.values(none.format)].every(n=>n===0));
  // Reset: the whole catalogue again.
  const all=C.facetCounts(K.defaultFilters(),{}),cards=C.activities.filter(a=>!C.isArchive(a));
  assert.equal(Object.values(all.category).reduce((a,b)=>a+b),cards.length);assert.equal(Object.values(all.format).reduce((a,b)=>a+b),cards.length);
});
test('the numbers cost one pass over the cards at most, and none when the list is already that pass',()=>{
  const {C,K}=loadStack({today}),f={...K.defaultFilters(),query:'animals'},list=C.filter(f,{});let reads=0;
  C.setLocalText(()=>{reads++;return '';});
  C.facetCounts(f,{},list);assert.equal(reads,0);
  C.facetCounts({...f,categories:new Set(['music'])},{},[]);assert.ok(reads>0&&reads<=C.activities.length,String(reads));
});
