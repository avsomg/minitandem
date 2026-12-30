import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {snapshot} from './evidence.mjs';
import {calendarEvidence,calendarSchedule,calendarClaimProblem} from './calendar-evidence.mjs';
import {readSeriesLinks,seriesLink,validateSeriesLinks} from './calendar-series.mjs';
import {prepareEvidence,captureClaims,captureDraft,assertCalendarCurrent,runJobs} from './agent-run.mjs';
import {JobQueue} from './jobs.mjs';
import {PROJECT_ID} from './project-id.mjs';

const now='2026-12-28T08:00:00Z',feed='https://tockify.com/api/feeds/ics/example',provider='https://tockify.com/example',uid='cal1';
const place='Marly pour tous\\, Rte des Ecoles 32\\, 1723 Marly',title='Café Parents-Enfants à Marly';
const at=(series,day,hour='08')=>`${provider}/detail/${series}/${Date.parse(`${day}T${hour}:00:00Z`)}`;
const event=(series,day,{name=title,location=place,extra='',from='T080000Z',to='T100000Z',eventUid,url}={})=>
  `BEGIN:VEVENT\r\nUID:${eventUid||`TKF/${uid}/${series}/${day}`}\r\nURL:${url||at(series,day,from.slice(1,3))}\r\nSUMMARY: ${name}\r\nDTSTART:${day.replaceAll('-','')}${from}\r\nDTEND:${day.replaceAll('-','')}${to}\r\nLOCATION:${location}\r\n${extra}END:VEVENT\r\n`;
const raw=(events,{calendarUid=uid,url=feed,finalUrl=url,fetchedAt=now}={})=>snapshot({url,finalUrl,fetchedAt,parser:'calendar-raw-v1',contentType:'text/calendar',
  text:`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nUID:${calendarUid}\r\n${events}END:VCALENDAR\r\n`});
const link={cardId:'cafe',feed,provider,calendarUid:uid,previousSeries:'756',series:'804',title,location:'Marly pour tous, Rte des Ecoles 32, 1723 Marly',
  evidence:{checked:'2026-12-28',previousOccurrence:at('756','2026-12-16'),previousSnapshot:'a'.repeat(64),nextOccurrence:at('804','2027-01-06'),nextSnapshot:'b'.repeat(64)}};
const record={id:'cafe',name:'Café · Marly',town:'Marly',address:'Rte des Ecoles 32, 1723 Marly',status:'active',format:'group',languages:[],
  events:[{date:'2027-01-06',start:'09:00',end:'11:00'}],sources:[{url:at('756','2026-09-30','07')}]};
const read=(events,{links=[link],card=record,...options}={})=>calendarEvidence(raw(events,options),card,{seriesLinks:links});
const dates=result=>JSON.parse(result.evidence.text).events.map(item=>item.start.date);
const january=event('804','2027-01-06')+event('804','2027-01-13');

