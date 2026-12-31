// Three visit conditions: practical.singleVisit, practical.checkPlaces and practical.deadline. The form of the deadline value, the
// consistency of a resulting card and a code-only floor for the quoted evidence live here. No model. The evidence rules accept a few stated
// wordings in German, French and English; anything else stays unknown. Passing them is not an approval: the independent reviewer decides
// whether the passage means this offer, this condition and, for a deadline, this session.
import {isDeepStrictEqual} from 'node:util';

export const CONDITION_KEYS=Object.freeze(['singleVisit','checkPlaces','deadline']);
export const CONDITION_FIELDS=Object.freeze(CONDITION_KEYS.map(key=>'practical.'+key));

// Years 20xx only, as the app reads them (planning.js validDate).
const isDate=value=>{
  if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))return false;
  const instant=Date.parse(value+'T12:00:00Z');
  return Number.isFinite(instant)&&new Date(instant).toISOString().slice(0,10)===value;
};
const isTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const exactKeys=(value,keys)=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function deadlineValueProblem(value){
  if(exactKeys(value,['date']))return isDate(value.date)?'':'date must be a real YYYY-MM-DD day';
  if(exactKeys(value,['hours']))return Number.isInteger(value.hours)&&value.hours>0&&value.hours<=999?'':'hours must be a whole number from 1 to 999';
  if(!exactKeys(value,['sessions']))return 'value is exactly {date}, {hours} or {sessions}';
  if(!Array.isArray(value.sessions)||!value.sessions.length)return 'sessions must be a nonempty list';
  let previous='';
  for(const session of value.sessions){
    if(!exactKeys(session,['date','start','by','time']))return 'each session is exactly {date,start,by,time}';
    const {date,start,by,time}=session;
    if(!isDate(date)||!isDate(by)||!isTime(start)||time!==null&&!isTime(time))return 'a session has an invalid date or time';
    if(by>date||by===date&&time!==null&&time>start)return 'a session deadline is later than the session';
    if(date+' '+start<=previous)return 'sessions must be unique and ordered by date and start';
    previous=date+' '+start;
  }
  return '';
}

// The same shape for the native worker output schema (worker-schema.mjs).
const object=properties=>({type:'object',additionalProperties:false,properties,required:Object.keys(properties)});
const day={type:'string',pattern:'^20\\d{2}-\\d{2}-\\d{2}$'},clock={type:'string',pattern:'^([01]\\d|2[0-3]):[0-5]\\d$'};
export const DEADLINE_SCHEMA={anyOf:[object({date:day}),object({hours:{type:'integer',minimum:1,maximum:999}}),
  object({sessions:{type:'array',minItems:1,items:object({date:day,start:clock,by:day,time:{anyOf:[{type:'null'},clock]}})}})]};

// Several approved deadline claims. Claims of one session each combine into one {sessions} value, which a card must carry whole.
// null: nothing to combine (no claim, or claims of another form that all say the same). Any other disagreement is refused.
export function combinedDeadline(claims){
  const rules=claims.filter(claim=>claim.field==='practical.deadline');
  if(!rules.length)return null;
  const conflict=reason=>{throw Error('Conflicting approved scalar claims: practical.deadline'+reason);};
  if(!rules.every(claim=>!deadlineValueProblem(claim.value)&&claim.value.sessions?.length===1)){
    if(rules.some(claim=>!isDeepStrictEqual(claim.value,rules[0].value)))conflict('');
    return null;
  }
  const slots=new Map();
  for(const {value:{sessions:[session]}} of rules){
    const slot=session.date+' '+session.start;
    if(slots.has(slot)&&!isDeepStrictEqual(slots.get(slot),session))conflict(` for the session ${slot}`);
    slots.set(slot,session);
  }
  if(slots.size>1){
    const keys=rules.map(claim=>claim.key);
    if(keys.some(key=>!key)||new Set(keys).size!==keys.length)conflict(': every session rule needs its own claim key');
    if(claims.some(claim=>claim.field==='practical.booking'&&claim.value!==true))conflict(' and practical.booking');
  }
  return {sessions:[...slots].sort(([a],[b])=>a<b?-1:1).map(([,session])=>session)};
}

