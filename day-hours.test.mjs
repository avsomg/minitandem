// The hours of one date (catalogue.js dayHours, hoursOn): what a schedule says about public and school holidays, seasons and dated closures,
// and that Today, the week view, the day filters and the card page follow the same answer in the three languages. Real cards on fixed clocks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const LANGS=['en','de','fr'],S=loadStack(),{K}=S;
const ORDINARY={public:false,school:''},PUBLIC={public:true,school:'christmas'},SCHOOL={public:false,school:'autumn'};
const hours=(schedule,date,day=ORDINARY,notices=[])=>{const r=K.dayHours(schedule,date,{day,notices});return [r.state,r.slot].join(' ').trim();};
const pickHtml=(html,id)=>{const at=html.indexOf(`data-id="${id}" data-pick="main`);return at<0?'':html.slice(at,html.indexOf('</li>',at));};

test('a holiday turns stated hours into usual ones; a text that closes on holidays closes the day',()=>{
  const plain='Fri 09:00–11:30';
  assert.equal(hours(plain,'2027-01-15'),'stated 09:00–11:30');
  assert.equal(hours(plain,'2026-12-25',PUBLIC),'usual 09:00–11:30');
  assert.equal(hours(plain,'2026-10-16',SCHOOL),'usual 09:00–11:30');
  assert.equal(hours(plain,'2028-01-14',{unknown:true}),'usual 09:00–11:30','outside the holiday data nothing is promised');
  assert.equal(K.dayHours(plain,'2027-01-15').state,'usual','nor without the data');
  const closed='Friday 09:30–11:00 · closed on public holidays, during school holidays and in July and August';
  assert.equal(hours(closed,'2027-01-15'),'stated 09:30–11:00');
  for(const [date,day] of [['2026-12-25',PUBLIC],['2026-10-16',SCHOOL],['2027-07-02',ORDINARY],['2027-08-27',ORDINARY]])assert.equal(hours(closed,date,day),'closed',date);
  for(const text of ['Fridays 15:00–17:30; no group during school holidays or public holidays.','Fri 15:30–18; closed during school holidays','Fridays 09:00-11:00, except during school holidays'])
    assert.equal(hours(text,'2026-10-16',SCHOOL),'closed',text);
  // Three of the weeks of the summer are not the whole of it.
  assert.equal(hours('Saturdays 09:30–12:00. Closed for three weeks during the summer holidays.','2027-07-17',{public:false,school:'summer'}),'usual 09:30–12:00');
});

test('hours of their own in the school holidays and on public holidays take the place of the weekday\'s, still as usual hours',()=>{
  const tafers='Mon, Tue 15:00–17:00 · Wed, Sat 09:30–11:30 · Thu 15:00–17:00 and 18:00–19:30. During school holidays: Thu 18:00–19:30 and Sat 09:30–11:30';
  assert.equal(hours(tafers,'2026-10-14',SCHOOL),'closed');
  assert.equal(hours(tafers,'2026-10-15',SCHOOL),'usual 18:00–19:30');
  assert.equal(hours(tafers,'2026-11-04'),'stated 09:30–11:30');
  const sunday='Wednesday to Saturday 10:00–23:00; Sunday and public holidays 10:00–17:00; Monday and Tuesday closed.';
  assert.equal(hours(sunday,'2026-12-25',PUBLIC),'usual 10:00–17:00');
});

test('a season, a month and a dated closure rule a date out, over New Year too; a closed weekday does not',()=>{
  const cases=[['March–December: Tue–Sun 13–18; closed January–February','2027-01-15','2027-03-12'],['Open 1 May to 31 October, daily 8:00–23:00','2027-01-15','2027-05-01'],
    ['Winter opening hours from 4 October to March: Saturday 14:00–16:00','2027-05-15','2027-01-16'],['14.05–01.11.2026 · Mon–Fri 08:30–17:00','2026-11-02','2026-06-01'],
    ['20 Dec 2026–31 Mar 2027: daily 08:30–18:00','2026-12-18','2027-01-08'],['Fri 14:00–18:00. Closed 04.12.2026 and 24.12.2026–04.01.2027.','2026-12-04','2026-12-11'],
    ['Fri 14:00–18:00. Closed 04.12.2026 and 24.12.2026–04.01.2027.','2027-01-01','2027-01-08'],['October: Monday to Saturday 13:00-17:00','2026-12-04','2026-10-02'],
    ['The 2026 season ended on 14 September; daily 10:00–18:00','2026-12-04','']];
  for(const [text,shut,open] of cases){assert.equal(hours(text,shut),'closed',text+' on '+shut);if(open)assert.notEqual(hours(text,open).split(' ')[0],'closed',text+' on '+open);}
  assert.equal(hours('Thu–Sat 11:00–22:00, Mon–Wed closed, for 1 Feb–30 Jun 2027','2027-05-15'),'stated 11:00–22:00');
  // A closure printed among the notes closes the day like one in the schedule (closure-notes.test.mjs); one of something else makes the hours uncertain.
  assert.equal(hours('Fri 14:00–18:00','2027-01-15',ORDINARY,['Closed 11.01.2027–22.01.2027 for works.']),'closed');
  assert.equal(hours('Fri 14:00–18:00','2027-01-15',ORDINARY,['The kiosk is closed 11.01.2027–22.01.2027 for works.']),'usual 14:00–18:00');
});

