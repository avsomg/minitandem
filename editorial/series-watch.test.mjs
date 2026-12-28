// Series watch through the real discovery run (discover in discover-events.mjs), on invented feeds only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {discover} from './discover-events.mjs';
import {readSeriesLinks,seriesLink,validateSeriesLinks} from './calendar-series.mjs';
import {calendarEvidence} from './calendar-evidence.mjs';
import {snapshot} from './evidence.mjs';
import {independent} from './series-watch.mjs';

const provider='https://tockify.com/example',feedUrl='https://tockify.com/api/feeds/ics/example',cal='cal1';
const feed={id:'aef',url:feedUrl,hosts:['tockify.com'],seriesWatch:{provider,eventUid:'TKF/{calendar}/{series}/'}};
const T='Café Parents-Enfants à Marly',P='Marly pour tous, Rte des Ecoles 32, 1723 Marly';
const shift=(day,days)=>new Date(Date.parse(day+'T12:00:00Z')+days*864e5).toISOString().slice(0,10);
const jan=i=>shift('2027-01-06',7*i),week=i=>shift('2027-02-03',7*i);
const ev=(series,i,o={})=>({series,i,title:T,location:P,date:series==='756'?jan(i):week(i),from:'08',to:'10',...o});
const occurrence=e=>`${provider}/detail/${e.series}/${Date.parse(`${e.date}T${e.from}:00:00Z`)}`;
const icsStamp=iso=>iso.replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const vevent=(e,stamp)=>{const d=e.date.replaceAll('-','');
  return ['BEGIN:VEVENT',`UID:${e.uid??`TKF/${cal}/${e.series}/${e.i}`}`,`URL:${e.url??occurrence(e)}`,`SUMMARY:${e.title}`,
    `DTSTART:${d}T${e.from}0000${e.floating?'':'Z'}`,`DTEND:${d}T${e.to}0000Z`,`LOCATION:${e.location.replaceAll(',','\\,')}`,
    ...(e.cancelled?['STATUS:CANCELLED']:[]),`DTSTAMP:${e.stamp??stamp}`,'END:VEVENT'].join('\r\n')+'\r\n';};
const at=hours=>new Date(Date.parse('2027-01-04T06:00:00Z')+hours*3600e3).toISOString();
// The feed writes the moment it was generated into every DTSTAMP, here five minutes before the reading.
const calendar=(events,{reading,generated=new Date(Date.parse(reading)-5*60e3).toISOString(),uid=cal})=>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//synthetic//EN\r\nUID:${uid}\r\n${events.map(e=>vevent(e,icsStamp(generated))).join('')}END:VCALENDAR\r\n`;
const ics=(events,hours=0,options={})=>calendar(events,{reading:at(hours),...options});

const old=Array.from({length:4},(_,i)=>ev('756',i));
const s804=Array.from({length:26},(_,i)=>ev('804',i));
const workshop=ev('804',30,{title:'Atelier Créer et jouer à Marly',date:week(5),from:'13',to:'15'});
const others=Array.from({length:40},(_,i)=>ev('900',i,{title:`Autre activité ${i}`,location:'Ailleurs',date:week(i%26),from:'13',to:'14'}));
const season=(change=list=>list)=>[...old,...change(s804),workshop,...others];
const card={id:'cafe',name:'Café Parents-Enfants · Marly',status:'active',format:'group',
  events:old.map(e=>({date:e.date,start:'09:00',end:'11:00'})),sources:[{url:occurrence(old[0])}]};

let requests=0;
async function read(text,{hours=0,state,records=[card],links=[],finalUrl=feedUrl,status=200,feeds=[feed]}={}){
  const now=at(hours);
  const fetchImpl=async url=>{requests++;assert.equal(url,feeds[0].url);return {ok:status===200,status,url:finalUrl,headers:new Headers(),text:async()=>text};};
  const result=await discover({fetchImpl,today:now.slice(0,10),now,state,records,feedList:feeds,seriesLinks:links});
  return {...result,section:result.report.seriesWatch[0]};
}
const cardOf=(result,id='cafe')=>result.section.cards.find(item=>item.cardId===id);
const link=(previousSeries,series,o={})=>({cardId:'cafe',feed:feedUrl,provider,calendarUid:cal,previousSeries,series,title:T,location:P,
  evidence:{checked:'2027-01-03',previousOccurrence:`${provider}/detail/${previousSeries}/1`,previousSnapshot:'a'.repeat(64),
    nextOccurrence:`${provider}/detail/${series}/2`,nextSnapshot:'b'.repeat(64)},...o});
