// A supplier may give a programme a new series number at the start of a season; the exact occurrence links of a card then vanish from the
// feed and calendarEvidence has no anchor left. calendar-series.json declares, card by card, which new series continues the old one. A link
// holds only by supplier + series number + exact title + exact place, each checked against the feed on every read. Nothing is matched by
// similarity: whatever does not fit exactly raises an error, and the card then gets no calendar evidence.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import ICAL from 'ical.js';
import {canonicalUrl} from './discover-events.mjs';
import {validDate} from './field-contract.mjs';
import {swissStamp} from './calendar-time.mjs';

const file=fileURLToPath(new URL('./calendar-series.json',import.meta.url));
const text=value=>typeof value==='string'&&Boolean(value.trim());
// Layout only: the feed wrote "tous,Rte" until November 2026 and "tous, Rte" since. Words, case, accents and numbers stay significant.
export const exactText=value=>String(value??'').normalize('NFC').replace(/\s+/g,' ').replace(/ ?, ?/g,', ').trim();
const loose=value=>exactText(value).toLocaleLowerCase('fr');
export const seriesIdentity=(link,series=link.series)=>canonicalUrl(`${link.provider}/detail/${series}`);

// A card may have a chain of links, in file order: 756 -> 804, then 804 -> 861. Each later link continues the last series of the same
// feed, supplier and calendar, and no series comes back; the last link is the one in force. A chain is only ever appended to.
export function validateSeriesLinks(registry){
  if(registry?.schema!==1||!Array.isArray(registry.links))throw Error('Invalid calendar series registry');
  const cards=new Map(),offers=new Set();
  for(const link of registry.links){
    const problem=['cardId','feed','provider','calendarUid','previousSeries','series','title','location'].find(key=>!text(link?.[key]));
    if(problem)throw Error(`Invalid calendar series link ${link?.cardId||''}: ${problem}`);
    if(!canonicalUrl(link.feed)||!canonicalUrl(link.provider)||!/^\d+$/.test(link.series)||!/^\d+$/.test(link.previousSeries)||link.series===link.previousSeries)
      throw Error(`Invalid calendar series link ${link.cardId}: address or series`);
    if(!validDate(link.evidence?.checked)||!/^[0-9a-f]{64}$/.test(link.evidence.previousSnapshot||'')||!/^[0-9a-f]{64}$/.test(link.evidence.nextSnapshot||'')||
      canonicalUrl(link.evidence.previousOccurrence)!==seriesIdentity(link,link.previousSeries)||canonicalUrl(link.evidence.nextOccurrence)!==seriesIdentity(link))
      throw Error(`Invalid calendar series link ${link.cardId}: evidence`);
    const offer=[seriesIdentity(link),loose(link.title)].join('|');
    if(offers.has(offer))throw Error(`Repeated calendar series link ${link.cardId}`);
    const chain=cards.get(link.cardId);
    if(chain){
      const last=chain.at(-1),seen=new Set([chain[0].previousSeries,...chain.map(item=>item.series)]);
      if(link.feed!==last.feed||link.provider!==last.provider||link.calendarUid!==last.calendarUid||link.previousSeries!==last.series||seen.has(link.series))
        throw Error(`Repeated calendar series link ${link.cardId}: not a continuation of series ${last.series}`);
      chain.push(link);
    }else cards.set(link.cardId,[link]);
    offers.add(offer);
  }
  return registry.links;
}
export const readSeriesLinks=()=>validateSeriesLinks(JSON.parse(fs.readFileSync(file,'utf8')));

// The link in force of a card for this feed (the last of its chain), or null. The card itself must cite a series of the chain, so a link
// cannot attach a stranger's calendar. A single link is returned as it is; the last link of a longer chain carries `earlierSeries`.
export function seriesLink(record,feed,links=readSeriesLinks()){
  const chain=links.filter(item=>item.cardId===record?.id&&item.feed===feed);
  if(!chain.length)return null;
  const link=chain.at(-1),accepted=[chain[0].previousSeries,...chain.map(item=>item.series)];
  const cited=new Set((record.sources||[]).map(source=>canonicalUrl(source.url)));
  if(!accepted.some(series=>cited.has(seriesIdentity(link,series))))return null;
  return chain.length===1?link:{...link,earlierSeries:accepted.slice(0,-1)};
}

// Another address of the supplier's calendar (a trailing slash, a query) must not bring the unfiltered feed to a linked card.
export const strayCalendar=(record,url,links=readSeriesLinks())=>links.some(link=>link.cardId===record?.id&&link.feed!==url&&
  new URL(link.feed).hostname===new URL(url).hostname);

// The events of the linked series that are exactly this programme. Returns null while the feed holds nothing of the new series.
// Runs inside withCalendarZones.
export function linkedEvents(calendar,raw,link){
  const fail=reason=>{throw Error(`Calendar series link ${link.cardId}: ${reason}`);};
  const identity=seriesIdentity(link),title=exactText(link.title),location=exactText(link.location);
  const all=calendar.getAllSubcomponents('vevent').map(component=>{
    const event=new ICAL.Event(component),url=component.getFirstPropertyValue('url');
    return {component,event,url,identity:canonicalUrl(url),title:exactText(event.summary),location:exactText(event.location)};
  });
  const series=all.filter(item=>item.identity===identity);
  if(!series.length)return null;
  if(new URL(raw.finalUrl||raw.url).hostname!==new URL(link.feed).hostname||calendar.getFirstPropertyValue('uid')!==link.calendarUid)fail('another supplier');
  if(series.some(item=>!String(item.event.uid||'').startsWith(`TKF/${link.calendarUid}/${link.series}/`)))fail('series number and event identity differ');
  const own=series.filter(item=>item.title===title);
  if(!own.length)fail('the series holds only other activities');
  // "Reporté: Café …" or another spelling may be the same programme under a changed notice: a person has to read it.
  if(series.some(item=>item.title!==title&&loose(item.title).includes(loose(title))))fail('a similar title needs a decision');
  if(own.some(item=>item.location!==location))fail('the place differs');
  const known=new Set([identity,...(link.earlierSeries||[link.previousSeries]).map(series=>seriesIdentity(link,series))]);
  if(all.some(item=>item.title===title&&!known.has(item.identity)))fail('another series has the same title');
  const today=swissStamp(ICAL.Time.fromJSDate(new Date(raw.fetchedAt),true)).date,starts=new Set();
  const events=own.map(item=>{
    if(item.component.hasProperty('rrule')||item.component.hasProperty('recurrence-id'))fail('an unexpanded recurrence');
    const start=swissStamp(item.event.startDate),end=item.component.hasProperty('dtend')?swissStamp(item.event.endDate):null;
    if(!start?.time||!end?.time||end.date!==start.date||end.time<=start.time)fail('a session without a clear start and end');
    const key=`${start.date} ${start.time}`;
    if(starts.has(key))fail('two sessions at the same time');
    starts.add(key);
    return {url:item.url,title:item.title,description:item.event.description||'',location:item.location,start,end,
      cancelled:String(item.component.getFirstPropertyValue('status')||'').toUpperCase()==='CANCELLED',recurrenceUnexpanded:false};
  }).sort((a,b)=>`${a.start.date} ${a.start.time}`.localeCompare(`${b.start.date} ${b.start.time}`));
  if(!events.some(event=>!event.cancelled&&event.start.date>=today))fail('no session ahead');
  return {events,otherActivities:series.filter(item=>item.title!==title).map(item=>({title:item.title,url:item.url}))};
}
