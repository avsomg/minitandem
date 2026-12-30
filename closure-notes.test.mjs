// A closure that a card states only among its notes (catalogue.js closedByNotice): the day leaves Today, the week and the day filters, and the
// row and the card say so; a closure of something else, of a part of the day or with a reservation does not. Real cards on fixed clocks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const LANGS=['en','de','fr'],S=loadStack(),{K}=S;
const says=(note,date,card={},checked='2026-12-15',day=null)=>K.closedByNotice(note,date,{checked,day,own:K.ownWords({name:'Le Test · family visit',town:'Testdorf',intro:'Family café-restaurant in Testdorf, with a terrace and a shop.',schedule:'Fri 14:00–18:00',...card})});
const offered=(s,id,date)=>({picks:Array.from(s.C.dayPicks(date,{limit:400}).picks).some(p=>p.card.id===id),
  week:s.C.week(s.C.activities,K.defaultFilters()).filter(d=>d.date===date).some(d=>[...d.regular,...d.places].some(a=>a.id===id)),
  filter:Boolean(s.C.whenInfo(s.byId.get(id),{when:'today',days:new Set()}))});
const rowOf=(s,id)=>s.V.rows([s.byId.get(id)]);

// id, closed days, days on which the place is open again (its own weekday, outside the closure)
const REAL=[['sarrazin-lossy',['2026-12-23','2026-12-26','2026-12-31','2027-01-03'],['2027-01-06','2027-01-08']],
  ['sarrazin-lossy-play',['2026-12-23','2026-12-26','2027-01-03'],['2027-01-06']],
  ['library-veveyse-chatel',['2026-12-26'],['2026-12-30','2027-01-05','2027-01-09']],
  ['epicentre-pataugeoire-romont',['2026-12-25','2026-12-31','2027-01-01','2027-03-28','2027-05-06','2027-06-05'],['2026-12-26','2026-12-30','2027-01-02','2027-06-06']],
  ['ludo-gruyere-bulle',['2026-12-29','2027-01-02','2027-02-24','2027-02-26'],['2027-01-05','2027-03-02']],
  ['pic-vert-grandvillard',['2026-12-26','2027-01-03'],['2027-01-08']],
  ['ile',['2026-12-26','2026-12-30'],['2027-01-04']],
  ['biblio-marly',['2026-12-26','2026-12-30'],['2027-01-05']]];
test('the real cards: closed on every day their notes close, open again on the day after',()=>{
  for(const [id,shut,open] of REAL){
    const a=S.byId.get(id);
    for(const date of shut)assert.equal(S.C.hoursOn(a,date).state,'closed',id+' '+date);
    for(const date of open)assert.notEqual(S.C.hoursOn(a,date).state,'closed',id+' '+date);
  }
});

test('on a closed day the place leaves the recommendations, the week and the day filter, in three languages; the row and the card say it is closed',()=>{
  for(const lang of LANGS)for(const [id,date] of [['sarrazin-lossy','2026-12-26'],['library-veveyse-chatel','2026-12-26'],['epicentre-pataugeoire-romont','2026-12-31'],['epicentre-pataugeoire-romont','2027-01-01']]){
    const s=loadStack({today:date,nowHm:'09:00',lang}),where=`${id} ${date} ${lang}`;
    assert.deepEqual(offered(s,id,date),{picks:false,week:false,filter:false},where);
    assert.ok(!s.V.today({date}).includes(`data-id="${id}"`),where);
    assert.ok(s.V.detail(s.byId.get(id)).includes(s.V.esc(s.t('card.todayClosed'))),where);
    assert.ok(rowOf(s,id).includes(s.V.esc(s.t('row.closedToday'))),where);
  }
  for(const [id,date] of [['sarrazin-lossy','2027-01-06'],['library-veveyse-chatel','2026-12-30'],['epicentre-pataugeoire-romont','2027-01-02']]){
    const s=loadStack({today:date,nowHm:'09:00'});
    assert.equal(offered(s,id,date).week,true,id+' '+date);assert.equal(offered(s,id,date).filter,true,id+' '+date);
    assert.ok(!s.V.detail(s.byId.get(id)).includes(s.V.esc(s.t('card.todayClosed'))),id);assert.ok(!rowOf(s,id).includes(s.V.esc(s.t('row.closedToday'))),id);
  }
  // A closure with dates is said on the weekly rest day too (28 December is a Monday); a weekly rest day alone is not "closed today".
  assert.equal(loadStack({today:'2026-12-28'}).C.closedToday(S.byId.get('sarrazin-lossy')),true);
  assert.equal(loadStack({today:'2027-01-11'}).C.closedToday(S.byId.get('sarrazin-lossy')),false);
});

test('the place itself, a part of it and somebody else are told apart',()=>{
  const on='2026-12-28';
  for(const note of ['Closed from 21 December 2026 to 5 January 2027.','The restaurant is closed from 21 December 2026 to 5 January 2027 inclusive.','The homepage announces a holiday closure from Monday 21 December 2026 to Tuesday 5 January 2027.',
    '24 December to 3 January: Le Test is closed; reopening Monday 4 January.','Closed 27–31 December.','Closed on 24, 28 and 31 December 2026.','Upcoming closures: 21 December to 3 January 2027, and 24 to 28 February 2027.','No sessions on 28 December 2026.','Closed until 5 January 2027.'])
    assert.equal(says(note,on),'closed',note);
  for(const note of ['The commune office is closed from 22 December 2026 to 4 January 2027.','The shop is closed from 21 December 2026 to 5 January 2027.','The terrace is closed on 28 December 2026.','The swimming hall is closed on 28 December 2026.',
    'The restaurant is usually closed from 21 December 2026 to 5 January 2027.','Closed from 21 December 2026 to 5 January 2027 except 28 December 2026.','Closed from 16:00 on 28 December 2026.','Closed in the afternoon on 28 December 2026.',
    'Christmas closure of the Ludothèque: 21 December 2026 to 3 January 2027.','Closed 21 December 2026 to 3 January 2027. Sessions in that window are not confirmed by the sources.'])
    assert.equal(says(note,on),'unclear',note);
  for(const note of ['Closed on Mondays.','Monday and Tuesday closed.','Holiday hours differ.','The section on the left bank is closed; a detour has been arranged.','The last opening day before the closure is Saturday 19 December 2026.','Not closed on 28 December 2026.','Open 28 December 2026.'])
    assert.equal(says(note,on),'',note);
  // Closed on one weekday of a period: the other weekdays stay open.
  const mondays='Closed on Mondays from 1 November 2026 to 31 March 2027.';
  assert.equal(says(mondays,'2027-01-11'),'closed');assert.equal(says(mondays,'2027-01-12'),'');
});

