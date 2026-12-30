// What a first visit needs settled: stated booking deadlines, enrolment and membership, and unpublished booking rules. Made-up cards only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const card=(id,extra={})=>({id,name:id,town:'Testdorf',region:'sense',status:'active',events:[],days:[4],min:null,max:null,languages:[],category:'play',format:'group',
  priceKind:'free',parent:'yes',notes:[],sources:[],contacts:[],practical:{},checked:'2027-01-01',reviewAfter:'2027-12-31',address:'',intro:'',schedule:'Thu 15:00–16:00',price:'',age:'',...extra});
const booking=(text,value=true)=>({booking:{value,text}});
const session=(id,dates,text,extra={})=>card(id,{format:'event',category:'events',days:[],schedule:'Published dates',practical:booking(text),
  events:dates.map(date=>({date,start:'09:00',end:'11:00'})),...extra});
const HOURS='Register with the group leader no later than 24 hours in advance';
const BY='Registration required by 24 February 2027.';
function stack(activities,{today='2027-01-13',now='08:00',lang='en'}={}){
  const S=loadStack({today,nowHm:now,lang});
  const C=S.K.create({activities,regions:{sense:'Sense'},planning:S.P,clock:{today:()=>today,nowHm:()=>now},t:S.t,
    holidays:{coversFrom:'2026-09-01',coversUntil:'2027-12-31',school:[],publicHolidays:[]}});
  const V=S.window.MinitandemViews.create({t:S.t,C,P:S.P,X:S.X,F:S.F,store:S.store,state:()=>S.state,lang:S.I.lang});
  return {...S,C,V};
}
const ids=r=>Array.from(r.picks,p=>p.card.id);
const everything={limit:Infinity,only:()=>true};

test('only the exact confirmed sentences are deadlines, with real calendar dates',()=>{
  const {P}=loadStack(),read=(text,value=true)=>{const d=P.bookingDeadline({practical:booking(text,value)});return d&&{...d};};
  assert.deepEqual(read(BY),{date:'2027-02-24'});
  assert.deepEqual(read(HOURS),{hours:24});
  for(const text of ['Registration opens on 24 February 2027.','Registration is possible by 24 February 2027.','Registration required by 31 February 2027.',
    'Registration required by 24 Februar 2027.','Cancel at least 24 hours in advance','Email requests should be sent 48 hours in advance.'])assert.equal(read(text),null,text);
  for(const value of [false,null])assert.equal(read(BY,value),null);
  assert.deepEqual({...P.bookingDeadline({practical:booking('Anmeldung bis 24. Februar'),english:{practical:booking(BY)}})},{date:'2027-02-24'});
});

test('a dated deadline includes its whole day; afterwards Today drops the session, the list and week keep it',()=>{
  const cards=[session('spring',['2027-03-24'],BY)];
  const last=stack(cards,{today:'2027-02-24',now:'23:59'});
  assert.deepEqual(ids(last.C.dayPicks('2027-03-24',everything)),['spring']);
  const late=stack(cards,{today:'2027-02-25',now:'00:00'}),r=late.C.dayPicks('2027-03-24',everything);
  assert.deepEqual(ids(r),[]);
  assert.equal(r.more,0);
  assert.equal(late.C.filter(late.K.defaultFilters()).length,1);
  const week=stack(cards,{today:'2027-03-22'});
  assert.equal(week.C.week(week.C.filter(week.K.defaultFilters()),week.K.defaultFilters())[2].sessions.length,1);
});

test('hours ahead: the exact time is allowed, later is not, and another session stays open',()=>{
  const cards=[session('two',['2027-01-14','2027-01-21'],HOURS)];
  assert.deepEqual(ids(stack(cards,{now:'09:00'}).C.dayPicks('2027-01-14',everything)),['two']);
  const late=stack(cards,{now:'09:01'});
  assert.deepEqual(ids(late.C.dayPicks('2027-01-14',everything)),[]);
  assert.deepEqual(ids(late.C.dayPicks('2027-01-21',everything)),['two']);
  assert.equal(late.C.deadlinePassed(cards[0]),false);
  assert.ok(stack(cards,{now:'09:00'}).V.row(cards[0]).includes(late.t('row.registerAhead',{n:24})));
  assert.ok(late.V.row(cards[0]).includes(late.t('row.lateFor',{date:late.F.shortDate('2027-01-14')})));
  const detail=late.V.detail(cards[0],{date:'2027-01-14'});
  assert.ok(detail.includes(late.V.esc(late.t('row.deadlinePassedFor',{date:late.F.dayDate('2027-01-14')}))));
  assert.ok(!late.V.detail(cards[0],{date:'2027-01-21'}).includes(late.t('row.deadlinePassed')));
});

