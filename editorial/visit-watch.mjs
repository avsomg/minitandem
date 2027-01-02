// Changes of first-visit conditions between two good monitor readings of one organizer page. Code only: no fetch, model, timer or queue.
// The passages are read by visit-screen.mjs, the mixed-offer warning is that of visit-report.mjs. A signal is a request to read the page:
// it never changes a card, approves nothing, and a statement that is no longer recognised is not a denial. Signals carry field names,
// structured values, reason codes, card ids and stored version ids only: no page text, names, addresses or links.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {publicUrl,snapshot} from './evidence.mjs';
import {screenVisitSources} from './visit-screen.mjs';
import {mixedOffers} from './visit-report.mjs';
import {VISIT_FIELDS as FIELDS} from './visit-status.mjs';
import {scopedReading} from './visit-scope.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
// Recognition changes with these files. Observations of another detector are not compared: they are replaced by a new baseline.
const hashFiles=names=>sha(names.map(name=>fs.readFileSync(new URL(`./${name}`,import.meta.url),'utf8')).join('\0')).slice(0,16);
const READERS=['visit-screen.mjs','visit-conditions.mjs','visit-report.mjs','open-access.mjs','page-text.mjs'];
const DETECTOR=hashFiles(['visit-watch.mjs',...READERS]);
// The page-level reading is still that of 4db016f: a baseline stored then stays comparable, but only while the other reading files are
// byte for byte those of that commit. The first value is its detector, the second the hash of its reading files.
const LEGACY_DETECTOR='51346527ba87d17e';
const LEGACY_COMPARABLE=hashFiles(READERS)==='897c25edcb20dfc4';
// Section readings (visit-scope.mjs) have a key of their own: a change there restarts only them.
const SCOPE=hashFiles(['visit-scope.mjs',...READERS]);
// Bounds: a reading beyond them is treated as truncated and not compared. One pending signal per field, so at most six per source.
// Of the sessions that deadlines are matched to, the latest MAX_EVENTS are used.
const MAX_TEXT=300_000,MAX_VALUES=12,MAX_EVENTS=200;
// A placeholder that stands for "the page just read", so that visit-screen.mjs can be used without the real address.
const PAGE='https://visit-watch.example.org/page';
const BAD_REDIRECT=['trashed','not-found','challenge','domain'];

const plain=value=>JSON.parse(JSON.stringify(value));
const canonical=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
  Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:1)):item);
const active=card=>!['closed','excluded'].includes(card.status);
const cites=(card,url)=>[...(card.sources??[]).map(source=>source?.url),...Object.values(card.practical??{}).map(fact=>fact?.source)]
  .some(value=>{try{return publicUrl(value)===publicUrl(url);}catch{return false;}});

/** What is watched for a source, or null: a calendar, or a source without a linked active card. */
export function visitContext(source,records,parser,rules=null){
  if(!['html','pdf'].includes(source.type))return null;
  const ids=new Set(source.recordIds??[]);
  const cards=records.filter(card=>ids.has(card.id)&&active(card));
  if(!cards.length)return null;
  const shared=cards.length>1||records.some(card=>!ids.has(card.id)&&active(card)&&cites(card,source.url));
  const keyOf=detector=>sha(JSON.stringify([detector,parser,source.url,source.type,source.start??null,source.end??null,source.ignoreLines??[],rules],
    (_,item)=>item instanceof RegExp?item.source:item)).slice(0,16);
  return {cards,shared,key:keyOf(DETECTOR),...LEGACY_COMPARABLE&&{legacyKey:keyOf(LEGACY_DETECTOR)}};
}

const samePage=(context,baseline)=>Boolean(baseline)&&
  (baseline.key===context.key||Boolean(context.legacyKey)&&baseline.key===context.legacyKey);