// Rules between facts, for the card that results from a change. Empty string when the card is consistent.
export function conditionCardProblem(card){
  const practical=card?.practical||{},deadline=practical.deadline?.value;
  if(practical.singleVisit?.value===true&&practical.commitment?.value===true)
    return 'practical.singleVisit true contradicts a mandatory course or block purchase (practical.commitment true)';
  if(deadline===undefined||deadline===null)return '';
  const problem=deadlineValueProblem(deadline);
  if(problem)return 'practical.deadline: '+problem;
  if(practical.booking?.value!==true)return 'practical.deadline requires practical.booking true';
  for(const session of deadline.sessions||[]){
    const matches=(card.events||[]).filter(event=>event.date===session.date&&event.start===session.start).length;
    if(matches!==1)return `practical.deadline session ${session.date} ${session.start} must match exactly one event, not ${matches}`;
  }
  return '';
}

const fold=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').toLowerCase()
  .replace(/[’‘]/g,"'").replace(/[‐-―]/g,'-').replace(/\s+/gu,' ').replace(/\b(std|hrs?)\./g,'$1');
// A full stop after a day or a month number ("15. März", "15.3.") does not end a sentence.
const sentences=text=>fold(text).split(/[!?;\n]+|(?<=\d{4}|[^\d\s]|\d[:h]\d{2})\.(?=\s|$)/u).map(x=>x.trim()).filter(Boolean);

