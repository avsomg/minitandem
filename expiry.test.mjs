// Published dates run out while a release stays live. The same files are read here before and after the date boundary, without a rebuild:
// the app stops advising a visit by itself, and the static files never did. Found by the audit of 25 December 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadStack} from './test-support.mjs';
import {languageLayer} from './place-languages.mjs';
import {generatePublicPages} from './public-pages.mjs';
import {pointedDays,shownUntil,summaryProblems} from './editorial/summary-contract.mjs';

const BUILD='2026-12-15';
const stack=(today,lang='en')=>loadStack({today,lang,summaries:true});
// The playgroup in Plaffeien as it stood until 29 December 2026, when its page got the dates of 2027: 16 December was the last date and the short
// text pointed to it. Kept here so that these checks do not hang on what the organiser publishes next.
const PLAFFEIEN='krabbel-plaffeien';
function lastDateOf2026(s){
  const card=s.byId.get(PLAFFEIEN);
  for(const a of new Set([card,card.english||card])){a.events=a.events.filter(e=>e.date==='2026-12-16');assert.equal(a.events.length,1);a.scheduleValidThrough='2026-12-16';}
  const summary={kind:'Monthly parent-and-baby meetup',when:'One Wednesday a month, 09:00–11:00',price:'Free',priceNote:null,age:'Up to about 4 years',verdict:'Just come on 16 December, 09:00–11:00; no registration.',action:'go',good:['Held during school holidays too.'],ask:['How many families come to a session?'],until:'2026-12-16'};
  for(const a of new Set([card,card.english||card]))a.summary=summary;
  s.window.MINITANDEM_SUMMARIES={...s.window.MINITANDEM_SUMMARIES,[PLAFFEIEN]:summary};
  return s;
}
const noticeOf=html=>[...html.matchAll(/<div class="d-note" role="note">.*?<p>(.*?)<\/p>/gs)].map(m=>m[1].replace(/<[^>]+>/g,''));