const s861=Array.from({length:5},(_,i)=>ev('861',i,{date:week(26+i)}));
const registryFile=new URL('./calendar-series.json',import.meta.url);

test('a renumbered series is proposed only after two independent complete readings, with every session in Zurich time',async()=>{
  const before=structuredClone(card),registry=fs.readFileSync(registryFile,'utf8'),start=requests;
  const first=await read(ics(season()));
  assert.equal(first.section.status,'checked');assert.equal(first.section.proposals.length,1);
  const [p]=first.section.proposals;
  assert.equal(p.status,'awaiting-second-reading');assert.equal(p.decision,'wait-for-second-reading');assert.match(p.needs,/20 hours/);
  assert.deepEqual([p.key,p.cardId,p.previousSeries,p.series,p.title,p.location],['aef|cafe|804','cafe','756','804',T,P]);
  assert.equal(p.sessions.length,26);
  assert.deepEqual(p.sessions[0],{date:week(0),start:'09:00',end:'11:00',uid:`TKF/${cal}/804/0`,url:occurrence(s804[0])});
  // Summer time from 28 March 2027: the same UTC hour is an hour later in Fribourg.
  assert.deepEqual([p.sessions[8].date,p.sessions[8].start,p.sessions[8].end],[week(8),'10:00','12:00']);
  assert.deepEqual(p.otherActivitiesLeftOut.map(item=>item.title),['Atelier Créer et jouer à Marly']);
  assert.ok(p.sessions.every(item=>item.uid!==`TKF/${cal}/804/30`));
  assert.equal(p.evidence.previousOccurrence,occurrence(old[0]));assert.equal(p.evidence.nextOccurrence,occurrence(s804[0]));
  assert.deepEqual([first.report.summary.seriesProposalsWaiting,first.report.summary.seriesProposalsReady],[1,0]);
  const second=await read(ics(season(),24),{hours:24,state:first.state}),[q]=second.section.proposals;
  assert.equal(q.status,'ready-for-review');assert.equal(q.decision,'proposal-for-review');assert.equal(q.needs,null);
  assert.equal(q.key,p.key);assert.equal(q.readings.length,2);assert.equal(second.report.summary.seriesProposalsReady,1);
  assert.deepEqual(second.section.warnings,[]);
  // One request per run (the one discovery always made), no card and no registry changed.
  assert.equal(requests-start,2);assert.deepEqual(card,before);assert.equal(fs.readFileSync(registryFile,'utf8'),registry);
});

test('the same capture, the same DTSTAMP, a quick repeat or an unclear DTSTAMP is not a second observation',async()=>{
  const first=await read(ics(season()));
  const same=await read(ics(season()),{hours:24,state:first.state});
  assert.match(same.section.reading.repeated,/not a new observation/);
  assert.equal(same.section.proposals[0].status,'awaiting-second-reading');assert.equal(same.section.proposals[0].readings.length,1);
  const sameStamp=await read(ics(season())+'\r\n',{hours:25,state:same.state});
  assert.equal(sameStamp.section.status,'checked');assert.equal(sameStamp.section.proposals[0].status,'awaiting-second-reading');
  const quick=await read(ics(season(),19),{hours:19,state:first.state});
  assert.equal(quick.section.proposals[0].status,'awaiting-second-reading');
  // Many quick repeats do not add up to a day, and they do not hide the first reading either.
  assert.equal((await read(ics(season(),20),{hours:20,state:quick.state})).section.proposals[0].status,'ready-for-review');
  const mixed=await read(ics(season(list=>list.map(e=>e.i===5?{...e,stamp:'20270101T000000Z'}:e)),24),{hours:24,state:first.state});
  assert.match(mixed.section.reading.generationProblem,/differs/);
  assert.equal(mixed.section.proposals[0].status,'awaiting-second-reading');assert.match(mixed.section.proposals[0].needs,/DTSTAMP/);
  assert.equal((await read(ics(season(),48),{hours:48,state:mixed.state})).section.proposals[0].status,'ready-for-review');
  const a={rawHash:'a',at:at(0),generated:at(0)},b={rawHash:'b',at:at(24),generated:at(24)};
  assert.equal(independent(a,b),true);assert.equal(independent(b,a),false);
  for(const change of [{rawHash:'a'},{generated:at(0)},{generated:null},{at:at(1)},{generated:at(1)}])assert.equal(independent(a,{...b,...change}),false);
});

