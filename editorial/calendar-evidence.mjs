import ICAL from 'ical.js';
import {canonicalUrl} from './discover-events.mjs';
import {snapshot,validateSnapshot,locateQuote} from './evidence.mjs';
import {swissStamp,withCalendarZones} from './calendar-time.mjs';
import {exactText,linkedEvents,readSeriesLinks,seriesLink} from './calendar-series.mjs';

export function calendarEvidence(raw,record,{seriesLinks=readSeriesLinks()}={}){
  validateSnapshot(raw);
  const calendar=new ICAL.Component(ICAL.parse(raw.text));
  if(calendar.name!=='vcalendar')throw Error('Expected VCALENDAR');
  return withCalendarZones(calendar,()=>{
    const links=new Set(record.sources.map(source=>source.url));
    const identities=new Set([...links].map(canonicalUrl).filter(Boolean));
    const events=calendar.getAllSubcomponents('vevent').map(component=>{
      const event=new ICAL.Event(component),url=component.getFirstPropertyValue('url');
      return {component,event,url,identity:canonicalUrl(url)};
    }).filter(item=>item.url&&identities.has(item.identity));
    // An exact occurrence anchors the series title: Tockify reuses IDs for different workshops.
    const anchors=events.filter(item=>links.has(item.url));
    const titles=new Set(anchors.map(item=>item.event.summary));
    // Without an exact occurrence only a declared continuation (calendar-series.json) may name the events of this card.
    const link=seriesLink(record,raw.url,seriesLinks),linked=link&&titles.size<2?linkedEvents(calendar,raw,link):null;
    if(titles.size!==1&&!linked)throw Error('Calendar activity scope is unresolved');
    if(linked&&[...titles].some(title=>exactText(title)!==exactText(link.title)))throw Error('Calendar series link names another activity');
    const anchored=events.filter(item=>titles.has(item.event.summary)).map(({component,event,url})=>({
      url,title:event.summary,description:event.description||'',location:event.location||'',
      start:swissStamp(event.startDate),end:component.hasProperty('dtend')?swissStamp(event.endDate):null,
      cancelled:String(component.getFirstPropertyValue('status')||'').toUpperCase()==='CANCELLED',
      recurrenceUnexpanded:component.hasProperty('rrule')
    }));
    const selected=linked?[...anchored.filter(event=>!linked.events.some(item=>item.url===event.url)),...linked.events]:anchored;
    if(!selected.length)throw Error('No exact calendar events');
    // A cancelled session leaves the dates and is written in another form (6.1.2027, 09:00). As an entry of the same shape it would still
    // contain the title, address, date and time that were quoted before the cancellation, and the old quote would seem confirmed.
    const shown=selected.filter(event=>!event.cancelled),cancelled=selected.filter(event=>event.cancelled)
      .map(event=>`${event.start.date.split('-').reverse().map(Number).join('.')}, ${event.start.time}`);
    const text=JSON.stringify({provenance:{sourceSnapshotId:raw.id,parser:'ical.js',timeZone:'Europe/Zurich',
      interpretation:'Selected source events; dates and times converted by code, not verbatim source quotations.',
      ...(linked&&{seriesLink:{provider:link.provider,previousSeries:link.previousSeries,series:link.series,title:link.title,location:link.location,
        checked:link.evidence.checked,otherActivitiesLeftOut:linked.otherActivities.length}})},events:shown,...(cancelled.length&&{cancelledSessions:cancelled})},null,2);
    return {events:selected,...(linked&&{otherActivities:linked.otherActivities}),evidence:snapshot({url:raw.url,finalUrl:raw.finalUrl,fetchedAt:raw.fetchedAt,
      parser:SELECTED_PARSER,contentType:'application/json',text,rawHash:raw.rawHash})};
  });
}

export const SELECTED_PARSER='calendar-selected-zurich-v1';
// Why a statement drawn from a calendar extract does not hold in a (newer) extract of the same feed, or null. Every session ahead in an
// events value must be there with its date and times: one quoted session does not prove the others.
export function calendarClaimProblem(evidence,{field,value,quote},today){
  if(evidence?.parser!==SELECTED_PARSER)return 'the calendar gives no sessions for this card';
  if(!locateQuote(evidence,quote))return 'the quote is not in the current calendar extract';
  if(field!=='events'||!Array.isArray(value))return null;
  const sessions=JSON.parse(evidence.text).events;
  const missing=value.find(row=>row.date>=today&&!sessions.some(item=>item.start.date===row.date&&
    (!row.start||item.start.time===row.start)&&(!row.end||item.end?.time===row.end)));
  return missing?`${missing.date} ${missing.start||''} is not a session in the current calendar extract`:null;
}

// Two extracts hold the same sessions when they differ only in the capture they were cut from (its id is written in the extract).
export function sameSessions(a,b){
  if(a?.parser!==SELECTED_PARSER||b?.parser!==SELECTED_PARSER||a.url!==b.url)return false;
  const body=item=>{const value=JSON.parse(item.text);delete value.provenance.sourceSnapshotId;return JSON.stringify(value);};
  return body(a)===body(b);
}

export function calendarSchedule(record,events){
  const comparisons=(record.events||[]).map(published=>{
    const dated=events.filter(event=>event.start?.date===published.date&&!event.recurrenceUnexpanded);
    const timed=published.start?dated.filter(event=>event.start.time===published.start):[];
    const found=timed.length?timed:dated;
    if(found.length!==1)return 'not_stated';
    const source=found[0];
    if(source.cancelled)return 'contradicts';
    if(published.start&&source.start.time!==published.start)return source.start.time?'contradicts':'not_stated';
    if(published.end&&(!source.end||!source.end.time))return 'not_stated';
    if(published.end&&(source.end.date!==published.date||source.end.time!==published.end))return 'contradicts';
    return 'supports';
  });
  return comparisons.includes('contradicts')?'contradicts':
    comparisons.length&&comparisons.every(value=>value==='supports')?'supports':'not_stated';
}
