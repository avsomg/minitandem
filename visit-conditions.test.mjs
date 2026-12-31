// The explicit first-visit conditions (planning.js visitConditions): single visits, deadlines, places to check. Made-up cards only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {catalogueData, placePage} from './public-pages.mjs';
import {languageLayer} from './place-languages.mjs';

const LANGS=['en','de','fr'];
const card=(id,extra={})=>({id,name:id,town:'Testdorf',region:'sense',status:'active',events:[],days:[4],min:null,max:null,languages:[],category:'play',format:'group',
  priceKind:'free',parent:'yes',notes:[],sources:[],contacts:[],practical:{},checked:'2027-01-01',reviewAfter:'2027-12-31',address:'',intro:'',schedule:'Thu 15:00–16:00',price:'',age:'',...extra});
const facts=values=>Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{value}]));
const BY='Registration required by 24 February 2027.';
const slot=(date,start,by,time)=>({date,start,by,time});
// Two sessions on one day with a rule each, and a third the list does not name.
const twice=(extra={})=>card('twice',{format:'event',category:'events',days:[],schedule:'Published dates',
  events:[{date:'2027-01-14',start:'09:00',end:'10:00'},{date:'2027-01-14',start:'15:00',end:'16:00'},{date:'2027-01-21',start:'09:00',end:'10:00'}],
  practical:facts({booking:true,deadline:{sessions:[slot('2027-01-14','09:00','2027-01-12',null),slot('2027-01-14','15:00','2027-01-14','12:00')]}}),...extra});
function stack(activities,{today='2027-01-13',now='08:00',lang='en'}={}){
  const S=loadStack({today,nowHm:now,lang});
  const C=S.K.create({activities,regions:{sense:'Sense'},planning:S.P,clock:{today:()=>today,nowHm:()=>now},t:S.t,
    holidays:{coversFrom:'2026-09-01',coversUntil:'2027-12-31',school:[],publicHolidays:[]}});
  const V=S.window.MinitandemViews.create({t:S.t,C,P:S.P,X:S.X,F:S.F,store:S.store,state:()=>S.state,lang:S.I.lang});
  return {...S,C,V,said:(key,values)=>V.esc(S.t(key,values))};
}
const everything={limit:Infinity,only:()=>true};
const ids=r=>Array.from(r.picks,p=>p.card.id);
const plain=value=>JSON.parse(JSON.stringify(value));
const notice=html=>html.match(/<div class="d-note"[\s\S]*?<\/div>/)?.[0]??'';

test('six independent nullable facts: nothing is concluded from price, membership, booking or trial',()=>{
  const {P}=loadStack(),read=a=>plain(P.visitConditions(a)),none={singleVisit:null,booking:null,deadline:null,commitment:null,trial:null,checkPlaces:null};
  assert.deepEqual(read(card('empty')),none);
  assert.deepEqual(read(card('priced',{priceKind:'year',price:'CHF 120 Club membership contribution'})),none);
  assert.deepEqual(read(card('no-booking',{practical:facts({booking:false,trial:false,commitment:false})})),{...none,booking:false,trial:false,commitment:false});
  assert.deepEqual(read(card('single',{practical:facts({singleVisit:false,checkPlaces:true})})),{...none,singleVisit:false,checkPlaces:true});
  assert.deepEqual(read(card('junk',{practical:facts({singleVisit:'yes',checkPlaces:1})})),none);
});