test('"until 31.10" read in January is over, and what the text gives from 01.11 holds: a date without a year is the nearest one',()=>{
  const cailler='Daily 10:00–18:00 until 31.10; 10:00–17:00 from 01.11';
  for(const date of ['2026-12-03','2027-01-15','2027-03-01'])assert.equal(hours(cailler,date),'stated 10:00–17:00',date);
  assert.ok(!hours('Daily 10:00–18:00 until 31.10','2027-01-15').startsWith('stated'),'nothing is published for after it');
  assert.equal(hours('Daily 10:00–18:00 until 31.10','2027-06-01'),'stated 10:00–18:00');
  assert.equal(K.scheduleSlot('Tue–Sun 10:00–17:00 until 31.10',5,'2027-01-15'),null);
});

test('Christmas morning, the real catalogue, three languages: nothing by weekly hours is "open now" or "starts in"; the closed group is gone',()=>{
  for(const lang of LANGS){
    const {V,C,t,byId}=loadStack({today:'2026-12-25',nowHm:'09:33',lang}),html=V.today({date:'2026-12-25'});
    assert.ok(html.includes('class="pick '),lang+': the usual hours are still shown');
    assert.ok(!html.includes(V.esc(t('today.openUntil'))),lang);
    const picks=Array.from(C.dayPicks('2026-12-25',{limit:400}).picks);
    assert.ok(picks.length>5&&picks.every(p=>p.kind==='session'||p.usual&&p.timing.state===''),lang);
    assert.ok(!picks.some(p=>p.card.id==='jouons'),'jouons closes on public holidays');
    const espace=pickHtml(html,'espace-famille-bulle');
    assert.ok(espace.includes('09:00–11:30')&&espace.includes(V.esc(t('today.usual'))),lang);
    // The card page says the same as the list, and the closed one says it is closed.
    assert.ok(V.detail(byId.get('espace-famille-bulle')).includes(V.esc(t('first.todayUsual'))),lang);
    assert.ok(V.detail(byId.get('jouons')).includes(V.esc(t('card.todayClosed'))),lang);
    assert.ok(!C.week(C.activities,K.defaultFilters())[0].regular.some(a=>a.id==='jouons'),'the week view');
    assert.equal(C.whenInfo(byId.get('jouons'),{when:'today',days:new Set()}),null,'the day filter');
  }
});

test('an ordinary Friday keeps "open now"; a dated session on a holiday keeps its time',()=>{
  for(const lang of LANGS){
    const {V,C,t,byId}=loadStack({today:'2027-01-15',nowHm:'10:00',lang}),picks=Array.from(C.dayPicks('2027-01-15',{limit:400,only:()=>true}).picks); // only: without the cap of two per category
    for(const id of ['espace-famille-bulle','jouons'])assert.equal(picks.find(p=>p.card.id===id)?.timing.state,'open',id);
    assert.ok(V.today({date:'2027-01-15'}).includes(V.esc(t('today.openUntil'))),lang);
    assert.ok(!V.detail(byId.get('jouons')).includes(V.esc(t('first.todayUsual')))&&!V.detail(byId.get('jouons')).includes(V.esc(t('card.todayClosed'))),lang);
  }
  const session={id:'xmas',name:'Xmas',town:'Bulle',region:'gruyere',status:'active',events:[{date:'2026-12-25',start:'09:00',end:'11:00'}],days:[],min:null,max:null,languages:[],category:'events',format:'event',priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-12-01',address:'',schedule:'',price:'',age:''};
  const C=K.create({activities:[session],regions:{gruyere:''},planning:S.P,holidays:S.window.MINITANDEM_HOLIDAYS,clock:{today:()=>'2026-12-25',nowHm:()=>'09:33'}});
  assert.equal(C.dayPicks('2026-12-25').picks[0].timing.state,'open');
});

test('every real schedule, every day of the holiday data: "stated" never falls on a holiday of the card\'s town or against its own words',()=>{
  const {C,window}=S,H=window.MINITANDEM_HOLIDAYS,cards=Array.from(C.activities).filter(a=>!C.isArchive(a)&&!a.events.length&&a.days.length);
  for(let date='2026-12-01';date<='2027-12-31';date=K.addDays(date,1))for(const a of cards){
    if(!a.days.includes(K.weekdayOf(date))||C.hoursOn(a,date).state!=='stated')continue;
    assert.equal(C.holidayMark(a,date),'',a.id+' '+date);assert.ok(date<=H.coversUntil);
    if(/closed January–February/.test(a.schedule))assert.ok(!['01','02'].includes(date.slice(5,7)),a.id+' '+date);
    if(/in July and August/.test(a.schedule)&&/closed/.test(a.schedule)&&!/Open 7 days/.test(a.schedule))assert.ok(!['07','08'].includes(date.slice(5,7)),a.id+' '+date);
  }
});
