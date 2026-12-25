// Short fields of a card (step 2 of the card redesign, December 2026): what the activity is, when, the price of one visit, the age, the one
// thing to know or do first, a few points to know and the open questions. They are written from the card's own approved English text only,
// never from the web, and an independent reviewer checks them against that text (summarize, review-summary). They are not facts: no fact
// job reads them (editorial/AGENTS.md: fresh extraction must not use old card summaries), and the card keeps its full text.
//
// A summary belongs to one version of the card's text, its sourceRevision. When that text changes, the summary is no longer shown and the
// queue writes a new one; until then the card shows its usual page. The pilot of 2 December 2026 (design/card-summaries-pilot) found that a
// summary written by hand turned a course price into a single ticket, an unconfirmed age into a fact and "free play" into "free of charge",
// and dropped questions; the checks below catch the mechanical part of that (numbers, empty fields that the card fills), the reviewer the rest.
import {digest} from './jobs.mjs';

export const SUMMARY_KINDS=['summarize','review-summary'];
export const SUMMARY_ACTIONS=['book','go','ask','season'];
export const SUMMARY_TEXT_FIELDS=['kind','when','price','priceNote','age','verdict'];
// Limits that fit a phone row and a tile. The first run of real workers (2 December 2026) exceeded tighter ones in 8 of 11 cards by a few words.
export const LIMITS={kind:56,when:64,price:64,priceNote:96,age:56,verdict:160,good:180,ask:220};
const CYRILLIC=new RegExp('['+String.fromCharCode(0x400)+'-'+String.fromCharCode(0x4ff)+']');
const ISO=/^\d{4}-\d{2}-\d{2}$/;
// Contacts are the card's contact block; a summary that repeats them doubles a number that may change (scripts/scan-public.mjs).
const CONTACT=/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:\+41|\b0)[ ]?[0-9]{2}[ ]?[0-9]{3}[ ]?[0-9]{2}[ ]?[0-9]{2}\b|https?:\/\/|www\./i;
// "four weeks" in the card may be "4 weeks" in the summary.
const NUMBER_WORDS=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];

// The part of a card that a summary may draw on. Dates of the check and the next review are left out: a recheck that changes nothing a
// family reads does not make the summary stale.
export function summarySource(card){
  const {photo,gallery,...practical}=card.practical||{};
  return {id:card.id,name:card.name,category:card.category,town:card.town,format:card.format,status:card.status,
    min:card.min??null,max:card.max??null,ageUpperUncertainFrom:card.ageUpperUncertainFrom??null,age:card.age,parent:card.parent,parentDetails:card.parentDetails??null,
    languages:card.languages||[],schedule:card.schedule,days:card.days||[],events:card.events||[],scheduleValidThrough:card.scheduleValidThrough??null,
    address:card.address,addressPrecision:card.addressPrecision??null,price:card.price,priceKind:card.priceKind,amount:card.amount??null,
    contacts:card.contacts||[],intro:card.intro??null,notes:card.notes||[],practical,
    findings:(card.research?.findings||[]).map(f=>({field:f.field||'',text:f.text})),remaining:card.research?.remaining||[]};
}
export const summaryRevision=card=>digest(['summary-source-v1',summarySource(card)]);