test('a deadline needs booking and one exact shape; only an absent key lets the two sentences count',()=>{
  const {P}=loadStack(),due=(value,booking=true,text='',events=[{date:'2027-01-14',start:'09:00'}])=>plain(P.visitConditions(card('a',{events,practical:{booking:{value:booking,text},deadline:{value}}})).deadline);
  assert.deepEqual(due({date:'2027-02-24'}),{date:'2027-02-24'});
  assert.deepEqual(due({hours:999}),{hours:999});
  const good=slot('2027-01-14','09:00','2027-01-13','18:00');
  assert.deepEqual(due({sessions:[good]}),{sessions:[good]});
  for(const value of [null,{},{date:'2027-02-31'},{hours:0},{hours:1000},{hours:1.5},{hours:'24'},{date:'2027-02-24',hours:2},{sessions:[]},
    {sessions:[good,good]},{sessions:[{...good,start:'9:00'}]},{sessions:[{...good,time:''}]},{sessions:[{...good,by:'2027-01-15'}]},{sessions:[good,{...good,start:'15:00',extra:1}]}])
    assert.equal(due(value),null,JSON.stringify(value));
  // A rule counts only for exactly one date of the card with its day and start; the list is in order.
  const events=[{date:'2027-01-14',start:'09:00'},{date:'2027-01-14',start:'15:00'}],later={...good,start:'15:00'};
  assert.deepEqual(due({sessions:[good,later]},true,'',events),{sessions:[good,later]});
  assert.equal(due({sessions:[later,good]},true,'',events),null,'unordered');
  assert.deepEqual(due({sessions:[good,later]}),{sessions:[good]},'no date for the second rule');
  for(const none of [[],[{date:'2027-01-14',start:'10:00'}],[{date:'2027-01-15',start:'09:00'}],[events[0],events[0]]])
    assert.equal(due({sessions:[good]},true,'',none),null,JSON.stringify(none));
  for(const booking of [false,null])assert.equal(due({date:'2027-02-24'},booking),null);
  assert.equal(due(null,true,BY),null,'an explicit null suppresses the sentence');
  const legacy=card('legacy',{practical:{booking:{value:true,text:BY}}});
  assert.deepEqual(plain(P.visitConditions(legacy).deadline),{date:'2027-02-24',derived:true});
  assert.deepEqual(plain(P.bookingDeadline(legacy)),{date:'2027-02-24'});
});

test('an explicit fixed day includes that day; explicit hours count back from the start',()=>{
  const at=(value,today,now)=>{const a=twice({practical:facts({booking:true,deadline:value})});return stack([a],{today,now}).C.tooLate(a,'2027-01-21','09:00');};
  assert.equal(at({date:'2027-01-18'},'2027-01-18','23:59'),false);
  assert.equal(at({date:'2027-01-18'},'2027-01-19','00:00'),true);
  assert.equal(at({hours:24},'2027-01-20','09:00'),false);
  assert.equal(at({hours:24},'2027-01-20','09:01'),true);
});

test('two sessions of one day:each closes at its own time, an unnamed one never, and the later stays on offer',()=>{
  const a=twice(),at=(today,now)=>stack([a],{today,now});
  const early=at('2027-01-12','23:59').C;
  assert.equal(early.tooLate(a,'2027-01-14','09:00'),false,'no time given: the whole day counts');
  assert.equal(at('2027-01-13','00:00').C.tooLate(a,'2027-01-14','09:00'),true);
  assert.equal(at('2027-01-14','12:00').C.tooLate(a,'2027-01-14','15:00'),false);
  const late=at('2027-01-14','12:01');
  assert.equal(late.C.tooLate(a,'2027-01-14','15:00'),true);
  assert.equal(late.C.tooLate(a,'2027-01-21','09:00'),false);
  assert.equal(late.C.deadlinePassed(a),false);
  assert.deepEqual(ids(late.C.dayPicks('2027-01-21',everything)),['twice']);
  const between=at('2027-01-13','08:00'),picks=between.C.dayPicks('2027-01-14',everything).picks;
  assert.equal(picks[0].event.start,'15:00');
});

test('the passed and the open session are both named with day and clock, in every language',()=>{
  for(const lang of LANGS){
    const a=twice(),S=stack([a],{lang}),date=S.F.shortDate('2027-01-14');
    const passed=S.said('row.sessionLate',{date,start:'09:00'}),open=S.said('row.sessionByTime',{date,start:'15:00',by:date,time:'12:00'});
    for(const [where,html] of [['row',S.V.row(a)],['detail',S.V.detail(a,{date:'2027-01-14'})],['today',S.V.today({date:'2027-01-14'})]])
      for(const text of [passed,open])assert.ok(html.includes(text),`${lang} ${where}: ${text}`);
    assert.ok(S.V.today({date:'2027-01-13'}).includes(open),lang+': the short row of tomorrow');
    assert.ok(!notice(S.V.detail(a,{date:'2027-01-14'})).includes(S.said('row.deadlinePassed')),lang+': the day is not closed');
  }
});

test('when every named session of a day has passed, the next open one follows',()=>{
  const a=twice(),S=stack([a],{today:'2027-01-14',now:'12:01'}),row=S.V.row(a);
  assert.ok(row.includes(S.said('row.sessionLate',{date:S.F.shortDate('2027-01-14'),start:'15:00'})));
  assert.ok(row.includes(S.said('row.sessionBook',{date:S.F.shortDate('2027-01-21'),start:'09:00'})));
});