test('a partial, stale, foreign or broken answer is "not checked": no warning, no progress, no reset',async()=>{
  const first=await read(ics(season())),full=ics(season(),24);
  const cases=[
    ['no end',full.slice(0,full.lastIndexOf('END:VCALENDAR')),/does not end/],
    ['an unclosed event',full.replace(/END:VEVENT\r\n(?=BEGIN:VEVENT)/,''),/not closed/],
    ['half of the sessions',ics([...old,...s804.slice(0,13),workshop,...others.slice(0,10)],24),/sessions missing/],
    ['an empty answer','',/empty answer/],
    ['no events',ics([],24),/empty calendar/],
    ['another calendar',ics(season(),24,{uid:'cal2'}),/another calendar/],
    ['a duplicated event',ics([...season(),s804[3]],24),/duplicated events/],
    ['two calendars in one answer',full+full,/several calendars/],
    ['an error page','<html><body>Service unavailable</body></html>',/not a calendar/],
    ['an older generation',ics(season(),-30),/stale/],
  ];
  for(const [name,text,reason] of cases){
    const result=await read(text,{hours:24,state:first.state});
    assert.equal(result.section.status,'not-checked',name);assert.match(result.section.reason,reason,name);
    assert.deepEqual(result.section.warnings,[],name);assert.deepEqual(result.section.cards,[],name);
    assert.deepEqual(result.report.summary.seriesNotChecked,['aef'],name);
    assert.equal(result.section.proposals[0].checkedThisRun,false,name);assert.equal(result.section.proposals[0].status,'not-checked',name);
    assert.deepEqual(result.state.seriesWatch.aef.proposals,first.state.seriesWatch.aef.proposals,name);
    assert.deepEqual(result.state.seriesWatch.aef.lastComplete,first.state.seriesWatch.aef.lastComplete,name);
  }
  const moved=await read(full,{hours:24,state:first.state,finalUrl:'https://example.org/feed.ics'});
  assert.equal(moved.section.status,'not-checked');assert.match(moved.section.reason,/another address/);
  const failed=await read(full,{hours:24,state:first.state,status:500});
  assert.match(failed.section.reason,/feed failed: HTTP 500/);assert.equal(failed.section.proposals.length,1);
  // An answer that was not checked does not count, and it does not break the run either.
  const stale=await read(ics(season(),-30),{hours:24,state:first.state});
  assert.equal((await read(ics(season(),48),{hours:48,state:stale.state})).section.proposals[0].status,'ready-for-review');
});

test('one lost session of 26 passes the whole-feed screen but restarts the confirmation',async()=>{
  const first=await read(ics(season())),without=list=>list.filter(e=>e.i!==3);
  const lost=await read(ics(season(without),24),{hours:24,state:first.state});
  assert.equal(lost.section.status,'checked');assert.ok(lost.section.reading.kept>=0.9&&lost.section.reading.kept<1);
  const [p]=lost.section.proposals;
  assert.equal(p.status,'awaiting-second-reading');assert.deepEqual(p.lastChange.changes.withdrawn,[`${week(3)} 09:00`]);assert.equal(p.sessions.length,25);
  const again=(await read(ics(season(without),48),{hours:48,state:lost.state})).section.proposals[0];
  assert.equal(again.status,'ready-for-review');assert.equal(again.sessions.length,25);
});

test('a changed end, start, cancellation, restored cancellation or renamed session restarts the confirmation',async()=>{
  const one=change=>season(list=>list.map(e=>e.i===3?{...e,...change}:e));
  for(const [name,before,after,kind] of [
    ['end time',season(),one({to:'11'}),'moved'],['start time',season(),one({from:'07'}),'moved'],
    ['cancellation',season(),one({cancelled:true}),'cancelled'],['restored cancellation',one({cancelled:true}),season(),'restored'],
    ['renamed to a workshop',season(),one({title:'Atelier Alimentation à Marly'}),'withdrawn']]){
    const first=await read(ics(before));
    const [p]=(await read(ics(after,24),{hours:24,state:first.state})).section.proposals;
    assert.equal(p.status,'awaiting-second-reading',name);assert.equal(p.lastChange.changes[kind].length,1,name);
  }
  const cancelled=(await read(ics(one({cancelled:true})))).section.proposals[0];
  assert.equal(cancelled.sessions.length,25);assert.deepEqual(cancelled.cancelledSessions.map(item=>item.date),[week(3)]);
});

