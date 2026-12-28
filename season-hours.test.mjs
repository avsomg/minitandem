// One schedule can hold several: other days or other hours for a part of the year. Which part holds on a date is decided once
// (catalogue.js scheduleOn) and every view follows. Found by the independent check of 2d95735.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const S=loadStack(),{K}=S,ORDINARY={public:false,school:''};
const hours=(schedule,date,rest={})=>{const r=K.dayHours(schedule,date,{day:ORDINARY,...rest});return [r.state,r.slot].join(' ').trim();};
// The real cards, with the wording they had on 25 December 2026: a later review may write the same hours in another way.
const WORDING={'maison-cailler-broc':['Daily 10:00–18:00 until 31.10; 10:00–17:00 from 01.11; last entry one hour before closing','2026-09-28'],
  'vitromusee-romont':['Tue–Sun 10:00–17:00 until 31.10; from November 11:00–17:00','2026-09-28'],
  'papier-peint-mezieres':['Saturday and Sunday, 13:30 to 17:00, from 1 November 2026 to 31 March 2027; Thursday to Sunday, 13:30 to 17:00, from 1 April to 31 October 2027','2026-11-24']};
const on=(date,lang='en',nowHm='09:00')=>{
  const s=loadStack({today:date,nowHm,lang});
  for(const [id,[schedule,checked]] of Object.entries(WORDING))Object.assign(s.byId.get(id),{schedule,checked,notes:[],practical:{},scheduleValidThrough:id==='papier-peint-mezieres'?'2027-10-31':undefined});
  return s;
};
// Today with this card alone: the start screen takes no more than two of a category.
const picksOf=(s,id,date)=>Array.from(s.K.create({activities:[s.byId.get(id)],regions:s.regions,planning:s.P,holidays:s.window.MINITANDEM_HOLIDAYS,clock:{today:()=>date,nowHm:()=>'09:00'}}).dayPicks(date).picks);
const inDay=(s,id)=>Boolean(s.C.whenInfo(s.byId.get(id),{when:'today',days:new Set()}));
const rowOf=(s,id)=>s.V.rows([s.byId.get(id)]);