test('a new series number is read through the declared link and carries its proof',()=>{
  const result=read(january),body=JSON.parse(result.evidence.text);
  assert.deepEqual(dates(result),['2027-01-06','2027-01-13']);
  assert.equal(body.provenance.seriesLink.previousSeries,'756');assert.equal(body.provenance.seriesLink.series,'804');
  assert.match(body.provenance.sourceSnapshotId,/^[0-9a-f]{64}$/);assert.equal(calendarSchedule(record,result.events),'supports');
});
test('without a link, or for another card, feed or cited series, a new number stays unresolved',()=>{
  assert.throws(()=>read(january,{links:[]}),/scope is unresolved/);
  assert.throws(()=>read(january,{card:{...record,id:'other'}}),/scope is unresolved/);
  assert.throws(()=>read(january,{url:'https://tockify.com/api/feeds/ics/stranger'}),/scope is unresolved/);
  assert.throws(()=>read(january,{card:{...record,sources:[{url:feed},{url:at('999','2026-09-30')}]}}),/scope is unresolved/);
  assert.equal(seriesLink({...record,sources:[{url:feed}]},feed,[link]),null);
});
test('another activity under the same number is left out, and a number that holds only others is refused',()=>{
  const result=read(january+event('804','2027-03-24',{name:'Atelier Créer et jouer à Marly'}));
  assert.deepEqual(dates(result),['2027-01-06','2027-01-13']);assert.doesNotMatch(result.evidence.text,/Atelier/);
  assert.equal(result.otherActivities.length,1);
  assert.throws(()=>read(event('804','2027-01-06',{name:'Atelier Alimentation à Marly'})),/only other activities/);
});
test('an altered title or a second series with the same title needs a person',()=>{
  assert.throws(()=>read(january+event('804','2027-01-20',{name:'REPORTÉ: '+title})),/similar title/);
  assert.throws(()=>read(january+event('804','2027-01-20',{name:title.toUpperCase()})),/similar title/);
  assert.throws(()=>read(january+event('850','2027-01-20')),/another series/);
});
test('another place is refused; only the layout of commas and spaces is ignored',()=>{
  assert.throws(()=>read(january+event('804','2027-01-20',{location:'Autre salle\\, 1723 Marly'})),/place differs/);
  assert.throws(()=>read(january+event('804','2027-01-20',{location:''})),/place differs/);
  assert.equal(dates(read(event('804','2027-01-06',{location:'Marly pour tous\\,Rte des Ecoles 32\\, 1723 Marly'}))).length,1);
});
test('a cancelled session never stands among the dates, and contradicts a published one',()=>{
  const result=read(event('804','2027-01-06',{extra:'STATUS:CANCELLED\r\n'})+event('804','2027-01-13')),body=JSON.parse(result.evidence.text);
  assert.deepEqual(dates(result),['2027-01-13']);assert.deepEqual(body.cancelledSessions,['6.1.2027, 09:00']);
  assert.equal(calendarSchedule(record,result.events),'contradicts');
  assert.throws(()=>read(event('804','2027-01-06',{extra:'STATUS:CANCELLED\r\n'})),/no session ahead/);
  assert.throws(()=>read(january+event('804','2027-01-06',{extra:'STATUS:CANCELLED\r\n'})),/same time/);
});
test('times are Swiss in winter and summer; floating, all-day, open and overnight sessions are refused',()=>{
  const result=read(event('804','2027-03-17')+event('804','2027-03-31',{from:'T070000Z',to:'T090000Z'}));
  assert.deepEqual(result.events.map(item=>[item.start.time,item.end.time]),[['09:00','11:00'],['09:00','11:00']]);
  assert.throws(()=>read(event('804','2027-01-06',{from:'T080000',to:'T100000'})),/timezone/);
  assert.throws(()=>read(event('804','2027-01-06').replace(/DTSTART:.*\r\n/,'DTSTART;VALUE=DATE:20270106\r\n').replace(/DTEND:.*\r\n/,'')),/clear start and end/);
  assert.throws(()=>read(event('804','2027-01-06').replace(/DTEND:.*\r\n/,'')),/clear start and end/);
  assert.throws(()=>read(event('804','2027-01-06',{from:'T220000Z',to:'T233000Z'})),/clear start and end/);
  assert.throws(()=>read(event('804','2027-01-06',{extra:'RRULE:FREQ=WEEKLY\r\n'})),/recurrence/);
});
test('a series that is absent or over gives nothing',()=>{
  assert.throws(()=>read(event('700','2027-01-06',{name:'Autre'})),/scope is unresolved/);
  assert.throws(()=>read(event('756','2026-12-16')),/scope is unresolved/);
  assert.throws(()=>read(event('804','2026-12-16')),/no session ahead/);
});
test('the supplier is proved by calendar and event identity, not by the address alone',()=>{
  assert.throws(()=>read(january,{calendarUid:'cal2'}),/another supplier/);
  assert.throws(()=>read(january,{finalUrl:'https://example.org/feed.ics'}),/another supplier/);
  assert.throws(()=>read(event('804','2027-01-06',{eventUid:`TKF/${uid}/805/1`})),/identity differ/);
});
test('an exact old occurrence keeps working and joins the new series; a contradicting link is refused',()=>{
  const card={...record,sources:[{url:at('756','2026-12-16')}]};
  assert.deepEqual(dates(read(event('756','2026-12-16'),{card,links:[]})),['2026-12-16']);
  assert.deepEqual(dates(read(event('756','2026-12-16'),{card})),['2026-12-16']);
  assert.deepEqual(dates(read(event('756','2026-12-16')+january,{card})),['2026-12-16','2027-01-06','2027-01-13']);
  assert.throws(()=>read(event('756','2026-12-16',{name:'Atelier'})+january,{card}),/another activity/);
});
test('the registry is well formed, and a weak or repeated link is refused',()=>{
  const links=readSeriesLinks();assert.equal(new Set(links.map(item=>item.cardId)).size,links.length);
  const bad=change=>()=>validateSeriesLinks({schema:1,links:[{...link,...change}]});
  assert.throws(bad({location:''}),/location/);assert.throws(bad({series:'756'}),/series/);
  assert.throws(bad({evidence:{...link.evidence,nextOccurrence:at('805','2027-01-06')}}),/evidence/);
  assert.throws(bad({evidence:{...link.evidence,previousSnapshot:''}}),/evidence/);
  assert.throws(()=>validateSeriesLinks({schema:1,links:[link,{...link,cardId:'second'}]}),/Repeated/);
});
test('the worker of a linked card gets the filtered sessions, never the whole feed; a refused link gives a stated failure',async()=>{
  const real=readSeriesLinks().find(item=>item.cardId==='cafe-marly'),series=(day,name=real.title)=>
    `BEGIN:VEVENT\r\nUID:TKF/${real.calendarUid}/${real.series}/${day}\r\nURL:${real.provider}/detail/${real.series}/${Date.parse(day+'T08:00:00Z')}\r\nSUMMARY:${name}\r\nDTSTART:${day.replaceAll('-','')}T080000Z\r\nDTEND:${day.replaceAll('-','')}T100000Z\r\nLOCATION:${real.location.replaceAll(',','\\,')}\r\nEND:VEVENT\r\n`;
  const card={...record,id:real.cardId,sources:[{url:real.evidence.previousOccurrence}]};
  const prepare=events=>prepareEvidence({kind:'facts',payload:{card,researchLeads:[{source:real.feed,note:'x'}]}},{saveImpl:async()=>{},
    sources:[{id:'feed',type:'ics',url:real.feed,recordIds:[]}],captureImpl:async url=>{if(url!==real.feed)throw Error('gone');
      return raw(events,{url:real.feed,calendarUid:real.calendarUid});}});
  const good=(await prepare(series('2027-01-06')+series('2027-03-24','Atelier Créer et jouer à Marly'))).payload;
  assert.deepEqual(good.preparedEvidence.map(item=>item.parser),['calendar-selected-zurich-v1']);assert.doesNotMatch(good.preparedEvidence[0].text,/Atelier/);
  const refused=(await prepare(series('2027-03-24','Atelier Créer et jouer à Marly'))).payload;
  assert.equal(refused.preparedEvidence.length,0);assert.match(refused.evidenceFailures[0].reason,/only other activities/);
});

