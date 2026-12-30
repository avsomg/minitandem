// The age filter "under 1" (age 0 = 0-11 months) and the wording of ages below two years in months. Everything runs through the functions
// the interface uses: the filter and its explanation (catalogue.js, planning.js), the age text of the row and of the card page (format.js, views.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import {loadStack,root} from './test-support.mjs';

const clock={today:'2026-10-17',nowHm:'10:00'};
const files=(()=>{const context={window:{}};for(const lang of ['de','fr'])vm.runInNewContext(fs.readFileSync(path.join(root,`data-${lang}.js`),'utf8'),context);return context.window.MINITANDEM_CARDS;})();
const card=(id,extra={})=>({id,name:id,town:'Testdorf',region:'sense',status:'active',events:[],days:[],min:null,max:null,languages:[],category:'play',format:'group',
  age:'x',parent:'unknown',schedule:'Sat 10:00–11:00',price:'Free',priceKind:'free',notes:[],contacts:[],sources:[],practical:{},...extra});
// The real interface modules over a list of cards, as they are wired in the page.
function over(cards,lang='en'){
  const S=loadStack({...clock,lang}),{window:W,t,P,F}=S;
  const C=W.MinitandemCatalogue.create({activities:cards,regions:{sense:'Sense'},towns:{},planning:P,clock:{today:()=>clock.today,nowHm:()=>clock.nowHm},t});
  const state={view:'catalog',f:W.MinitandemCatalogue.defaultFilters(),near:null,weekOpen:new Set()};
  const V=W.MinitandemViews.create({t,C,P,X:W.MinitandemExchange,F,store:{personal:{favorites:[],age:null}},state:()=>state});
  return {...S,C,V,state,ids:age=>C.filter(state.f,{age}).map(a=>a.id)};
}

test('age 0 is the first year: an offer that starts below 1 year fits, one that starts at 1 does not, and unknown or uncertain bounds keep their rules',()=>{
  const cards=[card('m033',{min:0.33,max:4}),card('m05',{min:0.5}),card('m0',{min:0,max:3}),card('m1',{min:1,max:3}),card('mnull',{min:null,max:null}),
    card('mnullmax',{min:null,max:3}),card('exception',{min:null,ageException:true}),card('uncertain',{min:0,max:4,ageUpperUncertainFrom:0})];
  const {C,P,ids,state}=over(cards);
  const fit=id=>C.ageFit(C.byId.get(id),0);
  assert.deepEqual(['m033','m05','m0','m1','mnull','mnullmax','exception','uncertain'].map(fit),[true,true,true,false,null,null,true,null]);
  // The list: what fits or is to be confirmed stays; what the published limits exclude goes; "leave out unknown ages" drops the undecided ones.
  assert.deepEqual(ids(0).sort(),['exception','m0','m033','m05','mnull','mnullmax','uncertain']);
  state.f.includeUnknownAge=false;
  assert.deepEqual(ids(0).sort(),['exception','m0','m033','m05']);
  // Age 1 and above work as before: a minimum of 0.33 or 0.5 is behind a one-year-old, a minimum of 1 is reached.
  assert.deepEqual([1,2].map(age=>['m033','m05','m1'].map(id=>C.ageFit(C.byId.get(id),age))),[[true,true,true],[true,true,true]]);
  assert.equal(C.ageFit(C.byId.get('m033'),null),null);
  // The reasons the page gives agree with the filter.
  const reasons=id=>Array.from(P.matchReasons(C.byId.get(id),0,false,false,null));
  assert.deepEqual(['m033','m05','m0','m1','uncertain'].map(reasons),[['ageToConfirm'],['ageToConfirm'],['ageInRange'],['ageToConfirm'],['ageToConfirm']]);
  // A card for older children stays "for later" until the age reaches its minimum; age 0 reaches a minimum below 1.
  const later=[card('later05',{status:'future',min:0.5}),card('later1',{status:'future',min:1})];
  const L=over(later).C;
  assert.deepEqual(later.map(a=>L.statusOf(a,0)),['check','future']);
});

