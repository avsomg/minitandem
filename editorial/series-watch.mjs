// Series watch. A supplier gives its programmes new series numbers each season (calendar-series.mjs); this finds the continuation in the
// feed that discover-events.mjs already reads, with no request, model, timer or process of its own. It writes nothing: it returns the next
// watch state and a section of discovery-report.json. A result is a proposal for a person, a warning about a published date, or an
// explicit "not checked". It never changes a card or calendar-series.json; a link is still added by hand after an independent check.
//
// Rules, in short:
// - Only a whole calendar counts: one VCALENDAR that ends, every VEVENT closed and parsed by ical.js, one UID per event, the same calendar
//   UID as the registry, the feed address itself, and nearly all future sessions of the last complete reading still there.
// - The series of a card is the last accepted link of calendar-series.json, or else the exact occurrence the card cites (title, place,
//   series and calendar as seen in a complete reading). Accepted series are never proposed again; an earlier one coming back goes to a
//   person.
// - A continuation has exactly the reference title and place, under one new series of the supplier. A similar title, the title at another
//   place, two new series, two sessions at one time, an unclear time or another card claiming the same series go to a person.
// - A proposal is ready for review only after two complete readings in a row with the same exact set of sessions (uid, start, end, place,
//   title, cancellation), from different captures with different DTSTAMPs, at least 20 hours apart. Any change starts the count again.
// - A change of a published future date is reported at once, from one complete reading. A session that is not seen is "not seen", never
//   "cancelled".
import crypto from 'node:crypto';
import ICAL from 'ical.js';
import {canonicalUrl} from './discover-events.mjs';
import {exactText,seriesIdentity} from './calendar-series.mjs';
import {swissStamp,withCalendarZones} from './calendar-time.mjs';

export const MIN_KEPT=0.9;
export const MIN_INTERVAL_MS=20*3600e3;
const CLOCK_SKEW_MS=10*60e3;
const KEEP_READINGS=10;
const loose=value=>exactText(value).toLocaleLowerCase('fr');
const sha256=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const stampText=stamp=>stamp?`${stamp.date} ${stamp.time}`.trim():'';
const zurich=iso=>swissStamp(ICAL.Time.fromJSDate(new Date(iso),true));
const uidPrefix=(config,calendarUid,series)=>config.eventUid.replace('{calendar}',calendarUid).replace('{series}',series);

// One reading of the feed. ok:false names why the text is not a whole calendar; nothing in it is then used.
export function readCapture(text,{feed,finalUrl=feed,at}){
  const base={rawHash:typeof text==='string'&&text?sha256(text):null,at,feed,finalUrl};
  const refuse=reason=>({...base,ok:false,reason});
  if(typeof text!=='string'||!text.trim())return refuse('empty answer');
  let sameAddress=false;try{sameAddress=new URL(finalUrl).href===new URL(feed).href;}catch{}
  if(!sameAddress)return refuse('answered from another address');
  if(!/^﻿?BEGIN:VCALENDAR\r?\n/.test(text))return refuse('not a calendar');
  if(!/\r?\nEND:VCALENDAR[ \t\r\n]*$/.test(text))return refuse('truncated: the calendar does not end');
  if((text.match(/^BEGIN:VCALENDAR[ \t]*\r?$/gm)||[]).length!==1)return refuse('several calendars in one answer');
  const opened=(text.match(/^BEGIN:VEVENT[ \t]*\r?$/gm)||[]).length,closed=(text.match(/^END:VEVENT[ \t]*\r?$/gm)||[]).length;
  if(opened!==closed)return refuse('truncated: an event is not closed');
  let calendar;
  try{const jcal=ICAL.parse(text);if(typeof jcal?.[0]!=='string')return refuse('several calendars in one answer');calendar=new ICAL.Component(jcal);}
  catch{return refuse('the calendar cannot be parsed');}
  if(calendar.name!=='vcalendar')return refuse('not a calendar');
  const components=calendar.getAllSubcomponents('vevent');
  if(components.length!==opened)return refuse('truncated: events were lost in parsing');
  if(!components.length)return refuse('empty calendar');
  const calendarUid=calendar.getFirstPropertyValue('uid');
  if(!calendarUid)return refuse('the calendar has no identity');
  let events;
  try{events=withCalendarZones(calendar,()=>components.map(component=>readEvent(component)));}
  catch{return refuse('the calendar cannot be parsed');}
  const uids=new Map();
  for(const event of events)uids.set(event.uid,(uids.get(event.uid)||0)+1);
  if(uids.has(''))return refuse('an event has no UID');
  if([...uids.values()].some(count=>count>1))return refuse('duplicated events: one UID appears twice');
  // The feed writes the moment it was generated into every DTSTAMP. One stamp for the whole reading, or none that can be trusted.
  const stamps=new Set(events.map(event=>event.stamp));
  let generated=null,generationProblem=null;
  if(stamps.has(null))generationProblem='an event has no UTC DTSTAMP';
  else if(stamps.size>1)generationProblem='DTSTAMP differs between events';
  else{
    generated=[...stamps][0];
    if(Date.parse(generated)>Date.parse(at)+CLOCK_SKEW_MS){generated=null;generationProblem='DTSTAMP is later than the reading';}
  }
  return {...base,ok:true,calendarUid,generated,generationProblem,events:events.map(({stamp,...event})=>event)};
}

