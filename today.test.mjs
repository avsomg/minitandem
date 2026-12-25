// Today, the start screen: the picks of a day (catalogue.js dayPicks), the weekend days it shows, the weather client and line, and the
// markup (views.js today). Made-up cards run on Wednesday 14 October 2026; the real catalogue on Thursday 3 December 2026.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {loadStack,root} from './test-support.mjs';

const S=loadStack();
const {K,P}=S;
// Arrays made inside the loaded modules belong to another realm; the ids are copied into this one.
const ids=r=>Array.from(r.picks,p=>p.card.id);
// A made-up card that a parent can simply come to on Wednesdays; extra overrides.
const card=(id,extra={})=>({id,name:id,town:'Testdorf',region:'sense',status:'active',events:[],days:[3],min:null,max:null,languages:[],category:'play',format:'self',
  priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-10-01',reviewAfter:'2026-12-31',address:'',schedule:'Wed 09:00–17:00',price:'',age:'',...extra});
// The holiday data covers the day and names no holiday on it; without the data no hour would be promised (day-hours.test.mjs).
const ORDINARY={coversFrom:'2026-09-01',coversUntil:'2027-12-31',school:[],publicHolidays:[]};
const catalogue=(activities,{now='10:00',towns={}}={})=>K.create({activities,regions:{sense:'Sense'},towns,planning:P,holidays:ORDINARY,clock:{today:()=>'2026-10-14',nowHm:()=>now}});
const WED='2026-10-14',THU='2026-10-15';
const HOME={lat:46.8,lon:7.15},north=km=>({lat:HOME.lat+km/111.195,lon:HOME.lon});

const plain=value=>JSON.parse(JSON.stringify(value));
test('courses with enrolment, archived cards and cards for older children are never picks',()=>{
  const C=catalogue([card('open'),card('course',{priceKind:'course'}),card('commitment',{practical:{commitment:{value:true}}}),card('closed',{status:'closed'}),card('later',{status:'future'}),
    card('dated-course',{format:'group',days:[],events:[{date:WED,start:'14:00',end:'15:00'}],priceKind:'course'})]);
  assert.deepEqual(ids(C.dayPicks(WED)),['open']);
});

test('on the current day what is over is left out, what runs says until when, what starts within two hours says when',()=>{
  const cards=[card('morning',{schedule:'Wed 08:00–09:30'}),card('running',{schedule:'Wed 09:00–17:00',category:'water'}),card('soon',{schedule:'Wed 10:40–12:00',category:'books'}),card('later',{schedule:'Wed 11:30–13:00',category:'nature'}),
    card('afternoon',{schedule:'Wed 14:00–18:00',category:'music'}),
    card('session-over',{format:'event',days:[],events:[{date:WED,start:'08:00',end:'09:00'}],category:'events'}),card('session-on',{format:'event',days:[],events:[{date:WED,start:'09:30',end:'11:00'}],category:'events'})];
  const r=catalogue(cards).dayPicks(WED,{limit:10}),at=id=>r.picks.find(p=>p.card.id===id);
  assert.ok(!at('morning'),'a slot that has ended is not a pick');
  assert.ok(!at('session-over'),'a session that has ended is not a pick');
  assert.deepEqual({...at('running').timing},{state:'open',until:'17:00'});
  assert.deepEqual({...at('soon').timing},{state:'soon',at:'10:40',minutes:40});
  assert.deepEqual({...at('later').timing},{state:'soon',at:'11:30',minutes:90});
  assert.equal(at('afternoon').timing.state,'later');
  assert.equal(at('session-on').timing.state,'open');
  // Another day has no clock: nothing is over, nothing is "starting soon".
  const tomorrow=catalogue(cards.map(a=>({...a,days:[4],schedule:a.schedule.replace('Wed','Thu')}))).dayPicks(THU,{limit:10});
  assert.ok(tomorrow.picks.some(p=>p.card.id==='morning'));
  assert.ok(tomorrow.picks.every(p=>p.timing.state===''));
  // The words the screen uses for them.
  assert.equal(S.t('today.openUntil',{time:'17:00'}),'open now');
  assert.equal(S.t('today.startsIn',{n:40}),'starts in 40 min');
  assert.equal(S.t('today.startsAt',{time:'11:30'}),'starts at 11:30');
});

test('with an age: a card that does not fit is left out, and a published fit ranks above an age not published',()=>{
  const C=catalogue([card('unknown-age',{schedule:'Wed 09:00–12:00'}),card('too-old',{min:4}),card('fits',{min:1,max:4,schedule:'Wed 15:00–17:00',category:'music'})]);
  assert.deepEqual(ids(C.dayPicks(WED,{age:2})),['fits','unknown-age']);
  assert.deepEqual(ids(C.dayPicks(WED)),['too-old','unknown-age','fits'],'without an age every card counts, by start time');
});

test('order: walk-in and dated sessions first, booking last; then nearest; then by start time',()=>{
  const towns={Nah:{...north(1)},Mittel:{...north(6)},Weit:{...north(20)}};
  const C=catalogue([
    card('booking',{schedule:'Wed 10:30–11:00',category:'events',format:'event',days:[],events:[{date:WED,start:'10:30',end:'11:30'}],practical:{booking:{value:true},scenario:'event'}}),
    card('unknown',{schedule:'Wed 10:00–17:00',category:'nature'}),
    card('dropin',{schedule:'Wed 16:00–17:00',category:'music',practical:{booking:{value:false}}}),
    card('session',{format:'event',days:[],events:[{date:WED,start:'15:00',end:'16:00'}],category:'books'})],{towns});
  assert.deepEqual(ids(C.dayPicks(WED)),['session','dropin','unknown','booking']);
  assert.equal(P.admission(C.byId.get('booking')),'reservation');
  const places=catalogue([card('outdoor-near',{town:'Nah',schedule:'Wed 10:00–17:00',practical:{indoor:{value:false}}}),card('indoor-far',{town:'Weit',schedule:'Wed 11:00–17:00',category:'music',practical:{indoor:{value:true}}}),
    card('mid',{town:'Mittel',schedule:'Wed 09:00–17:00',category:'books'})],{towns});
  assert.deepEqual(ids(places.dayPicks(WED)),['mid','outdoor-near','indoor-far'],'no point: by start time');
  assert.deepEqual(ids(places.dayPicks(WED,{near:HOME})),['outdoor-near','mid','indoor-far'],'nearest first');
  assert.deepEqual(ids(places.dayPicks(WED,{near:HOME,wet:true})),['outdoor-near','mid','indoor-far'],'rain at home moves nothing: it may be dry where the outing is');
});

test('order: a time for the day before none; within 10 km, then within 25 km, then the rest; current information before cards to check',()=>{
  const towns={Nah:{...north(2)},Mittel:{...north(18)},Weit:{...north(45)}};
  const timed=catalogue([card('no-time',{format:'group',schedule:'Wednesdays, time not given',category:'music',practical:{booking:{value:false}}}),card('timed',{schedule:'Wed 15:00–17:00'})]);
  assert.deepEqual(ids(timed.dayPicks(WED)),['timed','no-time'],'a walk-in without a time comes after a place with hours');
  const far=catalogue([card('fits-far',{town:'Weit',min:1,max:4}),card('unknown-mid',{town:'Mittel',category:'books'}),card('unknown-near',{town:'Nah',category:'music'})],{towns});
  assert.deepEqual(ids(far.dayPicks(WED,{age:2,near:HOME})),['unknown-near','unknown-mid','fits-far'],'distance bands come before the age fit');
  assert.deepEqual(ids(far.dayPicks(WED,{age:2})),['fits-far','unknown-mid','unknown-near'],'without a point the age fit decides');
  const status=catalogue([card('to-check',{status:'check',schedule:'Wed 09:00–17:00'}),card('current',{schedule:'Wed 11:00–17:00',category:'books'})]);
  assert.deepEqual(ids(status.dayPicks(WED)),['current','to-check']);
});

test('no more than one café or restaurant among the picks',()=>{
  const C=catalogue([card('cafe-a',{category:'dining',schedule:'Wed 08:00–20:00'}),card('cafe-b',{category:'dining',schedule:'Wed 08:30–20:00'}),card('library',{category:'books',schedule:'Wed 14:00–17:00'})]);
  assert.deepEqual(ids(C.dayPicks(WED)),['cafe-a','library']);
});

test('hours with a condition are not offered as a plan: an end date that has passed, the season, the weather, unconfirmed hours',()=>{
  const sure=(schedule,date='2026-12-03')=>K.hoursCertain(schedule,date);
  for(const schedule of ['Mon, Tue, Thu, Fri 14:00–18:00 · Wed 08:30–11:30','Fri 09:00–11:00 · published dates until 18.12.2026','On published Tuesdays · 09:30–11:00, until 23.03.2027',
    'Mon 14:00-17:30; Tue 09:00-11:30. Different hours during Fribourg school holidays (not published).','Wednesdays 13:30–16:00 and Saturdays 09:30–12:00. Closed for three weeks during the summer holidays.',
    'Mon 09:00–10:15, 2026/27 season; starts 07.09.2026','Daily 10:00–17:00 until 6 January 2027','Open until the end of December'])assert.equal(sure(schedule),true,schedule);
  for(const schedule of ['Daily 10:00–18:00 until 31.10; 10:00–17:00 from 01.11','Tue–Sun 10:00–17:00 until 31.10; from November 11:00–17:00','Daily 09:00–18:30 until 30.09; after that the hours change by season',
    'Mon–Fri 09:00–22:00. Until the end of October the Zone Mini closes at 19:30','Daily 08:00–21:00 according to the 2026/27 calendar; picking depends on the season','Thu–Sat 11–22, Sun 11–16; ask about closures outside the season',
    'In winter daily 11:00–11:50 or 14:00–14:50','Wed–Sun 13:00–17:00; depends on the weather','Thu 16:00–17:00; 2026/27 season to be confirmed','Thu 09:30–11:00; check dates and school holidays against the programme',
    'Fri 09:00–11:00 · published dates until 18.12.2026 or so, until further notice','Daily until late'])assert.equal(sure(schedule),false,schedule);
  assert.equal(sure('Fri 09:00–11:00 · published dates until 18.12.2026','2026-12-18'),true);
  assert.equal(sure('Fri 09:00–11:00 · published dates until 18.12.2026','2026-12-19'),false);
  // On the screen: the place with expired hours is counted, not picked.
  const C=catalogue([card('expired',{schedule:'Wed 10:00–18:00 until 30.09'}),card('plain',{schedule:'Wed 10:00–18:00',category:'books'})]);
  const r=C.dayPicks(WED);
  assert.deepEqual(ids(r),['plain']);assert.equal(r.places,1);
});

test('at most five picks, no more than two of one category, one entry per card',()=>{
  const cards=['a','b','c','d'].map((x,i)=>card('play-'+x,{schedule:`Wed 1${i}:00–18:00`})).concat(['e','f','g'].map((x,i)=>card('music-'+x,{category:'music',schedule:`Wed 1${i}:30–18:00`})),
    [card('books',{category:'books',schedule:'Wed 17:00–18:00'}),card('nature',{category:'nature',schedule:'Wed 17:30–18:00'}),
      card('twice',{category:'water',format:'event',days:[],events:[{date:WED,start:'15:00',end:'16:00'},{date:WED,start:'16:30',end:'17:30'}]})]);
  const r=catalogue(cards).dayPicks(WED);
  assert.equal(r.picks.length,5);
  const per={};for(const p of r.picks)per[p.card.category]=(per[p.card.category]||0)+1;
  assert.ok(Object.values(per).every(n=>n<=2),JSON.stringify(per));
  assert.equal(new Set(ids(r)).size,5,'one entry per card');
  assert.equal(r.picks.find(p=>p.card.id==='twice').start,'15:00','the earlier session of a card');
  assert.equal(r.count,10,'every card that could be a pick is counted once');
});

test('a place without published hours for the day is not a pick, but the day counts it',()=>{
  const C=catalogue([card('hours'),card('playground',{schedule:'Open all year'}),card('forest',{schedule:'Daily, no fixed hours'}),
    card('group',{format:'group',schedule:'Wed 15:00–16:00',category:'music'}),card('event',{format:'event',days:[],events:[{date:WED,start:'14:00',end:'15:00'}],category:'events'})]);
  const r=C.dayPicks(WED);
  assert.deepEqual(ids(r).sort(),['event','group','hours']);
  // What the week view lists that day beyond the picks: two places without hours; no session or regular offer left.
  assert.equal(r.places,2);assert.equal(r.more,0);
  const one=C.dayPicks(WED,{limit:1});
  assert.equal(one.more+one.places,4,'what one pick leaves: two offers and two places');
});

test('a filter left over from the list does not change Today',()=>{
  const fresh=loadStack({today:'2026-12-03',nowHm:'09:00'}),date='2026-12-03';
  const before=fresh.V.today({date});
  Object.assign(fresh.state.f,{query:'zzzz nothing',indoor:true,price:'course',radius:5,when:'weekend',categories:new Set(['horses']),days:new Set([7])});
  assert.equal(fresh.C.filter(fresh.state.f,{view:'catalog'}).length,0,'the leftover filters empty the list');
  assert.equal(fresh.V.today({date}),before);
  assert.ok((before.match(/class="pick /g)||[]).length>=3,'the real catalogue has picks for the day');
});

test('the weekend block: the Saturday and Sunday of the seven days that are neither today nor tomorrow',()=>{
  const expected={'2026-10-12':['2026-10-17','2026-10-18'],'2026-10-13':['2026-10-17','2026-10-18'],'2026-10-14':['2026-10-17','2026-10-18'],'2026-10-15':['2026-10-17','2026-10-18'],
    '2026-10-16':['2026-10-18'],'2026-10-17':[],'2026-10-18':['2026-10-24']};
  for(const [date,days] of Object.entries(expected)){
    assert.deepEqual([...K.weekendAhead(date)],days,date+' is '+K.weekdayOf(date));
    for(const d of days)assert.ok(K.weekdayOf(d)>=6&&d>K.addDays(date,1)&&d<=K.addDays(date,6));
  }
});

test('the markup: day strip with a holiday named, heading, picks that open a card, the tomorrow and weekend blocks',()=>{
  const st=loadStack({today:'2026-12-03',nowHm:'09:00'});
  const html=st.V.today({date:'2026-12-03'});
  assert.match(html,/<h2 class="t-head" id="todayTitle" tabindex="-1"><span>Today<\/span> <small>Thursday 3 December<\/small><\/h2>/);
  assert.equal((html.match(/data-pick-day="2026-12-0\d" aria-pressed/g)||[]).length,7);
  assert.match(html,/data-pick-day="2026-12-03" aria-pressed="true" aria-current="date"/);
  // 8 December is a public holiday in most of the canton: the button's name says so, and the dot is hollow without a town.
  assert.match(html,/class="t-day public" data-pick-day="2026-12-08" aria-pressed="false" title="Tuesday 8 December: Immaculate Conception, public holiday[^"]*"><span class="t-cell"><small>Tue<\/small> <b>8<\/b><i class="t-dot part" aria-hidden="true"><\/i><\/span><span class="sr">: Tuesday 8 December: Immaculate Conception, public holiday/);
  assert.match(html,/<a class="pick c-\w+" href="#view=catalog&amp;activity=[a-z0-9-]+" data-id="[a-z0-9-]+" data-pick="main:0">/);
  assert.match(html,/id="tb-tomorrow"><button type="button" data-pick-day="2026-12-04">Tomorrow · Fri 4 Dec/);
  assert.match(html,/id="tb-weekend"><button type="button" data-pick-day="2026-12-05">This weekend/);
  assert.match(html,/data-week-day="2026-12-03">\d+ more for today/);
  assert.match(html,/<div class="t-wx" data-wx="start"><\/div>/,'no weather without a forecast');assert.ok(!html.includes('open-meteo'));
  // Another day: its heading, its holiday note, and no tomorrow or weekend blocks.
  const holiday=st.V.today({date:'2026-12-08'});
  assert.match(holiday,/<span>Tuesday<\/span> <small>8 December<\/small><\/h2>/);
  assert.match(holiday,/<details class="t-notice public" data-notice="2026-12-08"><summary>/,'one folded note');
  assert.match(holiday,/<p class="wholiday">Public holiday in most communes of canton Fribourg/);
  assert.ok(!holiday.includes('tb-tomorrow')&&!holiday.includes('tb-weekend'));
  // Age and place: buttons that say what is set, or invite to set it.
  assert.match(html,/data-today="age" aria-haspopup="dialog">All ages<span class="sr">, change the child’s age<\/span>/);
  assert.match(html,/data-today="near" aria-haspopup="dialog"><svg[^]*?<\/svg>Choose a place<span/);
  st.store.personal.age=2;st.state.near={...st.C.townCentre('Plaffeien'),kind:'town',name:'Plaffeien'};
  const set=st.V.today({date:'2026-12-03'});
  assert.match(set,/<div class="t-who"><button type="button" class="t-pill on" data-today="age" aria-haspopup="dialog">2 years<span/);
  assert.match(set,/<button type="button" class="t-pill on" data-today="near" aria-haspopup="dialog"><svg[^]*?<\/svg>Plaffeien<span/);
  assert.match(set,/≈\s\d+\skm/u);
});

test('a day with nothing to come to: a plain empty state with the week and the whole list',()=>{
  const C=catalogue([card('elsewhere',{days:[5],schedule:'Fri 09:00–12:00'})]);
  assert.equal(C.dayPicks(WED).picks.length,0);
  const st=loadStack({today:'2026-12-03'});
  const V=st.window.MinitandemViews.create({t:st.t,C,P,X:st.X,F:st.F,store:st.store,state:()=>st.state,lang:st.I.lang});
  const html=V.today({date:WED});
  assert.match(html,/<div class="empty t-empty"><p class="tt">Nothing to simply drop in to on this day\.<\/p>/);
  assert.match(html,/data-view="week">See the whole week<\/button><button type="button" class="ghost" data-view="catalog">Browse all<\/button>/);
});

// ---- weather ----
const FORECAST={updated:'2026-12-03T14:00:00Z',source:'Open-Meteo',points:[
  {id:'fribourg',name:'Fribourg',lat:46.806,lon:7.158,days:[{date:'2026-12-02',kind:'rain',code:61,tmax:4,precipMm:5,precipProb:90},{date:'2026-12-03',kind:'snow',code:77,tmin:-2.2,tmax:3.4,precipMm:0,precipProb:8},{date:'2026-12-04',kind:'snow',code:71,tmin:-6,tmax:-1,precipMm:3.2,precipProb:80}]},
  {id:'plaffeien',name:'Plaffeien',lat:46.742,lon:7.287,days:[{date:'2026-12-03',kind:'rain',code:63,tmin:-0.4,tmax:1,precipMm:0.4,precipProb:60}]},
  {id:'bulle',name:'Bulle',lat:46.619,lon:7.057,days:[{date:'2026-12-03',kind:'clear',code:0,tmax:6,precipMm:0,precipProb:0}]}]};
const json=(body,{status=200,type='application/json'}={})=>({ok:status>=200&&status<300,status,headers:{get:name=>name.toLowerCase()==='content-type'?type:null},json:async()=>typeof body==='string'?JSON.parse(body):body});
function client({flag=true,answer=()=>json(FORECAST),storage=null,now=()=>Date.parse('2026-12-03T14:05:00Z')}={}){
  const calls=[];
  const W=K.weatherClient({fetch:async(...args)=>{calls.push(args);return answer();},enabled:()=>flag,storage,now});
  return {W,calls};
}

test('weather: with the flag off no request is made and there is no line',async()=>{
  const {W,calls}=client({flag:false});
  assert.equal(await W.load(),null);
  assert.equal(calls.length,0);
  assert.equal(W.current(),null);
});

test('weather: one request per page session, same origin, no credentials; kept for 30 minutes in sessionStorage',async()=>{
  const storage=S.sessionStorage,{W,calls}=client({storage});
  const [a,b]=await Promise.all([W.load(),W.load()]);
  assert.equal(a,b);await W.load();
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'/api/v1/weather');
  assert.equal(calls[0][1].credentials,'omit');
  // A new page within 30 minutes reads the stored copy; after that it asks again.
  const again=client({storage,now:()=>Date.parse('2026-12-03T14:30:00Z')});
  assert.equal((await again.W.load()).points.length,3);assert.equal(again.calls.length,0);
  const stale=client({storage,now:()=>Date.parse('2026-12-03T14:40:00Z')});
  await stale.W.load();assert.equal(stale.calls.length,1);
});

test('weather: any other answer means no line, without an error',async()=>{
  const answers={'404':()=>json({error:'Not found'},{status:404}),'503':()=>json({error:'Unavailable',code:'weather.unavailable'},{status:503}),
    'network error':()=>{throw new TypeError('Failed to fetch');},'malformed body':()=>json('{"points":[',{}),'not JSON':()=>json('<html>',{type:'text/html'}),
    'no points':()=>json({points:[]}),'wrong shape':()=>json({points:[{id:'x',name:'X',lat:'46',lon:7,days:[{date:'2026-12-03',kind:'snow',tmax:1}]}]}),
    'unknown kind':()=>json({points:[{id:'fribourg',name:'Fribourg',lat:46.8,lon:7.16,days:[{date:'2026-12-03',kind:'hail',tmax:1}]}]})};
  for(const [name,answer] of Object.entries(answers)){
    const {W,calls}=client({answer});
    assert.equal(await W.load(),null,name);
    assert.equal(K.weatherLine(W.current(),null,'2026-12-03'),null,name);
    await W.load();assert.equal(calls.length,1,name+': not asked again at once');
  }
});

test('weather: a failure is asked about again after a minute, and a good answer then stays',async()=>{
  let time=Date.parse('2026-12-03T14:05:00Z'),up=false;
  const {W,calls}=client({now:()=>time,answer:()=>up?json(FORECAST):json({},{status:503})});
  assert.equal(await W.load(),null);
  time+=59e3;await W.load();assert.equal(calls.length,1,'within a minute: no second request');
  time+=2e3;up=true;assert.equal((await W.load()).points.length,3);assert.equal(calls.length,2);
  time+=20*60e3;await W.load();assert.equal(calls.length,2,'kept');
  time+=11*60e3;assert.equal(W.current(),null,'after 30 minutes the page no longer shows it as current');await W.load();assert.equal(calls.length,3);
});

test('weather: only the chosen town and its own forecast; no town, no neighbour, no default',()=>{
  const data=K.cleanWeather(FORECAST),town=name=>({...S.C.townCentre(name),kind:'town',name});
  assert.equal(K.weatherLine(data,null,'2026-12-03'),null,'no departure: no city is assumed');
  assert.equal(K.weatherLine(data,{kind:'geo',lat:46.806,lon:7.158},'2026-12-03'),null,'a position has no name to show');
  assert.equal(K.weatherLine(data,town('Marly'),'2026-12-03'),null,'the next town is another town');
  assert.deepEqual({...K.weatherLine(data,town('Fribourg'),'2026-12-03')},{name:'Fribourg',tmin:-2,tmax:3,kind:'snow'});
  assert.equal(K.weatherLine(data,town('Fribourg'),'2026-12-05'),null,'a date not in the answer: no line');
  assert.equal(K.weatherLine(data,town('Fribourg'),'2026-12-02').kind,'rain','found by date, whatever its position');
  assert.equal(Object.is(K.weatherLine(data,town('Plaffeien'),'2026-12-03').tmin,0),true,'-0.4 rounds to 0, not to -0');
  assert.equal(K.weatherLine(data,town('Bulle'),'2026-12-03').tmin,null,'an old answer without a minimum');
});

test('weather on the screen: temperature, town and kind; a range only with both ends; the source beside it',()=>{
  const data=K.cleanWeather(FORECAST);
  const show=(name,date,lang='en')=>{const st=loadStack({today:'2026-12-03',nowHm:'09:00',lang});if(name)st.state.near={...st.C.townCentre(name),kind:'town',name};return st.V.today({date,weather:data});};
  assert.match(show('Fribourg','2026-12-03'),/<b>−2° \/ 3°<\/b><\/span><small>Fribourg · snow<\/small>/);
  assert.match(show('Fribourg','2026-12-04'),/<b>−6° \/ −1°<\/b>/);
  assert.match(show('Bulle','2026-12-03'),/<b>max\. 6°<\/b><\/span><small>Bulle · /,'a maximum alone is called one');
  assert.match(show('Plaffeien','2026-12-03','de'),/<b>0–1°<\/b><\/span><small>Plaffeien · Regen<\/small>/);
  assert.match(show('Plaffeien','2026-12-03'),/Weather data: <a class="inline-link" href="https:\/\/open-meteo.com\/"[^>]*>Open-Meteo.com<\/a>/);
  const none=show('','2026-12-03');
  assert.ok(!/°/.test(none)&&!none.includes('open-meteo'),'no departure: no temperature, no source line');
});

test('weather changes neither the picks nor their order, on any day and with any forecast',()=>{
  const st=loadStack({today:'2026-12-25',nowHm:'09:00'});
  st.state.near={...st.C.townCentre('Plaffeien'),kind:'town',name:'Plaffeien'};
  const ids=html=>[...html.matchAll(/data-id="([^"]+)"/g)].map(m=>m[1]);
  const all=(kind,tmax)=>K.cleanWeather({points:[{id:'plaffeien',name:'Plaffeien',lat:46.742,lon:7.287,days:[0,1,2,3,4,5,6].map(n=>({date:K.addDays('2026-12-25',n),kind,tmin:0,tmax,precipMm:kind==='clear'?0:20,precipProb:kind==='clear'?0:100}))}]});
  for(let n=0;n<7;n++){
    const date=K.addDays('2026-12-25',n),none=ids(st.V.today({date}));
    assert.ok(none.length,date);
    for(const [kind,tmax] of [['rain',8],['storm',9],['snow',1],['clear',20]])assert.deepEqual(ids(st.V.today({date,weather:all(kind,tmax)})),none,date+' '+kind);
  }
  assert.ok(!('wet' in st.C.dayPicks('2026-12-25')));
});

test('the marks of a day are kept apart and can stand together; the town decides what holds here',()=>{
  const st=loadStack({today:'2026-12-25',nowHm:'09:00'}),{C}=st;
  assert.deepEqual(plain(C.dayMarks('2026-12-25')),{known:true,publicDay:{key:'christmas',scope:'canton',here:true},school:{key:'christmas',to:'2027-01-01',single:false,here:true,starts:false,ends:false}});
  assert.equal(C.dayMarks('2026-12-26','Kerzers').publicDay.here,true,'26 December: a holiday in the reformed communes');
  assert.equal(C.dayMarks('2026-12-26','Plaffeien').publicDay.here,false);
  assert.equal(C.dayMarks('2026-12-26').publicDay.here,false,'no town: only part of the canton');
  assert.equal(C.dayMarks('2026-12-08','Plaffeien').publicDay.here,true);
  assert.equal(C.dayMarks('2026-12-08','Kerzers').publicDay.here,false);
  assert.equal(C.dayMarks('2026-12-21').school.starts,true);assert.equal(C.dayMarks('2027-01-01').school.ends,true);
  assert.deepEqual(plain(C.dayMarks('2028-03-01')),{known:false,publicDay:null,school:null},'beyond the data nothing is claimed');
  const html=st.V.today({date:'2026-12-26'}),button=html.match(/<button[^>]*data-pick-day="2026-12-26"[^]*?<\/button>/)[0];
  assert.match(button,/class="t-day weekend public school"/);assert.match(button,/aria-pressed="true"/);
  assert.match(button,/weekend; [^;<]*, public holiday [^;<]*; school holidays/i,'every state is in the name');
  assert.equal((html.match(/class="t-break/g)||[]).length,7,'the line of the school holidays runs under all seven days');
  // The school holidays alone: a calm note; a school day in term: none.
  assert.match(st.V.today({date:'2026-12-29'}),/<details class="t-notice" data-notice="2026-12-29"><summary>[^]*?School holidays until 1 January/);
  const term=loadStack({today:'2026-11-17'});assert.ok(!term.V.today({date:'2026-11-17'}).includes('t-notice'));
  const beyond=loadStack({today:'2028-03-01'});const html2=beyond.V.today({date:'2028-03-01'});assert.ok(!html2.includes('t-notice')&&/t-unknown/.test(html2));
});

test('the menu: Today first, then the list, the map, Saved with its count and Daycare; the week view is not in it',()=>{
  const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const views=[...index.matchAll(/<button type="button" class="tab"[^>]*data-view="(\w+)"/g)].map(m=>m[1]);
  assert.deepEqual(views,['today','catalog','map','saved','childcare']);
  assert.match(index,/data-view="today" aria-pressed="true"><svg class="tab-icon"/);
  assert.match(index,/id="tabSaved"[^]*?<span class="tabn">0<\/span><\/button>/);
  assert.equal((index.match(/<svg class="tab-icon"/g)||[]).length,5,'every item has an icon');
  assert.equal(K.VIEWS[0],'today');assert.ok(K.VIEWS.includes('week'),'the week view stays in the app');
  // The week view goes back to Today.
  assert.match(S.V.viewTools('week',false,3),/data-view="today">[^]*Back to Today<\/button>/);
  for(const lang of ['en','de','fr'])assert.ok(S.window.MINITANDEM_STRINGS[lang]['tab.today']);
  assert.ok(!Object.values(S.window.MINITANDEM_STRINGS.de).some(v=>v.includes('ß')),'Swiss German: no sharp s');
});

test('a minimum of four months: three months do not fit, four do, and "0 years" is never called a sure fit',()=>{
  const C=catalogue([card('from4m',{min:4/12,max:1,age:'4–12 months'})]),a=C.byId.get('from4m'),at=age=>ids(C.dayPicks(WED,{age}));
  assert.equal(C.ageFit(a,3/12),false);assert.deepEqual(at(3/12),[]);
  assert.equal(C.ageFit(a,4/12),true);assert.deepEqual(at(4/12),['from4m']);
  // The whole first year, which is all the age field can say: offered, but not marked as fitting.
  assert.equal(C.ageSure(a,0),false);
});