const NEGATION=/\b(?:nicht|nie|kein\w*|ohne|weder|unmoglich|not|no|never|neither|cannot|impossible|ne|pas|non|jamais|aucune?|sans|inutile|unnotig)\b|n't\b|\bn'/;
const VACANCY=/verfugbarkeit|freie[nr]? (?:kurs)?platz|restplatz|platze (?:noch )?(?:frei|verfugbar)|disponibilites?|places? (?:encore )?(?:disponibles?|libres?|restantes?)|availability|vacanc(?:y|ies)|(?:available|free|remaining) (?:places?|spaces?|spots?)|(?:places?|spaces?|spots?) (?:are |is )?(?:still )?(?:available|free)/;
const CHECK=/\b(?:erkundig|nachfrag|nachzufrag|anfrag|anzufrag|prufe|uberprufe|abklar|abzuklar|kontaktier|fragen sie|verifie|verifier|renseign|demandez|demander|contactez|contacter|consultez|consulter|check|confirm|enquire|inquire|ask|contact)/;
const WE_CHECK=/\b(?:we|wir|nous) (?:will |shall |werden |allons )?(?:check|confirm|prufen|verifi)/;
const NO_NEED=/no need to|not necessary to|(?:do|does) not need to|don't need to|not required to|nicht (?:notig|erforderlich)|(?:mussen|muss|brauchen|braucht)\b.{0,50}\bnicht\b|pas (?:besoin|necessaire)|inutile de/;
const SINGLE=/\b(?:single (?:session|visit|lesson|class|meeting)s?|one-off (?:session|visit|lesson|class)e?s?|(?:just|only) one (?:session|lesson|class|visit)|einzellektion(?:en)?|einzelbesuche?|einzelteilnahmen?|einzeltermine?|einzelne[nr]? (?:lektion|stunde|termin|kursstunde)(?:e|en|n)?|une seule (?:seance|fois|lecon|rencontre|visite|session)|(?:seances?|lecons?|cours|visites?|participation) a l'unite|(?:seances?|visites?) isolees?)\b/;
const ATTEND=/\b(?:allowed|permitted|erlaubt|autorisee?s?|admise?s?|acceptee?s?|attend\w*|join\w*|come|take part|participat\w*|possible|can|may|welcome|teilnahme|teilnehmen|besucht|besuchen|moglich|kann|konnen|willkommen|participer|assister|venir|peut|pouvez|peuvent|bienvenue?s?)\b/;
// A trial, a first visit or a make-up lesson is not permission to attend once.
const OTHER_VISIT=/probe|schnupper|\bessai|trial|taster|\btest|\bfirst\b|\berste[nr]?\b|premiere|nachhol|rattrapage|make-?up|catch-?up|ausnahm|exceptionnel/;
const SINGLE_DENIED=/not possible|cannot|can't|not (?:be )?(?:attended|booked|joined|offered|available|allowed|permitted)|nicht (?:moglich|besucht|gebucht|angeboten)|unmoglich|pas possible|impossible|(?:peut|peuvent) pas|\b(?:no|keine?|pas de|aucune?) (?:single|one-off|einzel|seance a l'unite|cours a l'unite)/;
const WHOLE_ONLY=/\b(?:only|nur|uniquement|seulement)\b.{0,40}\b(?:whole|entire|full|complete|ganze[nrs]?|gesamte[nrs]?|komplette[nrs]?|complet|entier)\b|\b(?:whole|entire|complete) (?:course|term|block) only\b/;
const COURSE=/course|\bterm\b|block|semest|kurs|quartal|cours|trimestre/;
// "Only the whole course" refuses a single visit only where it is about booking or attending, not about what a price contains.
const COURSE_SCOPE=/\b(?:book\w*|buch\w*|gebucht|regist\w*|enrol\w*|sign[- ]?up|attend\w*|join\w*|particip\w*|anmeld\w*|angemeldet|besuch\w*|teilnahme|teilnehmen|inscri\w*|reserv\w*|suivre|suivie?s?|offered|angeboten|propose\w*|possible|moglich)\b/;
const NOT_SCOPE=/price|preis|prix|tarif|\bfees?\b|gebuhr|includ|inbegriffen|inklusive|compris|inclu|discount|rabatt|reduction|refund|online/;

function booleanProblem(key,value,quote,passage){
  const quoted=sentences(quote),around=sentences(passage);
  if(key==='checkPlaces'){
    const topic=x=>VACANCY.test(x)&&CHECK.test(x);
    const says=value?x=>topic(x)&&!NEGATION.test(x)&&!WE_CHECK.test(x):x=>topic(x)&&NO_NEED.test(x);
    return quoted.some(says)&&around.filter(topic).every(says)?'':
      'the quote must explicitly '+(value?'advise or require families to check for free places':'say that families need not check for free places');
  }
  if(value){
    const says=x=>SINGLE.test(x)&&ATTEND.test(x)&&!NEGATION.test(x)&&!OTHER_VISIT.test(x);
    return quoted.some(says)&&around.filter(x=>SINGLE.test(x)).every(says)&&!around.some(x=>WHOLE_ONLY.test(x)&&COURSE.test(x))?'':
      'the quote must explicitly allow attending a single time';
  }
  const says=x=>SINGLE.test(x)&&SINGLE_DENIED.test(x)||
    WHOLE_ONLY.test(x)&&COURSE.test(x)&&COURSE_SCOPE.test(x)&&!NOT_SCOPE.test(x)&&!NEGATION.test(x);
  return quoted.some(says)&&around.filter(x=>SINGLE.test(x)).every(says)?'':'the quote must explicitly refuse attending a single time';
}

const MONTHS=['januar|janvier|january|jan','februar|fevrier|february|feb','marz|mars|march|mar','april|avril|apr','mai|may','juni|juin|june|jun',
  'juli|juillet|july|jul','august|aout|aug','september|septembre|sept|sep','oktober|octobre|october|okt|oct','november|novembre|nov','dezember|decembre|december|dez|dec'];
const MONTH=MONTHS.join('|'),monthNumber=name=>MONTHS.findIndex(list=>list.split('|').includes(name))+1;
const WEEKDAY='(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mo|di|mi|do|fr|sa|so)';
// Every day a sentence writes, with its place in the text.
function dayMentions(text){
  const found=[],add=(match,d,m,y)=>{
    if(m>=1&&m<=12&&d>=1&&d<=31)found.push({at:match.index,end:match.index+match[0].length,day:Number(d),month:Number(m),year:y?Number(y.length===2?'20'+y:y):null});
  };
  for(const m of text.matchAll(/(?<![\d.:])(\d{1,2})[./](\d{1,2})(?!\d)(?:[./](\d{4}|\d{2})(?!\d))?\.?(?!\s?(?:uhr|h\b))/g))add(m,m[1],Number(m[2]),m[3]);
  for(const m of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g))add(m,m[3],Number(m[2]),m[1]);
  for(const m of text.matchAll(new RegExp(`(?<![\\d.:])(\\d{1,2})(?:\\.|er|st|nd|rd|th)?\\s?(${MONTH})\\b\\.?(?:\\s(\\d{4}))?`,'g')))add(m,m[1],monthNumber(m[2]),m[3]);
  for(const m of text.matchAll(new RegExp(`\\b(${MONTH})\\b\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.:])(?:,?\\s(\\d{4}))?`,'g')))add(m,m[2],monthNumber(m[1]),m[3]);
  return found;
}
// The year must be written: with the day itself, or elsewhere in the quotes of the fact.
const sameDay=(mention,iso,allText)=>{
  const [y,m,d]=iso.split('-').map(Number);
  return mention.month===m&&mention.day===d&&(mention.year===y||mention.year===null&&new RegExp(`(?<!\\d)${y}(?!\\d)`).test(allText));
};
const clockTimes=text=>{
  const found=new Set(),add=(h,m=0)=>{if(Number(h)<24&&Number(m)<60)found.add(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);};
  for(const [,h,m] of text.matchAll(/(?<![\d.:])(\d{1,2})[:h](\d{2})(?![\d])/g))add(Number(h),m);
  for(const [,h,m] of text.matchAll(/(?<![\d.:])(\d{1,2})(?:\.(\d{2}))?\s?(?:uhr|h\b)(?!\s?\d)/g))add(Number(h),m||0);
  for(const [,h,m,half] of text.matchAll(/(?<![\d.:])(\d{1,2})(?::(\d{2}))?\s?([ap])\.?m\b/g))add(Number(h)%12+(half==='p'?12:0),m||0);
  return found;
};