test('a day named without a year, in a list or as a number is read; history and the start of a range are not',()=>{
  const days=(verdict,rest={})=>pointedDays({verdict,when:null,good:[],...rest},'2026-12-02');
  assert.deepEqual(days('Two sessions left: 9 and 16 December.'),['2026-12-09','2026-12-16']);
  assert.deepEqual(days('Next session Sunday 13 December, then none until 10 January.'),['2026-12-13','2027-01-10']);
  assert.deepEqual(days('First listed session: Sunday 06.12.2026, 09:00.'),['2026-12-06']);
  assert.deepEqual(days('The booking page showed an error on 10 November 2026.'),[]);
  assert.deepEqual(days('Ask first.',{when:'Fridays, 28 Aug–18 Dec 2026'}),['2026-12-18']);
  assert.deepEqual(days('Ask first.',{when:'Listed Sundays, 06.12.2026–21.03.2027'}),['2027-03-21']);
  assert.deepEqual(days('Ask first.',{good:['Dates seen on 4 December.','Fridays; next 11 December.']}),['2026-12-11']);
});
test('a summary is shown until the first day it points to, and a new one may not outlive that day',()=>{
  const card={id:'x',events:[{date:'2027-01-10'},{date:'2027-03-21'}],scheduleValidThrough:'2027-03-21',notes:['Session on 13 December 2026']};
  const summary={kind:'Play',when:'Sundays',price:null,priceNote:null,age:null,verdict:'Next session 13 December.',action:'go',good:['Bring shoes.'],ask:[],until:'2027-03-21'};
  assert.equal(shownUntil(summary,card,'2026-12-07'),'2026-12-13');
  assert.equal(shownUntil({...summary,verdict:'Just come.',until:null},card,'2026-12-07'),'2027-03-21');
  assert.match(summaryProblems(summary,card,{today:'2026-12-07'}).join(),/point to 2026-12-13, but until is 2027-03-21/);
  assert.deepEqual(summaryProblems(summary,card),[],'an approved one stays valid and is cut off instead');
  assert.deepEqual(summaryProblems({...summary,verdict:'Just come.'},card,{today:'2026-12-07'}),[]);
});
// The one notice of a card whose dates or confirmed hours are behind us; the second kind names the last confirmed day.
const endLines=(s,a)=>[s.t('warning.datesPassed'),...(a.scheduleValidThrough?[s.t('first.hours')+' '+s.t('first.hoursMore',{date:s.F.dateLabel(a.scheduleValidThrough)})]:[])];
test('hours confirmed only up to a day are not a closure: the pool of Murten on 4 January 2027 names the day and keeps its rules',()=>{
  for(const lang of ['en','de','fr']){
    const s=stack('2027-01-04',lang),a=s.records.find(a=>a.id==='murten-family-pool');
    if(a.scheduleValidThrough!=='2027-01-03')return; // The editors may confirm later hours: then there is nothing to say here.
    const own=languageLayer(lang).cards(s.records).shown(a),html=s.V.detail(own),row=s.V.rows([own]),esc=s.V.esc;
    assert.ok(html.includes(esc(s.t('first.hoursMore',{date:s.F.dateLabel('2027-01-03')}))),lang);
    assert.ok(html.includes(esc(s.F.accessText(a)))||html.includes(esc(s.t('practical.booking'))),lang+': how one gets in');
    const rule=s.P.entryRules(own);
    assert.equal(rule.length,1);assert.match(rule[0],/06:00.*08:00/,lang+': the rule of Tuesday morning');assert.ok(rule[0].length<160&&!rule[0].includes('09:30'),lang+': the rule, not the whole timetable: '+rule[0]);
    assert.ok(html.includes(esc(s.F.ruleText(rule[0]))),lang);
    assert.ok(row.includes(esc(s.t('row.ended',{date:s.F.shortDate('2027-01-03')}))),lang+': the list');
    assert.ok(!html.includes(esc(s.t('card.todayClosed'))),lang+': no closure is claimed');
    assert.ok(!s.C.repeatsOn(a,'2027-01-05'),lang+': nor is a later day promised');
  }
});
for(const lang of ['en','de','fr'])test(`${lang}: after the last date no card invites, before it the card is as written`,()=>{
  const before=stack(BUILD,lang),after=stack('2026-12-25',lang),later=stack('2027-04-01',lang);
  const card=(s,id)=>s.records.find(a=>a.id===id),detail=(s,id)=>s.V.detail(card(s,id));
  assert.equal(before.C.isOver(card(before,'krabbel-plaffeien')),false);
  assert.deepEqual(noticeOf(detail(before,'krabbel-plaffeien')),[],'nothing stands against the visit');
  for(const s of [after,later]){
    const over=s.records.filter(a=>!s.C.isArchive(a)&&s.C.isOver(a));
    assert.ok(over.length>10);
    for(const a of over){
      const notices=noticeOf(s.V.detail(a));
      assert.equal(notices.length,1,a.id);
      // Run-out weekly hours give way to a closure the catalogue confirms for this day (expired-closure.test.mjs: only one printed with its year).
      if(!a.events.length&&a.scheduleValidThrough&&s.C.closedToday(a))assert.equal(notices[0],s.V.esc(s.t('card.todayClosed'))+' '+s.V.esc(s.t('first.hoursMore',{date:s.F.dateLabel(a.scheduleValidThrough)})),a.id);
      else assert.ok(endLines(s,a).some(text=>notices[0].startsWith(s.V.esc(text))),`${a.id}: ${JSON.stringify(notices)}`);
      assert.ok(!s.V.rows([a]).includes(s.t('row.noBooking')),a.id);
    }
  }
  // MiniMove: the season runs to March, the short text named a December Sunday; the app gives the next date itself.
  const mini=detail(after,'minimove-schonberg');
  assert.ok(mini.includes(after.V.esc(after.F.capital(after.F.dayLong('2027-01-10')))));
  assert.equal(after.C.upcoming(card(after,'minimove-schonberg'))[0].date,'2027-01-10');
});
test('the static files of one release: the same dates in HTML, JSON and JSON-LD, marked with their day, and no advice that expires',t=>{
  const {window,records}=stack(BUILD),output=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-expiry-'));
  t.after(()=>fs.rmSync(output,{recursive:true,force:true}));
  generatePublicPages(records,window.CATALOG_REGIONS,output,BUILD,{revision:'r',summaries:window.MINITANDEM_SUMMARIES});
  const catalogue=JSON.parse(fs.readFileSync(path.join(output,'catalogue.json'),'utf8'));
  assert.equal(catalogue.about.generated,BUILD);assert.match(catalogue.about.note,/snapshot/);
  let dated=0;
  for(const entry of catalogue.cards){
    const s=window.MINITANDEM_SUMMARIES[entry.id];
    if(s?.until){assert.ok(!('verdict' in entry.summary)&&!('action' in entry.summary),entry.id);assert.doesNotMatch(JSON.stringify(entry.summary),/\b\d{1,2} (?:Dec|Jan)/,entry.id);}
    for(const file of ['index.html','de/index.html','fr/index.html']){
      const html=fs.readFileSync(path.join(output,'places',entry.id,file),'utf8');
      const listed=[...(html.match(/<ul class="public-dates">.*?<\/ul>/)?.[0]||'').matchAll(/datetime="([^"]+)"/g)].map(m=>m[1]);
      const events=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])['@graph'].filter(x=>x['@type']==='Event').map(x=>x.startDate.slice(0,10));
      assert.deepEqual(listed,entry.sessions.map(e=>e.date),entry.id);assert.deepEqual(events,listed.slice(0,10),entry.id);
      if(!listed.length)continue;
      dated++;assert.ok(html.includes(`<time datetime="${BUILD}">`),entry.id+' says of which day its dates are');
    }
  }
  assert.ok(dated>30);
});