test('hours ahead with two starts on a day: the passed and the open one are told apart, otherwise the general words stay',()=>{
  const dated=card('dated',{format:'event',category:'events',days:[],schedule:'Published dates',practical:facts({booking:true,deadline:{hours:24}}),
    events:[{date:'2027-01-14',start:'09:00',end:'10:00'},{date:'2027-01-14',start:'14:30',end:'15:30'},{date:'2027-01-21',start:'09:00',end:'10:00'}]});
  const weekly=card('weekly',{schedule:'Thu 09:00–10:00, 14:30–16:00',practical:facts({booking:true,deadline:{hours:24}})});
  for(const lang of LANGS)for(const a of [dated,weekly]){
    const S=stack([a],{now:'09:01',lang}),date=S.F.shortDate('2027-01-14'),label=lang+' '+a.id;
    const passed=S.said('row.sessionLate',{date,start:'09:00'}),open=S.said('row.sessionAhead',{date,start:'14:30',n:24});
    for(const [where,html] of [['row',S.V.row(a)],['detail',S.V.detail(a,{date:'2027-01-14'})],['today',S.V.today({date:'2027-01-14'})]])
      for(const text of [passed,open])assert.ok(html.includes(text),`${label} ${where}: ${text}`);
    const early=stack([a],{now:'08:00',lang}),row=early.V.row(a);
    assert.ok(row.includes(early.said('row.registerAhead',{n:24})),label);
    assert.ok(!row.includes(early.said('row.sessionAhead',{date,start:'14:30',n:24})),label);
  }
  const S=stack([dated,weekly],{now:'09:01'});
  assert.deepEqual(Array.from(S.C.sessionRules(dated,'2027-01-21')),[],'another date is not paired with these starts');
  assert.deepEqual(Array.from(S.C.sessionRules(weekly,'2027-01-13')),[],'no weekly hours on a Wednesday');
});

test('older wording gives a condition only when the whole sentence says it, and an explicit key, also null, wins',()=>{
  const {P}=loadStack(),SINGLE='Free single visit',PLACES='Availability changes, so please check the registration page for current places in both levels.';
  const commitment=(extra={})=>({value:false,text:SINGLE,checked:'2027-01-01',source:'https://example.org/a',...extra});
  const old=card('old',{practical:{commitment:commitment()},notes:['MINIS was full when last checked. '+PLACES]});
  assert.equal(P.visitConditions(old).singleVisit,true);
  assert.equal(P.visitConditions(old).checkPlaces,true);
  assert.deepEqual(Array.from(P.derivedConditions(old)),['singleVisit','checkPlaces']);
  for(const text of ["Drop-in attendance; donation at the family's discretion",'Separate free sessions','Individual sessions, no course to buy','Individual sessions, no need to buy a course','Free standalone session'])
    assert.equal(P.visitConditions(card('a',{practical:{commitment:commitment({text})}})).singleVisit,true,text);
  for(const value of [null,false]){
    const explicit=card('explicit',{notes:old.notes,practical:{commitment:commitment(),singleVisit:{value},checkPlaces:{value}}});
    assert.equal(P.visitConditions(explicit).singleVisit,value);
    assert.equal(P.visitConditions(explicit).checkPlaces,value);
    assert.equal(P.derivedConditions(explicit).length,0);
  }
  for(const near of [{value:true},{value:null},{text:SINGLE+'.'},{text:'No free single visit'},{text:'Single ticket'},{checked:''},{source:''},{source:'flyer'}])
    assert.equal(P.visitConditions(card('near',{practical:{commitment:commitment(near)}})).singleVisit,null,JSON.stringify(near));
  for(const note of [PLACES.replace('in both levels','in one level'),PLACES+' Ask us.','Availability changes.','Places are limited.'])
    assert.equal(P.visitConditions(card('near',{notes:[note]})).checkPlaces,null,note);
  const [one,two]=catalogueData([old,card('plain')],{sense:'Sense'},{date:'2027-01-13',revision:'r'}).cards;
  assert.deepEqual(plain(one.visitConditionsDerived),['singleVisit','checkPlaces']);
  assert.ok(!('visitConditionsDerived' in two));
});