test('a session that vanishes and returns starts the count again',async()=>{
  const without=list=>list.filter(e=>e.i!==3),first=await read(ics(season()));
  const gone=await read(ics(season(without),24),{hours:24,state:first.state});
  const back=await read(ics(season(),48),{hours:48,state:gone.state});
  assert.equal(back.section.proposals[0].status,'awaiting-second-reading');assert.equal(back.section.proposals[0].lastChange.changes.added.length,1);
  assert.equal((await read(ics(season(),72),{hours:72,state:back.state})).section.proposals[0].status,'ready-for-review');
});

test('a session moved to another place or under an altered title ends the proposal and goes to a person',async()=>{
  for(const [name,change,problem] of [['place',{location:'Autre salle, 1723 Marly'},/another place/],['altered title',{title:'REPORTÉ: '+T},/similar title/]]){
    const first=await read(ics(season()));
    const later=await read(ics(season(list=>list.map(e=>e.i===3?{...e,...change}:e)),24),{hours:24,state:first.state});
    assert.deepEqual(later.section.proposals,[],name);assert.deepEqual(later.section.ended.map(item=>[item.cardId,item.series,item.reason]),[['cafe','804','needs-person']],name);
    assert.equal(cardOf(later).status,'needs-person',name);assert.ok(cardOf(later).problems.some(item=>problem.test(item)),name);
  }
});

test('ambiguities and neighbours give no proposal',async()=>{
  const extra=(i,o)=>ev('804',i,{date:week(6),from:'13',to:'15',...o});
  const cases=[
    ['similar title',[...season(),extra(40,{title:'REPORTÉ: '+T})],/similar title/],
    ['same title at another place',[...season(),extra(41,{location:'Autre salle, 1723 Marly'})],/another place/],
    ['two new series',[...season(),...Array.from({length:3},(_,i)=>ev('850',i,{date:week(10+i),from:'13',to:'15'}))],/several new series/],
    ['two sessions at one time',[...season(),ev('804',42,{date:week(2)})],/two sessions at one time/],
    ['a floating time',season(list=>list.map(e=>e.i===4?{...e,floating:true}:e)),/unclear time/],
    ['event identity',season(list=>list.map(e=>e.i===2?{...e,uid:`TKF/${cal}/805/2`}:e)),/identity differ/],
    ['the title outside the supplier',[...season(),extra(43,{url:'https://example.org/agenda/cafe'})],/outside the supplier/],
  ];
  for(const [name,events,problem] of cases){
    const result=await read(ics(events));
    assert.deepEqual(result.section.proposals,[],name);assert.equal(cardOf(result).status,'needs-person',name);
    assert.ok(cardOf(result).problems.some(item=>problem.test(item)),`${name}: ${cardOf(result).problems}`);
  }
  const twins=await read(ics(season()),{records:[card,{...card,id:'cafe-copy'}]});
  assert.deepEqual(twins.section.proposals,[]);assert.ok(cardOf(twins,'cafe-copy').problems.some(item=>/another card/.test(item)));
  const newer={...card,id:'newer',events:[],sources:[{url:occurrence(s804[0])}]};
  const lower=await read(ics([...s804,...Array.from({length:3},(_,i)=>ev('760',i,{date:week(10+i),from:'13',to:'15'})),...others]),{records:[newer]});
  assert.deepEqual(lower.section.proposals,[]);assert.ok(cardOf(lower,'newer').problems.some(item=>/lower/.test(item)));
  const taken=await read(ics(season()),{links:[link('756','804',{cardId:'someone-else'})]});
  assert.deepEqual(taken.section.proposals,[]);assert.ok(cardOf(taken).problems.some(item=>/already linked to someone-else/.test(item)));
});

test('a card with no exact reference, or with two, is named and not guessed',async()=>{
  const result=await read(ics(season()),{records:[{...card,id:'unseen',sources:[{url:`${provider}/detail/700/1`}]},
    {...card,id:'two-titles',sources:[{url:occurrence(old[0])},{url:occurrence(workshop)}]},{...card,id:'elsewhere',sources:[{url:'https://example.org/cafe'}]}]});
  assert.equal(cardOf(result,'unseen').status,'no-reference');assert.equal(cardOf(result,'two-titles').status,'ambiguous-reference');
  assert.equal(cardOf(result,'elsewhere'),undefined);assert.deepEqual(result.section.proposals,[]);
});