test('a date without a year is the next one after the note was read; the first and last day of a closure belong to it',()=>{
  const note='The library is closed from 24 December to 4 January for the Christmas holidays.',card={name:'Bibliothèque de Testdorf'};
  for(const [date,want] of [['2026-12-23',''],['2026-12-24','closed'],['2027-01-04','closed'],['2027-01-05',''],['2027-12-28','']])assert.equal(says(note,date,card,'2026-09-27',{public:false,school:date>'2027-12'?'christmas':''}),want,date);
  const list='Closed on 25 December 2026, 31 December 2026, 1 January 2027, and the pool is closed on 5 June 2027 for a meeting.';
  for(const [date,want] of [['2026-12-31','closed'],['2027-01-01','closed'],['2027-01-02',''],['2027-06-05','closed'],['2027-12-31','']])assert.equal(says(list,date,{name:'Testbad · pool'}),want,date);
});

test('holidays named without dates close only when they are named without reservation; the holiday hours printed in a note take the place of the usual ones',()=>{
  const school={public:false,school:'christmas'},holiday={public:true,school:''},on='2027-01-08';
  assert.equal(says('Closed during school holidays.',on,{},'2026-12-15',school),'closed');assert.equal(says('Closed during school holidays.',on),'');
  assert.equal(says('Closed on public holidays.',on,{},'2026-12-15',holiday),'closed');
  for(const note of ['Generally closed during Fribourg school holidays; check the hours.','The café says it is mostly closed during school holidays.'])assert.equal(says(note,on,{},'2026-12-15',school),'unclear',note);
  for(const note of ['Hours change during school holidays and public holidays.','Closed for three weeks during the summer holidays.','Closed on Mondays, open on public holidays.'])assert.equal(says(note,on,{},'2026-12-15',{public:true,school:'summer'}),'',note);
  const at=(id,date)=>{const r=S.C.hoursOn(S.byId.get(id),date);return [r.state,r.slot].join(' ').trim();};
  assert.equal(at('mpe','2026-12-28'),'closed');assert.equal(at('mpe','2027-01-11').split(' ')[0],'stated');
  assert.equal(at('library-kerzers','2026-12-28'),'closed');assert.equal(at('library-kerzers','2026-12-30'),'usual 18:00–20:00');
  assert.equal(at('library-murten','2026-12-26'),'usual 09:00–12:00');assert.equal(at('library-murten','2026-12-30'),'unsure','a weekday the holiday hours leave out');
  assert.equal(at('ludo-glane-romont','2026-12-30'),'unsure','school holidays are scheduled separately, with no seasonal slot on the card');
  assert.equal(at('ludo-glane-romont','2027-01-13'),'stated 16:00–18:00','a usual school-term Wednesday');
});

test('hours printed for the very days speak against a note that closes them; a short period that leaves out its own first day does not close it',()=>{
  const r=K.dayHours('Daily 10:00–17:00; 24 Dec 2026: 10:00–16:00','2026-12-24',{day:{public:false,school:''},notices:['Closed on 24 December 2026.']});
  assert.equal(r.state,'usual');
  const cailler=S.byId.get('maison-cailler-broc'),state=date=>S.C.hoursOn(cailler,date).state;
  assert.deepEqual(['2026-12-25','2026-12-26','2027-01-01'].map(state),['closed','unsure','closed']);
  for(const date of ['2026-12-27','2026-12-28','2027-01-02'])assert.ok(!['closed','unsure'].includes(state(date)),date);
  for(const lang of LANGS){const s=loadStack({today:'2026-12-26',lang});assert.ok(!s.V.detail(s.byId.get('maison-cailler-broc')).includes(s.V.esc(s.t('card.todayClosed'))),lang);assert.ok(s.V.detail(s.byId.get('maison-cailler-broc')).includes(s.V.esc(s.t('first.todayUnsure'))),lang);}
  // The wording of the organiser's own page, proposed through the editorial process: open on the Saturday as on any other day.
  const official='November to March: daily 10:00–17:00; April to October: daily 10:00–18:00. 24 Dec 2026: 10:00–16:00; 31 Dec 2026: 10:00–16:00. Closed 25 Dec and 1 Jan.';
  const slot=date=>{const h=K.dayHours(official,date,{day:{public:false,school:''}});return [h.state,h.slot].join(' ').trim();};
  for(const [date,want] of [['2026-12-24','stated 10:00–16:00'],['2026-12-25','closed'],['2026-12-26','stated 10:00–17:00'],['2026-12-30','stated 10:00–17:00'],['2026-12-31','stated 10:00–16:00'],['2027-01-01','closed'],['2027-01-02','stated 10:00–17:00'],['2027-04-10','stated 10:00–18:00']])assert.equal(slot(date),want,date);
});