const fingerprint=(card,rival)=>sha(JSON.stringify([card.name??null,card.town??null,rival])).slice(0,12);
function observeScoped(context,events,text,now){
  const read=scopedReading(context.cards.map(card=>plain(card)),text,events,now);
  return {key:SCOPE,cards:Object.fromEntries(context.cards.map(card=>
    [card.id,{fp:fingerprint(card,read[card.id].rival),values:read[card.id].values}]))};
}
// Section readings exist for exactly the linked cards as they are named now.
function scopedCurrent(context,baseline){
  const held=baseline?.scoped;
  if(held?.key!==SCOPE||Object.keys(held.cards).length!==context.cards.length)return false;
  // With no text, the reading only says which names are shared.
  const now=observeScoped(context,[],'',null);
  return context.cards.every(card=>held.cards[card.id]?.fp===now.cards[card.id].fp);
}

/** True when the next request has to return the full page: a 304 would leave nothing to compare a later change with. */
export const needsVisitBaseline=(context,visit)=>Boolean(context)&&
  !(samePage(context,visit?.baseline)&&scopedCurrent(context,visit.baseline));

/**
 * The stored text version to load for one good reading, or null: only where the page text changed and the comparable baseline has no
 * section readings of this reader (as after the upgrade from 4db016f).
 */
export function previousVisitVersion(context,visit,hash){
  const last=visit?.baseline;
  return context&&samePage(context,last)&&last.hash!==hash&&last.scoped?.key!==SCOPE&&last.version===String(last.hash).slice(0,12)?last.version:null;
}
// The section readings to compare with. Missing ones are read now from the baseline's own text, only if it is exactly that text
// (same hash, within the bound). They are used for this comparison only; anything else leaves the comparison as it is without them.
function previousScoped(context,last,text){
  if(last.scoped?.key===SCOPE||typeof text!=='string'||text.length>MAX_TEXT||sha(text)!==last.hash)return last.scoped;
  try{return observeScoped(context,last.events,text,last.at);}catch{return last.scoped;}
}

// Cards whose own section changed between two readings. A card that was renamed, newly linked or not read so before is not compared.
function moved(before,after,field){
  if(before?.key!==after.key)return [];
  return Object.entries(after.cards).flatMap(([cardId,now])=>{
    const then=before.cards[cardId];
    if(then?.fp!==now.fp)return [];
    const from=then.values[field]??[],to=now.values[field]??[];
    return change(from,to)?[{cardId,before:from,after:to}]:[];
  });
}

// The sessions a deadline can be matched to: those of all linked cards, and those the last reading still names although the catalogue
// has since dropped them. Every card gets the same set, so that which card holds an event does not change what is read.
function sessionsOf(context,prior){
  const known=(prior?.values?.['practical.deadline']??[]).flatMap(value=>value.sessions??[]);
  const events=new Map([...context.cards.flatMap(card=>plain(card.events??[])),...known]
    .filter(event=>event.date&&event.start).map(({date,start})=>[`${date} ${start}`,{date,start}]));
  return [...events].sort(([a],[b])=>a<b?-1:1).slice(-MAX_EVENTS).map(([,event])=>event);
}

