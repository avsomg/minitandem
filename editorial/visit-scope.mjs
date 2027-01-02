// Conditions of one activity among several on a page: the section under a heading that is exactly the card's name. Code only, no model.
// visit-screen.mjs reads that bounded passage alone. Anything doubtful stays unknown: no heading, a repeated or variant heading, a name two
// linked cards share, a section without a clear end, general statements, another town, or both values of one condition. Layout is lost in
// the stored text, so a line that is not clearly part of the body ends the section. Nothing here approves or changes a card.
import {snapshot} from './evidence.mjs';
import {screenVisitSources} from './visit-screen.mjs';
import {VISIT_FIELDS as FIELDS} from './visit-status.mjs';

const PAGE='https://visit-watch.example.org/section';
const MAX_LINES=15,MAX_CHARS=2000;
const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/gu,' ').trim();
const SINGULAR={parents:'parent',enfants:'enfant',children:'child',bebes:'bebe'};
const words=text=>fold(String(text)).replace(/[^a-z0-9]+/g,' ').trim().split(' ').map(word=>SINGULAR[word]??word).join(' ');

// The headings that name this card: its name, without or with its own town. A one-word name is not distinctive enough.
function headings(card){
  const parts=String(card.name??'').split(' · '),town=words(card.town??'');
  if(parts.length>1&&town&&words(parts.at(-1))===town)parts.pop();
  const base=words(parts.join(' '));
  if(base.split(' ').length<2)return null;
  return {base,town,accepted:new Set([base,...town?[`${base} ${town}`,`${base} a ${town}`,`${base} in ${town}`]:[]])};
}