for(const lang of ['en','de','fr'])test(`${lang}: on the last day the advice ends with the session, by the clock of Zurich, and what is still to come stays`,()=>{
  const at=(today,nowHm)=>{const s=lastDateOf2026(loadStack({today,nowHm,lang,summaries:true}));return {...s,html:id=>s.V.detail(s.byId.get(id)),line:id=>s.V.rows([s.byId.get(id)])};};
  const summary=(s,id)=>s.V.esc(s.window.MINITANDEM_SUMMARIES[id].verdict);
  const PL='krabbel-plaffeien',MM='minimove-schonberg';
  for(const time of ['08:00','10:30']){const s=at('2026-12-16',time);assert.equal(s.C.isOver(s.byId.get(PL)),false,time);assert.ok(s.html(PL).includes(summary(s,PL)),time);}
  const late=at('2026-12-16','19:00'),card=late.byId.get(PL);
  assert.equal(late.C.isOver(card),true);assert.equal(late.C.statusOf(card),'check');
  assert.ok(!late.html(PL).includes(summary(late,PL)));
  assert.equal(noticeOf(late.html(PL)).length,1);assert.ok(endLines(late,card).some(text=>noticeOf(late.html(PL))[0].startsWith(late.V.esc(text))));
  assert.ok(!late.line(PL).includes(late.t('row.noBooking')));
  // MiniMove at 19:00: the session of the 13th is over, those from January are not.
  const early=at('2026-12-13','10:00'),mini=at('2026-12-13','19:00'),move=mini.byId.get(MM);
  assert.ok(early.html(MM).includes(summary(early,MM)));
  assert.ok(!mini.html(MM).includes(summary(mini,MM)));
  assert.equal(mini.C.isOver(move),false);assert.equal(mini.C.upcoming(move)[0].date,'2027-01-10');
  assert.ok(mini.html(MM).includes(mini.V.esc(mini.F.capital(mini.F.dayLong('2027-01-10')))));
});
test('the last day of weekly hours ends with the hours; a session without an end stays for its day',()=>{
  const s=loadStack(),base={name:'X',town:'Bulle',region:'gruyere',status:'active',min:null,max:null,languages:[],category:'play',format:'group',priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-12-01',address:'',price:'',age:''};
  const over=(card,nowHm)=>s.K.create({activities:[card],regions:{gruyere:''},planning:s.P,holidays:s.window.MINITANDEM_HOLIDAYS,clock:{today:()=>'2026-12-16',nowHm:()=>nowHm}}).isOver(card);
  const weekly={...base,id:'w',events:[],days:[3],schedule:'Wed 09:00–11:00',scheduleValidThrough:'2026-12-16'};
  assert.equal(over(weekly,'10:00'),false);assert.equal(over(weekly,'19:00'),true);
  const open={...base,id:'o',events:[{date:'2026-12-16',start:'09:00'}],days:[],schedule:''};
  assert.equal(over(open,'19:00'),false,'nobody published when it ends');
});
// Found by the independent check of b743e8a: in the minute of the end the clock said "over" while the filters still offered the session.
test('a session is over from the minute it ends, by one rule in every view',()=>{
  for(const [id,date,times] of [['krabbel-plaffeien','2026-12-16',['10:59','11:00','11:01']],['minimove-schonberg','2026-12-13',['11:29','11:30','11:31']]])times.forEach((nowHm,i)=>{
    const s=lastDateOf2026(loadStack({today:date,nowHm,summaries:true})),a=s.byId.get(id),on=i===0,where=`${id} ${nowHm}`,e=a.events.find(x=>x.date===date);
    assert.equal(e.end,times[1]);
    assert.equal(s.K.timing([{start:e.start,end:e.end}],nowHm).state,on?'open':'over',where);
    assert.equal(s.C.inFuture(e),on,where+' inFuture');
    assert.equal(s.C.upcoming(a).includes(e),on,where);assert.equal(s.C.past(a).includes(e),!on,where);
    assert.equal(Boolean(s.C.whenInfo(a,{when:'today',days:new Set()})),on,where+' day filter');
    assert.equal(s.P.matchesWhen(a,'today',date,nowHm),on,where+' matchesWhen');
    assert.equal(s.C.week([a],s.K.defaultFilters())[0].sessions.length,on?1:0,where+' week');
    assert.equal(s.C.doneToday(a),!on,where);assert.equal(s.C.isOver(a),!on&&id==='krabbel-plaffeien',where);
    assert.equal(s.V.detail(a).includes(s.V.esc(s.window.MINITANDEM_SUMMARIES[id].verdict)),on,where+' advice');
  });
});
test('no published end, or an end at midnight: the session lasts for its day; weekly hours end on their minute',()=>{
  const s=loadStack(),base={name:'X',town:'Bulle',region:'gruyere',status:'active',min:null,max:null,languages:[],category:'play',format:'group',priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-12-01',address:'',price:'',age:''};
  const at=(card,nowHm)=>s.K.create({activities:[card],regions:{gruyere:''},planning:s.P,holidays:s.window.MINITANDEM_HOLIDAYS,clock:{today:()=>'2026-12-16',nowHm:()=>nowHm}});
  for(const end of [undefined,'','00:00'])for(const nowHm of ['08:59','09:00','23:59']){
    const card={...base,id:'o',events:[{date:'2026-12-16',start:'09:00',end}],days:[],schedule:''},C=at(card,nowHm);
    assert.equal(C.inFuture(card.events[0]),true,`${end} ${nowHm}`);assert.equal(C.isOver(card),false);assert.equal(s.P.matchesWhen(card,'today','2026-12-16',nowHm),true);
  }
  const weekly={...base,id:'w',events:[],days:[3],schedule:'Wed 09:00–11:00',scheduleValidThrough:'2026-12-16'};
  for(const [nowHm,over] of [['10:59',false],['11:00',true],['11:01',true]])assert.equal(at(weekly,nowHm).isOver(weekly),over,nowHm);
});
test('the one rule: over from the minute of the end, never without a known end',()=>{
  const {P}=loadStack();
  for(const [end,now,over] of [['11:00','10:59',false],['11:00','11:00',true],['11:00','11:01',true],['9:30','10:00',true],['','23:59',false],[undefined,'23:59',false],['00:00','23:59',false],['24:00','23:59',false]])assert.equal(P.ended(end,now),over,`${end} ${now}`);
});
