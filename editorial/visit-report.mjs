// Offline, read-only report over captured snapshots: which first-visit facts have a candidate passage waiting for review.
// Prints ids, field names, values and snapshot positions only; never page text, addresses or names. Writes, queues, fetches and approves nothing.
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {evidenceProblem,publicUrl,snapshot,validInstant,validateSnapshot} from './evidence.mjs';
import {practicalFieldApplies,validDate} from './field-contract.mjs';
import {loadCatalog} from './quality.mjs';
import {screenVisitSources} from './visit-screen.mjs';

// The age the controller accepts for evidence (workflow.mjs).
const MAX_AGE_DAYS=7;
const MAX_FILE_BYTES=20_000_000;
const FIELDS=['singleVisit','checkPlaces','deadline','trial','booking','commitment'];
const CAPTURE_PARSERS=new Set(['cheerio-visible-body-v1','plain-text-v1','calendar-raw-v1','pdftotext-layout-v1','tesseract-eng-poster-v1','monitor-view-v2']);
const WITHHELD='Stale capture withheld from screening.';
// Parsers the controller's snapshot history also holds. They are no captures of a whole page for every card (a selected calendar is
// scoped to one card), so --controller-archive verifies and counts them and uses nothing of them. Any other parser still fails the read.
const ARCHIVE_SKIPPED_PARSERS=['calendar-selected-zurich-v1','synthetic-fixture-v1','monitor-text-v1','monitor-text-v2'];

// Only the code of this error is ever printed: a message of fs or JSON.parse can quote a path or file content.
export class ReportError extends Error{constructor(code){super(code);this.code=code;}}

const compare=(a,b)=>a<b?-1:a>b?1:0;