test('a second change starts from the last accepted series and never proposes an accepted one',async()=>{
  const first=[link('756','804')],chain=[...first,link('804','861')];
  const next=await read(ics([...s804,...s861,...others]),{links:first}),[p]=next.section.proposals;
  assert.deepEqual([p.previousSeries,p.series,p.evidence.previousOccurrence,p.evidence.previousSnapshot],['804','861',`${provider}/detail/804/2`,'b'.repeat(64)]);
  const running=await read(ics(season()),{links:first});
  assert.deepEqual(running.section.proposals,[]);assert.equal(cardOf(running).status,'current-series-runs');
  const returned=await read(ics([...old,...s861,...others]),{links:first});
  assert.deepEqual(returned.section.proposals,[]);assert.ok(cardOf(returned).problems.some(item=>/earlier accepted series/.test(item)));
  const accepted=await read(ics([...s804,...s861,...others]),{links:chain});
  assert.deepEqual(accepted.section.proposals,[]);assert.equal(cardOf(accepted).status,'current-series-runs');
  const stranger=await read(ics(season()),{links:first,records:[{...card,sources:[{url:`${provider}/detail/999/1`}]}]});
  assert.ok(cardOf(stranger).problems.some(item=>/cites no series of its link/.test(item)));
});

test('the registry takes a chain of links, the last in force, and refuses a branch or a return',()=>{
  const first=link('756','804'),second=link('804','861');
  assert.equal(validateSeriesLinks({schema:1,links:[first,second]}).length,2);
  assert.throws(()=>validateSeriesLinks({schema:1,links:[first,link('756','861')]}),/not a continuation/);
  assert.throws(()=>validateSeriesLinks({schema:1,links:[first,link('804','756')]}),/not a continuation/);
  assert.throws(()=>validateSeriesLinks({schema:1,links:[first,link('804','861',{calendarUid:'cal2'})]}),/not a continuation/);
  assert.equal(seriesLink(card,feedUrl,[first]),first);
  const inForce=seriesLink(card,feedUrl,[first,second]);
  assert.equal(inForce.series,'861');assert.deepEqual(inForce.earlierSeries,['756','804']);
  assert.equal(seriesLink({...card,sources:[{url:`${provider}/detail/999/1`}]},feedUrl,[first,second]),null);
  // The worker of a card that cites the oldest series reads the old dates and the newest series; the series between is not "another series".
  const raw=snapshot({url:feedUrl,finalUrl:feedUrl,fetchedAt:at(0),parser:'calendar-raw-v1',contentType:'text/calendar',text:ics([...old,...s804,...s861])});
  const dates=JSON.parse(calendarEvidence(raw,card,{seriesLinks:[first,second]}).evidence.text).events.map(item=>item.start.date);
  assert.deepEqual(dates,[...old.map(e=>e.date),...s861.map(e=>e.date)]);
});

test('a changed published date is reported at once; a missing one is "not seen", never cancelled',async()=>{
  const published={...card,events:[{date:'2026-12-30',start:'09:00',end:'11:00'},...card.events,{date:week(0),start:'09:00',end:'11:00'}]};
  const before=structuredClone(published),first=await read(ics(season()),{records:[published]});
  assert.deepEqual(first.section.warnings,[]);
  const events=[old[0],{...old[1],cancelled:true},{...old[3],to:'11'},...s804.map(e=>e.i===0?{...e,location:'Autre salle, 1723 Marly'}:e),workshop,...others];
  const second=await read(ics(events,24),{hours:24,state:first.state,records:[published]});
  assert.deepEqual(second.section.warnings.map(item=>[item.kind,item.date]),[['cancelled',jan(1)],['not-seen',jan(2)],['time',jan(3)],['place',week(0)]]);
  assert.match(second.section.warnings[1].note,/not a cancellation/);assert.deepEqual(second.section.warnings[2].now,{start:'09:00',end:'12:00'});
  assert.ok(second.section.warnings.every(item=>item.decision==='urgent-check'&&item.firstSeen===at(24)));
  assert.equal(second.report.summary.seriesWarnings,4);
  const third=await read(ics(events,48),{hours:48,state:second.state,records:[published]});
  assert.ok(third.section.warnings.every(item=>item.firstSeen===at(24)));
  const cut=ics(events,72);
  const unchecked=await read(cut.slice(0,cut.lastIndexOf('END:VCALENDAR')),{hours:72,state:third.state,records:[published]});
  assert.equal(unchecked.section.status,'not-checked');assert.deepEqual(unchecked.section.warnings,[]);
  assert.deepEqual(published,before);
});