// The days a summary points a family to: "Next session Sunday 13 December", "Two sessions left: 9 and 16 December", "next 15.12.2026". Once
// the first of them has passed the advice is out of date, whatever until says. The audit of 25 December 2026 found MiniMove telling families
// to come on 6 December, because until was the end of the season. Read in verdict and when, and in a point that speaks of what comes next.
// A range counts by its end; a day before `from` (the approval) is history ("the booking page showed an error on 10 December").
const MONTH_NAMES=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONTH='(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const WORD_DAYS=`((?:\\d{1,2}(?:\\s*(?:,|and|&)\\s*)?)*\\b\\d{1,2})\\s+(${MONTH})(?:\\s+(20\\d{2}))?`,NUMBER_DAY='\\b(\\d{1,2})\\.(\\d{1,2})\\.(20\\d{2})?';
const DAYS=new RegExp(`${WORD_DAYS}|${NUMBER_DAY}`,'gi');
const RANGE_START=new RegExp(`(?:${WORD_DAYS}|${NUMBER_DAY}|\\b\\d{1,2})\\s*(?:–|-|to|until)\\s*(?=(?:[a-z]+\\s+)?\\d{1,2}(?:\\.\\d{1,2}\\.|\\s+${MONTH}))`,'gi');
const COMING=/\b(?:next|left|remaining|upcoming|coming|first|starts?|last)\b/i;
const iso=(y,m,d)=>{const value=new Date(Date.UTC(y,m-1,d));return value.getUTCMonth()===m-1&&value.getUTCDate()===d?value.toISOString().slice(0,10):null;};
export function pointedDays(summary,from){
  const lines=[summary.verdict,summary.when,...(Array.isArray(summary.good)?summary.good:[]).flatMap(point=>String(point).split(/(?<=[.;])\s+/)).filter(line=>COMING.test(line))];
  const days=new Set();
  for(const line of lines.filter(value=>typeof value==='string'))for(const m of line.replace(RANGE_START,'').matchAll(DAYS)){
    const month=m[2]?MONTH_NAMES.indexOf(m[2].slice(0,3).toLowerCase())+1:Number(m[5]),year=m[3]||m[6];
    for(const d of m[1]?m[1].match(/\d{1,2}/g):[m[4]]){
      // Without a year: the first such day from the approval on, unless it was in the ninety days before it.
      const y=Number(from.slice(0,4)),nearest=[y-1,y,y+1].map(value=>iso(value,month,Number(d))).filter(value=>value&&Date.parse(value)>=Date.parse(from)-90*86400000)[0];
      const day=year?iso(Number(year),month,Number(d)):nearest;
      if(day&&day>=from)days.add(day);
    }
  }
  return [...days].sort();
}
// The last day a summary may be shown: its own until, the first day it points to, and the end of the card's published dates, whichever is first.
export function shownUntil(summary,card,from){
  const end=[card.scheduleValidThrough,...(card.events||[]).map(e=>e.date)].filter(Boolean).sort().at(-1);
  return [summary.until,pointedDays(summary,from)[0],end&&end>=from?end:null].filter(Boolean).sort()[0]??null;
}

const text=value=>typeof value==='string'&&value.trim()!==''&&value===value.trim();
const numbers=value=>String(value).match(/\d+(?:[.,]\d+)?/g)||[];
// The numbers of the card, whole: "12" is one of "2026-12-12", "4.20" of "CHF 4.20", but "2" is not one of "2026". Thousands have no separators in the cards.
const sourceText=card=>JSON.stringify(summarySource(card));

