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

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
// Recognition changes with these files. Observations of another detector are not compared: they are replaced by a new baseline.
const DETECTOR=sha(['visit-watch','visit-screen','visit-conditions','visit-report','open-access','page-text']
  .map(name=>fs.readFileSync(new URL(`./${name}.mjs`,import.meta.url),'utf8')).join('\0')).slice(0,16);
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
  const key=sha(JSON.stringify([DETECTOR,parser,source.url,source.type,source.start??null,source.end??null,source.ignoreLines??[],rules],
    (_,item)=>item instanceof RegExp?item.source:item)).slice(0,16);
  return {cards,shared,key};
}

/** True when the next request has to return the full page: a 304 would leave nothing to compare a later change with. */
export const needsVisitBaseline=(context,visit)=>Boolean(context)&&visit?.baseline?.key!==context.key;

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
 */
export function watchVisit({context,visit,sourceId,type,text,raw,contentType='',status,redirect=null,hash,parser,now}){
  const retained=reason=>({visit,row:{status:'retained',reason}});
  if(status!==200)return retained('partial-response');
  if(BAD_REDIRECT.includes(redirect))return retained('redirect');
  if(/^\s*text\/calendar\b/i.test(contentType)||/^\s*BEGIN:V(?:CALENDAR|EVENT)[ \t]*\r?$/im.test(text))return retained('calendar');
  if(type==='html'&&!isHtml(raw))return retained('not-html');
  if(type==='html'&&/<html[\s>]/i.test(raw)&&!/<\/(?:html|body)\s*>/i.test(raw)||text.length>MAX_TEXT)return retained('truncated');
  const last=visit?.baseline,comparable=last?.key===context.key;
  // The same stored text: nothing on the page changed, whatever changed in the catalogue.
  if(comparable&&last.hash===hash)return {visit,row:{status:'unchanged'}};
  // The new text is compared with the sessions of the last reading, so that a changed event or card link alone is no change of the
  // page. What is stored for the next comparison is read with today's sessions.
  const events=sessionsOf(context,comparable?last:null);
  let seen,compared;
  try{
    seen=observe(context,events,text,now);
    compared=comparable&&canonical(last.events)!==canonical(events)?observe(context,last.events,text,now):seen;
  }catch{return retained('screen-failed');}
  if([seen,compared].some(reading=>Object.values(reading.values).some(list=>list.length>MAX_VALUES)))return retained('truncated');
  const baseline={key:context.key,hash,version:hash.slice(0,12),parser,at:now,events,...seen};
  const current={...baseline,...compared};
  const pending={...visit?.pending},signals=[];
  const next={...visit,baseline,pending};
  if(!comparable)return {visit:next,row:{status:'baseline',...(last?{reason:'reader-changed'}:{})}};
  const side=(reading,field)=>({values:reading.values[field],version:reading.version,parser:reading.parser,at:reading.at});
  for(const field of FIELDS){
    if(!change(last.values[field],current.values[field]))continue;
    const held=pending[field],before=held?.before??side(last,field),after=side(current,field);
    const kind=change(before.values,after.values)??'reverted';
    const reasons=new Set([...held?.reasons??[],...last.reasons[field],...current.reasons[field]]);
    // A value that is gone is only a sentence that is no longer recognised, never a denial.
    if(kind==='removed')reasons.add('statement-not-recognised');else reasons.delete('statement-not-recognised');
    const signal={id:`visit-${sourceId}-${sha(canonical([field,context.key,before,after])).slice(0,12)}`,field,kind,review:'required',
      reasons:[...reasons].sort(),cardIds:context.cards.map(card=>card.id).sort(),before,after,
      firstSeen:held?.firstSeen??now,lastSeen:now,changes:(held?.changes??0)+1};
    pending[field]=signal;signals.push(signal);
  }
  return {visit:next,row:signals.length?{status:'signals',signals}:{status:'unchanged'}};
}

/** Every signal nobody has marked as reviewed, from the stored state. */
export const pendingVisitSignals=state=>Object.entries(state.sources??{})
  .flatMap(([sourceId,entry])=>Object.values(entry.visit?.pending??{}).map(signal=>({sourceId,...signal})))
  .sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:FIELDS.indexOf(a.field)-FIELDS.indexOf(b.field));