// The whole way of a fact, with the present clock: captured by one role, checked against a new capture by the next.
const year=new Date().getFullYear()+1,real=readSeriesLinks().find(item=>item.cardId==='cafe-marly');
const session=(day,{name=real.title,extra='',from='T080000Z',to='T100000Z'}={})=>event(real.series,`${year}-${day}`,{name,location:real.location.replaceAll(',','\\,'),extra,from,to,
  eventUid:`TKF/${real.calendarUid}/${real.series}/${day}`,url:`${real.provider}/detail/${real.series}/${Date.parse(`${year}-${day}T08:00:00Z`)}`});
const linkedCard={...record,id:real.cardId,sources:[{url:real.evidence.previousOccurrence}]};
let captures=0;
const capture=events=>async url=>{if(url!==real.feed)throw Error('gone');
  // Each capture is a new one: another second and another DTSTAMP in the raw text, as in the live feed.
  return raw(events.replaceAll('END:VEVENT',`DTSTAMP:20261228T0000${String(++captures).padStart(2,'0')}Z\r\nEND:VEVENT`),{url:real.feed,calendarUid:real.calendarUid,fetchedAt:new Date(Date.now()-60000+captures*1000).toISOString()});};
const sources=[{id:'feed',type:'ics',url:real.feed,recordIds:[]}],saveImpl=async()=>{};
const prepare=(payload,events,kind='facts')=>prepareEvidence({kind,payload:{card:linkedCard,...payload}},{saveImpl,sources,captureImpl:capture(events)});
const sessions=['01-06','01-13'].map(day=>({date:`${year}-${day}`,start:'09:00',end:'11:00'}));
const both=session('01-06')+session('01-13'),cancelledSecond=session('01-06')+session('01-13',{extra:'STATUS:CANCELLED\r\n'});
const claimOf=(evidence,day='01-13')=>{const text=evidence.text,at=text.indexOf(`"date": "${year}-${day}"`);
  return {key:'x',field:'events',value:structuredClone(sessions),status:'supported',scope:'exact-card',kind:'official',source:real.feed,quote:text.slice(at,text.indexOf('}',at)),note:'dates'};};