for(const lang of ['en','de','fr'])test(`${lang}: the wallpaper museum is open on Fridays only from April, in every view`,()=>{
  const id='papier-peint-mezieres';
  for(const [date,open] of [['2027-01-15',false],['2027-01-16',true],['2027-04-15',true],['2027-04-16',true]]){
    const s=on(date,lang),a=s.byId.get(id);
    assert.equal(inDay(s,id),open,date+' day filter');
    assert.equal(s.C.week(s.C.activities,K.defaultFilters())[0].places.includes(a),open,date+' week');
    assert.equal(picksOf(s,id,date).length===1,open,date+' today');
    assert.equal(s.V.detail(a).includes(s.V.esc(s.t('card.todayClosed'))),!open,date+' card page');
    if(open){
      assert.equal(s.C.hoursOn(a,date).slot,'13:30–17:00');
      s.state.f.when='today';assert.ok(rowOf(s,id).includes('13:30–17:00'),date+' row');
    }
  }
  // The list names the hours of this time of the year also on a day the museum is closed.
  const shut=on('2027-01-15',lang);assert.ok(rowOf(shut,id).includes(`${shut.t('weekday.6')}, ${shut.t('weekday.7')} 13:30–17:00`));
  // The weekday filter: Friday is not a day of the winter hours.
  const friday=date=>{const s=on(date,lang);s.state.f.days=new Set([5]);return s.list().some(a=>a.id===id);};
  assert.equal(friday('2027-01-13'),false);assert.equal(friday('2027-04-14'),true);
});
for(const [id,winter,summer] of [['maison-cailler-broc','10:00–17:00','10:00–18:00'],['vitromusee-romont','11:00–17:00','10:00–17:00']])test(id+': the winter hours in January, the summer hours in October, in the list, the week, Today and the card',()=>{
  for(const [date,slot,other] of [['2027-01-20',winter,summer],['2026-10-07',summer,winter]])for(const lang of ['en','de','fr']){
    const s=on(date,lang),a=s.byId.get(id),r=s.C.hoursOn(a,date);
    assert.equal([r.state,r.slot].join(' '),'stated '+slot,date);
    assert.equal(picksOf(s,id,date)[0]?.slot,slot,date);
    const has=(html,where)=>{assert.ok(html.includes(slot),`${lang} ${date} ${where}`);assert.ok(!html.includes(other),`${lang} ${date} ${where}: ${other}`);};
    has(rowOf(s,id),'list');
    s.state.f.when='today';has(rowOf(s,id),'day row');s.state.f.when='';
    has(s.V.weekGroup(s.C.week([a],K.defaultFilters())[0],'places'),'week');
    has(s.V.detail(a).match(/<dl class="tiles">.*?<\/dl>/s)[0],'tile');
  }
});
test('each part of a schedule with its own days, hours and heading',()=>{
  const wall='Saturday and Sunday, 13:30 to 17:00, from 1 November 2026 to 31 March 2027; Thursday to Sunday, 13:30 to 17:00, from 1 April to 31 October 2027';
  for(const [date,want] of [['2027-01-15','closed'],['2027-01-16','stated 13:30–17:00'],['2027-04-15','stated 13:30–17:00'],['2027-11-04','closed']])assert.equal(hours(wall,date),want,date);
  const months='Venue opening hours by season. May, June and September: Monday to Saturday 13:00-18:00, Sunday and public holidays 11:00-18:00. July and August: Monday to Saturday 13:00-21:00, Sunday and public holidays 11:00-21:00.';
  for(const [date,want] of [['2027-05-10','stated 13:00–18:00'],['2027-07-12','stated 13:00–21:00'],['2027-07-11','stated 11:00–21:00'],['2027-12-06','closed']])assert.equal(hours(months,date),want,date);
  assert.equal(hours(months,'2027-08-02',{day:{public:true,school:''}}),'usual 11:00–21:00');
  const trail='20 Dec 2026–31 Mar 2027: daily 08:30–18:00. 1 May–11 Oct 2027: Mon, Wed–Thu, Sun 09–18; Fri–Sat 09–22; Tue closed';
  for(const [date,want] of [['2027-01-19','stated 08:30–18:00'],['2027-06-01','closed'],['2027-06-04','stated 09–22'],['2027-04-14','closed']])assert.equal(hours(trail,date),want,date);
  const hut='Thu–Sat 11:00–22:00, Sun 11:00–16:00, Mon–Wed closed, for 1 Feb–30 Jun 2027 and 1 Sep–30 Nov 2027. Open 7 days a week in July and August (hours not published).';
  assert.equal(hours(hut,'2026-12-31'),'closed');assert.ok(hours(hut,'2027-07-15').startsWith('unsure'));assert.ok(hours(hut,'2027-03-04').startsWith('stated'));
  const past='Monday 10:00–12:00 and 14:00–18:00; Tuesday to Thursday 14:00–18:00. The summer hours (Mon–Thu 14:00–18:00, 13 July–30 August 2026) have ended.';
  assert.equal(hours(past,'2027-01-18'),'stated 10:00–12:00, 14:00–18:00');
  assert.equal(hours('Saturdays 10:45 to 13:00 (1st term early September to early December; 2nd term early December to mid-March; 3rd term mid-March to early July)','2027-08-28'),'closed');
});
test('short periods, single dates and abbreviated months, as the reviewed cards write them',()=>{
  const choc='1 Nov–23 Dec 2026: daily 10:00–17:00; 24 Dec 2026: 10:00–16:00; 26–30 Dec 2026: Monday–Thursday and Sunday 10:00–17:00; 31 Dec 2026: 10:00–16:00; 2 Jan–31 Mar 2027: daily 10:00–17:00; 1 Apr–31 Oct 2027: daily 10:00–18:00. Closed 25 Dec and 1 Jan. Last entry one hour before closing (15:00 on 24 and 31 Dec).';
  for(const [date,want] of [['2026-12-24','stated 10:00–16:00'],['2026-12-25','closed'],['2026-12-26','unsure'],['2026-12-27','stated 10:00–17:00'],['2026-12-29','stated 10:00–17:00'],['2026-12-31','stated 10:00–16:00'],['2027-01-01','closed'],['2027-01-20','stated 10:00–17:00'],['2027-04-20','stated 10:00–18:00']])assert.equal(hours(choc,date),want,date);
  // 26 December 2026 is a Saturday: a period that begins on a day its own hours leave out contradicts itself, so that day is to be checked.
  const cheese='Published opening hours: 6 Nov.–15 Dec. 2026 Monday–Friday 09:00–17:00 and Saturday–Sunday 09:00–18:00; 16 Dec. 2026–31 May 2027 every day 09:00–18:00; 24–25 Dec. 2026 Saturday–Sunday 09:00–16:00 as published; 1 June–30 Sept. 2027 every day 09:00–18:30. Hours may change.';
  // 24 December 2026 is a Thursday: the source contradicts itself for the two days, so they are to be checked.
  for(const [date,want] of [['2026-12-01','stated 09:00–17:00'],['2026-12-05','stated 09:00–18:00'],['2026-12-24','unsure'],['2027-01-05','stated 09:00–18:00'],['2027-06-01','stated 09:00–18:30'],['2027-10-05','closed']])assert.equal(hours(cheese,date),want,date);
  const special='Daily 09:00–18:00. Special hours are published for 24–25 Dec 2026.';
  assert.equal(hours(special,'2027-01-20'),'stated 09:00–18:00');
  const frogs='Open Tuesday to Sunday, 13:00 to 18:00, from 1 March to 31 December 2026. Closed in January and February and on 25, 26 and 31 December.';
  assert.equal(hours(frogs,'2026-12-31'),'closed');assert.equal(hours(frogs,'2026-12-30'),'stated 13:00–18:00');
  const hut='Friday 08:30–22:00. The buvette is closed for a holiday break from 22 December 2026 to 14 January 2027 and reopens on 15 January 2027 at 17.00.';
  assert.equal(hours(hut,'2027-01-08'),'closed');assert.notEqual(hours(hut,'2027-01-15'),'closed');
});
test('what the text leaves open is said to need checking, not decided',()=>{
  const pair='Daily 10:00–18:00 until 31.10; 10:00–17:00 from 01.11';
  assert.equal(hours(pair,'2027-01-15',{checked:'2026-09-28'}),'stated 10:00–17:00');
  // The text names one change of hours. When the summer hours come back is not published.
  assert.ok(hours(pair,'2027-06-15',{checked:'2026-09-28'}).startsWith('unsure'));
  const two='Daily 09:00–17:00. The region gives 2 May to 26 October 2027; the organiser gives 4 May to 26 October.';
  assert.ok(hours(two,'2027-05-03').startsWith('unsure'));assert.ok(hours(two,'2027-05-05').startsWith('stated'));assert.equal(hours(two,'2027-05-01'),'closed');
  assert.ok(hours('Daily 09:00–18:00. Special hours are published for 24–25 Dec 2026.','2026-12-24').startsWith('unsure'));
  // A time limit without what comes after it stays unsure.
  assert.ok(hours('Daily 09:00–18:30 until 30.09; after that the hours change by season','2026-12-03').startsWith('unsure'));
  for(const lang of ['en','de','fr']){
    const s=on('2027-06-15',lang),a=s.byId.get('maison-cailler-broc');
    assert.ok(s.V.detail(a).includes(s.V.esc(s.t('card.todayUnsure'))),lang);
    s.state.f.when='today';assert.ok(rowOf(s,a.id).includes(s.V.esc(s.t('row.holiday.unsure'))),lang);
  }
});
test('hours without a season stay as they were',()=>{
  assert.notEqual(hours('Open 365 days a year. The toddler zone is open only until 18:00 on Saturdays from 1 November to end of February.','2027-06-05'),'closed');
  assert.equal(hours('Mon 14:00–21:00; Tue 06:00–21:00 (1 Jan to 31 Dec 2026)','2026-11-16'),'stated 14:00–21:00');
  assert.equal(hours('Fri 14:00–18:00, closed 24 Dec 2026–4 Jan 2027','2027-01-08').split(' ')[0],'stated');
});

