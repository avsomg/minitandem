// The time of day in the List and the Map: the same date has to carry the day, the time and a real programme.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {loadStack,root} from './test-support.mjs';

const {window:W,t,I,K,P}=loadStack();
const plain=value=>JSON.parse(JSON.stringify(value));
const ids=items=>Array.from(items,a=>a.id).sort();
const card=(id,extra={})=>({id,name:id,town:'Testdorf',region:'sense',status:'active',events:[],days:[],min:null,max:null,languages:[],category:'play',format:'group',
  priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-10-01',reviewAfter:'2026-12-31',address:'',schedule:'',price:'',age:'',...extra});
const at=(cards,today,nowHm='08:00')=>K.create({activities:cards,regions:{sense:'Sense'},towns:{},planning:P,clock:{today:()=>today,nowHm:()=>nowHm},t});
const filters=extra=>({...K.defaultFilters(),...extra});
const found=(C,extra,context={view:'catalog'})=>ids(C.filter(filters(extra),context));
const session=(id,date,start,end='')=>card(id,{events:[{date,start,end}]});
// 2026-10-14 is a Wednesday.
const WED='2026-10-14',THU='2026-10-15';
const weekly=(id,slot,extra={})=>card(id,{days:[3],schedule:'Wed '+slot,...extra});

test('a meeting counts by its start: 12:00 is afternoon, 17:00 is evening, a start of one’s own is included',()=>{
  const cards=['09:00','11:59','12:00','15:00','16:59','17:00','20:00'].map(start=>session(start,WED,start,'21:00'));
  const C=at(cards,WED);
  assert.deepEqual(found(C,{time:'morning',when:'today'}),['09:00','11:59']);
  assert.deepEqual(found(C,{time:'afternoon',when:'today'}),['12:00','15:00','16:59']);
  assert.deepEqual(found(C,{time:'evening',when:'today'}),['17:00','20:00']);
  assert.deepEqual(found(C,{time:'from:15:00',when:'today'}),['15:00','16:59','17:00','20:00']);
  const regular=at([weekly('group','10:00–16:00')],WED);
  assert.deepEqual(found(regular,{time:'morning'}),['group']);
  assert.deepEqual(found(regular,{time:'afternoon'}),[],'a meeting already running is not an afternoon start');
});

test('a place counts when its hours overlap the time; touching ends and breaks do not',()=>{
  const C=at([weekly('all day','09:00–18:00',{format:'self'}),weekly('to noon','09:00–12:00',{format:'self'}),weekly('split','09:00–11:00 and 17:00–19:00',{format:'self'})],WED);
  assert.deepEqual(found(C,{time:'morning'}),['all day','split','to noon']);
  assert.deepEqual(found(C,{time:'afternoon'}),['all day'],'12:00 closing and the break are no afternoon');
  assert.deepEqual(found(C,{time:'evening'}),['all day','split']);
  assert.deepEqual(plain(C.timeMatch(C.byId.get('split'),filters({time:'evening'})).ranges),[{start:'17:00',end:'19:00'}]);
});

test('today, a meeting counts until it starts and a place until it closes; the next week day still counts',()=>{
  for(const [nowHm,meeting,place] of [['09:00',true,true],['09:01',false,true],['10:59',false,true],['11:00',false,false]]){
    const C=at([weekly('place','09:00–11:00',{format:'self'}),weekly('group','09:00–11:00'),session('dated',WED,'09:00','11:00')],WED,nowHm);
    assert.deepEqual(found(C,{time:'morning',when:'today'}),[...meeting?['dated','group']:[],...place?['place']:[]],nowHm);
    assert.deepEqual(found(C,{time:'from:09:00',when:'today'}),[...meeting?['dated','group']:[],...place?['place']:[]],nowHm);
    assert.deepEqual(found(C,{when:'today'}),nowHm<'11:00'?['dated','group','place']:[],'unchanged without a time, '+nowHm);
    const both=at([card('both',{days:[3,4],schedule:'Wed, Thu 09:00–11:00'})],WED,nowHm);
    assert.equal(both.timeMatch(both.byId.get('both'),filters({time:'morning'})).date,meeting?WED:THU,nowHm);
  }
  const later=at([card('two',{events:[{date:WED,start:'15:00',end:'18:00'},{date:WED,start:'17:00'}]})],WED,'16:15');
  assert.equal(later.timeMatch(later.byId.get('two'),filters({time:'from:15:00',when:'today'})).eventIndex,1);
  const noon=at([weekly('place','09:00–18:00',{format:'self'})],WED,'12:00');
  assert.deepEqual(found(noon,{time:'morning',when:'today'}),[],'the morning is over although the place is still open');
  assert.deepEqual(found(noon,{time:'afternoon',when:'today'}),['place']);
});

test('day window, weekdays and time hold on one and the same date',()=>{
  const two=card('two',{events:[{date:WED,start:'09:00'},{date:THU,start:'15:00'}]});
  const C=at([two,card('split days',{days:[3,4],schedule:'Wed 09:00–10:00, Thu 15:00–16:00'})],WED);
  assert.deepEqual(found(C,{time:'afternoon',when:'today'}),[]);
  assert.deepEqual(found(C,{time:'afternoon',days:new Set([3])}),[],'Wednesday has the morning only');
  assert.deepEqual(found(C,{time:'afternoon',days:new Set([4])}),['split days','two']);
  assert.deepEqual(plain(C.timeMatch(C.byId.get('two'),filters({time:'afternoon'}))),{state:'match',date:THU,kind:'session',eventIndex:1});
});

test('without a chosen day the window is today and six more days; weekend keeps its own',()=>{
  const C=at([session('sixth','2026-10-20','10:00'),session('seventh','2026-10-21','10:00'),session('saturday','2026-10-17','10:00')],WED);
  assert.deepEqual(found(C,{time:'morning'}),['saturday','sixth']);
  assert.deepEqual(found(C,{time:'morning',when:'upcoming'}),['saturday','sixth']);
  assert.deepEqual(found(C,{time:'morning',when:'weekend'}),['saturday']);
  assert.deepEqual(found(C,{when:'upcoming'}),['saturday','seventh','sixth'],'unchanged without a time');
});

test('unknown times are never matches and are counted; closed is neither',()=>{
  const cards=[session('no start',WED,''),weekly('no hours','',{schedule:'Wednesdays'}),card('no days',{schedule:'Schedule not published'}),
    weekly('stale','09:00–11:00',{scheduleValidThrough:'2026-10-13'}),weekly('weather','09:00–11:00, weather permitting'),
    weekly('shut','09:00–11:00',{notes:['Closed on 14 October 2026.']}),card('other day',{days:[2],schedule:'Tue 09:00–11:00',scheduleValidThrough:'2026-12-31'}),
    weekly('known','09:00–11:00')];
  const C=at(cards,WED),f=filters({time:'morning',when:'today'});
  assert.deepEqual(ids(C.filter(f,{view:'catalog'})),['known']);
  // 'no days' and 'stale' are not listed for today anyway, so the time is not what leaves them out.
  assert.equal(C.timeUnknown(f,{view:'catalog'}),3);
  assert.equal(C.timeUnknown(filters({time:'morning'}),{view:'catalog'}),5);
  assert.equal(C.timeUnknown(filters({time:'morning',days:new Set([4])}),{view:'catalog'}),0);
  assert.equal(C.timeMatch(C.byId.get('shut'),f).state,'no');
  assert.equal(C.timeMatch(C.byId.get('other day'),f).state,'no');
  assert.equal(C.timeUnknown(filters({}),{view:'catalog'}),0);
});

test('List and Map share the criteria; other views ignore the time',()=>{
  const C=at([session('morning',WED,'09:00'),session('evening',WED,'18:00')],WED);
  for(const view of ['catalog','map'])assert.deepEqual(found(C,{time:'evening'},{view}),['evening'],view);
  assert.deepEqual(found(C,{time:'evening'},{view:'week'}),['evening','morning']);
  assert.deepEqual(found(C,{time:'evening'},{view:'saved',personal:{favorites:['morning','evening'],notes:{},statuses:{}}}),['evening','morning']);
  assert.equal(C.timeUnknown(filters({time:'evening'}),{view:'week'}),0);
});

function views(C,state){
  const F=W.MinitandemFormat.create({t,locale:I.locale});
  return {F,V:W.MinitandemViews.create({t,C,P,X:W.MinitandemExchange,F,store:{personal:{favorites:[],age:null}},state:()=>state})};
}

test('the row and the map name the matching day and time, not an earlier session',()=>{
  const two=card('two',{events:[{date:WED,start:'09:00',end:'10:00'},{date:THU,start:'18:00',end:'19:00'}]});
  const C=at([two,weekly('place','09:00–18:00',{format:'self'})],WED),state={view:'catalog',f:filters({time:'evening'}),near:null,weekOpen:new Set()};
  const {V,F}=views(C,state),row=V.rows([two]);
  assert.ok(row.includes(V.esc(F.dayDate(THU)))&&row.includes('18:00–19:00'));
  assert.ok(!row.includes('09:00')&&!row.includes(V.esc(F.dayDate(WED))));
  state.f.time='afternoon';
  const place=V.rows([C.byId.get('place')]);
  assert.ok(place.includes(V.esc(F.dayDate(WED)))&&place.includes('09:00–18:00')&&place.includes(V.esc(t('week.hoursMark'))));
  state.view='map';state.f.time='evening';
  assert.ok(V.mapItem(two).matchText.includes('18:00–19:00'));
  assert.ok(V.mapBox([two]).includes(V.esc(V.mapItem(two).matchText)));
  state.view='saved';
  assert.equal(V.mapItem(two).matchText,undefined);
  assert.ok(V.rows([two]).includes('09:00'),'outside the List and the Map the row is as usual');
});

test('by date: real matching days in order of start, places among them, no date said twice and no card lost',()=>{
  const cards=[session('later day',THU,'15:00'),session('late',WED,'18:00'),session('early',WED,'15:00'),
    weekly('group','16:00–17:00'),weekly('place','14:00–17:30',{format:'self'})];
  const C=at(cards,WED),state={view:'catalog',f:filters({time:'from:15:00'}),near:null,weekOpen:new Set()},{V,F}=views(C,state);
  const list=C.filter(state.f,{view:'catalog'}),entries=V.timedOrder(list);
  assert.deepEqual(plain(entries.map(e=>[e.a.id,e.group])),[['place',WED],['early',WED],['group',WED],['late',WED],['later day',THU]]);
  assert.equal(entries.length,list.length,'14:00–17:30 overlaps and stays');
  const html=V.groupedRows(entries);
  assert.equal(html.split('class="dgroup"').length-1,2);
  assert.equal(html.split(V.esc(F.capital(F.dayLong(WED)))).length,2,'one heading for the four on that day');
  assert.ok(!html.includes(V.esc(t('day.places'))),'a place with a date has no group of its own');
  assert.ok(html.includes('14:00–17:30')&&html.includes(V.esc(t('week.hoursMark')))&&html.includes(V.esc(t('week.regularMark'))),'hours and meetings stay told apart');
  assert.equal(html.split(V.esc(F.dayDate(THU))).length,1,'a dated row does not repeat its heading');
  assert.equal(html.split(V.esc(F.dayDate(WED))).length,1,'nor does the place');
});

test('by date: a place open on an earlier day stands above a later session',()=>{
  // 2027-01-02 is a Saturday, the 4th a Monday, the 6th a Wednesday.
  const C=at([session('wednesday','2027-01-06','15:00'),card('monday place',{format:'self',days:[1],schedule:'Mon 14:00–17:30',checked:'2026-12-20',reviewAfter:'2027-02-01'})],'2027-01-02','10:00');
  const state={view:'catalog',f:filters({time:'from:15:00'}),near:null,weekOpen:new Set()},{V}=views(C,state);
  assert.deepEqual(plain(V.timedOrder(C.filter(state.f,{view:'catalog'})).map(e=>[e.a.id,e.group])),[['monday place','2027-01-04'],['wednesday','2027-01-06']]);
});

test('cards with an unconfirmed time are listed apart, their rows only once opened',()=>{
  const C=at([session('known',WED,'15:00'),session('no start',WED,'')],WED),f=filters({time:'afternoon'});
  const cards=C.timeUnknownCards(f,{view:'catalog'});
  assert.deepEqual(ids(cards),['no start']);
  assert.equal(C.timeUnknown(f,{view:'catalog'}),cards.length);
  assert.deepEqual(ids(C.filter(f,{view:'catalog'})),['known'],'never counted as a match');
  assert.deepEqual(ids(C.timeUnknownCards(filters({}),{view:'catalog'})),[]);
  const {V}=views(C,{view:'catalog',f,near:null,weekOpen:new Set()});
  assert.ok(!V.unconfirmed(cards,false).includes('data-id='));
  assert.ok(V.unconfirmed(cards,true).includes('data-id="no start"'));
});

test('a holiday keeps its mark beside the matching hours',()=>{
  const friday=card('holiday place',{format:'self',days:[5],schedule:'Fri 09:00–18:00',checked:'2026-12-20',reviewAfter:'2027-02-01'});
  const own=K.create({activities:[friday],regions:{sense:'Sense'},towns:{},planning:P,clock:{today:()=>'2027-01-01',nowHm:()=>'08:00'},holidays:W.MINITANDEM_HOLIDAYS});
  assert.equal(own.holidayMark(friday,'2027-01-01'),'public');
  const {V}=views(own,{view:'catalog',f:filters({time:'morning',when:'today'}),near:null,weekOpen:new Set()});
  assert.ok(V.rows([friday]).includes(V.esc(t('row.holiday.public'))));
});

test('one labelled control in the When group, one short line, and the explanation with its way out, in three languages',()=>{
  for(const lang of ['en','de','fr']){
    const s=loadStack({lang}),panel=s.V.panel();
    for(const id of ['timeRow','timeSel','timeFromRow','timeFrom'])assert.equal(panel.split(`id="${id}"`).length,2,lang+' '+id);
    assert.ok(panel.indexOf('id="g-when"')<panel.indexOf('id="timeRow"')&&panel.indexOf('id="timeRow"')<panel.indexOf('id="g-days"'));
    for(const value of ['morning','afternoon','evening','from'])assert.ok(panel.includes(`<option value="${value}">`),value);
    assert.ok(panel.includes('<label class="glabel" for="timeSel">'));
    const note=s.V.timeNote(filters({time:'from:15:00',days:new Set([4,3])}),3);
    assert.equal(note,s.V.esc([s.t('daytime.periodDefault'),s.t('weekday.3')+', '+s.t('weekday.4'),s.t('daytime.unknownShort',{n:3})].join(' · ')),lang);
    assert.equal(s.V.timeNote(filters({time:'morning'}),0),s.V.esc(s.t('daytime.periodDefault')),lang);
    assert.ok(!note.includes('15:00')&&!note.includes('<button'),lang);
    const detail=s.V.timeDetail(3);
    for(const text of [s.t('daytime.note'),s.t('daytime.unknown',{n:3})])assert.ok(detail.includes(s.V.esc(text)),lang+' '+text);
    assert.ok(detail.includes('data-action="clear-time"'));
    assert.ok(s.V.filterChips([{key:'time',label:s.V.timeLabel('from:00:00')}]).includes('data-remove="time"'));
  }
  const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const details=index.slice(index.indexOf('id="filterNotes"'),index.indexOf('</details>',index.indexOf('id="filterNotes"')));
  assert.ok(details.includes('id="timeDetail"')&&!details.includes('id="timeNote"'));
});

test('the clock field shows the time in use, 00:00 too, and keeps none after it is removed',()=>{
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const sync=app.match(/if \(!own \|\| document\.activeElement !== from\) from\.value = .*;/)[0];
  const blur=app.match(/if \(e\.target\.id === 'timeFrom' && state\.f\.time.*;/)[0];
  const from={id:'timeFrom',value:'16:15'},run=(code,time,focused)=>vm.runInNewContext(code,{own:time.startsWith('from:'),f:{time},state:{f:{time}},from,e:{target:from},document:{activeElement:focused?from:null}});
  from.value='';run(sync,'from:16:15',true);assert.equal(from.value,'','typing is not interrupted');
  run(blur,'from:16:15');assert.equal(from.value,'16:15');
  from.value='';run(blur,'from:00:00');assert.equal(from.value,'00:00');
  run(sync,'');assert.equal(from.value,'');
  const C=at([session('midnight',THU,'00:00')],WED);
  assert.deepEqual(found(C,{time:'from:00:00'}),['midnight']);
  assert.equal(C.restoreFilters({time:'from:00:00'}).time,'from:00:00');
});

test('the time is kept for the session, counted once and removed by Reset; bad values are dropped',()=>{
  const C=at([],WED);
  for(const time of ['morning','afternoon','evening','from:15:30']){
    assert.equal(C.restoreFilters(plain(C.serializeFilters(filters({time})))).time,time);
    assert.equal(C.activeCount(filters({time}),null),1);
  }
  for(const time of ['night','from:25:00','from:','toString',7])assert.equal(C.restoreFilters({time}).time,'',String(time));
  assert.equal(K.defaultFilters().time,'');
});

// app.js has no DOM harness: the lines that place the one control are run on stand-ins.
test('on the phone’s first screen the control sits under the day buttons, else in the When group',()=>{
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const from=app.indexOf("const time = $('#timeRow', panel)"),to=app.indexOf('// The way back and the first screen come first',from);
  assert.ok(from>0&&to>from);
  const time={parentElement:null,previousElementSibling:null},whenGroup={append:el=>{el.parentElement=whenGroup;el.previousElementSibling=null;}},home={};
  const dayNote={after:el=>{el.parentElement=home;el.previousElementSibling=dayNote;}},nodes={'#timeRow':time,'#fDayNote':dayNote,'#g-when':whenGroup};
  for(const [on,parent] of [[true,home],[true,home],[false,whenGroup],[true,home]]){
    vm.runInNewContext(app.slice(from,to),{$:selector=>nodes[selector],panel:{},home,on});
    assert.equal(time.parentElement,parent,String(on));
  }
  assert.match(app,/'clear-time': \(\) => \{ setTime\(''\)/);
  assert.match(app,/\['when', 'time', 'price', 'status', 'preset'\]\.includes\(kind\)/);
});