test('the real Dylan card (4 months to 4 years) is found with "under 1" in all three languages; the list shows the age in months',()=>{
  const S=loadStack(clock),dylan=S.byId.get('swim-courtepin-babies');
  assert.equal(dylan.min,0.33);assert.equal(dylan.max,4);assert.equal(S.C.isArchive(dylan),false);
  for(const [lang,query,months,years] of [['en','dylan','4 months','4 years'],['de','dylan','4 Monate','4 Jahre'],['fr','bébé nageur','4 mois','4 ans']]){
    const A=loadStack({...clock,lang}),CI=A.window.MinitandemCatalogueI18n,shown=lang==='en'?null:CI.overlay(A.records,files[lang],A.window.MinitandemViews.PRACTICAL_ORDER);
    if(shown)A.C.setLocalText(shown.text);
    A.state.f.query=query;
    const ids=age=>A.C.filter(A.state.f,{age}).map(a=>a.id);
    assert.ok(ids(null).includes(dylan.id),lang+': found without an age');
    assert.ok(ids(0).includes(dylan.id),lang+': found with "under 1"');
    assert.ok(ids(1).includes(dylan.id),lang+': and with 1 year');
    A.store.personal.age=0;
    const V=shown?A.window.MinitandemViews.create({t:A.t,C:A.C,P:A.P,X:A.X,F:A.F,store:A.store,state:()=>A.state,shown:shown.card,inEnglish:a=>!shown.translated(a)}):A.V;
    const row=V.row(dylan),slot=row.match(/<span class="r-age[^"]*">(?:<svg[\s\S]*?<\/svg><span class="sr">[^<]*<\/span>)?([^<]*)<\/span>/)[1];
    assert.equal(slot,`${months}–${years}`,lang+': the row says months, not 0.33');
    assert.ok(!/0[.,]33/.test(row)&&!/0[.,]33/.test(V.detail(dylan).match(/<dd>[^]*?<\/dd>/g).join('')),lang+': no decimal fraction of a year');
    assert.ok(V.detail(dylan).includes(`${months}–${years}`),lang+': the card page names the published limits in months');
  }
});

test('with age 0 a minimum in months is a match of the age filter, not a promise that every baby under 1 fits',()=>{
  // ageFrom() lets 0 reach every minimum below 1 year, so a card from 4 months is listed for "under 1". The card page and the row say
  // that the age filter matches and show the minimum in months; they never say "fits age 0".
  for(const lang of ['en','de','fr']){
    const S=loadStack({...clock,lang,local:{'minitandem-family-v1':{version:1,favorites:[],notes:{},statuses:{},age:0}}}),a=S.byId.get('swim-courtepin-babies');
    assert.ok(a.min>0&&a.min<1&&S.C.ageFit(a,0)===true,lang);
    const html=S.V.detail(a),note=html.match(/id="detail-age-fit">(?:<svg[\s\S]*?<\/svg>)?([^<]*)</)[1];
    assert.equal(note,S.V.esc(S.t('fit.part',{limit:low(S.t('age.fromMonths',{n:4})),age:S.F.ageBare(0)})+' '+S.t('fit.weightFrom',{kg:'6'})),lang);
    assert.ok(html.includes(S.V.esc(S.F.ageShort(a))),lang+': the minimum in months is on the page');
    const row=S.V.row(a);
    assert.ok(row.includes(S.V.esc(S.F.ageShort(a)))&&!row.includes(S.V.esc(S.t('fit.sr',{age:S.F.ageBare(0)}))),lang+': the row gives the months and no tick');
  }
  const en=loadStack(clock).t;
  assert.equal(en('fit.yes',{age:'0 (under 1)'}),'Matches age filter: 0 (under 1)');
  for(const lang of ['en','de','fr'])assert.doesNotMatch(loadStack({...clock,lang}).t('fit.yes',{age:'0'}),/^(Fits|Passt zum Alter |Compatible avec l’âge)/);
});

test('ages below two years read in months in English, German and French; a whole year or 2 years and more stays in years',()=>{
  const read=(lang,min,max)=>{const {F}=loadStack({...clock,lang});return F.ageShort({min,max});};
  const rows=[[0.33,null,'From 4 months','Ab 4 Monaten','Dès 4 mois'],[0.5,null,'From 6 months','Ab 6 Monaten','Dès 6 mois'],[1.5,null,'From 18 months','Ab 18 Monaten','Dès 18 mois'],
    [1,null,'From 1 year','Ab 1 Jahr','Dès 1 an'],[3.5,null,'From 3.5 years','Ab 3.5 Jahren','Dès 3,5 ans'],
    [0.33,4,'4 months–4 years','4 Monate–4 Jahre','4 mois–4 ans'],[0.5,12,'6 months–12 years','6 Monate–12 Jahre','6 mois–12 ans'],[1.5,3,'18 months–3 years','18 Monate–3 Jahre','18 mois–3 ans'],
    [0.5,1,'6–12 months','6–12 Monate','6–12 mois'],[0,0.5,'Up to 6 months','Bis 6 Monate','Jusqu’à 6 mois'],[null,1.5,'Up to 18 months','Bis 18 Monate','Jusqu’à 18 mois'],
    [2,4.5,'2–4.5 years','2–4.5 Jahre','2–4,5 ans'],[2,4,'2–4 years','2–4 Jahre','2–4 ans'],[0,3,'Up to 3 years','Bis 3 Jahre','Jusqu’à 3 ans']];
  for(const [min,max,en,de,fr] of rows)assert.deepEqual(['en','de','fr'].map(lang=>read(lang,min,max)),[en,de,fr],`${min}–${max}`);
  // Every committed card with a bound under 2 years that is not a whole year is worded in months, never as a decimal fraction.
  const S=loadStack(clock);
  for(const a of S.records.filter(a=>[a.min,a.max].some(v=>v!==null&&v<2&&!Number.isInteger(v))))assert.match(S.F.ageShort(a),/month/,a.id);
});

