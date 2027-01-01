// Offline: which published visit conditions have their cited page watched by the source monitor (and so by visit-watch.mjs).
// A fact is covered only by an HTML or PDF source with the same publicUrl() that links the card. No network, model or queue.
// The report carries card ids, field names, source ids and counts only: no addresses, page text or contacts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {publicUrl} from './evidence.mjs';
import {loadCatalog} from './quality.mjs';
import {VISIT_FIELDS} from './visit-status.mjs';

const KEYS=VISIT_FIELDS.map(field=>field.slice('practical.'.length));
const SUPPORTED=['html','pdf'];
const IMAGE=/\.(?:png|jpe?g|gif|webp|avif|svg|tiff?|heic)$/i;
const active=card=>!['closed','excluded'].includes(card.status);
const normal=value=>{try{return publicUrl(value);}catch{return null;}};
// A source that reads only a part of a page, or selected calendar events: another card is never added to it by code.
const scoped=source=>['start','end','eventIds','calendarName'].some(key=>source[key]!==undefined);
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const unique=list=>[...new Set(list)].sort();

function urlKind(url){
  const {pathname,protocol}=new URL(url);
  if(IMAGE.test(pathname))return 'image';
  if(protocol==='webcal:'||/\.ics$/i.test(pathname)||/\/ics\//i.test(pathname))return 'calendar';
  return null;
}

function sourcesByUrl(sources){
  const map=new Map();
  for(const source of sources){
    const url=normal(source.url);
    if(!url)continue;
    if(!map.has(url))map.set(url,[]);
    map.get(url).push(source);
  }
  return map;
}

/**
 * One row per published visit condition of an active card: a value, or no value but a text that qualifies what is unknown (`unknown`).
 * An entry with neither publishes nothing and is omitted. `url` is internal and never part of the report.
 */
export function visitFacts(records,sources){
  const byUrl=sourcesByUrl(sources),rows=[];
  for(const card of records.filter(active))for(const key of KEYS){
    const fact=card.practical?.[key];
    const unknown=fact?.value===undefined||fact.value===null;
    if(unknown&&!(typeof fact?.text==='string'&&fact.text.trim()))continue;
    const url=fact.source?normal(fact.source):null;
    const row={cardId:card.id,field:'practical.'+key,url,sourceIds:[],unknown};
    rows.push(row);
    if(!url){row.status=fact.source?'invalid-source':'no-source';continue;}
    const same=byUrl.get(url)??[];
    const usable=same.filter(source=>SUPPORTED.includes(source.type));
    row.sourceIds=unique(same.map(source=>source.id));
    const kind=urlKind(url)??(same.length&&!usable.length&&same.some(source=>source.type==='ics')?'calendar':null);
    if(kind)row.status='unsupported-'+kind;
    else if(usable.some(source=>source.recordIds?.includes(card.id)))row.status='covered';
    else if(usable.length)row.status='unlinked';
    else row.status=same.length?'unsupported-type':'missing';
  }
  return rows;
}

function counts(rows){
  return {fields:rows.length,cards:new Set(rows.map(row=>row.cardId)).size,urls:new Set(rows.map(row=>row.url).filter(Boolean)).size};
}

// Per card: every published visit condition covered, only some of them, or none.
function cardCoverage(rows){
  const seen=new Map();
  for(const row of rows){
    const card=seen.get(row.cardId)??{covered:false,gap:false};
    card[row.status==='covered'?'covered':'gap']=true;
    seen.set(row.cardId,card);
  }
  const cards=[...seen.values()];
  return {complete:cards.filter(card=>!card.gap).length,partial:cards.filter(card=>card.gap&&card.covered).length,
    none:cards.filter(card=>!card.covered).length};
}

/** The sanitized report. */
export function visitCoverage(records,sources){
  const rows=visitFacts(records,sources);
  const gaps=rows.filter(row=>row.status!=='covered');
  const group=new Map();
  for(const row of gaps){
    // urlGroup joins the gaps of one page without naming it.
    const urlGroup=row.url?'u-'+sha(row.url).slice(0,10):null;
    const id=[row.cardId,row.status,urlGroup].join('\0');
    if(!group.has(id))group.set(id,{cardId:row.cardId,status:row.status,urlGroup,fields:[],sourceIds:row.sourceIds});
    group.get(id).fields.push(row.field);
  }
  const cited=new Map();
  for(const row of rows)if(row.url){
    if(!cited.has(row.url))cited.set(row.url,[]);
    cited.get(row.url).push(row.cardId);
  }
  const byUrl=sourcesByUrl(sources);
  const covered=counts(rows.filter(row=>row.status==='covered'));
  return {
    total:counts(rows),
    // Part of total, covered and gaps: conditions published as a text without a value.
    unknownQualified:counts(rows.filter(row=>row.unknown)),
    covered:{fields:covered.fields,urls:covered.urls},
    cardCoverage:cardCoverage(rows),
    gaps:counts(gaps),
    byStatus:Object.fromEntries(unique(rows.map(row=>row.status)).map(status=>[status,counts(rows.filter(row=>row.status===status))])),
    sharedPages:[...cited].map(([url,ids])=>({urlGroup:'u-'+sha(url).slice(0,10),cardIds:unique(ids)}))
      .filter(item=>item.cardIds.length>1).sort((a,b)=>a.urlGroup.localeCompare(b.urlGroup)),
    duplicateSources:[...cited.keys()].map(url=>(byUrl.get(url)??[]).filter(source=>SUPPORTED.includes(source.type)))
      .filter(list=>list.length>1).map(list=>({sourceIds:unique(list.map(source=>source.id)),scoped:list.every(scoped)}))
      .sort((a,b)=>a.sourceIds[0].localeCompare(b.sourceIds[0])),
    items:[...group.values()].sort((a,b)=>a.cardId.localeCompare(b.cardId)||a.fields[0].localeCompare(b.fields[0]))
  };
}

// Adds the approved cards to the named existing sources of `next`. Any pair that is not plainly valid stops the whole plan.
function applyLinks(records,next,links){
  const rows=visitFacts(records,next.sources);
  const linked=[];
  for(const {sourceId,cardId} of links){
    const pair=sourceId+':'+cardId;
    const named=next.sources.filter(source=>source.id===sourceId);
    if(named.length!==1)throw Error('Link needs exactly one existing source: '+pair);
    const [source]=named;
    if(!SUPPORTED.includes(source.type)||scoped(source))throw Error('Link needs an unscoped HTML or PDF source: '+pair);
    const url=normal(source.url);
    const cited=rows.filter(row=>row.cardId===cardId&&url&&row.url===url);
    if(!cited.length)throw Error('Card is not active or has no visit condition citing this page: '+pair);
    if(source.recordIds?.includes(cardId))continue;
    if(!cited.some(row=>row.status==='unlinked'))throw Error('Page is already covered or unsupported for this card: '+pair);
    source.recordIds=[...source.recordIds??[],cardId];
    linked.push({sourceId,cardIds:[cardId]});
  }
  return linked;
}

/**
 * Additions that close gaps, without changing `config`. markers: {url: {required:[...]}}. A page that is not listed becomes a new source
 * only with markers. A listed source gets another card only through an explicit `links` pair {sourceId, cardId}, and never when it is
 * scoped. Everything else is flagged. Returns {config, added, linked, flagged}.
 */
export function planAdditions(records,config,markers={},links=[]){
  const next=structuredClone({...config,sources:config.sources});
  const linked=applyLinks(records,next,links);
  const byUrl=sourcesByUrl(next.sources);
  const marked=new Map(Object.entries(markers).map(([url,value])=>[publicUrl(url),value]));
  const cards=new Map(records.map(card=>[card.id,card]));
  const wanted=new Map();
  for(const row of visitFacts(records,next.sources)){
    if(!['missing','unlinked'].includes(row.status))continue;
    if(!wanted.has(row.url))wanted.set(row.url,[]);
    wanted.get(row.url).push(row);
  }
  const added=[],flagged=[];
  for(const [url,rows] of [...wanted].sort(([a],[b])=>a<b?-1:1)){
    const cardIds=unique(rows.map(row=>row.cardId));
    const same=byUrl.get(url)??[];
    if(same.length){
      const open=same.filter(source=>SUPPORTED.includes(source.type)&&!scoped(source));
      flagged.push({reason:open.length?'needs-link':'scoped-source-only',cardIds,sourceIds:unique((open.length?open:same).map(source=>source.id))});
      continue;
    }
    const required=marked.get(url)?.required??[];
    const id='visit-'+sha(url).slice(0,12);
    if(!required.length){flagged.push({reason:'needs-marker',cardIds,sourceIds:[],id,url});continue;}
    if(next.sources.some(source=>source.id===id))throw Error('Source ID already exists: '+id);
    const type=/\.pdf$/i.test(new URL(url).pathname)?'pdf':'html';
    const source={id,url,type,recordIds:cardIds,intervalDays:cardIds.some(card=>cards.get(card)?.format==='event')?14:30,
      required:[...required],...(type==='pdf'?{maxBytes:6000000}:{})};
    next.sources.push(source);added.push(source);
  }
  return {config:next,added,linked,flagged};
}

export function parseArgs(args){
  const modes=[],links=[];
  for(const arg of args){
    const link=/^--link=([^:=\s]+):([^:=\s]+)$/.exec(arg);
    if(link)links.push({sourceId:link[1],cardId:link[2]});
    else if(['--check','--plan','--write'].includes(arg))modes.push(arg);
    else throw Error('Usage: node editorial/visit-coverage.mjs [--check | --plan | --write] [--link=sourceId:cardId ...]');
  }
  if(modes.length>1)throw Error('Use one of --check, --plan, --write');
  const mode=modes[0]??null;
  if(links.length&&mode!=='--plan'&&mode!=='--write')throw Error('--link needs --plan or --write');
  return {mode,links};
}

function cli(args){
  const here=path.dirname(fileURLToPath(import.meta.url));
  const {mode,links}=parseArgs(args);
  const file=path.join(here,'source-watch.json');
  const config=JSON.parse(fs.readFileSync(file,'utf8'));
  const window=loadCatalog(),records=window.ACTIVITIES;
  if(mode==='--plan'||mode==='--write'){
    const markers=JSON.parse(fs.readFileSync(path.join(here,'visit-markers.json'),'utf8'));
    const plan=planAdditions(records,config,markers,links);
    if(mode==='--write'&&(plan.added.length||plan.linked.length))fs.writeFileSync(file,JSON.stringify(plan.config,null,2)+'\n');
    // Local review only: unlike the report, this names the public addresses that would be requested.
    console.log(JSON.stringify({written:mode==='--write',added:plan.added,linked:plan.linked,flagged:plan.flagged},null,2));
    return;
  }
  const report={...visitCoverage(records,config.sources),staleUpdates:window.STALE_UPDATES?.length??0};
  console.log(JSON.stringify(report,null,2));
  if(mode==='--check'&&report.gaps.fields)process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{cli(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=2;}
}