test('a single visit is marked beside booking; advice read from older wording is not put in the organiser’s mouth',()=>{
  const commitment={value:false,text:'Free single visit',checked:'2027-01-01',source:'https://example.org/a'};
  const open=card('open',{practical:{...facts({booking:true}),commitment},notes:['Availability is shown per age group and can change, so check the page for the group you want.']});
  const year=card('year',{priceKind:'year',practical:{commitment}}),course=card('course',{priceKind:'course',practical:{commitment}});
  for(const lang of LANGS){
    const S=stack([open,year,course],{lang}),row=S.V.row(open),first=notice(S.V.detail(open));
    assert.ok(row.includes(S.said('row.singleVisit')),lang);
    assert.ok(row.includes(S.said('row.book')),lang+': booking stays');
    assert.ok(first.includes(S.said('first.checkPlacesNote')),lang);
    assert.ok(!first.includes(S.said('first.checkPlacesMore')),lang);
    assert.ok(!S.V.row(year).includes(S.said('row.singleVisit')),lang);
    assert.ok(S.F.accessText(year).includes(S.F.yearText(year).trim()),lang+': the year’s fee is still said');
    assert.ok(!S.V.row(course).includes(S.said('row.singleVisit')),lang);
  }
});

const firstScreen=html=>html.split('class="visit-first"')[0];
const count=(html,text)=>html.split(text).length-1;

test('a possible single visit is said once on the first screen, with or without booking, and in the full Today pick',()=>{
  const booked=card('booked',{practical:facts({singleVisit:true,booking:true})}),free=card('free',{practical:facts({singleVisit:true,booking:false})});
  const museum=card('museum',{format:'self',category:'culture',practical:facts({singleVisit:true})});
  for(const lang of LANGS){
    const S=stack([booked,free,museum],{lang}),hint=S.said('row.singleVisit');
    for(const a of [booked,free,museum])assert.equal(count(firstScreen(S.V.detail(a)),hint),1,`${lang} ${a.id}`);
    assert.ok(notice(S.V.detail(booked)).includes(S.said('first.book')),lang+': booking stays visible');
    assert.ok(firstScreen(S.V.detail(free)).includes(S.said('row.noBooking')),lang);
    const today=stack([free],{lang});
    assert.ok(today.V.today({date:'2027-01-14'}).includes(today.said('row.singleVisit')),lang);
  }
});

test('no single-visit hint when unknown, full, expired, or under a stronger warning',()=>{
  const yes=facts({singleVisit:true});
  const cards=[card('unknown',{practical:facts({booking:true})}),
    card('full',{practical:yes,notes:['The group is currently full for the season and registrations are closed.']}),
    card('expired',{practical:yes,scheduleValidThrough:'2027-01-01'}),
    card('risk',{practical:{...yes,warnings:['The hall is under renovation.']}})];
  for(const lang of LANGS){
    const S=stack(cards,{lang});
    for(const a of cards)assert.ok(!firstScreen(S.V.detail(a)).includes(S.said('row.singleVisit')),`${lang} ${a.id}`);
  }
});

test('single visits ruled out: no unasked suggestion, said plainly, and a trial still counts',()=>{
  const no=card('no',{practical:facts({singleVisit:false,booking:false})}),trial=card('trial',{practical:facts({singleVisit:false,booking:false,trial:true})});
  const bound=card('bound',{practical:facts({singleVisit:true,trial:true,commitment:true})});
  for(const lang of LANGS){
    const S=stack([no,trial,bound],{lang});
    assert.deepEqual(ids(S.C.dayPicks('2027-01-14',everything)),['trial'],lang);
    assert.equal(S.P.access(no),'free');
    assert.equal(S.P.admission(bound),'course','a commitment is not overridden');
    assert.equal(S.C.filter(S.K.defaultFilters()).length,3,'the list keeps every card');
    const row=S.V.row(no),detail=S.V.detail(no);
    for(const html of [row,detail]){
      assert.ok(html.includes(S.said('row.noSingle'))||html.includes(S.said('first.noSingle')),lang);
      assert.ok(!html.includes(S.said('row.noBooking')),lang);
    }
    assert.ok(notice(detail).includes(S.said('first.noSingle')),lang);
    assert.ok(S.V.row(trial).includes(S.said('row.noSingleTrial')),lang);
  }
});