// A statement about more than the section it stands in, or page furniture.
const GENERAL=/\b(?:tou(?:te)?s (?:les|nos) (?:activites|cours|ateliers|prestations|offres|animations)\b|nos (?:activites|cours|ateliers|prestations|offres)\b|(?:pour|fur|for) (?:les |die |the )?(?:cours|ateliers|courses|workshops|kurse|activites|activities|angebote)\b|alle (?:unsere )?(?:angebote|kurse|aktivitaten|veranstaltungen)\b|(?:fur )?alle unsere\b|all (?:our )?(?:activities|courses|classes|workshops)\b|our (?:activities|courses|classes|workshops)\b|newsletter|copyright|mentions legales|impressum|datenschutz)|©|@/;
const CONTINUES=/^(?:\(|sauf\b|excepte\b|hormis\b|mais\b|ausser\b|ausgenommen\b|aber\b|except\b|but\b|uniquement\b|seulement\b|nur\b|only\b)/;
const LABEL=/^(?:horaires?|quand|ou|lieu|adresse|dates?|prix|tarifs?|inscriptions?|public|age|wann|wo|ort|treffpunkt|zeit|daten|kosten|preise?|anmeldung|when|where|location|venue|address|price|cost|time)\s?[:\/]/;
// A sign-up line counts only with the word that makes it a condition: "Inscription aux activités du centre" may head another part of the page.
const CONDITION=/^(?:gratuit|gratis|kostenlos|free|sur inscription|sur reservation|sans inscription|ohne anmeldung|no registration|(?:inscription|reservation|anmeldung|registration|booking) (?:(?:est|is|ist|n'est) )?(?:obligatoire|necessaire|requise|indispensable|pas\b|non\b|erforderlich|notwendig|notig|obligatorisch|nicht|required|mandatory|necessary|not\b|au plus tard|jusqu|avant|bis\b|by\b|until\b))/;
// A short exclamation is usually a headline. It is body only as a sign-up condition or as a sentence that speaks to the reader about one.
const SPOKEN=/^(?:(?:venez|passez|kommt|kommen sie|come) [^!?:]{0,40}?|[^!?:]{0,40}?\b(?:c'est|es ist|it's|it is) )(?:sans inscription|ohne anmeldung|no registration(?: needed| required)?)\s?!$/;
// The head of one dated entry in a German event listing: name, date with times, a venue in the card's town, then the three calendar links.
const WHEN=/^\d{1,2}\.\d{1,2}\.20\d{2}, \d{1,2}:\d{2} ?[-–] ?\d{1,2}:\d{2}$/;
const VENUE=/^(?:bibliotheque|bibliothek|ludotheque|ludothek|centre|espace|maison|salle|zentrum|familienzentrum)\b/;
const ADD_TO_CALENDAR=['kalenderdatei herunterladen','zum google kalender hinzufugen','zum outlook-web kalender hinzufugen'];
const EVENT_HEAD=3+ADD_TO_CALENDAR.length;
const eventHead=(lines,index,town)=>Boolean(town)&&WHEN.test(lines[index+1]??'')&&VENUE.test(fold(lines[index+2]??''))&&
  words(lines[index+2]).endsWith(` ${town}`)&&ADD_TO_CALENDAR.every((label,i)=>fold(lines[index+3+i]??'')===label);
const onePlural=key=>key.replace(/^cafes /,'cafe ');
// A line ending like this is unfinished, so a lower-case line after it continues it.
const UNFINISHED=/(?:,|\b(?:de|du|des|et|ou|a|au|aux|avec|pour|sur|sans|la|le|les|und|oder|mit|ohne|fur|der|die|das|and|or|with|for|the|to|of))$/;
const PLACE=/^(?:lieux?(?: de [a-z]+)?|ou|adresse|wo|ort|treffpunkt|where|location|venue|address)\s?(?:[:\/?]|$)/;
// Layout characters that show nothing. trim() does not remove most of them.
const INVISIBLE=/[\u00ad\u200b-\u200f\u2060\ufeff]/g;
const CALENDAR=/^\s*BEGIN:V(?:CALENDAR|EVENT)[ \t]*\r?$/im;
const DAY='(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const SCHEDULE=new RegExp(`^(?:(?:tous les|chaque|le|les|jeden|am|every|on) )?${DAY}s?\\b.*(?:\\d|matin|apres-midi|vormittag|nachmittag|morning|afternoon)|`+
  `^(?:tous les|chaque|jeden|every) |^(?:de |du |von |from )?\\d{1,2} ?(?:h\\b|h\\d{2}|:\\d{2}|uhr\\b)|^(?:rue|route|chemin|avenue|impasse) |\\bchf\\b|(?:^|, ?)[1-9]\\d{3} [a-z]`);
const AGES=/\b(?:ans|mois|jahre|monate|years?|months?)\b/;

// Is this line clearly part of the section it follows? raw keeps the capital letter; previous is the line before it, if that matters.
function isBody(raw,previous=''){
  const x=fold(raw);
  if(CONTINUES.test(x))return true;
  if(/!$/.test(x)&&(CONDITION.test(x)||SPOKEN.test(x)))return true;
  if(/\?$/.test(x)||/!$/.test(x)&&x.length<60)return false;
  return /[.!…]$/.test(x)||x.length>90||LABEL.test(x)||CONDITION.test(x)||SCHEDULE.test(x)&&!AGES.test(x)||
    /^\p{Ll}/u.test(raw)&&UNFINISHED.test(fold(previous));
}

// A postal address in another town than the card's.
const elsewhere=(line,town)=>{
  const match=line.match(/(?:^|[,|–-]\s*)(?:CH-)?[1-9]\d{3}\s+(\p{Lu}[\p{L}'’-]+)/u);
  return Boolean(match&&town&&!town.split(' ').includes(words(match[1]).split(' ')[0]));
};

// Does a stated place name the card's town: after a postal code, or as its last part? "Route de Bulle, Romont" does not name Bulle.
const local=(value,town)=>{
  const parts=value.split(/[,;|–]| - /).map(words).filter(Boolean);
  return Boolean(town)&&parts.some((part,index)=>{
    const postal=part.match(/(?:^| )[1-9]\d{3} (.+)$/);
    const name=postal?postal[1]:index===parts.length-1?part.replace(/^(?:a|in|at) /,''):null;
    return name===town||name===`${town} fr`;
  });
};

// The lines of the card's section, its heading first; null when it cannot be told apart. others: headings of the other linked cards.
function section(lines,own,others){
  const found=[],variants=[];
  for(const [index,line] of lines.entries()){
    const key=words(line),single=onePlural(key);
    // The plural of "café" names the card only at the head of a dated entry in its town; elsewhere it may head a whole category.
    if(own.accepted.has(key)||own.accepted.has(single)&&eventHead(lines,index,own.town))found.push(index);
    else if(single.startsWith(own.base+' ')&&!isBody(line))variants.push(single);
  }
  if(found.length!==1)return null;
  // A variant heading ("... 3-5 ans", "... Romont") makes the plain one ambiguous. Beside a heading with the card's own town, only the
  // headings of other linked cards are told apart.
  if(variants.length&&(onePlural(words(lines[found[0]]))===own.base||variants.some(key=>!others.has(key))))return null;
  const out=[lines[found[0]]];let size=0,closed=false;
  // The head of a dated entry is skipped as a whole; a date or venue line alone is not, and ends the section as before.
  for(let index=found[0]+(eventHead(lines,found[0],own.town)?EVENT_HEAD:1);index<lines.length;index++){
    const line=lines[index],x=fold(line),place=x.match(PLACE);
    // A labelled place, on its line or the next, has to be in the card's town.
    if(place){
      const rest=line.slice(line.search(/[:\/?]/)+1||line.length).trim();
      if(!local(rest||lines[index+1]||'',own.town))return null;
    }
    if(GENERAL.test(x)){closed=true;break;}
    if(!isBody(line,out.at(-1))){
      // A lower-case line may be a heading or the rest of a sentence: then nothing here can be attributed.
      if(/^\p{Ll}/u.test(line))return null;
      closed=true;break;
    }
    out.push(line);size+=line.length;
    if(out.length>MAX_LINES||size>MAX_CHARS)return null;
  }
  // At the end of the text only a finished sentence shows that nothing was cut off.
  if(!closed&&!/[.!…]$/.test(out.at(-1)))return null;
  return out.some(line=>elsewhere(line,own.town))?null:out;
}

/**
 * cards: all cards linked to the page. Returns {cardId: {rival, values: {field: [value]}}}. A field is listed only where the card's own
 * section states exactly one value. rival: another linked card goes by the same name.
 */
export function scopedReading(cards,text,events,now){
  const lines=String(text).split('\n').map(line=>line.replace(INVISIBLE,'').trim()).filter(Boolean);
  // A calendar holds many events: its lines give no card a section.
  const calendar=CALENDAR.test(String(text));
  const names=cards.map(headings);
  return Object.fromEntries(cards.map((card,index)=>{
    const own=names[index];
    // Two cards of one name: only a heading with the card's own town tells them apart.
    const rival=Boolean(own)&&names.some((other,i)=>i!==index&&other?.base===own.base);
    const values={};
    // With the same town too, no heading can tell them apart.
    const twin=rival&&names.some((other,i)=>i!==index&&other?.base===own.base&&other.town===own.town);
    const usable=!calendar&&!twin&&own&&(rival?{...own,accepted:new Set([...own.accepted].filter(heading=>heading!==own.base))}:own);
    const others=new Set(names.flatMap((other,i)=>i!==index&&other?[...other.accepted]:[]));
    const passage=usable&&section(lines,usable,others)?.join('\n');
    // A snapshot needs twenty characters; a shorter section states nothing.
    if(passage&&passage.trim().length>=20){
      const stub={id:card.id,format:card.format,languages:card.languages??[],events,practical:{},sources:[{url:PAGE}]};
      const [result]=screenVisitSources([stub],[snapshot({url:PAGE,fetchedAt:now,text:passage,parser:'monitor-text-v2'})]);
      for(const field of FIELDS){
        const distinct=new Map(result.candidates.filter(x=>x.field===field).map(x=>[JSON.stringify(x.value),x.value]));
        if(distinct.size===1)values[field]=structuredClone([...distinct.values()]);
      }
      if(values['practical.singleVisit']?.[0]===true&&values['practical.commitment']?.[0]===true){
        delete values['practical.singleVisit'];delete values['practical.commitment'];
      }
    }
    return [card.id,{rival,values}];
  }));
}