function observe(context,events,text,now){
  const page=snapshot({url:PAGE,fetchedAt:now,text,parser:'monitor-text-v2'});
  const cards=context.cards.map(card=>{
    const practical=Object.fromEntries(Object.entries(plain(card.practical??{})).filter(([key])=>key!=='photo')
      .map(([key,fact])=>[key,fact&&typeof fact==='object'?{value:fact.value}:fact]));
    return {id:card.id,format:card.format,languages:plain(card.languages??[]),events,practical,sources:[{url:PAGE}]};
  });
  const values=Object.fromEntries(FIELDS.map(field=>[field,new Map()]));
  const reasons=Object.fromEntries(FIELDS.map(field=>[field,new Set()]));
  for(const result of screenVisitSources(cards,[page]))for(const candidate of result.candidates){
    const {field}=candidate;
    if(!values[field])continue;
    values[field].set(canonical(candidate.value),plain(candidate.value));
    if(candidate.conflict)reasons[field].add('conflict');
    if(!candidate.applies)reasons[field].add('inapplicable');
    if(candidate.cardProblem)reasons[field].add('card-problem');
  }
  const has=(key,value)=>values['practical.'+key].has(canonical(value));
  for(const key of ['booking','commitment','trial','singleVisit','checkPlaces'])
    if(has(key,true)&&has(key,false))reasons['practical.'+key].add('contradiction');
  if(has('singleVisit',true)&&has('commitment',true))for(const key of ['singleVisit','commitment'])reasons['practical.'+key].add('contradiction');
  const deadlines=[...values['practical.deadline'].values()],slots=deadlines.flatMap(value=>value.sessions??[]).map(x=>`${x.date} ${x.start}`);
  if(new Set(slots).size<slots.length||deadlines.length>1&&deadlines.some(value=>!value.sessions))reasons['practical.deadline'].add('contradiction');
  const mixed=mixedOffers(text);
  for(const field of FIELDS){
    if(!values[field].size)continue;
    if(context.shared)reasons[field].add('shared');
    if(mixed)reasons[field].add('mixed-offers');
  }
  return {
    values:Object.fromEntries(FIELDS.map(field=>[field,[...values[field]].sort(([a],[b])=>a<b?-1:1).map(([,value])=>value)])),
    reasons:Object.fromEntries(FIELDS.map(field=>[field,[...reasons[field]].sort()]))
  };
}

// null: the same set of values.
function change(before,after){
  const a=new Set(before.map(canonical)),b=new Set(after.map(canonical));
  const lost=[...a].some(value=>!b.has(value)),gained=[...b].some(value=>!a.has(value));
  return lost?gained?'changed':'removed':gained?'added':null;
}