// Found by the independent check of b743e8a: one unclear day within the next seven put the first line of the text ("10:00–18:00 until
// 31.10") on the card, also on a day whose own hours are certain. For one day every view gives the same hours, or says that they are to be checked.
const tileOf=(s,a)=>s.V.detail(a).match(/<dl class="tiles">.*?<\/dl>/s)[0];
const weekRow=(s,a,date)=>{const d=s.C.week([a],K.defaultFilters()).find(x=>x.date===date),kind=['places','regular'].find(k=>d[k].includes(a));return kind?s.V.weekGroup(d,kind):'';};
const slotsIn=html=>html.match(/\d\d:\d\d–\d\d:\d\d/g)||[];
const CHANGE=[
  // The winter hours are certain until 30 April; from May the text no longer tells which hours hold.
  ['maison-cailler-broc','2027-04-27','10:00–17:00','10:00–18:00',true],['vitromusee-romont','2027-04-27','11:00–17:00','10:00–17:00',true],
  // From summer to winter hours: both are certain, so both are named, those of today first.
  ['maison-cailler-broc','2026-10-28','10:00–18:00','10:00–17:00',false],['vitromusee-romont','2026-10-28','10:00–17:00','11:00–17:00',false],
  ['maison-cailler-broc','2026-11-01','10:00–17:00','10:00–18:00',null],['vitromusee-romont','2026-11-01','11:00–17:00','10:00–17:00',null]];