async function approved(){
  const first=(await prepare({},both)).payload.preparedEvidence;
  const bundle=await captureClaims({project:PROJECT_ID,cardId:linkedCard.id,claims:[claimOf(first[0])],snapshots:[]},linkedCard,{prepared:first,saveImpl});
  assert.equal(bundle.claims[0].status,'supported',bundle.claims[0].note);return {first,bundle};
}
test('preparation and a repeated capture give the quote check the same sessions, never the raw feed',async()=>{
  const {bundle}=await approved(),neighbour=session('03-24',{name:'Atelier Créer et jouer à Marly'});
  const again=async(claim,events)=>(await captureClaims({project:PROJECT_ID,cardId:linkedCard.id,claims:[claim],snapshots:[]},linkedCard,{prepared:[],saveImpl,captureImpl:capture(events)})).claims[0];
  const fresh={...claimOf(bundle.snapshots[0])};
  assert.equal((await again(structuredClone(fresh),both+neighbour)).status,'supported');
  const stranger={...fresh,quote:'Atelier Créer et jouer à Marly'};
  assert.equal((await again(stranger,both+neighbour)).status,'unknown');
  const draft={bindings:[{field:'events',source:real.feed,quote:stranger.quote}]},queue={db:{prepare:()=>({get:()=>null,run(){}})},now:()=>new Date().toISOString()};
  await captureDraft(draft,[],queue,{card:linkedCard,saveImpl,captureImpl:capture(both+neighbour)});
  assert.ok(draft.snapshots.every(item=>item.parser==='calendar-selected-zurich-v1'&&!item.text.includes('Atelier')));
  const slash=real.feed+'?all=1';
  const other=await prepareEvidence({kind:'facts',payload:{card:linkedCard,researchLeads:[{source:slash,note:'x'}]}},{saveImpl,sources:[],captureImpl:async url=>{
    if(url!==slash)throw Error('gone');return raw(both+neighbour,{url:slash,calendarUid:real.calendarUid});}});
  assert.equal(other.payload.preparedEvidence.length,0);
});
test('one quoted session does not carry a date that the calendar does not hold',async()=>{
  const first=(await prepare({},both)).payload.preparedEvidence,claim=claimOf(first[0]);claim.value.push({date:`${year}-01-20`,start:'09:00',end:'11:00'});
  const [row]=(await captureClaims({project:PROJECT_ID,cardId:linkedCard.id,claims:[claim],snapshots:[]},linkedCard,{prepared:first,saveImpl})).claims;
  assert.equal(row.status,'unknown');assert.match(row.controllerRejection,/01-20/);
});
test('an approval from an earlier capture does not survive a cancellation, a new time, a withdrawn date or a refused link',async()=>{
  const {bundle}=await approved(),key=bundle.claims[0].key,binding={field:'events',source:real.feed,quote:bundle.claims[0].quote,claimKey:key,snapshotId:bundle.snapshots[0].id};
  const draft={patch:{events:sessions},findings:[],bindings:[binding],snapshots:bundle.snapshots};
  const steps=[['verify-facts',{bundle},{verdicts:[{key,verdict:'approve'}]}],['integrate',{bundle,approved:bundle.claims},{draft}],['review-patch',{draft,approved:bundle.claims},{verdict:'approve'}]];
  for(const [kind,payload,result] of steps){
    const check=async events=>{const job=await prepare(payload,events,kind);assertCalendarCurrent(job,job.payload.preparedEvidence,result);};
    await check(both);
    await assert.rejects(check(cancelledSecond),/Calendar changed/,kind);
    await assert.rejects(check(session('01-06')+session('01-13',{from:'T083000Z'})),/Calendar changed/,kind);
    await assert.rejects(check(session('01-06')),/Calendar changed/,kind);
    await assert.rejects(check(session('01-06',{name:'Atelier'})),/Calendar changed/,kind);
    // The first date is not in the quote: the whole value is compared, not only the quoted session.
    await assert.rejects(check(session('01-06',{extra:'STATUS:CANCELLED\r\n'})+session('01-13')),/Calendar changed/,kind);
  }
});
test('a reviewer reads the draft\'s own capture while the sessions are the same, and the fresh one after a change',async()=>{
  const {bundle}=await approved(),draft={bindings:[],findings:[],snapshots:bundle.snapshots};
  assert.equal((await prepare({draft},both,'review-patch')).payload.preparedEvidence[0].id,bundle.snapshots[0].id);
  assert.notEqual((await prepare({draft},cancelledSecond,'review-patch')).payload.preparedEvidence[0].id,bundle.snapshots[0].id);
});
test('the controller commits nothing when a session was cancelled between two roles, whatever the model answers',async t=>{
  const {bundle}=await approved(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-series-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const run=async(name,events)=>{
    const queue=new JobQueue(path.join(directory,name+'.sqlite'));let commits=0;
    queue.enqueue({kind:'verify-facts',cardId:linkedCard.id,inputRevision:'one',payload:{card:linkedCard,bundle,date:`${year}-01-01`}});
    const {results}=await runJobs({queue,rejectedRoot:directory,role:'verify',limit:1,syncImpl:()=>{},reportFile:path.join(directory,name+'.json'),
      prepareImpl:(job,options)=>prepareEvidence(job,{...options,queue:null,saveImpl,sources,captureImpl:capture(events)}),
      worker:async()=>({result:{verdicts:[{key:bundle.claims[0].key,verdict:'approve',reason:'x'}]},usage:{}}),commitImpl:()=>{commits++;return {};}});
    const state=queue.list()[0].state;queue.close();return {commits,state,error:results[0]?.error};
  };
  assert.equal((await run('same',both)).commits,1);
  const stopped=await run('cancelled',cancelledSecond);
  assert.equal(stopped.commits,0);assert.match(stopped.error,/Calendar changed/);assert.equal(stopped.state,'retry');
  assert.equal(fs.readdirSync(path.join(directory,'editorial','agent-artifacts')).length,1,'the rejected fixture stays in its own temporary project');
});
test('the quote and every start time are compared on their own',async()=>{
  const [evidence]=(await prepare({},session('01-06',{from:'T083000Z'})+session('01-13'))).payload.preparedEvidence,quote=`"date": "${year}-01-13"`;
  assert.match(calendarClaimProblem(evidence,{field:'events',value:sessions,quote},`${year}-01-01`),/01-06 09:00 is not a session/);
  assert.match(calendarClaimProblem(evidence,{field:'schedule',value:'x',quote:`"date": "${year}-02-10"`},`${year}-01-01`),/quote is not/);
  assert.equal(calendarClaimProblem(evidence,{field:'events',value:sessions.slice(1),quote},`${year}-01-01`),null);
});