function readEvent(component){
  const event=new ICAL.Event(component),url=String(component.getFirstPropertyValue('url')||'');
  const series=url.match(/\/detail\/(\d+)(?:[/?#]|$)/)?.[1]||null,unclear=[];
  if(['rrule','rdate','recurrence-id'].some(name=>component.hasProperty(name)))unclear.push('recurrence');
  let start=null,end=null,startAt=null;
  const day=event.startDate?event.startDate.toString().slice(0,10):'';
  try{
    if(!event.startDate)throw Error('no start');
    start=swissStamp(event.startDate);
    end=component.hasProperty('dtend')||component.hasProperty('duration')?swissStamp(event.endDate):null;
    startAt=event.startDate.isDate?null:event.startDate.toJSDate().toISOString();
  }catch{unclear.push('time zone');}
  if(start&&!start.time)unclear.push('all day');
  if(start?.time&&!end?.time)unclear.push('no end');
  else if(start?.time&&(end.date!==start.date||end.time<=start.time))unclear.push('end');
  const dtstamp=component.getFirstPropertyValue('dtstamp');
  const stamp=dtstamp&&!dtstamp.isDate&&dtstamp.zone===ICAL.Timezone.utcTimezone?dtstamp.toJSDate().toISOString():null;
  return {uid:String(event.uid||''),url,identity:canonicalUrl(url),series,title:exactText(event.summary),location:exactText(event.location),
    start,end,startAt,day:start?.date||day,cancelled:String(component.getFirstPropertyValue('status')||'').toUpperCase()==='CANCELLED',
    unclear:[...new Set(unclear)],stamp};
}

const ahead=(event,now)=>event.startAt?Date.parse(event.startAt)>Date.parse(now):event.day>=zurich(now).date;

// Whole-feed screen against the last complete reading. A cancelled or moved session keeps its uid, so a season change is not a loss.
export function completeness(capture,last,expectedCalendar){
  if(!capture.ok)return {ok:false,reason:capture.reason};
  if(expectedCalendar&&capture.calendarUid!==expectedCalendar)return {ok:false,reason:'another calendar'};
  if(!last)return {ok:true,kept:null,first:true};
  if(capture.calendarUid!==last.calendarUid)return {ok:false,reason:'another calendar'};
  if(capture.rawHash===last.rawHash)return {ok:true,kept:1,repeated:true};
  if(Date.parse(capture.at)<=Date.parse(last.at))return {ok:false,reason:'the reading is not later than the last complete one'};
  if(capture.generated&&last.generated&&Date.parse(capture.generated)<Date.parse(last.generated))
    return {ok:false,reason:'stale: generated before the last complete reading'};
  const before=(last.ahead||[]).filter(([,startAt])=>Date.parse(startAt)>Date.parse(capture.at)),uids=new Set(capture.events.map(event=>event.uid));
  const kept=before.length?before.filter(([uid])=>uids.has(uid)).length/before.length:1;
  return kept>=MIN_KEPT?{ok:true,kept}:{ok:false,reason:'sessions missing',kept};
}

// Two readings are one observation unless they are different captures with different DTSTAMPs, generated and read 20 hours apart.
export function independent(a,b){
  if(!a?.rawHash||!b?.rawHash||!a.generated||!b.generated||a.rawHash===b.rawHash||a.generated===b.generated)return false;
  return Date.parse(b.at)-Date.parse(a.at)>=MIN_INTERVAL_MS&&Date.parse(b.generated)-Date.parse(a.generated)>=MIN_INTERVAL_MS;
}

// Session by session, by uid: what a later complete reading says about the sessions that were ahead. A cancelled session is followed like
// any other, so its return, its disappearance and a session that arrives already cancelled are changes too.
export function changes(before,after,now){
  const next=new Map(after.map(event=>[event.uid,event])),old=new Set(before.map(event=>event.uid));
  const out={moved:[],relocated:[],renamed:[],cancelled:[],restored:[],withdrawn:[],withdrawnCancelled:[],added:[],addedCancelled:[]};
  for(const event of before.filter(item=>ahead(item,now))){
    const current=next.get(event.uid),at=stampText(event.start);
    if(!current){out[event.cancelled?'withdrawnCancelled':'withdrawn'].push(at);continue;}
    if(current.cancelled!==event.cancelled)out[current.cancelled?'cancelled':'restored'].push(at);
    if(stampText(current.start)!==stampText(event.start)||stampText(current.end)!==stampText(event.end))out.moved.push([at,stampText(current.start),stampText(current.end)]);
    if(current.location!==event.location)out.relocated.push([at,current.location]);
    if(current.title!==event.title)out.renamed.push([at,current.title]);
  }
  for(const event of after)if(!old.has(event.uid)&&ahead(event,now))out[event.cancelled?'addedCancelled':'added'].push(stampText(event.start));
  return out;
}
const changed=diff=>Object.values(diff).some(list=>list.length);

// The accepted chain of a card for this feed, in registry order: [previousSeries of the first link, series of every link].
export function acceptedChain(cardId,feedUrl,links){
  const chain=links.filter(link=>link.cardId===cardId&&link.feed===feedUrl);
  return {chain,accepted:chain.length?[chain[0].previousSeries,...chain.map(link=>link.series)]:[]};
}

// Exact occurrences a card cites, as seen in complete readings: the stored ones and those of the present reading.
function citedOccurrences(record,config){
  const prefix=canonicalUrl(config.provider)+'/detail/';
  return [...new Set((record.sources||[]).map(source=>source.url).filter(url=>canonicalUrl(url)?.startsWith(prefix)))];
}
function seenOccurrences(cited,capture,stored=[]){
  const rows=new Map();
  for(const row of stored)if(cited.includes(row.url))rows.set([row.url,row.title,row.location].join('|'),row);
  if(capture)for(const event of capture.events)if(cited.includes(event.url))
    rows.set([event.url,event.title,event.location].join('|'),{url:event.url,title:event.title,location:event.location,series:event.series,
      calendarUid:capture.calendarUid,rawHash:capture.rawHash,at:capture.at});
  return [...rows.values()];
}

// What the series of a card is. Returns {status:'ok',...} or a status a person has to read.
export function cardReference(record,{config,feedUrl,links,occurrences,calendarUid}){
  const {chain,accepted}=acceptedChain(record.id,feedUrl,links),cited=citedOccurrences(record,config);
  if(chain.length){
    const last=chain.at(-1),identities=new Set((record.sources||[]).map(source=>canonicalUrl(source.url)));
    if(!accepted.some(series=>identities.has(seriesIdentity(last,series))))
      return {status:'needs-person',source:'link',problems:['the card cites no series of its link; the link does not apply']};
    if(calendarUid&&last.calendarUid!==calendarUid)return {status:'another-calendar',source:'link'};
    const strange=occurrences.filter(row=>row.title!==exactText(last.title));
    if(strange.length)return {status:'needs-person',source:'link',problems:['a cited occurrence names another activity than the link'],
      options:strange.map(({url,title,location})=>({url,title,location}))};
    return {status:'ok',source:'link',title:exactText(last.title),location:exactText(last.location),series:last.series,calendarUid:last.calendarUid,
      accepted,past:accepted.slice(0,-1),previousOccurrence:last.evidence.nextOccurrence,previousSnapshot:last.evidence.nextSnapshot};
  }
  if(!cited.length)return null;
  if(!occurrences.length)return {status:'no-reference',source:'occurrence',reason:'no cited occurrence was seen in a complete reading'};
  const pairs=new Map(occurrences.map(row=>[`${row.title}|${row.location}`,row]));
  if(pairs.size>1)return {status:'ambiguous-reference',source:'occurrence',options:[...pairs.values()].map(({url,title,location,series})=>({url,title,location,series}))};
  const series=[...new Set(occurrences.map(row=>row.series))];
  if(series.length!==1||!series[0])return {status:'ambiguous-reference',source:'occurrence',reason:'the card cites several series',series};
  const row=occurrences[0];
  if(calendarUid&&occurrences.some(item=>item.calendarUid!==calendarUid))return {status:'another-calendar',source:'occurrence'};
  return {status:'ok',source:'occurrence',title:row.title,location:row.location,series:series[0],calendarUid:row.calendarUid,accepted:series,past:[],
    previousOccurrence:row.url,previousRawHash:row.rawHash};
}

// The continuation of one reference in one complete reading.
export function detectContinuation(reference,capture,{config,now,takenOffers=new Map(),cardId=null}){
  if(reference?.status!=='ok')return {status:reference?.status||'no-reference'};
  if(capture.calendarUid!==reference.calendarUid)return {status:'another-calendar'};
  const ofSupplier=event=>Boolean(event.series)&&event.identity===seriesIdentity(config,event.series);
  const future=capture.events.filter(event=>ahead(event,now)),title=reference.title,key=loose(title);
  const same=future.filter(event=>event.title===title),here=same.filter(event=>ofSupplier(event)&&event.location===reference.location);
  const near=future.filter(event=>event.title!==title&&loose(event.title).includes(key));
  const elsewhere=same.filter(event=>ofSupplier(event)&&event.location!==reference.location),foreign=same.filter(event=>!ofSupplier(event));
  const live=here.filter(event=>!event.cancelled),running=[...new Set(live.map(event=>event.series))];
  const fresh=running.filter(series=>!reference.accepted.includes(series));
  const notAccepted=event=>!reference.accepted.includes(event.series);
  const notes=[...(near.length?[`similar title: ${near.length}`]:[]),...(elsewhere.length?[`same title at another place: ${elsewhere.length}`]:[])];
  if(!fresh.length){
    // Only what could hide a new series stops the watch; a changed session of an accepted series is a published-date warning.
    const problems=[...(near.some(notAccepted)?['a similar title under another series']:[]),...(elsewhere.some(notAccepted)?['the same title at another place under another series']:[]),
      ...(foreign.length?['the same title outside the supplier series']:[])];
    if(problems.length)return {status:'needs-person',problems,near:near.map(event=>event.url),elsewhere:elsewhere.map(event=>event.url)};
    return {status:live.some(event=>event.series===reference.series)?'current-series-runs':'no-continuation',notes};
  }
  if(fresh.length>1)return {status:'needs-person',problems:['several new series'],series:fresh};
  const series=fresh[0],own=here.filter(event=>event.series===series),sessions=own.filter(event=>!event.cancelled);
  const starts=sessions.map(event=>stampText(event.start)),returned=running.filter(item=>reference.past.includes(item));
  const offer=`${seriesIdentity(config,series)}|${key}`,taken=takenOffers.get(offer);
  const problems=[...(near.length?['similar title']:[]),...(elsewhere.length?['same title at another place']:[]),
    ...(foreign.length?['the same title outside the supplier series']:[]),
    ...(returned.length?[`an earlier accepted series has sessions ahead: ${returned.join(', ')}`]:[]),
    ...(Number(series)<Math.max(...reference.accepted.map(Number))?['the new series number is lower than an accepted one']:[]),
    ...(own.some(event=>!event.uid.startsWith(uidPrefix(config,capture.calendarUid,series)))?['series number and event identity differ']:[]),
    ...(new Set(starts).size<starts.length?['two sessions at one time']:[]),
    ...(own.some(event=>event.unclear.length)?['unclear time']:[]),
    ...(taken&&taken!==cardId?[`the series is already linked to ${taken}`]:[])];
  const leftOut=future.filter(event=>event.series===series&&ofSupplier(event)&&event.title!==title).map(event=>({title:event.title,url:event.url,start:event.start}));
  const set=own.map(({uid,url,title:name,location,start,end,startAt,day,cancelled,unclear})=>({uid,url,title:name,location,start,end,startAt,day,cancelled,unclear}))
    .sort((a,b)=>stampText(a.start).localeCompare(stampText(b.start))||a.uid.localeCompare(b.uid));
  return {status:problems.length?'needs-person':'candidate',problems,series,sessions:set,leftOut,notes};
}

// The next state of a proposal after one complete reading that gave this candidate. Equal exact sets extend the run of readings; any
// change starts it again with this reading. A reading already in the run (the same capture) adds nothing.
export function observe(entry,{cardId,reference,result,reading,now}){
  const fresh={key:null,cardId,previousSeries:reference.series,series:result.series,title:reference.title,location:reference.location,
    sessions:result.sessions,readings:[reading],firstSeen:now,lastChange:null};
  if(!entry||entry.previousSeries!==reference.series||entry.series!==result.series||entry.title!==reference.title||entry.location!==reference.location)
    return {...fresh,key:proposalKey(cardId,result.series)};
  const diff=changes(entry.sessions,result.sessions,reading.at);
  if(changed(diff))return {...fresh,key:entry.key,firstSeen:entry.firstSeen,lastChange:{at:reading.at,rawHash:reading.rawHash,changes:diff}};
  if(entry.readings.some(item=>item.rawHash===reading.rawHash))return entry;
  const readings=[...entry.readings,reading];
  return {...entry,sessions:result.sessions,readings:readings.length>KEEP_READINGS?[readings[0],...readings.slice(-(KEEP_READINGS-1))]:readings};
}
export const proposalKey=(cardId,series,feedId='')=>[feedId,cardId,series].join('|');

export function proposalStatus(entry){
  const last=entry.readings.at(-1),confirmed=entry.readings.slice(0,-1).some(item=>independent(item,last));
  if(confirmed)return {status:'ready-for-review',needs:null};
  const first=entry.readings[0],earliest=new Date(Date.parse(first.at)+MIN_INTERVAL_MS).toISOString();
  const needs=[`a second complete reading with the same sessions, from another capture with another DTSTAMP, at least 20 hours after the first (from ${earliest})`];
  if(entry.readings.some(item=>!item.generated))needs.push('a reading whose DTSTAMP is one UTC value for the whole feed');
  return {status:'awaiting-second-reading',needs:needs.join('; ')};
}

// A card's published future dates against one complete reading, at once. Cards hold no uid, so a row is found by its date and start; a
// moved session therefore reads as not seen, with no new time.
export function publishedWarnings(record,reference,capture,{config,now,lastDay}){
  const {date:today,time:clock}=zurich(now),ofSupplier=event=>Boolean(event.series)&&event.identity===seriesIdentity(config,event.series);
  const pool=capture.events.filter(event=>ofSupplier(event)&&(reference.accepted.includes(event.series)||event.title===reference.title));
  const warnings=[],unchecked=[];
  for(const row of record.events||[]){
    if(!row?.date||row.date<today||row.date===today&&row.start&&row.start<=clock)continue;
    const at={date:row.date,start:row.start||null,end:row.end||null};
    if(lastDay&&row.date>lastDay){unchecked.push({...at,reason:'after the last date the feed holds'});continue;}
    const found=pool.filter(event=>event.start?.date===row.date&&(!row.start||event.start.time===row.start));
    const exact=found.filter(event=>event.title===reference.title&&event.location===reference.location);
    const matches=found.length>1&&exact.length===1?exact:found;
    const add=(kind,event,extra={})=>warnings.push({cardId:record.id,kind,...at,...(event&&{uid:event.uid,url:event.url,series:event.series}),...extra});
    if(!matches.length){add('not-seen',null,{note:'not seen in the feed; this is not a cancellation'});continue;}
    if(matches.length>1){add('ambiguous',null,{urls:matches.map(event=>event.url)});continue;}
    const event=matches[0];
    if(event.cancelled)add('cancelled',event);
    if(event.unclear.length)add('unclear-time',event,{unclear:event.unclear});
    else if(row.end&&event.end?.time!==row.end)add('time',event,{now:{start:event.start?.time||null,end:event.end?.time||null}});
    if(event.location!==reference.location)add('place',event,{now:event.location});
    if(event.title!==reference.title)add('title',event,{now:event.title});
  }
  return {warnings,unchecked};
}

const freshState=()=>({calendarUid:null,lastComplete:null,references:{},proposals:{},warnings:{},lastReading:null});

// One run of the watch for one feed. `text` is the raw answer (null when the request failed, with `failure` saying why).
export function watchSeries({feed,text=null,finalUrl=feed.url,failure=null,now,records,links,state}){
  const config={provider:feed.seriesWatch.provider,eventUid:feed.seriesWatch.eventUid};
  const next={...freshState(),...structuredClone(state||{})};
  const pendingList=reason=>Object.values(next.proposals).map(entry=>({...summarize(entry,feed.id),
    status:'not-checked',decision:'wait-for-fresh-reading',checkedThisRun:false,needs:[reason],reason}));
  const notChecked=reason=>{
    next.lastReading={at:now,status:'not-checked',reason};
    return {state:next,section:{feedId:feed.id,status:'not-checked',reason,cards:[],proposals:pendingList(reason),warnings:[],ended:[],
      note:'Nothing was checked in this reading: a missing session is not a cancellation and no proposal moved forward.'}};
  };
  if(links?.error)return notChecked(`calendar-series.json cannot be read: ${links.error}`);
  const own=(links||[]).filter(link=>link.feed===feed.url);
  const registryCalendars=[...new Set(own.map(link=>link.calendarUid))];
  if(registryCalendars.length>1)return notChecked('calendar-series.json names two calendars for this feed');
  if(failure)return notChecked(`feed failed: ${failure}`);
  const capture=readCapture(text,{feed:feed.url,finalUrl,at:now});
  const expected=registryCalendars[0]||next.calendarUid;
  const complete=completeness(capture,next.lastComplete,expected);
  if(!complete.ok)return notChecked(complete.reason);
  next.calendarUid??=capture.calendarUid;
  const reading={rawHash:capture.rawHash,at:capture.at,generated:capture.generated};
  const lastDay=capture.events.map(event=>event.day).filter(Boolean).sort().at(-1)||null;
  const takenOffers=new Map();
  for(const link of links||[])for(const series of [link.previousSeries,link.series])takenOffers.set(`${seriesIdentity(link,series)}|${loose(link.title)}`,link.cardId);
  // Reference and continuation for every card that cites the supplier or has a link for this feed.
  const rows=[];
  for(const record of records){
    const cited=citedOccurrences(record,config),occurrences=seenOccurrences(cited,capture,next.references[record.id]);
    if(occurrences.length)next.references[record.id]=occurrences;else delete next.references[record.id];
    const reference=cardReference(record,{config,feedUrl:feed.url,links:own,occurrences,calendarUid:capture.calendarUid});
    if(!reference)continue;
    rows.push({record,reference,result:detectContinuation(reference,capture,{config,now,takenOffers,cardId:record.id})});
  }
  // Two cards that would continue into one series: neither is proposed.
  const claims=new Map();
  for(const row of rows)if(row.result.series&&['candidate','needs-person'].includes(row.result.status)){
    const key=`${row.result.series}|${loose(row.reference.title)}`;claims.set(key,[...(claims.get(key)||[]),row.record.id]);
  }
  for(const row of rows){
    const others=row.result.series?(claims.get(`${row.result.series}|${loose(row.reference.title)}`)||[]).filter(id=>id!==row.record.id):[];
    if(others.length){row.result={...row.result,status:'needs-person',problems:[...(row.result.problems||[]),`another card has the same continuation: ${others.join(', ')}`]};}
  }
  const proposals={},ended=[],warnings=[],cards=[],currentWarnings={};
  for(const {record,reference,result} of rows){
    const previous=next.proposals[record.id];
    if(result.status==='candidate'){
      const entry=observe(previous,{cardId:record.id,reference,result,reading,now});
      entry.leftOut=result.leftOut;entry.calendarUid=reference.calendarUid;entry.provider=config.provider;
      entry.previousOccurrence=reference.previousOccurrence;entry.previousSnapshot=reference.previousSnapshot||null;entry.previousRawHash=reference.previousRawHash||null;
      if(previous&&previous.key!==entry.key)ended.push({cardId:record.id,series:previous.series,reason:`another continuation: ${result.series}`});
      proposals[record.id]=entry;
    }else if(previous)ended.push({cardId:record.id,series:previous.series,reason:result.status,...(result.problems&&{problems:result.problems})});
    if(reference.status==='ok'){
      const found=publishedWarnings(record,reference,capture,{config,now,lastDay});
      for(const warning of found.warnings){
        const key=[record.id,warning.kind,warning.date,warning.start||''].join('|');
        currentWarnings[key]=next.warnings[key]||now;warnings.push({...warning,firstSeen:currentWarnings[key],decision:'urgent-check'});
      }
      if(found.unchecked.length)cards.push({cardId:record.id,uncheckedDates:found.unchecked});
    }
    const card={cardId:record.id,reference:reference.source,status:result.status,...(reference.series&&{series:reference.series}),
      ...(result.series&&{continuation:result.series}),...(result.problems?.length&&{problems:result.problems}),
      ...(reference.options&&{options:reference.options}),...(reference.problems&&{problems:reference.problems}),...(reference.reason&&{reason:reference.reason}),
      ...(result.notes?.length&&{notes:result.notes})};
    const existing=cards.find(item=>item.cardId===record.id);
    if(existing)Object.assign(existing,card);else cards.push(card);
  }
  for(const [cardId,entry] of Object.entries(next.proposals))if(!rows.some(row=>row.record.id===cardId))
    ended.push({cardId,series:entry.series,reason:'the card no longer cites the supplier'});
  next.proposals=proposals;next.warnings=currentWarnings;
  if(!complete.repeated)next.lastComplete={rawHash:capture.rawHash,at:capture.at,generated:capture.generated,calendarUid:capture.calendarUid,
    ahead:capture.events.filter(event=>event.startAt&&ahead(event,now)).map(event=>[event.uid,event.startAt])};
  next.lastReading={at:now,status:'checked',rawHash:capture.rawHash,generated:capture.generated,...(complete.repeated&&{repeated:true})};
  return {state:next,section:{feedId:feed.id,status:'checked',
    reading:{rawHash:capture.rawHash,at:capture.at,generated:capture.generated,...(capture.generationProblem&&{generationProblem:capture.generationProblem}),
      kept:complete.kept,...(complete.repeated&&{repeated:'the same capture as the last complete reading: not a new observation'})},
    cards:cards.sort((a,b)=>a.cardId.localeCompare(b.cardId)),
    proposals:Object.values(proposals).map(entry=>({...summarize(entry,feed.id),checkedThisRun:true})),warnings,ended}};
}

function summarize(entry,feedId){
  const {status,needs}=proposalStatus(entry),zone=stamp=>stamp?{date:stamp.date,time:stamp.time}:null;
  const row=event=>({date:event.start?.date||event.day,start:event.start?.time||null,end:event.end?.time||null,uid:event.uid,url:event.url});
  const sessions=entry.sessions.filter(event=>!event.cancelled),last=entry.readings.at(-1);
  return {key:proposalKey(entry.cardId,entry.series,feedId),feedId,cardId:entry.cardId,previousSeries:entry.previousSeries,series:entry.series,
    title:entry.title,location:entry.location,calendarUid:entry.calendarUid,provider:entry.provider,status,needs,
    readings:entry.readings,firstSeen:entry.firstSeen,lastChange:entry.lastChange,
    sessions:sessions.map(row),cancelledSessions:entry.sessions.filter(event=>event.cancelled).map(row),
    lastSession:zone(sessions.at(-1)?.end),otherActivitiesLeftOut:entry.leftOut||[],
    evidence:{previousOccurrence:entry.previousOccurrence||null,previousSnapshot:entry.previousSnapshot||null,previousRawHash:entry.previousRawHash||null,
      nextOccurrence:sessions[0]?.url||null,nextRawHash:last?.rawHash||null},
    decision:status==='ready-for-review'?'proposal-for-review':'wait-for-second-reading'};
}