test('the three dictionaries hold the same month keys, each with both plural forms',()=>{
  const {window:W}=loadStack(clock),keys=lang=>Object.keys(W.MINITANDEM_STRINGS[lang]).filter(k=>/^age\.(?:from|upTo|range)Months/.test(k)).sort();
  assert.deepEqual(keys('en'),['age.fromMonths_one','age.fromMonths_other','age.rangeMonthsYears_one','age.rangeMonthsYears_other','age.rangeMonths_one','age.rangeMonths_other','age.upToMonths_one','age.upToMonths_other'].sort());
  assert.deepEqual(keys('de'),keys('en'));assert.deepEqual(keys('fr'),keys('en'));
});

test('found by the year is not "fits the child": months, a weight and an unknown minimum, in three languages',()=>{
  // The search takes whole years. A child of 0-3 or 4 or 11 months searches with 0, one of 18 months with 1: the card is found and the limit named.
  const cards=[card('from4m',{min:0.33,max:4}),card('from18m',{min:1.5,max:3}),card('to6m',{min:0,max:0.5}),card('from1',{min:1,max:4}),card('to45',{min:2,max:4.5}),
    card('kg',{min:0,max:4,age:'From birth; start at a weight of 6 kg'}),card('unknown'),card('half2',{min:2.5,max:5})];
  const S=over(cards),fit=(id,age)=>[S.C.ageFit(S.C.byId.get(id),age),S.C.ageSure(S.C.byId.get(id),age)];
  assert.deepEqual([0,1].map(age=>fit('from4m',age)),[[true,false],[true,true]]);
  assert.deepEqual([0,1,2].map(age=>fit('from18m',age)),[[false,false],[true,false],[true,true]]);
  assert.deepEqual([0,1].map(age=>fit('to6m',age)),[[true,false],[false,false]]);
  assert.deepEqual([0,1].map(age=>fit('from1',age)),[[false,false],[true,true]]);
  assert.deepEqual([3,4].map(age=>fit('to45',age)),[[true,true],[true,false]]);
  assert.deepEqual([1,2,3].map(age=>fit('half2',age)),[[false,false],[true,false],[true,true]]);
  assert.deepEqual(fit('kg',2),[true,false]);assert.deepEqual(fit('unknown',0),[null,false]);
  assert.deepEqual(S.ids(1).sort(),['from18m','from1','from4m','kg','unknown'].sort());
  for(const lang of ['en','de','fr'])for(const [id,age,limit] of [['swim-courtepin-babies',0,['age.fromMonths',4]],['swim-tentlingen',1,['age.fromMonths',18]],['fsg-elki-lully',2,['age.from',2.5]]]){
    const L=loadStack({...clock,lang,local:{'minitandem-family-v1':{version:1,favorites:[],notes:{},statuses:{},age}}}),a=L.byId.get(id),html=L.V.detail(a);
    assert.ok(L.list().includes(a),`${lang} ${id} is found`);
    const note=html.match(/<span class="fitnote unknown" id="detail-age-fit">([^<]*)</)?.[1]||'';
    assert.ok(note.includes(L.V.esc(low(L.t(limit[0],{n:limit[1]})))),`${lang} ${id}: ${note}`);
    assert.ok(!html.includes(L.V.esc(L.t('fit.yes',{age:L.F.ageBare(age)}))),`${lang} ${id}`);
  }
});
const low=text=>text.charAt(0).toLowerCase()+text.slice(1);