// A page that may describe several offers: which one a passage belongs to is uncertain. Only a warning for review, read from a few direct
// German, French and English wordings; its absence does not show that a page describes one offer.
const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').toLowerCase().replace(/’/g,"'").replace(/\s+/gu,' ');
// A course sold by the quarter, term or year, beside sign-up for single sessions.
const BUNDLE=/\b(?:(?:cours|classes?|ateliers?|inscriptions?|abonnements?|forfaits?) (?:annuel\w*|semestriel\w*|trimestriel\w*|a l'annee|au semestre|au trimestre)|(?:a|pour) l'annee|pour toute l'annee|(?:jahres|semester|quartals)(?:kurs|anmeldung)\w*|in (?:quartale|semester) (?:eingeteilt|unterteilt|gegliedert)|(?:annual|term|termly) (?:class(?:es)?|courses?|enrol+ment|registration)|(?:year|term|semester)-long (?:class(?:es)?|courses?))\b/;
const PER_SESSION=/\b(?:a la carte|a la seance|(?:au )?cours par cours|seance par seance|choisissez librement|sans inscription (?:annuelle|a l'annee)|(?:inscription|reservation)\b[^.!?]{0,120}\b(?:le cours|la seance) du (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) (?:suivant|prochain)|drop-?ins?|einzeln (?:buchbar|buchen)|einzel(?:lektion|stunde)\w* (?:buchbar|buchen)|ohne (?:jahres|semester)anmeldung|pay[- ]as[- ]you[- ]go|book (?:each|individual|single) (?:session|class))\b/;
// "Without annual enrolment" is not a bundled offer, and "no drop-ins" is not a single-session one.
const NO_BUNDLE=/\b(?:sans|pas d'|pas de|aucune?|ohne|keine?|no|without) ?(?:(?:inscription|engagement|abonnement|cours) (?:annuel\w*|a l'annee|au semestre|au trimestre)|(?:jahres|semester|quartals)(?:kurs|anmeldung)\w*|(?:annual|term|termly) (?:class(?:es)?|courses?|enrol+ment|registration))\b/g;
const NO_SESSION=/\b(?:no|not a|keine?|pas de) (?:cours )?(?:drop-?ins?|a la carte)\b/g;
// Instrument lessons with a trial, beside other kinds of course: the trial and its conditions may be for the instrument lessons only.
const INSTRUMENT=/\b(?:instrumentalunterricht|instrumentallektion\w*|instrumentenunterricht|(?:klavier|gitarren|violin|geigen|cello|floten|blockfloten|schlagzeug)(?:unterricht|lektion\w*)|cours (?:d'instruments?|instrumentaux|de (?:piano|guitare|violon|violoncelle|flute|batterie))|(?:instrument(?:al)?|piano|guitar|violin|cello|flute|drum) (?:lessons?|tuition))\b/;
const TRIAL=/probe(?:lektion|stunde)|schnupper|\b(?:cours|seances?|lecons?) d'essai|\bessai gratuit|\b(?:trial|taster) (?:lesson|class|session)|\bfree (?:trial|taster)\b/;
const EARLY_COURSE=/\b(?:fruherziehung|musikalische grundschule|eltern[- ]kind|eveil musical|initiation musicale|parents?[- ](?:enfants?|bebes?)|early[- ]years music|parent (?:and|&) (?:child|baby))\b/;
// These are often named in passing on an instrument page: one alone is not another offer.
const OTHER_COURSES=[/\b(?:ensemble(?:s|unterricht)|ensembles? (?:class(?:es)?|lessons?))\b/,/\b(?:(?:kinder|jugend)?chor|chorale|choeur|choir)\b/,
  /\b(?:(?:kinder|jugend)?orchester|orchestre|orchestra)\b/,/\b(?:gruppenkurs\w*|cours collectifs?|group (?:class(?:es)?|courses?))\b/,
  /\b(?:tanzkurs\w*|cours de danse|dance class(?:es)?)\b/];
export function mixedOffers(text){
  const x=fold(text);
  return BUNDLE.test(x.replace(NO_BUNDLE,' '))&&PER_SESSION.test(x.replace(NO_SESSION,' '))||
    INSTRUMENT.test(x)&&TRIAL.test(x)&&(EARLY_COURSE.test(x)||OTHER_COURSES.filter(pattern=>pattern.test(x)).length>1);
}

/**
 * Reads the .json files of one flat folder. Any symlink or invalid snapshot fails the whole read: an older capture must not stand in for it.
 * controllerArchive: every file is verified as above, but only the texts the report at asOf can use are held: per URL the captures of the
 * latest instant not after asOf. Older ones are counted as superseded; of future ones only id and URL are kept.
 */
export function readSnapshots(directory,{controllerArchive=false,asOf}={}){
  if(typeof directory!=='string'||!path.isAbsolute(directory))throw new ReportError('snapshots-not-absolute');
  if(controllerArchive&&!validInstant(asOf))throw new ReportError('as-of-invalid');
  let entries;
  try{
    const folder=path.resolve(directory);
    if(!fs.lstatSync(folder).isDirectory())throw Error();
    entries=fs.readdirSync(folder,{withFileTypes:true}).map(entry=>({entry,file:path.join(folder,entry.name)}));
  }catch{throw new ReportError('snapshots-unreadable');}
  const snapshots=[];let ignored=0,superseded=0;
  const latest=new Map(),future={files:0,ids:new Set(),urls:new Set()};
  const ignoredByParser=Object.fromEntries(ARCHIVE_SKIPPED_PARSERS.map(parser=>[parser,0]));
  const keep=page=>{
    if(!controllerArchive){snapshots.push(page);return;}
    const time=Date.parse(page.fetchedAt);
    // A future capture never supersedes one that is current at asOf.
    if(time>Date.parse(asOf)){future.files++;future.ids.add(page.id);future.urls.add(page.url);return;}
    const held=latest.get(page.url);
    if(!held)latest.set(page.url,{time,pages:[page]});
    else if(time===held.time)held.pages.push(page);
    else if(time<held.time)superseded++;
    else{superseded+=held.pages.length;latest.set(page.url,{time,pages:[page]});}
  };
  for(const {entry,file} of entries.sort((a,b)=>compare(a.entry.name,b.entry.name))){
    if(entry.isSymbolicLink())throw new ReportError('snapshot-symlink');
    if(!entry.isFile()||!entry.name.endsWith('.json')){ignored++;continue;}
    try{
      const handle=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
      try{
        const stat=fs.fstatSync(handle);
        if(!stat.isFile()||stat.size>MAX_FILE_BYTES)throw Error();
        const value=validateSnapshot(JSON.parse(fs.readFileSync(handle,'utf8')));
        if(CAPTURE_PARSERS.has(value.parser))keep(value);
        else if(controllerArchive&&ARCHIVE_SKIPPED_PARSERS.includes(value.parser))ignoredByParser[value.parser]++;
        else throw Error();
      }finally{fs.closeSync(handle);}
    }catch{throw new ReportError('snapshot-invalid');}
  }
  if(!controllerArchive)return {snapshots,ignored};
  for(const {pages} of latest.values())for(const page of pages)snapshots.push(page);
  return {snapshots,ignored,superseded,ignoredByParser,future};
}

const citedUrls=card=>[...new Set([...(card.sources||[]).map(source=>source?.url),
  ...Object.entries(card.practical||{}).filter(([key])=>key!=='photo').map(([,fact])=>fact?.source)]
  .flatMap(url=>{try{return [publicUrl(url)];}catch{return [];}}))];

/**
 * records: all catalogue records. snapshots: validated captures. ids: optional filter. asOf: the instant freshness is measured at.
 * withheld: future captures the archive reader counted without holding them ({files, ids, urls}); none of them is among snapshots.
 */
export function visitReport(records,snapshots,{ids=null,asOf,withheld={files:0,ids:new Set(),urls:new Set()}}){
  if(!validInstant(asOf))throw new ReportError('as-of-invalid');
  const cards=records.filter(card=>!['closed','excluded'].includes(card.status));
  const known=new Set(cards.map(card=>card.id));
  if(ids&&(!ids.length||ids.some(id=>!known.has(id))))throw new ReportError('unknown-id');
  const selected=new Set(ids??known);

  const unique=new Map();
  for(const page of snapshots)unique.set(validateSnapshot(page).id,page);
  const future=new Set(withheld.urls),latest=new Map();
  // At one instant the capture goes before the monitor's view of the same bytes.
  const rank=page=>page.parser==='monitor-view-v2'?1:0;
  const ordered=[...unique.values()].sort((a,b)=>Date.parse(b.fetchedAt)-Date.parse(a.fetchedAt)||rank(a)-rank(b)||compare(a.id,b.id));
  const ambiguous=new Set();
  for(const page of ordered){
    if(evidenceProblem(page,asOf,MAX_AGE_DAYS)==='future-evidence'){future.add(page.url);continue;}
    const held=latest.get(page.url);
    if(!held)latest.set(page.url,page);
    else if(Date.parse(held.fetchedAt)===Date.parse(page.fetchedAt)&&rank(held)===rank(page)&&held.textHash!==page.textHash)ambiguous.add(page.url);
  }
  const stale=new Set([...latest].filter(([,page])=>evidenceProblem(page,asOf,MAX_AGE_DAYS)).map(([url])=>url));
  // A stale page keeps its redirect for the shared mark, but none of its text takes part in candidates or conflicts.
  const screened=[...latest.values()].map(page=>stale.has(page.url)?
    snapshot({url:page.url,finalUrl:page.finalUrl,fetchedAt:page.fetchedAt,text:WITHHELD}):page);

  const totals={published:cards.length,selected:selected.size,snapshotFiles:snapshots.length+withheld.files,
    duplicateSnapshots:snapshots.length-unique.size+withheld.files-withheld.ids.size,
    futureSnapshots:[...unique.values()].filter(page=>evidenceProblem(page,asOf,MAX_AGE_DAYS)==='future-evidence').length+withheld.ids.size,
    unusedSnapshots:0,citations:0,usableCitations:0,missingCitations:0,staleCitations:0,futureOnlyCitations:0,skippedCalendarCitations:0,
    ambiguousCitations:0,cardsWithoutSources:0,cardsWithCoverageGaps:0,missingFields:0,missingFieldsWithoutCandidate:0,
    reviewCandidates:0,confirmations:0,blockedCandidates:0};
  const cited=new Set(cards.flatMap(citedUrls));
  totals.unusedSnapshots=[...unique.values()].filter(page=>!cited.has(page.url)).length;

  // Screen every published card before filtering, so that the shared mark does not depend on --ids.
  const results=screenVisitSources(cards,screened);
  const rows=[];
  // Read once per captured page with a candidate, however many cards and candidates use it.
  const pages=new Map(screened.map(page=>[page.id,page])),scopes=new Map();
  const uncertainScope=id=>{
    if(!scopes.has(id))scopes.set(id,mixedOffers(pages.get(id).text));
    return scopes.get(id);
  };
  cards.forEach((card,index)=>{
    if(!selected.has(card.id))return;
    const result=results[index],urls=citedUrls(card),skipped=new Set(result.skippedCalendars);
    const coverage={cited:urls.length,usable:0,missing:0,stale:0,futureOnly:0,skippedCalendar:0};
    for(const url of urls){
      if(!latest.has(url))coverage[future.has(url)?'futureOnly':'missing']++;
      else if(stale.has(url))coverage.stale++;
      else if(skipped.has(url))coverage.skippedCalendar++;
      else{coverage.usable++;if(ambiguous.has(url))totals.ambiguousCitations++;}
    }
    totals.citations+=urls.length;totals.usableCitations+=coverage.usable;totals.missingCitations+=coverage.missing;
    totals.staleCitations+=coverage.stale;totals.futureOnlyCitations+=coverage.futureOnly;totals.skippedCalendarCitations+=coverage.skippedCalendar;
    if(!urls.length)totals.cardsWithoutSources++;
    if(!urls.length||coverage.usable<urls.length)totals.cardsWithCoverageGaps++;

    // A deadline is a gap only where one has to register (as in quality.mjs).
    const missing=FIELDS.filter(key=>card.practical?.[key]?.value==null&&
      (key==='deadline'?card.practical?.booking?.value===true:practicalFieldApplies({...card,languages:card.languages||[]},key)));
    const candidates=result.candidates.map(x=>{
      const blockers=[x.conflict&&'conflict',x.shared&&'shared',!x.applies&&'inapplicable',x.cardProblem&&'cardProblem',
        ambiguous.has(x.url)&&'ambiguousCapture',uncertainScope(x.snapshotId)&&'mixedOffers'].filter(Boolean);
      // confirmation: the card already holds exactly this value. Anything else is a candidate for review. Neither is an approval.
      const kind=x.stated&&isDeepStrictEqual(structuredClone(x.value),structuredClone(x.cardValue))?'confirmation':'candidate';
      // offset and length count in the snapshot text as normalizeQuote reads it.
      return {field:x.field,value:x.value,kind,snapshotId:x.snapshotId,offset:x.offset,length:x.quote.length,blockers};
    }).sort((a,b)=>compare(a.field,b.field)||compare(a.snapshotId,b.snapshotId)||a.offset-b.offset||compare(JSON.stringify(a.value),JSON.stringify(b.value)));
    totals.missingFields+=missing.length;
    totals.missingFieldsWithoutCandidate+=missing.filter(key=>!candidates.some(x=>x.field==='practical.'+key)).length;
    for(const candidate of candidates){
      totals[candidate.kind==='confirmation'?'confirmations':'reviewCandidates']++;
      if(candidate.blockers.length)totals.blockedCandidates++;
    }
    rows.push({id:card.id,missing:missing.map(key=>'practical.'+key),coverage,candidates});
  });
  return {schema:1,approval:'none',asOf,maxAgeDays:MAX_AGE_DAYS,totals,cards:rows.sort((a,b)=>compare(a.id,b.id))};
}

export function parseArguments(args,now=new Date()){
  const options={};let controllerArchive=false;
  for(const argument of args){
    if(argument==='--controller-archive'&&!controllerArchive){controllerArchive=true;continue;}
    const match=argument.match(/^--(snapshots|ids|as-of)=(.+)$/s);
    if(!match||Object.hasOwn(options,match[1]))throw new ReportError('usage');
    options[match[1]]=match[2];
  }
  if(!options.snapshots)throw new ReportError('usage');
  const day=options['as-of'];
  if(day!==undefined&&!validDate(day))throw new ReportError('as-of-invalid');
  return {directory:options.snapshots,ids:options.ids===undefined?null:[...new Set(options.ids.split(',').filter(Boolean))],
    // A given day counts in full, in UTC.
    asOf:day?day+'T23:59:59.999Z':now.toISOString(),...(controllerArchive&&{controllerArchive})};
}

export function run(args,{load=loadCatalog,now}={}){
  const {directory,ids,asOf,controllerArchive}=parseArguments(args,now);
  const {snapshots,ignored,superseded,ignoredByParser,future}=readSnapshots(directory,{controllerArchive,asOf});
  let records;
  try{records=load().ACTIVITIES;if(!Array.isArray(records))throw Error();}catch{throw new ReportError('catalogue-unreadable');}
  const report=visitReport(records,snapshots,{ids,asOf,withheld:future});
  report.totals.ignoredEntries=ignored;
  if(controllerArchive)Object.assign(report.totals,{supersededSnapshots:superseded,ignoredByParser});
  return JSON.stringify(report);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.stdout.write(run(process.argv.slice(2))+'\n');}
  catch(error){
    process.stderr.write(`visit-report failed: ${error instanceof ReportError?error.code:'internal'}\n`);
    process.exitCode=1;
  }
}