const REGISTRATION=/anmeld|angemeldet|reservier|reservation|reserver|reservez|inscri|\bregist|sign[- ]?up|\bbook(?:ing|ed)?\b|rsvp/;
// Cancelling, a reduced price and a wish are not a registration deadline.
const NOT_A_DEADLINE=/abmeld|abgemeldet|absag|storni|annul|cancel|desinscri|refund|ruckerstatt|unsubscri|withdraw|rabatt|discount|early.?bird|fruhbucher|reduction|empfohlen|recommend|recommande|wenn moglich|if possible|ideally|idealement|de preference|vorzugsweise/;
const DATE_CUE=new RegExp(`(?:\\bbis(?: spatestens)?(?: zum| am)?|\\bspatestens(?: bis)?(?: am| zum)?|anmeldeschluss(?: ist)?(?: am)?|\\bby|\\buntil|\\bno later than|\\bdeadline(?: is)?|\\bjusqu'(?:au|a)|\\bau plus tard(?: le)?|\\bdelai(?: d'inscription)?(?: le)?)\\s?:?\\s?(?:${WEEKDAY}\\b\\.?,? )?(?:(?:den|dem|der|le|the) )?$`);
const LATEST_AFTER=/^\.?,? ?(?:at the latest|au plus tard|spatestens)\b/;
const TIME_AFTER=/^[\s,.(]*(?:(?:um|a|at|jusqu'a|bis) )?(?:\d{1,2}(?:[:h]\d{2}|(?:\.\d{2})? ?(?:uhr|h\b)| ?[ap]\.?m\b)|mittag|midi|noon|midnight|minuit|mitternacht)/;
// The clause that carries a cue: a registration word elsewhere in the sentence does not make a course end date a deadline.
const clauseBefore=text=>text.split(/,| - |\b(?:und|and|et)\b/).at(-1);
const plainCommas=text=>text.replace(new RegExp(`\\b(${WEEKDAY})\\.?, (?=\\d|the )`,'g'),'$1 ');

// A sentence that denies, opens, cancels or weakens a registration states no deadline. "No later than" is not a denial.
const NOT_LATER=/\b(?:no|not) later than\b|\bnicht spater als\b|\bpas plus tard que\b/g;
const OPENS=new RegExp(`\\bopen(?:s|ed|ing)?\\b|\\b(?:registration|booking|sign[- ]?up|enroll?ment)s? (?:starts?|begins?)\\b|\\bas of\\b|`+
  `\\bfrom (?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: (?:${MONTH})\\b|[./]\\d)|offnet|eroffne|anmeldebeginn|(?:beginnt|startet) die anmeldung|anmeldung(?:en)? (?:beginnt|startet)|`+
  `\\bab (?:dem |sofort\\b|\\d{1,2}(?:\\.| ?(?:${MONTH})\\b))|\\bouvr|\\bouvert|\\ba partir d|\\bdes le\\b`);
const UNSURE=/\b(?:usually|normally|typically|generally|preferably|approximately|about|around|might|should|could|optional\w*|voluntary|normalerweise|in der regel|meistens|etwa|ungefahr|ca|sollte\w*|freiwillig\w*|en principe|en general|habituellement|environ|devrai\w*|conseillee?|facultati\w*|souhaitee?)\b|entfallt|aufgehoben|abgesagt|waived|abolished|supprime/;
const denied=sentence=>{const x=sentence.replace(NOT_LATER,' ');return NOT_A_DEADLINE.test(x)||NEGATION.test(x)||OPENS.test(x)||UNSURE.test(x);};
const deadlineSentences=text=>sentences(text).map(plainCommas);

// Every day a sentence writes as a registration deadline, where its statement ends and its times of day (null: none).
function statements(sentence){
  if(denied(sentence))return [];
  const mentions=dayMentions(sentence);
  return mentions.flatMap(mention=>{
    const before=sentence.slice(0,mention.at),after=sentence.slice(mention.end),cue=before.match(DATE_CUE);
    if(!cue&&!LATEST_AFTER.test(after))return [];
    const head=cue?before.slice(0,cue.index):before;
    // "vom 1.3. bis 15.3." is a period, not a deadline.
    if(mentions.some(other=>other.end<=mention.at&&mention.at-other.end<20))return [];
    if(!REGISTRATION.test(clauseBefore(head)+(cue?cue[0]:'')))return [];
    const clock=after.match(TIME_AFTER);
    return [{mention,end:mention.end+(clock?clock[0].length:0),times:clock?clockTimes(after.slice(0,clock[0].length+4)):null}];
  });
}
const statementKey=({mention,times})=>`${mention.day}.${mention.month} ${times?[...times].join(','):''}`;
const writes=(statement,by,time,allText)=>sameDay(statement.mention,by,allText)&&(time===null?statement.times===null:Boolean(statement.times?.has(time)));
// What a sentence writes beside its deadlines: the session it may speak of.
const withoutStatements=(sentence,found)=>[...found].sort((a,b)=>b.mention.at-a.mention.at)
  .reduce((rest,{mention,end})=>rest.slice(0,mention.at)+' '+rest.slice(end),sentence);
// "4 and 11 March": a second day that dayMentions does not see.
const LISTED=/(?<![\d:h.])\d{1,2}(?:\.|er|st|nd|rd|th)?\s?(?:,|&|\+|\/|-|and|und|et|or|oder|ou)\s?$/;
// "09:30-10:30" writes one start.
const TIME_RANGE=/(\d{1,2}[:h]\d{2}|\d{1,2}\.\d{2})(\s?(?:uhr|h\b))?\s?(?:-|bis|to|a)\s?(?:\d{1,2}[:h]\d{2}|\d{1,2}\.\d{2})/g;
// One quote maps one session to one deadline: a single deadline, and beside it only this session's day and start.
function mapsSession(quote,{date,start,by,time},allText){
  const found=[],days=[],times=new Set();
  for(const sentence of deadlineSentences(quote)){
    const here=statements(sentence),rest=withoutStatements(sentence,here),mentions=dayMentions(rest);
    if(mentions.some(mention=>LISTED.test(rest.slice(0,mention.at))))return false;
    found.push(...here);days.push(...mentions);
    for(const clock of clockTimes(rest.replace(TIME_RANGE,'$1$2')))times.add(clock);
  }
  return new Set(found.map(statementKey)).size===1&&writes(found[0],by,time,allText)&&
    days.length>0&&days.every(mention=>sameDay(mention,date,allText))&&times.size===1&&times.has(start);
}
// A deadline that the text ties to one session is not one for the whole card.
const SESSION='(?:session|seance|termin|lektion|meeting|rencontre|kurstag)';
const SESSION_NOUN=new RegExp(`\\b${SESSION}s?\\b`);
const ONE_SESSION=new RegExp(`\\b(?:this|that|first|second|third|diese[nsrm]?|erste[nrsm]?|zweite[nrsm]?|cette|premiere|deuxieme) (?:\\w+ )?${SESSION}`);
const FOR_DAY=new RegExp(`\\b(?:for|pour|fur) (?:the |le |la |den |die |das )?(?:${WEEKDAY}\\b\\.?,? )?$`);
function sessionScoped(sentence){
  const rest=withoutStatements(sentence,statements(sentence)),mentions=dayMentions(rest);
  return ONE_SESSION.test(rest)||mentions.length>0&&SESSION_NOUN.test(rest)||mentions.some(mention=>FOR_DAY.test(rest.slice(0,mention.at)));
}
const HOURS=/(?<![\d.,:])(\d{1,3}) ?(?:hours?|hrs?|stunden?|std|heures?|h)\b/g;
// Every number of hours a sentence writes as a registration lead time.
function leadHours(sentence){
  if(denied(sentence))return [];
  return [...sentence.matchAll(HOURS)].filter(match=>{
    const before=sentence.slice(0,match.index),after=sentence.slice(match.index+match[0].length);
    return REGISTRATION.test(clauseBefore(before))&&
      /(?:spatestens|mindestens|\bbis|at least|no later than|up to|until|au moins|au plus tard|jusqu'a) $/.test(before)&&
      /^ (?:vorher|im voraus|vor (?:kurs|beginn|dem|der|start|veranstaltung)|in advance|before|prior|a l'avance|avant)/.test(after);
  }).map(match=>Number(match[1]));
}
// Does the sentence write a day or a number of hours that the value claims?
function namesValue(sentence,value){
  if(value.hours!==undefined)return [...sentence.matchAll(HOURS)].some(match=>Number(match[1])===value.hours);
  const days=value.date!==undefined?[value.date]:value.sessions.map(session=>session.by);
  return dayMentions(sentence).some(mention=>days.some(iso=>mention.month===Number(iso.slice(5,7))&&mention.day===Number(iso.slice(8))));
}
function deadlineEvidenceProblem(value,quotes){
  const allText=fold(quotes.join(' \n ')),all=quotes.flatMap(deadlineSentences);
  if(all.some(x=>REGISTRATION.test(x)&&namesValue(x,value)&&denied(x)))
    return 'a quote or its passage denies, opens, cancels or weakens this registration deadline';
  if(value.sessions){
    for(const session of value.sessions){
      const {date,start,by,time}=session;
      if(!quotes.some(quote=>mapsSession(quote,session,allText)))
        return `no single quote clearly maps only the session ${date} ${start} to its registration deadline ${by}${time===null?'':' '+time}`;
    }
    return '';
  }
  if(all.some(sessionScoped))return 'the quote ties the deadline to one session, so it is not a deadline for the whole card';
  if(value.hours!==undefined){
    const found=new Set(all.flatMap(leadHours));
    return found.size===1&&found.has(value.hours)?'':`no quote clearly writes ${value.hours} hours before the start as the only registration deadline`;
  }
  const found=all.flatMap(statements);
  return new Set(found.map(statementKey)).size===1&&writes(found[0],value.date,null,allText)?'':
    `no quote writes ${value.date}, with its year, as the only inclusive registration deadline without a time of day`;
}

// Empty string when the quotes clearly write the value. quotes: those of the field's own claim or bindings; passages: the sentences they
// stand in, so that a denial cut off a quote is still seen.
export function conditionEvidenceProblem(key,value,quotes,passages=quotes){
  if(value===null||value===undefined)return '';
  if(key==='deadline')return deadlineValueProblem(value)||deadlineEvidenceProblem(value,passages)||deadlineEvidenceProblem(value,quotes);
  const problems=quotes.map((quote,index)=>booleanProblem(key,value,quote,passages[index]??quote));
  return problems.includes('')?'':problems[0]||'no evidence quote';
}

// The public sentence of a fact may not state a number that neither its quotes nor its value write, or a count of places.
export function conditionTextProblem(key,fact,quotes){
  const numbers=text=>(String(text).match(/\d+/g)||[]).map(Number);
  if(key==='checkPlaces'&&/\d+ (?:(?:free|remaining|available|freie) )?(?:places?|spaces?|spots?|platze|seats?)\b/.test(fold(fact.text)))
    return 'text must not state a number of places or live availability';
  const known=new Set([...numbers(quotes.join(' ')),...numbers(JSON.stringify(fact.value))]);
  const invented=numbers(fact.text).filter(n=>!known.has(n));
  return invented.length?`text states ${invented.join(', ')}, which no quote of the fact writes`:'';
}