test('a minimum of 0 that nobody published is not a match, and an ended schedule is said in the list',()=>{
  const S=over([card('beach',{min:0,age:'Family beach; the age range for the playground equipment is not stated'}),card('born',{min:0,age:'From birth, with an adult'})]);
  assert.deepEqual(S.ids(0).sort(),['beach','born']);
  assert.equal(S.C.ageSure(S.C.byId.get('beach'),0),false);assert.equal(S.C.ageSure(S.C.byId.get('born'),0),true);
  for(const lang of ['en','de','fr']){
    const L=loadStack({today:'2026-12-25',nowHm:'09:00',lang,local:{'minitandem-family-v1':{version:1,favorites:[],notes:{},statuses:{},age:0}}}),yes=L.V.esc(L.t('fit.yes',{age:L.F.ageBare(0)}));
    const assumed=L.byId.get('plage-portalban');
    assert.ok(L.list().includes(assumed),lang);
    assert.ok(!L.V.detail(assumed).includes(yes)&&!L.V.row(assumed).includes(yes),lang+': no match is claimed');
    // Keep an expired weekly course independent of the current edition in the catalogue.
    const past={...L.byId.get('firstflow-meyriez-2026'),id:'past-course',days:[1],events:[],schedule:'Mondays 17:30–18:00',scheduleValidThrough:'2026-12-07'};
    const row=L.V.row(past),ended=L.V.esc(L.t('row.ended',{date:L.F.shortDate('2026-12-07')}));
    assert.ok(row.includes(`<span class="r-mark ask">${ended}</span>`)&&row.includes(`<span class="r-ended">${ended}. </span>`),lang);
  }
});

test('an upper limit that is published in words only ("until kindergarten") is uncertain from 4 on, never confirmed',()=>{
  const {byId,C,P}=loadStack();
  for(const id of ['elki-plaffeien','elki-alterswil','saint-martin-besencens-atelier']){
    const a=byId.get(id);
    assert.equal(a.max,null,id);
    assert.equal(C.ageFit(a,3),true,id+' 3');
    for(const age of [4,5,6]){
      assert.equal(C.ageFit(a,age),null,id+' '+age);
      assert.ok(P.matchReasons(a,age,false,false,null).includes('ageToConfirm'),id+' '+age);
    }
  }
  // "To the end of kindergarten" covers these years; a published number still wins over the words.
  assert.equal(C.ageFit(byId.get('minimove-schonberg'),5),true);
  assert.equal(C.ageFit({...byId.get('elki-plaffeien'),max:5},5),true);
  // The German and French cards follow the same English text.
  for(const lang of ['de','fr']){const S=loadStack({lang});assert.equal(S.C.ageFit(S.byId.get('elki-plaffeien'),6),null,lang);}
});

// ---- The exact age in months ----
const month=(S,n)=>S.P.ageOfMonths(n),familyOf=age=>({'minitandem-family-v1':{version:1,favorites:[],notes:{},statuses:{},age}});

test('an exact age is a month and never a year: 12 and 24 months are not the whole years 1 and 2',()=>{
  const {P,F}=loadStack(clock);
  for(let n=0;n<36;n++){const age=P.ageOfMonths(n);assert.equal(P.ageMonths(age),n);assert.equal(P.ageYear(age),Math.floor(n/12));assert.equal(P.ageMonths(JSON.parse(JSON.stringify(age))),n);}
  for(const year of [0,1,2,3,6]){assert.equal(P.ageMonths(year),null);assert.equal(P.ageYear(year),year);}
  assert.equal(P.ageMonths(null),null);assert.equal(P.ageYear(null),null);assert.equal(P.ageMonths(2.5),30,'an old backup that holds the half year is 30 months');
  assert.deepEqual([4,24,30].map(n=>F.ageLabel(P.ageOfMonths(n))),['4 months','24 months','30 months']);
});

test('the choices beside the year never read as a sum, in three languages',()=>{
  const want={en:['0 months','4 months','1 year','1 year and 11 months','2 years','2 years and 6 months','2 years and 11 months'],
    de:['0 Monate','4 Monate','1 Jahr','1 Jahr und 11 Monate','2 Jahre','2 Jahre und 6 Monate','2 Jahre und 11 Monate'],
    fr:['0 mois','4 mois','1 an','1 an et 11 mois','2 ans','2 ans et 6 mois','2 ans et 11 mois']};
  for(const lang of ['en','de','fr'])assert.deepEqual([0,4,12,23,24,30,35].map(loadStack({...clock,lang}).F.ageExact),want[lang],lang);
});

