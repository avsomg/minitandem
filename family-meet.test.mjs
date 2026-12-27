// Meet-ups of families are told apart from courses and groups, by the words of the published card, and booking has three states.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {traitsReport} from './traits-check.mjs';

const today='2026-12-27',S=loadStack({today}),{C,K,P,byId}=S;
const made=(id,over={})=>{const {english,...card}=structuredClone(byId.get('cafe-marly'));return {...card,id,intro:'',parentDetails:'',notes:[],...over};};
const catalogue=(activities,traits)=>K.create({activities,regions:S.regions,planning:P,clock:{today:()=>today,nowHm:()=>'10:00'},traits});
const ids=(C,f,context={})=>Array.from(C.filter({...K.defaultFilters(),...f},context),a=>a.id).sort();
const meet=new Set(['meet']);

test('a meet-up is one only while the English card says so',()=>{
  const says='Parents and children meet here.',cards=[made('a',{intro:says}),made('b',{intro:'A course for children.'}),made('c',{intro:'Eltern und Kinder treffen sich.',english:{intro:says,notes:[]}}),made('d',{intro:says})];
  const X=catalogue(cards,{meet:{a:says,b:says,c:says}});
  assert.deepEqual(ids(X,{formats:meet}),['a','c'],'b no longer says it, d has no entry');
  assert.deepEqual(ids(catalogue(cards,undefined),{formats:meet}),[]);
  assert.equal(X.facetCounts(K.defaultFilters(),{}).format.meet,2);
});
test('a course, a group of children alone and a workshop are no meet-ups; the format of a card stays what it is',()=>{
  for(const id of ['sellenhof-wednesday','office-family-workshops','encore-jura','saint-martin-besencens-atelier','maison-petits-villarlod','ursy-maternelle','trip-trap-marly','ne-pour-lire-estavayer'])
    assert.equal(C.meets(byId.get(id)),false,id);
  const all=C.activities.filter(a=>!C.isArchive(a)),meets=all.filter(C.meets);
  assert.ok(meets.length>=10&&meets.length<all.filter(a=>a.format==='group').length);
  assert.ok(meets.every(a=>a.parent==='yes'),'the adult is there too');
  assert.ok(meets.every(a=>K.FORMAT_KEYS.includes(a.format)));
});
test('formats are alternatives of each other; the day, the age and booking narrow them',()=>{
  const both=ids(C,{formats:new Set(['meet','event'])});
  assert.deepEqual(both,[...new Set([...ids(C,{formats:meet}),...ids(C,{formats:new Set(['event'])})])].sort());
  const states=['walkin','booked','bookask'].map(preset=>ids(C,{formats:meet,preset}));
  assert.deepEqual(states.flat().sort(),ids(C,{formats:meet}),'every meet-up is in exactly one state of booking');
  assert.ok(states[0].length&&states[2].length);
  for(const id of states[2])assert.equal(typeof byId.get(id).practical?.booking?.value,byId.get(id).practical?.booking?.value===null?'object':'undefined',id);
});
test('the time logic does not follow the word: admission and scenario are as before',()=>{
  for(const a of C.activities.filter(C.meets))assert.equal(P.scenario(a),a.practical?.scenario||({self:'visit',event:'event',group:'course',individual:'course'})[a.format],a.id);
});
test('a saved session keeps meet-ups and the states of booking, and an older one keeps "group"',()=>{
  const f={...K.defaultFilters(),formats:new Set(['meet','group']),preset:'bookask'},again=C.restoreFilters(JSON.parse(JSON.stringify(C.serializeFilters(f))));
  assert.deepEqual([...again.formats],['meet','group']);assert.equal(again.preset,'bookask');
  assert.deepEqual([...C.restoreFilters({formats:['group'],preset:'walkin'}).formats],['group']);
});
test('the note promises nobody, counts what is left out, and the card names the format',()=>{
  for(const lang of ['en','de','fr']){
    const {V,t,byId}=loadStack({today,lang});
    assert.ok(V.meetNote(0).includes(V.esc(t('note.meet')))&&!V.meetNote(0).includes('data-action'));
    assert.match(V.meetNote(12),/12.*data-action="meet-ask"/);
    const row=id=>V.detail(byId.get(id));
    const html=x=>typeof x==='string'?x:JSON.stringify(x);
    assert.ok(html(row('cafe-marly')).includes(t('format.meet'))&&!html(row('cafe-marly')).includes(t('format.group')),lang);
    assert.ok(html(row('sellenhof-wednesday')).includes(t('format.group')),lang);
    assert.ok(html(row('pitchounes-romont')).includes(t('format.meet')+' · '+t('format.self')),lang);
  }
});
test('the report of entries lists what fell silent and changes nothing',()=>{
  const report=traitsReport(new URL('.',import.meta.url).pathname);
  assert.ok(report.shown.meet>0);assert.ok(Array.isArray(report.silent));
});