const notice=html=>html.match(/<div class="d-note"[\s\S]*?<\/div>/)?.[0]??'';
const bookingRow=(S,html)=>(html.match(/<div class="kv-r[^"]*">[\s\S]*?<\/div>/g)??[]).find(r=>r.includes(`<span>${S.V.esc(S.t('practical.booking'))}</span>`))??'';
const times=(html,text)=>html.split(text).length-1;

test('a day past its lead time is the first notice, and a later date is still offered, in all three languages',()=>{
  const due=session('two',['2027-01-14','2027-01-21'],HOURS);
  for(const lang of ['en','de','fr']){
    const S=stack([due],{today:'2027-01-14',now:'08:01',lang}),said=(key,values)=>S.V.esc(S.t(key,values));
    const passed=said('row.deadlinePassedFor',{date:S.F.dayDate('2027-01-14')}),ahead=said('row.registerAhead',{n:24});
    const detail=S.V.detail(due,{date:'2027-01-14'});
    assert.ok(notice(detail).includes(passed),lang);
    assert.ok(notice(detail).includes(said('first.otherDates')),lang);
    for(const key of ['first.book','first.bookMore'])assert.ok(!detail.includes(said(key)),lang+' '+key);
    assert.equal(times(detail,passed),1,lang);
    assert.ok(bookingRow(S,detail).includes(ahead),lang);
    const later=S.V.detail(due,{date:'2027-01-21'});
    assert.ok(notice(later).includes(said('first.book')),lang);
    assert.ok(!later.includes(said('row.deadlinePassed')),lang);
    assert.ok(bookingRow(S,later).includes(ahead),lang);
    const row=S.V.row(due);
    assert.ok(row.includes(said('row.lateFor',{date:S.F.shortDate('2027-01-14')})),lang);
    for(const text of [said('row.book'),ahead])assert.ok(!row.includes(text),lang);
    // The later day's suggestion says nothing about the earlier one.
    const picks=S.V.today({date:'2027-01-21'});
    assert.ok(picks.includes('data-id="two"')&&picks.includes(ahead),lang);
    assert.ok(!picks.includes(said('row.lateFor',{date:S.F.shortDate('2027-01-14')})),lang);
  }
});

test('a day is late only when every start on it is; an untimed one keeps it open',()=>{
  const two=[{date:'2027-01-14',start:'09:00',end:'10:00'},{date:'2027-01-14',start:'15:00',end:'16:00'},{date:'2027-01-21',start:'09:00',end:'10:00'}];
  const untimed=[two[0],{date:'2027-01-14'},two[2]];
  for(const events of [two,untimed]){
    const due=session('day',[],HOURS,{events}),S=stack([due],{now:'10:00'});
    assert.equal(S.C.tooLate(due,'2027-01-14','09:00'),true);
    assert.equal(S.C.dayTooLate(due,'2027-01-14'),false);
    const detail=S.V.detail(due,{date:'2027-01-14'});
    assert.ok(notice(detail).includes(S.V.esc(S.t('first.book'))));
    assert.ok(!detail.includes(S.t('row.deadlinePassed')));
    assert.ok(S.V.row(due).includes(S.t('row.registerAhead',{n:24})));
  }
  const due=session('day',[],HOURS,{events:two}),S=stack([due],{now:'15:01'});
  assert.equal(S.C.dayTooLate(due,'2027-01-14'),true);
  assert.equal(S.C.dayTooLate(due,'2027-01-21'),false);
});

test('a passed deadline is said once; the lead time stays, and a stronger warning keeps the first place',()=>{
  const dated=session('dated',['2027-03-24'],BY),past=stack([dated],{today:'2027-02-25'});
  const detail=past.V.detail(dated),passed=past.V.esc(past.t('row.deadlinePassed'));
  assert.ok(notice(detail).includes(passed));
  assert.equal(times(detail,passed),1);
  assert.equal(bookingRow(past,detail),'');

  const only=session('only',['2027-01-14'],HOURS),closed=stack([only],{today:'2027-01-14',now:'08:01'}),said=closed.V.detail(only);
  assert.ok(notice(said).includes(passed));
  assert.equal(times(said,passed),1);
  assert.ok(bookingRow(closed,said).includes(closed.t('row.registerAhead',{n:24})));

  const risky=session('risky',['2027-01-14','2027-01-21'],HOURS,{practical:{...booking(HOURS),warnings:['The hall is under renovation.']}});
  const S=stack([risky],{today:'2027-01-14',now:'08:01'}),page=S.V.detail(risky,{date:'2027-01-14'});
  assert.ok(notice(page).includes(S.V.esc(S.t('first.risk'))));
  assert.ok(bookingRow(S,page).includes(S.V.esc(S.t('row.deadlinePassedFor',{date:S.F.dayDate('2027-01-14')}))));
});

test('hours ahead are elapsed hours across the Zurich change to summer time',()=>{
  const cards=[session('dst',['2027-03-28'],HOURS,{events:[{date:'2027-03-28',start:'10:00',end:'11:00'}]})];
  assert.deepEqual(ids(stack(cards,{today:'2027-03-27',now:'09:00'}).C.dayPicks('2027-03-28',everything)),['dst']);
  assert.deepEqual(ids(stack(cards,{today:'2027-03-27',now:'09:01'}).C.dayPicks('2027-03-28',everything)),[]);
});

test('no start time is assumed',()=>{
  const cards=[session('untimed',['2027-01-14'],HOURS,{events:[{date:'2027-01-14'}]})];
  assert.deepEqual(ids(stack(cards,{now:'23:00'}).C.dayPicks('2027-01-14',everything)),['untimed']);
});

test('enrolment and membership groups are not spontaneous; trials, no booking, libraries, sessions and free groups are',()=>{
  const form=booking('Enrolment is done with a form, one form per child, returned to the commune administration.');
  const fee={price:'CHF 120 Club membership contribution; period not stated.',priceKind:'unknown'};
  const out=[card('enrol',{priceKind:'unknown',practical:form}),card('member',fee)];
  const kept=[card('trial',{...fee,practical:{trial:{value:true}}}),card('open',{...fee,practical:booking('',false)}),card('library',{...fee,format:'self'}),
    card('once',{...fee,days:[],events:[{date:'2027-01-14',start:'15:00',end:'16:00'}]}),card('free'),
    card('unknown',{priceKind:'unknown',price:'CHF 120; confirm what the fee includes'}),card('not-member',{priceKind:'unknown',price:'CHF 5 without membership contribution'})];
  const S=stack([...out,...kept]),r=S.C.dayPicks('2027-01-14',everything);
  assert.deepEqual(ids(r).sort(),kept.map(a=>a.id).sort());
  assert.equal(r.more+r.places,0);
  assert.equal(S.C.filter(S.K.defaultFilters()).length,out.length+kept.length);
});

test('the first notice names the enrolment or the fee that keeps a group out of Today, and outranks nothing',()=>{
  const form=booking('Enrolment is done with a form, one form per child, returned to the commune administration.');
  const fee={price:'CHF 120 Club membership contribution; period not stated.',priceKind:'unknown'};
  const enrol=card('enrol',{priceKind:'unknown',practical:form}),member=card('member',fee);
  const risky=card('risky',{priceKind:'unknown',practical:{...form,warnings:['The hall is under renovation.']}});
  const full=card('full',{...fee,notes:['The group is currently full for the 2026-2027 season and registrations are closed.']});
  const others=[card('trial',{...fee,practical:{trial:{value:true}}}),card('once',{...fee,days:[],events:[{date:'2027-01-14',start:'15:00',end:'16:00'}]}),
    card('free-form',{practical:form}),card('yearly',{priceKind:'year',practical:booking('')})];
  for(const lang of ['en','de','fr']){
    const S=stack([enrol,member,risky,full,...others],{lang}),said=key=>S.V.esc(S.t(key)),top=a=>notice(S.V.detail(a));
    for(const [a,key] of [[enrol,'first.form'],[member,'first.fee']]){
      for(const part of [key,key+'More'])assert.ok(top(a).includes(said(part)),`${lang} ${part}`);
      for(const general of ['first.book','first.bookMore','first.ask','first.askMore'])assert.ok(!top(a).includes(said(general)),`${lang} ${a.id} ${general}`);
    }
    assert.ok(top(risky).includes(said('first.risk')),lang);
    assert.ok(top(full).includes(said('first.full')),lang);
    for(const a of [risky,full,...others])for(const key of ['first.form','first.fee'])assert.ok(!top(a).includes(said(key)),`${lang} ${a.id} ${key}`);
  }
});

test('deadlines and unpublished booking are said in all three languages',()=>{
  for(const lang of ['en','de','fr']){
    const due=session('due',['2027-03-24'],BY);
    const open=stack([due],{lang}),said=open.V.esc(open.t('row.registerBy',{date:open.F.dateLabel('2027-02-24')}));
    assert.ok(open.V.row(due).includes(said),lang);
    assert.ok(!open.V.row(due).includes(open.V.esc(open.t('row.book'))),lang);
    assert.ok(open.V.detail(due).includes(said),lang);
    assert.ok(open.V.today({date:'2027-03-24'}).includes(said),lang);
    const late=stack([due],{today:'2027-02-25',lang}),passed=late.V.esc(late.t('row.deadlinePassed'));
    for(const html of [late.V.row(due),late.V.detail(due)]){
      assert.ok(html.includes(passed),lang);
      assert.ok(!html.includes(late.V.esc(late.t('row.book'))),lang);
      assert.ok(!html.includes(late.V.esc(late.t('first.full'))),lang);
    }
    // The short rows of tomorrow: a free group whose booking rule nobody states, at an age that fits.
    const ask=stack([card('ask',{min:0,max:5})],{lang});
    ask.store.personal.age=2;
    const short=ask.V.today({date:'2027-01-13'}).match(/<a class="trow"[\s\S]*?<\/a>/)[0];
    assert.ok(short.includes(ask.V.esc(ask.t('row.ask',{what:ask.t('ask.booking')}))),lang);
    for(const key of ['today.free','row.book'])assert.ok(!short.includes(ask.V.esc(ask.t(key))),lang+' '+key);
  }
});