test('limits keep the unit the organiser counts in: "36 months" is not the year of 3, "4 years" is the whole year of 4, 4.5 years is 54 months',()=>{
  const cards=[card('months36',{min:1.5,max:3,age:'18–36 months'}),card('years4',{min:2,max:4,age:'2–4 years'}),card('half',{min:2,max:4.5,age:'2–4.5 years'}),card('m4',{min:.33,max:4,age:'From 4 months to 4 years'})];
  const S=over(cards),at=(id,age)=>[S.C.ageFit(S.C.byId.get(id),age),S.C.ageSure(S.C.byId.get(id),age)],m=n=>month(S,n);
  assert.deepEqual([17,18,35,36,37].map(n=>at('months36',m(n))[0]),[false,true,true,true,false]);
  assert.deepEqual(at('months36',3),[true,false],'some of the year of 3 only');assert.deepEqual(at('months36',2),[true,true]);
  assert.deepEqual([48,54,59,60].map(n=>at('years4',m(n))[0]),[true,true,true,false]);
  assert.deepEqual([54,55].map(n=>at('half',m(n))[0]),[true,false]);assert.deepEqual(at('half',4),[true,false]);
  assert.deepEqual([3,4].map(n=>at('m4',m(n))[0]),[false,true]);
  const real=loadStack(clock);
  for(const [id,text] of [['swim-tentlingen','18–36 months'],['swim-buissonnets','24–36 months']]){const a=real.byId.get(id);assert.equal(real.F.ageShort(a),text);assert.equal(real.C.ageSure(a,3),false,id);assert.equal(real.C.ageFit(a,3),true,id);}
});

test('one answer everywhere: the list, Today, a plan, the reasons and the Daycare places use the same comparison, and every card is counted once',()=>{
  const S=loadStack(clock),{C,P,CH}=S,live=C.activities.filter(a=>!C.isArchive(a)),f=S.state.f;
  for(const age of [0,1,2,3,...[0,3,4,5,11,12,18,23,24,30,32,35,36,37].map(P.ageOfMonths)]){
    const kept=new Set(C.filter(f,{age}).map(a=>a.id));
    for(const a of live)assert.equal(kept.has(a.id),C.ageFit(a,age)!==false,a.id+' '+age);
    for(const p of C.dayPicks('2026-10-19',{age,limit:Infinity}).picks)assert.notEqual(C.ageFit(p.card,age),false);
    for(const a of live)if(C.ageSure(a,age)&&!a.ageException)assert.ok(P.matchReasons(a,age,false,false,null).includes('ageInRange'),a.id);
    const places=new Set(CH.filter(S.state.cf||S.window.MinitandemChildcare.defaultFilters(),{age}).map(p=>p.id));
    for(const p of CH.places)assert.equal(places.has(p.id),CH.ageFit(p,age)!==false,p.id+' '+age);
  }
  // A month never finds more than its whole year.
  for(let n=0;n<36;n++)for(const a of live)if(C.ageFit(a,P.ageOfMonths(n))===true)assert.notEqual(C.ageFit(a,Math.floor(n/12)),false,a.id+' '+n);
});

test('swimming from 4 months and 6 kg: gone at 3 months, at 4 months found with the weight and without a tick',()=>{
  for(const lang of ['en','de','fr'])for(const [n,found] of [[3,false],[4,true]]){
    const age=loadStack(clock).P.ageOfMonths(n),S=loadStack({...clock,lang,local:familyOf(age)}),a=S.byId.get('swim-courtepin-babies');
    assert.equal(S.store.personal.age,age,'the month is kept');assert.equal(S.list().includes(a),found,lang+' '+n);
    if(!found)continue;
    const row=S.V.row(a),html=S.V.detail(a),yes=S.V.esc(S.t('fit.yes',{age:S.F.ageBare(age)}));
    assert.ok(row.includes(S.V.esc(S.t('row.weight',{kg:'6'})))&&html.includes(S.V.esc(S.t('fit.weightFrom',{kg:'6'}))),lang);
    assert.ok(!row.includes('class="sr">'+S.V.esc(S.t('fit.sr',{age:S.F.ageBare(age)})))&&!html.includes(yes),lang);
  }
});

test('admitted is not recommended: the museum recommends 3–7, a baby may come and gets no promise',()=>{
  for(const lang of ['en','de','fr'])for(const [age,sure] of [[0,false],[2,false],[2.5,false],[3,true],[6,true]]){
    const S=loadStack({...clock,lang,local:familyOf(age)}),a=S.byId.get('museum'),row=S.V.row(a),html=S.V.detail(a);
    assert.equal(S.C.ageSure(a,age),sure);assert.ok(S.C.ageFit(a,age)!==false,'admitted, so never left out');assert.ok(S.list().includes(a));
    assert.ok(row.includes(S.V.esc(S.t('age.recommended',{min:3,max:7}))),lang);
    assert.equal(html.includes(S.V.esc(S.t('fit.admitted',{min:3,max:7}))),!sure,lang+age);
    assert.equal(html.includes(S.V.esc(S.t('fit.yes',{age:S.F.ageBare(age)}))),sure,lang+age);
  }
});