export function summaryProblems(summary,card,{today}={}){
  const problems=[];
  if(!summary||typeof summary!=='object'||Array.isArray(summary))return ['summary is not an object'];
  const allowed=new Set([...SUMMARY_TEXT_FIELDS,'action','good','ask','until']);
  for(const key of Object.keys(summary))if(!allowed.has(key))problems.push(`unknown field ${key}`);
  for(const key of SUMMARY_TEXT_FIELDS){
    const value=summary[key];
    if(value===undefined)problems.push(`${key} is missing (null when the card does not say it)`);
    else if(value!==null&&!text(value))problems.push(`${key} is empty or has spaces around it`);
    else if(value&&value.length>LIMITS[key])problems.push(`${key} is longer than ${LIMITS[key]} characters`);
  }
  if(!text(summary.kind))problems.push('kind is required');
  if(!text(summary.verdict))problems.push('verdict is required');
  if(!SUMMARY_ACTIONS.includes(summary.action))problems.push(`action is one of ${SUMMARY_ACTIONS.join(', ')}`);
  for(const [key,min,max] of [['good',1,5],['ask',0,8]]){
    const list=summary[key];
    if(!Array.isArray(list)||list.length<min||list.length>max){problems.push(`${key} holds ${min} to ${max} points`);continue;}
    list.forEach((item,index)=>{
      if(!text(item))problems.push(`${key}[${index}] is empty`);
      else if(item.length>LIMITS[key])problems.push(`${key}[${index}] is longer than ${LIMITS[key]} characters`);
    });
    if(new Set(list.map(item=>String(item).toLowerCase())).size!==list.length)problems.push(`${key} repeats a point`);
  }
  if(summary.until!==null&&summary.until!==undefined&&(!ISO.test(summary.until)||today&&summary.until<today))problems.push('until is a future date YYYY-MM-DD or null');
  // For a new summary only (today is given): an approved one is cut off at the day it points to (shownUntil) instead.
  const pointed=today&&!problems.length?pointedDays(summary,today)[0]:null;
  if(pointed&&(!summary.until||summary.until>pointed))problems.push(`verdict, when and good point to ${pointed}, but until is ${summary.until??'null'}: leave the nearest date out, the app shows it from the card's sessions`);
  if(summary.until===undefined)problems.push('until is missing (null when nothing in the summary expires)');
  const strings=[...SUMMARY_TEXT_FIELDS.map(key=>summary[key]),...(Array.isArray(summary.good)?summary.good:[]),...(Array.isArray(summary.ask)?summary.ask:[])].filter(v=>typeof v==='string');
  if(strings.some(value=>CYRILLIC.test(value)))problems.push('public text must be English');
  if(strings.some(value=>CONTACT.test(value)))problems.push('no phone numbers, e-mail or web addresses: the card shows its contacts');
  // Every number must come from the card. It does not prove that the number is used correctly; the reviewer checks that.
  // A date written 28.08 gives 28 and 08 as well, so that "28 August" is found.
  const raw=sourceText(card),words=raw.toLowerCase().match(/[a-z]+/g)||[];
  const source=new Set([...numbers(raw).flatMap(n=>[n,...n.split(/[.,]/).map(part=>String(Number(part)))]),
    ...words.map(word=>NUMBER_WORDS.indexOf(word)).filter(n=>n>0).map(String)]);
  const unknown=[...new Set(strings.flatMap(numbers))].filter(n=>!source.has(n));
  if(unknown.length)problems.push(`numbers not in the card: ${unknown.join(', ')}`);
  // What the card publishes is not hidden: a card with a price or an age bound has a price or an age in its summary.
  if(card.priceKind&&card.priceKind!=='unknown'&&summary.price===null)problems.push('price is null but the card publishes one');
  if((card.min!==null&&card.min>0||card.max!==null&&card.max!==undefined)&&summary.age===null)problems.push('age is null but the card publishes an age bound');
  return problems;
}
export function validateSummary(summary,card,options){
  const problems=summaryProblems(summary,card,options);
  if(problems.length)throw Error('Invalid card summary: '+problems.join('; '));
  return summary;
}

// What a reviewer must have checked: every field that holds text, each point and each question.
export const summaryCheckFields=summary=>[...SUMMARY_TEXT_FIELDS.filter(key=>summary[key]!==null),'action','until',
  ...summary.good.map((_,index)=>'good.'+index),...summary.ask.map((_,index)=>'ask.'+index),'lostQuestions'];

// The cards that get summaries: the policy names them while the rollout is a pilot, or says "all".
export function summaryCards(records,policy){
  const scope=policy?.summaries?.cards;
  if(!scope)return [];
  const published=records.filter(card=>!['closed','excluded'].includes(card.status));
  return scope==='all'?published:published.filter(card=>scope.includes(card.id));
}

// The journal of approved summaries and the summaries that are current for the cards as they are now.
export const emptySummaries=project=>({schema:1,project,summaries:[]});
export function currentSummaries(journal,records){
  const byId=new Map(records.map(card=>[card.id,card])),out={};
  for(const entry of journal?.summaries||[]){
    const card=byId.get(entry.cardId);
    // An entry that a later, stricter contract refuses is not shown; the card gets a new summary through the queue.
    if(card&&!['closed','excluded'].includes(card.status)&&entry.sourceRevision===summaryRevision(card)&&!summaryProblems(entry.summary,card).length)
      out[entry.cardId]={...entry.summary,until:shownUntil(entry.summary,card,entry.approvedOn||'2026-12-02')};
  }
  return out;
}

// The public file the app reads: the current summaries only, so a card whose text changed since its summary shows its usual page.
export function summariesScript(journal,records){
  const current=currentSummaries(journal,records);
  return '/* Generated by build.mjs from editorial/approved-summaries.json: the short fields of the cards whose text has not changed since they were\n'+
    '   reviewed (editorial/summary-contract.mjs). Each is also put on its card as card.summary, so that it is part of the card\'s translation\n'+
    '   unit (catalogue-i18n.js) and is shown in German and French with the rest of the card. */\n'+
    'window.MINITANDEM_SUMMARIES = Object.freeze('+JSON.stringify(current,null,1)+');\n'+
    '(window.ACTIVITIES || []).forEach(a => { if (Object.hasOwn(window.MINITANDEM_SUMMARIES, a.id)) a.summary = structuredClone(window.MINITANDEM_SUMMARIES[a.id]); });\n';
}
