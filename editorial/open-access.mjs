import fs from 'node:fs';
import vm from 'node:vm';
import {normalizeQuote} from './evidence.mjs';
// practical.openAccess: when a place without published opening hours can be visited on one's own. The form of its value is one rule, kept in
// outdoor.js, which the page uses as well; so the editorial side cannot accept what the page would read differently. This file adds what only
// the editorial side needs: whether the quoted source writes every part of the value, and which parts the independent reviewer names.
const box={window:{},Intl,Date,URL};
vm.runInNewContext(fs.readFileSync(new URL('../outdoor.js',import.meta.url),'utf8'),box,{filename:'outdoor.js'});
export const accessValueProblem=box.window.MinitandemOutdoor.accessValueProblem;
export const OPEN_ACCESS='practical.openAccess';
const PARTS=[...box.window.MinitandemOutdoor.ACCESS_PARTS];
// The parts a value states, as the entries the reviewer lists in checkedFields: practical.openAccess.mode, practical.openAccess.season …
export const accessParts=value=>value?PARTS.filter(part=>value[part]!==null&&value[part]!==undefined).map(part=>OPEN_ACCESS+'.'+part):[];
export const draftAccessParts=draft=>accessParts(draft?.practicalPatch?.openAccess?.value);

// Code only, no model, like quote-numbers.mjs. A quote "writes" a part when it has its times, dates, weekdays or one of a few stated words, in
// German, French or English. It is a floor, not a proof: whether the passage means this place and this limit is for the reviewer. What the
// source writes in another way ("in summer", "from mid-April", "freely accessible" without a time) is not one of these and stays unknown.
const fold=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').toLowerCase().replace(/[’‘]/g,"'").replace(/[‐-–—]/g,'-').replace(/\s+/gu,' ');
const MONTHS=['januar|janvier|january|jan','februar|fevrier|february|fevr|feb','marz|mars|march|mar','april|avril|avr|apr','mai|may','juni|juin|june|jun',
  'juli|juillet|july|juil|jul','august|aout|aug','september|septembre|sept|sep','oktober|octobre|october|okt|oct','november|novembre|nov','dezember|decembre|december|dez|dec'];
const WEEKDAYS=['montag|lundi|monday|mon|mo|lun','dienstag|mardi|tuesday|tues|tue|di|mar','mittwoch|mercredi|wednesday|wed|mi|mer','donnerstag|jeudi|thursday|thurs|thu|do|jeu',
  'freitag|vendredi|friday|fri|fr|ven','samstag|samedi|saturday|sat|sa|sam','sonntag|dimanche|sunday|sun|so|dim'];
