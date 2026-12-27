// What a place is, and what one may do with its animals: filters of their own, by the words of the published card, and the search beside them.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const today='2026-12-27',S=loadStack({today}),{C,K,P,byId}=S;
const TRAITS=['kinds','animals'],ids=(C,f={},context={})=>Array.from(C.filter({...K.defaultFilters(),...f},context),a=>a.id).sort();
const made=(id,over={})=>{const {english,...card}=structuredClone(byId.get('domino-play'));return {...card,id,name:id,intro:'',parentDetails:'',schedule:'',notes:[],...over};};
const catalogue=(activities,traits)=>K.create({activities,regions:S.regions,planning:P,clock:{today:()=>today,nowHm:()=>'10:00'},traits,t:S.t});

test('between questions all conditions hold, within one any does',()=>{
  const cards=[made('both',{intro:'A trail with a playground.'}),made('trail',{intro:'A trail.'}),made('ground',{intro:'A playground.',category:'nature'}),made('pony',{intro:'Pony rides, no touching otherwise.'})];
  const X=catalogue(cards,{trail:{both:'A trail with',trail:'A trail.'},playground:{both:'a playground',ground:'A playground.'},see:{pony:'Pony rides'},ride:{pony:'Pony rides'}});
  assert.deepEqual(ids(X,{kinds:new Set(['trail'])}),['both','trail']);
  assert.deepEqual(ids(X,{kinds:new Set(['trail','playground'])}),['both','ground','trail']);
  assert.deepEqual(ids(X,{kinds:new Set(['trail','playground']),categories:new Set(['nature'])}),['ground']);
  assert.deepEqual(ids(X,{animals:new Set(['contact'])}),[]);assert.deepEqual(ids(X,{animals:new Set(['contact','ride'])}),['pony']);
  assert.deepEqual(ids(X,{kinds:new Set(['trail']),animals:new Set(['see'])}),[]);
  const counts=X.facetCounts({...K.defaultFilters(),kinds:new Set(['trail'])},{});
  assert.deepEqual([counts.kind.playground,counts.kind.trail,counts.animal.see,counts.category.nature],[2,2,0,0]);
});
test('every number beside a choice is the number of cards that choice lists',()=>{
  const cases=[[{},{}],[{query:'animals'},{}],[{kinds:new Set(['playground'])},{age:2}],[{kinds:new Set(['trail','library']),animals:new Set(['see'])},{}],[{categories:new Set(['nature']),kinds:new Set(['museum']),formats:new Set(['self'])},{}]];
  for(const [change,context] of cases){
    const f={...K.defaultFilters(),...change},counts=C.facetCounts(f,context);
    for(const [part,set,keys] of [['kind','kinds',K.KIND_KEYS],['animal','animals',K.ANIMAL_KEYS],['category','categories',K.CATEGORY_KEYS],['format','formats',K.FORMAT_FILTER_KEYS]])
      for(const key of keys)assert.equal(counts[part][key],C.filter({...f,[set]:new Set([key])},context).length,part+' '+key);
  }
});
test('what is said in passing, denied or not said gives no filter: frogs behind glass, a toy horse, a page without a word on touching',()=>{
  for(const id of ['musee-grenouilles-estavayer','sentier-botanique-vully','verrerie-tire-ailes','vitromusee-romont','santiklous','gletterens-beach','elki-wuennewil'])
    if(byId.get(id))for(const key of K.ANIMAL_KEYS)assert.equal(C.is(byId.get(id),key),false,id+' '+key);
  const says=S.window.MINITANDEM_TRAITS;
  for(const id of [...Object.keys(says.contact),...Object.keys(says.ride)])assert.ok(C.is(byId.get(id),'see'),id+': who may touch or ride also sees the animal');
  assert.equal(C.is(byId.get('jeuss-animal-park'),'contact'),false);
  for(const key of K.ANIMAL_KEYS)assert.equal(C.is(byId.get('pony-entdecken'),key),false,'the source and the card disagree');
  assert.equal(C.is(byId.get('ptites-bottes-family-visit'),'ride'),false,'a ride that is only possible is not promised');
  for(const words of Object.values(says).flatMap(entries=>Object.values(entries)))assert.doesNotMatch(words,/\b(?:no|not|without|never|unknown)\b/i,words);
});
test('one place may have several offers: each card keeps its own conditions and its own traits',()=>{
  const [open,group]=['sellenhof-wednesday','sellenhof-group'].map(id=>byId.get(id));
  assert.equal(open.practical.booking.value,false);assert.equal(group.practical.booking.value,true);
  assert.equal(C.is(open,'contact'),true);assert.equal(C.is(group,'contact'),false);
  assert.ok(ids(C,{animals:new Set(['ride'])}).filter(id=>id.startsWith('sellenhof')).length>1,'they stay cards of their own');
});
test('the category "Nature and museums" makes no museum of a forest, in any language',()=>{
  for(const [lang,word] of [['fr','musée'],['fr','musee'],['de','Museum'],['de','museen'],['en','museums'],['en','museum']]){
    const {C,K}=loadStack({today,lang}),nature=C.activities.filter(a=>!C.isArchive(a)&&a.category==='nature').length,found=C.filter({...K.defaultFilters(),query:word},{});
    assert.ok(found.length>=5&&found.length<nature/2,`${lang} ${word}: ${found.length}`);
    assert.ok(!found.some(a=>a.id==='fees-chapelle'),lang);
    for(const a of C.activities.filter(a=>!C.isArchive(a)&&C.is(a,'museum')))assert.ok(found.includes(a),`${lang} ${word} ${a.id}`);
    assert.equal(C.filter({...K.defaultFilters(),categories:new Set(['nature'])},{}).length,nature,'the category itself is whole');
  }
});
test('a search that is the name of a kind or a topic is recognised in three languages, with or without accents; other words are not',()=>{
  for(const [query,key] of [['Musée','kind:museum'],['musee ','kind:museum'],['Spielplätze','kind:playground'],['PLACE  DE JEUX','kind:playground'],['sentier','kind:trail'],['ludothèque','kind:library'],['Tiere','animal:see'],['animaux','animal:see'],
    ['caresser','animal:contact'],['Streichelzoo','animal:contact'],['petting zoo','animal:contact'],['tour à poney','animal:ride'],['Ponyreiten','animal:ride']])assert.equal(K.themeOf(query),key,query);
  for(const query of ['','ferme','nourrir','füttern','feeding','pas d’animaux','musée romain','Quartier'])assert.equal(K.themeOf(query),'',query);
});
test('a saved session keeps the choices; unknown ones and older sessions change nothing',()=>{
  const f={...K.defaultFilters(),kinds:new Set(['museum','trail']),animals:new Set(['contact'])},again=C.restoreFilters(JSON.parse(JSON.stringify(C.serializeFilters(f))));
  assert.deepEqual(TRAITS.map(k=>[...again[k]]),[['museum','trail'],['contact']]);assert.equal(C.activeCount(f,null),3);
  const old=C.restoreFilters({kinds:['castle',3],animals:'see'});assert.deepEqual(TRAITS.map(k=>old[k].size),[0,0]);
});
test('the panel asks four questions in one order, offers no empty choice, and the card tells seeing, touching and riding apart',()=>{
  for(const lang of ['en','de','fr']){
    const s=loadStack({today,lang}),{V,t}=s,esc=V.esc,panel=V.panel();
    const at=['ask4.where','filter.kind','filter.animal','filter.category','ask4.when','ask4.format','ask4.conditions','filter.booking'].map(key=>panel.indexOf('>'+esc(t(key))+'<'));
    assert.ok(at.every((x,i)=>x>0&&(!i||x>at[i-1])),lang+' '+at);
    for(const key of K.KIND_KEYS)assert.ok(panel.includes(`data-kind="kind" data-val="${key}"`));
    assert.ok(V.detail(s.byId.get('jeuss-animal-park')).includes(esc(t('animals.see')+' · '+t('animals.contactAsk'))),lang);
    assert.ok(V.detail(s.byId.get('sellenhof-wednesday')).includes(esc([t('animals.see'),t('animals.contact'),t('animals.ride')].join(' · '))),lang);
    assert.ok(!V.detail(s.byId.get('domino-play')).includes(esc(t('fact.animals'))+'</'));
    const bare=s.K.create({activities:s.window.ACTIVITIES,regions:s.regions,planning:s.P,traits:{},t});
    const V2=s.window.MinitandemViews.create({t,C:bare,P:s.P,X:s.X,F:s.F,store:s.store,state:()=>s.state,shown:a=>a,inEnglish:()=>'',lang:()=>lang,origin:'https://minitandem.ch',syncConnected:()=>false});
    assert.ok(!V2.panel().includes('id="g-kind"')&&!V2.panel().includes('id="g-animal"'),'nothing proven, nothing offered');
  }
});
test('the offer beside a search names what it takes the place of, and calls contact with animals what it is',()=>{
  for(const lang of ['en','de','fr']){
    const {V,t}=loadStack({today,lang}),esc=V.esc;
    const plain=V.themeNote({key:'animal:ride',label:t('animal.ride'),n:4,instead:[]}),other=V.themeNote({key:'animal:ride',label:t('animal.ride'),n:4,instead:[t('animal.contact')]});
    assert.ok(plain.includes(esc(t('note.themeShow'))));assert.ok(other.includes(esc(t('note.themeInstead',{name:t('animal.contact')}))));
    assert.ok(V.themeNote({key:'animal:contact',label:t('animal.contact'),n:5,instead:[]}).includes(esc(t('note.themeContact',{n:5}))));
    assert.ok(V.detail(loadStack({today,lang}).byId.get('ptites-bottes-family-visit')).includes(esc(t('animals.rideMaybe'))));
  }
});
test('an empty list names what one condition less would show, as buttons',()=>{
  const {V}=loadStack({today,lang:'en'}),html=V.empty('',null,[{key:'preset',label:'No booking needed',n:4},{key:'kind:museum',label:'Museums',n:2}]);
  assert.match(html,/data-remove="preset">Without “No booking needed”: 4</);assert.match(html,/data-remove="kind:museum"/);assert.match(html,/data-reset/);
  assert.ok(!V.empty('').includes('data-remove'));
});