test('the nine accepted links keep working unchanged, and the watch starts from them',async()=>{
  const links=readSeriesLinks();
  assert.equal(links.length,9);assert.equal(new Set(links.map(item=>item.cardId)).size,9);
  for(const item of links){
    for(const url of [item.evidence.previousOccurrence,item.evidence.nextOccurrence])assert.equal(seriesLink({id:item.cardId,sources:[{url}]},item.feed,links),item);
    assert.equal(seriesLink({id:item.cardId,sources:[{url:`${item.provider}/detail/1/1`}]},item.feed,links),null);
  }
  const real=links.find(item=>item.cardId==='cafe-marly');
  const realFeed={id:'aef',url:real.feed,hosts:['tockify.com'],seriesWatch:{provider:real.provider,eventUid:'TKF/{calendar}/{series}/'}};
  const session=(series,i)=>({series,i,title:real.title,location:real.location,date:week(i),from:'08',to:'10',
    url:`${real.provider}/detail/${series}/${Date.parse(`${week(i)}T08:00:00Z`)}`,uid:`TKF/${real.calendarUid}/${series}/${i}`});
  const cards=links.map(item=>({id:item.cardId,status:'active',events:[],sources:[{url:item.evidence.previousOccurrence}]}));
  const current=Array.from({length:6},(_,i)=>session(real.series,i)),run=(events,uid=real.calendarUid)=>
    read(ics(events,0,{uid}),{records:cards,links,feeds:[realFeed],finalUrl:real.feed});
  const now=await run(current);
  assert.equal(cardOf(now,'cafe-marly').status,'current-series-runs');assert.deepEqual(now.section.proposals,[]);
  assert.ok(links.filter(item=>item.cardId!=='cafe-marly').every(item=>cardOf(now,item.cardId).status==='no-continuation'));
  const next=await run([...current,...Array.from({length:4},(_,i)=>session('900',10+i))]),[p]=next.section.proposals;
  assert.equal(next.section.proposals.length,1);
  assert.deepEqual([p.cardId,p.previousSeries,p.series,p.evidence.previousOccurrence],['cafe-marly',real.series,'900',real.evidence.nextOccurrence]);
  const stranger=await run(current,'another-calendar');
  assert.equal(stranger.section.status,'not-checked');assert.match(stranger.section.reason,/another calendar/);
});

test('a registry that cannot be read leaves the watch not checked and the rest of discovery running',async()=>{
  const result=await discover({fetchImpl:async()=>({ok:true,status:200,url:feedUrl,headers:new Headers(),text:async()=>ics(season())}),
    today:at(0).slice(0,10),now:at(0),records:[card],feedList:[feed],seriesLinks:()=>{throw Error('Invalid calendar series registry');}});
  assert.equal(result.report.seriesWatch[0].status,'not-checked');assert.match(result.report.seriesWatch[0].reason,/calendar-series.json cannot be read/);
  assert.equal(result.report.feedResults.aef.status,'success');assert.ok(result.report.candidates.length>0);
});

test('an outage cannot hand an old ready proposal to the editor as current',async()=>{
  const {seriesPackets}=await import('./work-packets.mjs');
  const first=await read(ics(season()));
  const ok=await read(ics(season(),24),{hours:24,state:first.state});
  assert.equal(ok.report.summary.seriesProposalsReady,1);
  for(const status of [200,503]){
    const broken=await read('truncated',{hours:48,status,state:ok.state});
    const packets=seriesPackets(broken.report,true);
    assert.equal(broken.report.summary.seriesProposalsReady,0);
    assert.equal(packets.notChecked.length,1);
    assert.equal(packets.proposals.length,0);
    assert.equal(broken.section.proposals[0].status,'not-checked');
    assert.ok(!packets.proposals.some(item=>item.decision==='proposal-for-review'));
    assert.deepEqual(broken.state.seriesWatch.aef.proposals,ok.state.seriesWatch.aef.proposals);
    const again=await read(ics(season(),72),{hours:72,state:broken.state});
    assert.equal(again.report.summary.seriesProposalsReady,1);
  }
});