// A source listed as HTML can answer 200 with a PDF, a JSON error or bare text. Such a body says nothing about the page.
function isHtml(raw){
  const body=String(raw).trim();
  if(body.startsWith('%PDF-')||!/<(?:!doctype\s+html|html|head|body|main|article|section|div|p|h[1-6]|ul|table)\b/i.test(body))return false;
  if(!/^[[{]/.test(body))return true;
  try{JSON.parse(body);return false;}catch{return true;}
}

/**
 * One good reading. visit: the stored {baseline,pending} of the source, never modified here. Returns {visit, row}: what to store and what
 * to put into the result row. A reading that cannot be trusted leaves the stored value as it was (status 'retained').
 * previousText: the stored text of the version that previousVisitVersion() names, if it could be loaded.
 */
export function watchVisit({context,visit,sourceId,type,text,raw,contentType='',status,redirect=null,hash,parser,now,previousText=null}){
  const retained=reason=>({visit,row:{status:'retained',reason}});
  if(status!==200)return retained('partial-response');
  if(BAD_REDIRECT.includes(redirect))return retained('redirect');
  if(/^\s*text\/calendar\b/i.test(contentType)||/^\s*BEGIN:V(?:CALENDAR|EVENT)[ \t]*\r?$/im.test(text))return retained('calendar');
  if(type==='html'&&!isHtml(raw))return retained('not-html');
  if(type==='html'&&/<html[\s>]/i.test(raw)&&!/<\/(?:html|body)\s*>/i.test(raw)||text.length>MAX_TEXT)return retained('truncated');
  const last=visit?.baseline,comparable=samePage(context,last);
  // The same stored text: nothing on the page changed, whatever changed in the catalogue. Section readings that are missing or of other
  // names (a baseline of 4db016f, a renamed or newly linked card) are added from this text, without a signal.
  if(comparable&&last.hash===hash){
    if(scopedCurrent(context,last))return {visit,row:{status:'unchanged'}};
    try{
      const scoped=observeScoped(context,last.events,text,now);
      return {visit:{...visit,baseline:{...last,key:context.key,scoped}},row:{status:'unchanged'}};
    }catch{return retained('screen-failed');}
  }
  // The new text is compared with the sessions of the last reading, so that a changed event or card link alone is no change of the
  // page. What is stored for the next comparison is read with today's sessions.
  const events=sessionsOf(context,comparable?last:null);
  let seen,compared,scoped,scopedCompared;
  try{
    const resessioned=comparable&&canonical(last.events)!==canonical(events);
    seen=observe(context,events,text,now);
    compared=resessioned?observe(context,last.events,text,now):seen;
    scoped=observeScoped(context,events,text,now);
    scopedCompared=resessioned?observeScoped(context,last.events,text,now):scoped;
  }catch{return retained('screen-failed');}
  if([seen,compared].some(reading=>Object.values(reading.values).some(list=>list.length>MAX_VALUES)))return retained('truncated');
  const baseline={key:context.key,hash,version:hash.slice(0,12),parser,at:now,events,...seen,scoped};
  const current={...baseline,...compared};
  const pending={...visit?.pending},signals=[];
  const next={...visit,baseline,pending};
  if(!comparable)return {visit:next,row:{status:'baseline',...(last?{reason:'reader-changed'}:{})}};
  const side=(reading,field)=>({values:reading.values[field],version:reading.version,parser:reading.parser,at:reading.at});
  const earlier=previousScoped(context,last,previousText);
  for(const field of FIELDS){
    const pageChanged=Boolean(change(last.values[field],current.values[field]));
    const sections=moved(earlier,scopedCompared,field);
    if(!pageChanged&&!sections.length)continue;
    const held=pending[field],before=held?.before??side(last,field),after=side(current,field);
    // Per card: the first value before review and the newest after it.
    const entries=new Map((held?.scoped??[]).map(entry=>[entry.cardId,entry]));
    for(const item of sections){
      const first=entries.get(item.cardId)?.before??item.before;
      entries.set(item.cardId,{cardId:item.cardId,kind:change(first,item.after)??'reverted',before:first,after:item.after});
    }
    const scopedList=[...entries.values()].sort((a,b)=>a.cardId<b.cardId?-1:1);
    const scopedOnly=!pageChanged&&(!held||held.reasons.includes('scoped-only'));
    const own=new Set(scopedList.map(entry=>entry.kind).filter(kind=>kind!=='reverted'));
    // Page values that are back do not make a signal reverted while a card's own section still differs.
    const kind=change(before.values,after.values)??(own.size?own.size>1?'changed':[...own][0]:'reverted');
    const reasons=new Set([...held?.reasons??[],...last.reasons[field],...current.reasons[field]]);
    if(scopedList.length)reasons.add('scoped-section');
    if(scopedOnly)reasons.add('scoped-only');else reasons.delete('scoped-only');
    // A value that is gone is only a sentence that is no longer recognised, never a denial.
    if(kind==='removed'||scopedList.some(entry=>entry.kind==='removed'))reasons.add('statement-not-recognised');
    else reasons.delete('statement-not-recognised');
    const identity=[field,context.key,before,after,...scopedList.length?[scopedList]:[]];
    const signal={id:`visit-${sourceId}-${sha(canonical(identity)).slice(0,12)}`,field,kind,review:'required',
      reasons:[...reasons].sort(),cardIds:scopedOnly?scopedList.map(entry=>entry.cardId):context.cards.map(card=>card.id).sort(),before,after,
      ...scopedList.length&&{scoped:scopedList},firstSeen:held?.firstSeen??now,lastSeen:now,changes:(held?.changes??0)+1};
    pending[field]=signal;signals.push(signal);
  }
  return {visit:next,row:signals.length?{status:'signals',signals}:{status:'unchanged'}};
}

/** Every signal nobody has marked as reviewed, from the stored state. */
export const pendingVisitSignals=state=>Object.entries(state.sources??{})
  .flatMap(([sourceId,entry])=>Object.values(entry.visit?.pending??{}).map(signal=>({sourceId,...signal})))
  .sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:FIELDS.indexOf(a.field)-FIELDS.indexOf(b.field));