const word=list=>`(?<![\\p{L}])(?:${list})(?![\\p{L}])`,has=(text,pattern)=>new RegExp(pattern,'u').test(text);
const TO='(?:-|bis(?: zum| und mit)?|a|au|to|until|till|through|jusqu\'au|et|und|and)';
function times(text){
  const found=new Set(),add=(h,m=0)=>{h=Number(h);m=Number(m||0);if(h<=24&&m<60&&(h<24||!m))found.add(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);};
  const unit='(?:uhr|heures?|h)(?![\\p{L}])';
  for(const [,h,m] of text.matchAll(/(?<![\d.:])(\d{1,2})\s?[:.h]\s?(\d{2})(?![\d]|\.\d)/gu))add(h,m);
  for(const [,a,,b] of text.matchAll(new RegExp(`(?<![\\d.:])(\\d{1,2})(?:\\s?(${unit}))?\\s?${TO}\\s?(\\d{1,2})\\s?${unit}`,'gu'))){add(a);add(b);}
  for(const [,h] of text.matchAll(new RegExp(`(?<![\\d.:])(\\d{1,2})\\s?${unit}(?!\\s?\\d)`,'gu')))add(h);
  for(const [,h,m,half] of text.matchAll(/(?<![\d.:])(\d{1,2})(?::(\d{2}))?\s?([ap])\.?m(?![\p{L}])/gu))add(Number(h)%12+(half==='p'?12:0),m);
  if(has(text,word('mittag|midi|noon|midday')))add(12);
  if(has(text,word('mitternacht|minuit|midnight'))||found.has('00:00')){add(0);add(24);}
  return found;
}
// Every day the text writes, as {month, day, year}; a month alone is {month, day: null}. "24.-26. Dezember 2026" writes both days.
function dates(text){
  const found=[],year=y=>y?Number(y.length===2?'20'+y:y):null;
  for(const [,d,m,y] of text.matchAll(/(?<![\d.])(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?!\d)/gu))if(m>=1&&m<=12)found.push({month:Number(m),day:Number(d),year:year(y)});
  for(const [,y,m,d] of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu))found.push({month:Number(m),day:Number(d),year:Number(y)});
  MONTHS.forEach((names,i)=>{
    const month=i+1,n='(\\d{1,2})(?:\\.|er|st|nd|rd|th)?';
    for(const match of text.matchAll(new RegExp(`(?:${n}\\s?${TO}\\s?)?(?:${n}\\s?(?:of )?)?${word(names)}\\.?(?:\\s?${n}(?!\\d))?(?:,?\\s?(\\d{4}))?`,'gu'))){
      const days=[match[1],match[2],match[3]].filter(Boolean).map(Number).filter(d=>d>=1&&d<=31);
      found.push({month,day:null,year:year(match[4])});for(const day of days)found.push({month,day,year:year(match[4])});
    }
  });
  return found;
}
function weekdays(text){
  const found=new Set(),name=list=>WEEKDAYS.findIndex(names=>new RegExp(`^(?:${names})$`,'u').test(list))+1,any=WEEKDAYS.join('|');
  for(const [,a,b] of text.matchAll(new RegExp(`(?<![\\p{L}])(${any})s?\\.?\\s?(?:-|bis|au|a|to|through)\\s?(${any})(?![\\p{L}])`,'gu')))for(let d=name(a);;d=d%7+1){found.add(d);if(d===name(b))break;}
  for(const [,a] of text.matchAll(new RegExp(`(?<![\\p{L}])(${any})s?(?![\\p{L}])`,'gu')))found.add(name(a));
  if(has(text,word('wochenenden?|week-?ends?')))for(const d of [6,7])found.add(d);
  if(has(text,word('werktags?|wochentags|weekdays|jours ouvrables|en semaine')))for(const d of [1,2,3,4,5])found.add(d);
  return found;
}
const LAST=[31,29,31,30,31,30,31,31,30,31,30,31];
const FREE=word("jederzeit|rund um die uhr|24 ?h ?(?:/|sur) ?24|24 ?/ ?7|24 stunden|24 hours|(?:at )?any time|at all times|always (?:open|accessible)|immer (?:offen|geoffnet|zuganglich)|en tout temps|a toute heure|toujours (?:ouvert|ouverte|accessible)|jour et nuit|tag und nacht|day and night");
const DAYLIGHT=word('tageslicht|bei tag|tagsuber|sonnenaufgang|sonnenuntergang|dammerung|einbruch der dunkelheit|daylight(?: hours)?|dawn|dusk|sunrise|sunset|nightfall|lever du (?:soleil|jour)|coucher du soleil|tombee de la nuit|lumiere du jour|de jour');
const ALMOST='(?<![\\p{L}])(?:fast|beinahe|meist(?:ens)?|normalerweise|in der regel|almost|nearly|mostly|usually|normally|presque|generalement|normalement|en principe)(?![\\p{L}])';
const SNOW='schnee|schlitt|rodel|winterwander|neige|raquette|luge|snow|sled(?:ge|ging)?|tobogg';
const SHUT=word('geschlossen|schliesst|ruhetage?|gesperrt|sperrung|verboten|untersagt|ausser|ohne|fermee?s?|fermeture|interdit(?:e|es|s)?|sauf|hormis|closed|closure|except|shut|prohibited|forbidden');
// Denials. The check does not try to understand them: a passage that denies, or may deny, what a part says is not accepted as writing it, and
// the part goes back as unknown for a person or the next check. A few denials about something else (no booking needed) are left out of account.
const NOT=word("nicht|nie|niemals|nirgends|weder|kein\\p{L}*|unzuganglich|unmoglich|not|no|never|neither|nor|cannot|\\p{L}+n't|inaccessible|impossible|ne|n'\\p{L}+|pas|non(?!-)|jamais|aucune?|ni");
const ELSE=/(?<!\p{L})(?:keine?|ohne|no|without|pas de|pas d'|aucune?|sans)\s(?:vor)?(?:anmeldung|reservierung|reservation|inscription|booking|registration|eintrittsgebuhr|entry fee|admission fee)(?:\s(?:ist\s|is\s|n'est\s)?(?:notig|erforderlich|needed|required|necessaire))?/gu;
const ACCESS=word('offen|geoffnet|offnung|zuganglich|zugang|begehbar|betretbar|benutzbar|nutzbar|open|accessible|access|usable|walkable|ouverte?s?|ouverture|acces|praticables?|utilisables?');
const SNOW_WORD='schnee|neige|snow',SNOW_FUN='schlitt|rodel|winterwander|raquette|luge|sled(?:ge|ging)?|tobogg';
const NO_SNOW=/(?<!\p{L})(?:ohne|kein(?:en|em|er)?|sans|pas de|without|no|lack of|manque de)\s(?:\p{L}+\s)?(?:schnee|neige|snow)|schnee(?:mangel|frei)/u;
// "Hardly", "only partly", "until the first snow", "nearly always": not a denial and not a yes either.
const HEDGE=word("nur|kaum|schwer|schwierig|eingeschrankt|bedingt|teilweise|bis|fast|meist(?:ens)?|normalerweise|in der regel|only|hardly|barely|scarcely|partly|partially|limited|restricted|difficult|until|till|before|almost|nearly|mostly|usually|normally|seulement|uniquement|difficile(?:ment)?|partiellement|limitee?|restreinte?|jusqu\\p{L}*|avant|presque|generalement|normalement|en principe");
// A sentence ends at a full stop that does not follow a day or a time ("1. April", "8.00"), a clause also at a comma or a "but".
const sentences=text=>text.split(/[!?;\n]+|(?<=\d{4}|\/\s?\d{1,2}|[^\d\s])\.(?=\s|$)/u).map(x=>x.replace(ELSE,' ').trim()).filter(Boolean);
const clauses=text=>sentences(text).flatMap(x=>x.split(/,|\s-\s|(?<!\p{L})(?:aber|jedoch|sondern|but|however|mais)(?!\p{L})/u)).map(x=>x.trim()).filter(Boolean);
// What the clauses about snow say: 'open', 'shut', '' (nothing about snow) or 'unclear' when they contradict each other or say something else.
function snowSays(text){
  const said=new Set();
  for(const x of clauses(text)){
    if(!has(x,SNOW))continue;
    const no=has(x,NOT),shut=has(x,SHUT),open=has(x,ACCESS),snow=has(x,SNOW_WORD),fun=has(x,SNOW_FUN);
    said.add(NO_SNOW.test(x)||no&&shut?'unclear':shut?snow?'shut':'unclear':has(x,HEDGE)?'unclear':no?snow&&open?'shut':'unclear':open||fun?'open':'unclear');
  }
  return !said.size?'':said.size>1?'unclear':[...said][0];
}
// The sentences in which a quote stands on its page. "Open 24 hours" cut out of "Not open 24 hours" keeps its "not".
export function quotePassage(pageText,quote){
  const page=normalizeQuote(pageText),needle=normalizeQuote(quote),found=[];
  for(let at=needle?page.indexOf(needle):-1;at>=0;at=page.indexOf(needle,at+needle.length)){
    const before=page.slice(Math.max(0,at-200),at).split(/[!?;]\s|(?<=\d{4}|\/\s?\d{1,2}|[^\d\s])\.\s/u).at(-1),end=at+needle.length;
    const after=/[.!?;]$/u.test(needle)?'':page.slice(end,end+200).split(/[!?;]|(?<=\d{4}|\/\s?\d{1,2}|[^\d\s])\.(?=\s|$)|^\.(?=\s|$)/u)[0];
    found.push(before+needle+after);
  }
  return found.length?found.join(' \n '):needle;
}