test('an explicit single visit overrides the year and enrolment guesses, never a full group',()=>{
  const form={booking:{value:true,text:'Enrolment is done with a form, one form per child, returned to the office.'}};
  const year=card('year',{priceKind:'year',practical:facts({singleVisit:true})}),enrol=card('enrol',{priceKind:'unknown',practical:{...form,...facts({singleVisit:true})}});
  const full=card('full',{priceKind:'year',practical:facts({singleVisit:true}),notes:['The group is currently full for the season and registrations are closed.']});
  const guess=card('guess',{priceKind:'year'}),S=stack([year,enrol,full,guess]);
  assert.deepEqual(ids(S.C.dayPicks('2027-01-14',everything)).sort(),['enrol','year']);
  assert.equal(S.P.enrolmentGate(enrol),'');
  assert.ok(!S.V.detail(year).includes(S.said('price.year')));
});

test('places to check is a visible warning with or without booking, and never a claim of free places',()=>{
  for(const lang of LANGS)for(const extra of [{booking:false},{booking:true},{trial:true},{}]){
    const a=card('check',{practical:facts({...extra,checkPlaces:true})}),S=stack([a],{lang}),label=lang+JSON.stringify(extra);
    assert.ok(S.V.row(a).includes(S.said('row.checkPlaces')),label);
    assert.ok(notice(S.V.detail(a)).match(new RegExp([S.said('first.checkPlaces'),S.said('first.checkPlacesNote')].join('|'))),label);
    assert.ok(S.F.accessText(a).includes(S.t('admission.checkPlaces')),label);
  }
});

test('a course row asks for a place once; the payment condition stays and other rows keep the warning',()=>{
  const course=card('course',{practical:facts({commitment:true,checkPlaces:true})}),plainCourse=card('plain-course',{priceKind:'course',practical:facts({checkPlaces:true})});
  const open=card('open',{practical:facts({booking:true,checkPlaces:true})});
  for(const lang of LANGS){
    const S=stack([course,plainCourse,open],{lang}),places=S.said('row.checkPlaces');
    for(const [a,key] of [[course,'row.term'],[plainCourse,'row.course']]){
      const row=S.V.row(a);
      assert.equal(count(row,S.said(key)),1,`${lang} ${a.id}`);
      assert.ok(!row.includes(places),`${lang} ${a.id}`);
    }
    assert.equal(count(S.V.row(open),places),1,lang);
  }
});

test('the table layout keeps the booking question and leaves out what its columns already say',()=>{
  const unknown=card('unknown',{priceKind:'unknown'});
  for(const lang of LANGS){
    const S=stack([unknown],{lang}),row=S.V.row(unknown);
    assert.ok(row.includes(`<span class="r-mark ask r-desk">${S.said('row.ask',{what:S.t('ask.booking')})}</span>`),lang);
    assert.ok(row.includes('<span class="r-mark ask r-narrow">'),lang);
  }
});

test('the public page shows the verified copy of the new facts under their own labels',()=>{
  const a=card('page',{practical:{booking:{value:true},singleVisit:{value:false,text:'No single lessons.'},checkPlaces:{value:true,text:'Ask for places.'},
    deadline:{value:{hours:24},text:'Register a day ahead.'}},research:{findings:[],remaining:[]}});
  for(const lang of LANGS){
    const {t}=languageLayer(lang),html=placePage(a,{sense:'Sense'},'2027-01-13',lang,{shown:x=>x,fallback:()=>false},{});
    for(const key of ['singleVisit','checkPlaces','deadline'])assert.ok(html.includes(`<dt>${t('practical.'+key).replace(/'/g,'&#39;')}</dt>`),lang+' '+key);
  }
});

test('catalogue.json: structured values for every card, nulls when unknown, no raw text and no past session rules',()=>{
  const a=twice({practical:{booking:{value:true,text:'Call 026 000 00 00 or mail someone@example.org'},
    deadline:{value:{sessions:[slot('2027-01-07','09:00','2027-01-06',null),slot('2027-01-14','09:00','2027-01-12',null)]},text:'private words',source:'https://example.org/x'}}});
  const [one,two]=catalogueData([a,card('empty')],{sense:'Sense'},{date:'2027-01-13',revision:'r'}).cards;
  assert.deepEqual(plain(one.visitConditions),{singleVisit:null,booking:true,deadline:{sessions:[slot('2027-01-14','09:00','2027-01-12',null)]},commitment:null,trial:null,checkPlaces:null});
  assert.deepEqual(plain(two.visitConditions),{singleVisit:null,booking:null,deadline:null,commitment:null,trial:null,checkPlaces:null});
  assert.ok(!/026 000|example\.org|private words/.test(JSON.stringify(one.visitConditions)));
});