for(const lang of ['en','de','fr'])test(`${lang}: around a change of season the filter, the list, the week and the card agree`,()=>{
  for(const [id,date,slot,other,unsure] of CHANGE){
    const s=on(date,lang,'09:33'),a=s.byId.get(id),where=`${id} ${date}`,check=s.V.esc(s.t('time.unsure',{days:''}));
    const list=rowOf(s,id);s.state.f.when='today';const day=rowOf(s,id);s.state.f.when='';
    assert.deepEqual(slotsIn(day),[slot],where+' filter');assert.deepEqual(slotsIn(weekRow(s,a,date)),[slot],where+' week');
    for(const [name,html] of [['list',list],['card',tileOf(s,a)]]){
      assert.equal(slotsIn(html)[0],slot,`${where} ${name}`);
      assert.equal(slotsIn(html).includes(other),unsure===false,`${where} ${name}: the other season`);
      assert.equal(html.includes(check),unsure===true,`${where} ${name}: the days to check`);
    }
  }
  // Within the unclear time no hours are given for the day: the whole text and "to check".
  for(const id of ['maison-cailler-broc','vitromusee-romont'])for(const date of ['2027-05-04','2027-06-15']){
    const s=on(date,lang),a=s.byId.get(id),where=`${id} ${date}`,check=s.V.esc(s.t('time.unsure',{days:''})),mark=s.V.esc(s.t('row.holiday.unsure'));
    assert.equal([s.C.hoursOn(a,date).state,s.C.hoursOn(a,date).slot].join(' ').trim(),'unsure',where);
    assert.ok(tileOf(s,a).includes(check)&&!slotsIn(tileOf(s,a)).length,where+' card');assert.ok(rowOf(s,id).includes(check),where+' list');
    assert.ok(weekRow(s,a,date).includes(mark),where+' week');s.state.f.when='today';assert.ok(rowOf(s,id).includes(mark),where+' filter');
  }
});
test('every card, every day until the end of 2027: the hours of the day stand on the card too, or it says that they are to be checked',()=>{
  const s=on('2026-12-25'),wrong=[];let named=0,open=0;
  for(const a of s.C.activities)for(let date='2026-12-25';date<='2027-12-31';date=K.addDays(date,1)){
    if(!s.C.repeatsOn(a,date))continue;
    const r=s.C.hoursOn(a,date),part=K.scheduleOn(a.schedule,date,a.checked);
    // The whole text holds on this day, or a holiday has hours of its own; the card says the second on top (card.todayUsual).
    if(!(part.chosen||part.unsure)||r.state==='usual')continue;
    const own=(s.C.seasonHours(a,date)||[]).find(g=>g.days.includes(K.weekdayOf(date)));
    // Conditional hours (hoursCertain) keep their time and the mark "check".
    if(r.state==='unsure'&&!part.unsure)continue;
    if(r.state==='unsure'){open++;if(!own||own.slot||r.slot)wrong.push(`${a.id} ${date}: to check, card ${own?.slot}, day ${r.slot}`);}
    else{named++;if((own?.slot||'')!==r.slot)wrong.push(`${a.id} ${date}: ${r.slot}, card ${own?.slot}`);}
  }
  assert.deepEqual(wrong.slice(0,20),[]);assert.ok(named>500&&open>50,`${named} ${open}`);
});

test('a trailing closed weekday leaves the hours of other days intact in both seasons',()=>{
  const text='1 October 2026 to 28 February 2027: Tuesday to Sunday 11:00–16:00, closed on Mondays. 1 March 2027 to 30 September 2027: Tuesday to Sunday 11:00–17:00, closed on Mondays. 1 January 2027: 13:00–16:00.';
  for(const [date,slot] of [['2027-01-01','13:00–16:00'],['2027-02-28','11:00–16:00'],['2027-03-02','11:00–17:00']]){
    assert.equal(K.dayHours(text,date,{day:ORDINARY,checked:'2026-12-28'}).slot,slot,date);
  }
  for(const s of ['Daily 11:00–17:00, closed on Mondays','Tue–Sun 11:00–17:00, closed on Tuesdays'])assert.equal(K.scheduleSlot(s,s.startsWith('Daily')?1:2),null);
  for(const suffix of ['closed on Wednesday afternoons','closed on public holidays','closed on Mondays and Tuesdays','closed on Mondays until May','closed on 2 March']){
    assert.equal(K.scheduleSlot('Tue–Sun 11:00–17:00, '+suffix,2),null,suffix);
  }
});