// The parts of a value that the quotes do not clearly write, by name: absent, denied or ambiguous. quotes: those of the field's own bindings,
// taken together; passages: the sentences they stand in, when the page is at hand. An empty answer is not an approval, only nothing found.
export function unwrittenAccessParts(value,quotes,passages=quotes){
  if(!value)return [];
  const text=fold([].concat(quotes).join(' \n ')),missing=[],need=(part,ok)=>{if(!ok)missing.push(part);};
  const around=[text,fold([].concat(passages).join(' \n '))].join(' \n '),all=sentences(around),says=snowSays(around);
  // No sentence that carries the part may deny it. "Closed" in it is accepted only when the value itself states a limit it can stand for.
  const limited=Boolean(value.days||value.closed||value.snow===false),clear=(carries,shut=limited)=>!all.some(x=>carries(x)&&(has(x,NOT)||!shut&&has(x,SHUT)));
  const on=dates(text),clock=times(text);
  const day=(month,d,edge)=>on.some(x=>x.month===month&&(x.day===d||x.day===null&&edge&&!on.some(y=>y.month===month&&y.day!==null)));
  const mode={free:FREE,daylight:DAYLIGHT}[value.mode];
  need('mode',!mode||has(text,mode)&&clear(x=>has(x,mode))&&!has(around,ALMOST));
  if(value.hours)need('hours',clock.has(value.hours.start)&&clock.has(value.hours.end)&&clear(x=>times(x).size>0));
  if(value.days){
    // Weekdays beside "closed" are the shut ones; the others are open. Both must fit the value.
    const open=new Set(),shut=new Set(),same=list=>list.length===value.days.length&&list.every(d=>value.days.includes(d));
    for(const x of clauses(text))for(const d of weekdays(x))(has(x,SHUT)?shut:open).add(d);
    need('days',(open.size?same([...open])&&![...open].some(d=>shut.has(d)):shut.size>0&&same([1,2,3,4,5,6,7].filter(d=>!shut.has(d))))&&clear(x=>weekdays(x).size>0,true));
  }
  if(value.season){
    // "April bis Oktober" writes the first and the last day of those months.
    const [m1,d1]=value.season.from.split('-').map(Number),[m2,d2]=value.season.to.split('-').map(Number);
    need('season',day(m1,d1,d1===1)&&day(m2,d2,d2===LAST[m2-1]||m2===2&&d2===28)&&clear(x=>dates(x).some(y=>y.month===m1)&&dates(x).some(y=>y.month===m2)));
  }
  if(value.closed)need('closed',has(text,SHUT)&&clear(x=>dates(x).length>0&&has(x,SHUT),true)&&value.closed.every(c=>{
    const [y1,m1,d1]=c.from.split('-').map(Number),[y2,m2,d2]=c.to.split('-').map(Number),at=(y,m,d)=>on.some(x=>x.month===m&&x.day===d&&x.year===y),bare=(m,d)=>on.some(x=>x.month===m&&x.day===d&&x.year===null);
    // The year is written with each date, or once, with the last day of the range ("24. Dezember bis 2. Januar 2027").
    return at(y2,m2,d2)&&(at(y1,m1,d1)||bare(m1,d1)&&y2-y1<=1);
  }));
  // true needs a clear yes and false a clear no; a no that the value leaves out is a limit dropped.
  need('snow',value.snow===null?says!=='shut':says===(value.snow?'open':'shut'));
  return missing;
}
