// One plain page per published card in German, French and English, a directory page in each language, the sitemap, and the catalogue for
// machines (catalogue.json, llms.txt). The pages run no script; a place page holds one JSON-LD data block, which browsers do not execute.
// Addresses: English where these pages have always been (/places/<id>/), German and French beside it (/places/<id>/de/, /places/<id>/fr/),
// the scheme of i18n.js (plainPage) that the app's own links use. Every page names its three versions (hreflang, language switch).
// The words, dates, ages and card texts are the app's: place-languages.mjs runs its dictionaries, formatting functions and checked
// translations; a card whose translation is out of date is shown in English with the app's note.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {SITE_ORIGIN, LOGO, THEME_COLOR} from './site.mjs';
import {CASE_STUDY_URLS} from './case-study.mjs';
import {GUIDE_URLS} from './daycare-guides.mjs';
import {LEGAL_URLS,LEGAL_LABELS,LANGUAGE_NAMES,legalLinks,projectLink} from './legal-pages.mjs';
import {PAGE_LANGS,ROOT_LANG,PAGE_TEXT,languageLayer,placeURL,directoryURL,sentences} from './place-languages.mjs';

export const site=SITE_ORIGIN;
// The app's own rule for notices that are over (planning.js current), so that a page does not show "Closed 3–10 October 2026" after the 10th.
const planning=(()=>{const context={window:{}};vm.runInNewContext(fs.readFileSync(new URL('./planning.js',import.meta.url),'utf8'),context,{filename:'planning.js'});return context.window.MinitandemPlanning;})();
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// The links of the cards whose page is gone, and what takes their place (data-links.js, as the app has it).
// Read at the first use, not at import: the build writes the file after it has loaded this module.
let links=null;
const LINKS=()=>links??=(()=>{const file=new URL('./data-links.js',import.meta.url),context={window:{}};vm.runInNewContext(fs.readFileSync(file,'utf8'),context);return context.window.MINITANDEM_LINKS;})();
const liveURL=(url,links=LINKS())=>links[url]?.instead||(links[url]?.gone?'':url);
const linker=links=>(address,text)=>{const url=liveURL(address,links);return url&&/^https:\/\//i.test(url)?`<a href="${esc(url)}" rel="noopener noreferrer">${esc(text)}</a>`:esc(text);};
const active=a=>!['closed','excluded'].includes(a.status);
const NBSP=String.fromCharCode(160);
// The colon after a label: French sets a no-break space before it.
const colon=lang=>(lang==='fr'?NBSP:'')+':';
// A text cut at a word, for a description of about a search result's length.
const clip=(text,max)=>text.length<=max?text:text.slice(0,max-1).replace(/\s+\S*$/,'')+'…';
// A search in Google Maps, as the app's links to a map are.
const googleSearch=query=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query);

// The catalogue for search engines and assistants: a schema.org JSON-LD block on every place page, /catalogue.json and /llms.txt.
// One rule throughout: a property is written only when the card states it. Nothing is derived that the card does not say (no country,
// no opening hours, no price for a donation, no age from "babies"); an unknown stays absent. The texts are those of the page's language,
// the card as the page shows it; catalogue.json is English, with public fields only.
const SCHEMA='https://schema.org/';
// The kinds of the catalogue are themes of activities, not kinds of venue: "books" holds libraries and toy libraries, "water" pools, lake
// beaches and swimming courses, "play" playgrounds, indoor play parks and playgroups, "nature" trails, farms, a zoo and museums. Only
// "dining" (cafés, restaurants, alpine buvettes) is one kind of place throughout; every other card is a Place. A finer type would be a guess.
export const PLACE_TYPES=Object.freeze({dining:'FoodEstablishment'});
// The languages a session is held in (card.languages); 'none' (no spoken language) says nothing to schema.org.
const SESSION_LANGS={DE:['de'],FR:['fr'],'DE/FR':['de','fr']};
// Contact data has its own block on the page; the machine-readable parts never repeat it (the patterns of scripts/scan-public.mjs).
const EMAIL=/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,PHONE=/(?:\+41|\b0)[ ]?[0-9]{2}[ ]?[0-9]{3}[ ]?[0-9]{2}[ ]?[0-9]{2}\b/;
const contactFree=value=>typeof value==='string'&&!EMAIL.test(value)&&!PHONE.test(value);
const VALID_DATE=/^20\d{2}-\d{2}-\d{2}$/,VALID_TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const defined=object=>Object.fromEntries(Object.entries(object).filter(([,value])=>value!==undefined&&value!==null&&value!==''));
// The offset of Swiss time on a day at a time ("+01:00" in winter, "+02:00" in summer). Two passes: the offset that applies is that of the
// instant the wall-clock time stands for, which is only known once an offset is assumed.
const OFFSET_FORMAT=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Zurich',timeZoneName:'longOffset'});
const offsetAt=ms=>{const m=OFFSET_FORMAT.formatToParts(new Date(ms)).find(part=>part.type==='timeZoneName').value.match(/([+-])(\d{2}):(\d{2})/);return m?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3])):0;};
export function zurichOffset(date,time){
  const wall=Date.parse(`${date}T${time}:00Z`),minutes=offsetAt(wall-offsetAt(wall)*60000),abs=Math.abs(minutes);
  return (minutes<0?'-':'+')+String(Math.floor(abs/60)).padStart(2,'0')+':'+String(abs%60).padStart(2,'0');
}
// A session's date with its time and offset, or the date alone when the card gives no time.
export const zurichDateTime=(date,time)=>VALID_TIME.test(time||'')?`${date}T${time}:00${zurichOffset(date,time)}`:date;
// "Seeliweg 21, 1716 Plaffeien": a street with a house number, a comma, a four-digit postcode and a town, and nothing else. A venue name in
// front, a floor, a note in brackets, a range of house numbers or no postcode: the address is given as the text the card has.
const POSTAL=/^([^,\d][^,]*?\s\d+[A-Za-z]?),\s*(\d{4})\s+(\p{L}[\p{L} .'’-]*)$/u;
export function postalAddress(text){
  const m=String(text??'').trim().match(POSTAL);
  return m?{'@type':'PostalAddress',streetAddress:m[1],postalCode:m[2],addressLocality:m[3].trim()}:null;
}
// The address of a card or a session: structured when it parses, otherwise as text. A placeholder ("Address to be confirmed") is no
// address: only the card's town is stated then. english: the same address on the English card, against which placeholders are recognised.
export function addressOf(text,english,town){
  const value=String(text??'').trim();
  if(!value||planning.addressPlaceholder(english)||planning.addressPlaceholder(value))return town?{'@type':'PostalAddress',addressLocality:town}:undefined;
  return postalAddress(value)||value;
}
// The point of data-geo.js only where it is the card's exact address (precision "address") and the card is no descriptive area: the map's
// own rule (catalogue.js onMap). A session held at another address gets no point.
export const exactPoint=card=>card.geo?.precision==='address'&&card.addressPrecision!=='area'&&Number.isFinite(card.geo.lat)&&Number.isFinite(card.geo.lon)?{'@type':'GeoCoordinates',latitude:card.geo.lat,longitude:card.geo.lon}:undefined;
// "2-4" or "3-" (typicalAgeRange). Numeric bounds only, and a real one: "from 0" with no upper limit says nothing (catalogue.js bounded).
// An upper bound without a lower one is left out, because the lower bound 0 would be invented.
export function ageRange(card){
  const min=Number.isFinite(card.min)?card.min:null,max=Number.isFinite(card.max)?card.max:null;
  return min===null||(min<=0&&max===null)?undefined:`${min}-${max??''}`;
}
// An offer only for the published price of one visit (priceKind "visit"). A session is one visit: the price of a whole course or a year
// on each of its sessions would read as that session's price. A donation is no price ("not a compulsory admission price",
// field-contract.mjs). The price text goes with the amount, which alone does not say per whom (a family, an adult and a child).
export function offerOf(a,url){
  if(!Number.isFinite(a.amount)||a.amount<0||a.priceKind!=='visit')return undefined;
  return defined({'@type':'Offer',price:a.amount,priceCurrency:'CHF',description:contactFree(a.price)?a.price:undefined,url});
}
// A session's name: the card's name with the session's title, unless one already holds the other ("Santiklousumzug" twice).
const sessionName=(name,title)=>{const key=value=>String(value||'').normalize('NFC').toLowerCase().trim(),n=key(name),t=key(title);return !t||n.includes(t)?name:t.includes(n)?title:`${name} · ${title}`;};
// The JSON-LD of one place page. card: the English card; a: the card as the page shows it (translated, current); future: its sessions
// from today, in order. A card with such sessions is described by its next ten, any other card by one place. A session counts as
// scheduled only on a card whose information is current (status "active"); on a card that needs confirmation the status is left unsaid. The page itself carries the
// page's language and the date of the check (lastReviewed); an Event's inLanguage is the language of the session, so it comes from the card.
export function structuredData({card,a,lang,url,title,future}){
  const description=a.intro||undefined,free=a.priceKind==='free'?true:undefined;
  const organizer=a.contacts?.[0]?.name&&contactFree(a.contacts[0].name)?{'@type':'Organization',name:a.contacts[0].name}:undefined;
  const spoken=[...new Set((a.languages||[]).flatMap(code=>SESSION_LANGS[code]||[]))];
  const items=future.length?future.slice(0,10).map(e=>{
    const english=card.events[a.events.indexOf(e)]||card.events.find(x=>x.date===e.date&&(x.start||'')===(e.start||'')),own=Boolean(english&&!planning.samePlace(card,english));
    return defined({'@type':'Event','@id':`${url}#event-${e.date}${e.start?'T'+e.start.replace(':',''):''}`,name:sessionName(a.name,e.title),
      startDate:zurichDateTime(e.date,e.start),endDate:!e.derivedEnd&&VALID_TIME.test(e.start||'')&&VALID_TIME.test(e.end||'')?zurichDateTime(e.date,e.end):undefined,
      eventAttendanceMode:SCHEMA+'OfflineEventAttendanceMode',eventStatus:a.status==='active'?SCHEMA+'EventScheduled':undefined,
      location:defined({'@type':'Place',name:a.town,address:own?addressOf(e.address,english?.address,a.town):addressOf(a.address,card.address,a.town),geo:own?undefined:exactPoint(card)}),
      organizer,description,url,inLanguage:spoken.length>1?spoken:spoken[0],isAccessibleForFree:free,offers:offerOf(a,url),typicalAgeRange:ageRange(a)});
  }):[defined({'@type':PLACE_TYPES[card.category]||'Place','@id':url+'#place',name:a.name,description,url,
    address:addressOf(a.address,card.address,a.town),geo:exactPoint(card),isAccessibleForFree:free})];
  const page=defined({'@type':'WebPage','@id':url,url,name:title,inLanguage:lang,lastReviewed:VALID_DATE.test(a.checked||'')?a.checked:undefined,
    isPartOf:{'@type':'WebSite',name:'Minitandem',url:site+'/'},about:items.map(item=>({'@id':item['@id']}))});
  return {'@context':'https://schema.org','@graph':[page,...items]};
}
// A data block inside <script> ends at the first "</script", and "<!--" changes how the rest is read. With < > & written as JSON escapes
// neither can occur, whatever a card says. U+2028 and U+2029 too, for readers that take the block as JavaScript. Browsers do not run a
// block of this type, so the policy (script-src 'self') does not concern it.
export const scriptJSON=value=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
export const ldScript=value=>`<script type="application/ld+json">${scriptJSON(value)}</script>`;

// /catalogue.json: every published card in English with its public fields. No contact but the organiser's name; a text that holds an
// e-mail address or a phone number is left out (the place page has the contacts). summaries: the current short fields (data-summaries.js).
// The app hides a summary after its date (views.js summaryFor); a file cannot, and it is read for as long as the release is live. So a summary
// that expires gives only its timeless fields here: no advice what to do next, and no point or question that names a day.
const NAMES_DAY=/\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b\d{1,2}\.\d{1,2}\.|\b20\d{2}-\d{2}-\d{2}\b/i;
// The six first-visit conditions (planning.js visitConditions, which builds them from checked shapes only: no text of the card), each null
// when nobody states it. Rules of single sessions that are over on the day of the file are left out; with none left the deadline is null.
function publicConditions(a,date){
  const conditions=planning.visitConditions(a),sessions=conditions.deadline?.sessions?.filter(s=>s.date>=date);
  return {...conditions,deadline:!sessions?conditions.deadline:sessions.length?{sessions}:null};
}
export function catalogueData(records,regions,{date,revision,summaries={}}){
  const text=value=>contactFree(value)&&value.trim()?value:undefined;
  const cards=records.filter(active).map(record=>{
    const a=planning.forParents(planning.current(record,date),LINKS()),s=summaries[a.id];
    const lasting=value=>s?.until&&typeof value==='string'&&NAMES_DAY.test(value)?undefined:text(value),points=list=>(list||[]).filter(value=>lasting(value));
    const summary=s?defined({kind:lasting(s.kind),when:lasting(s.when),price:lasting(s.price),priceNote:lasting(s.priceNote),age:lasting(s.age),
      ...(s.until?{}:{verdict:text(s.verdict),action:s.action}),good:points(s.good),ask:points(s.ask)}):undefined;
    return defined({id:a.id,name:text(a.name),category:a.category,status:a.status,town:text(a.town),region:a.region,district:regions[a.region],
      address:text(planning.address(a)),addressPrecision:a.addressPrecision,
      age:text(a.age),min:Number.isFinite(a.min)?a.min:null,max:Number.isFinite(a.max)?a.max:null,schedule:text(a.schedule),
      sessions:a.events.filter(e=>e.date>=date).sort((x,y)=>(x.date+(x.start||'')).localeCompare(y.date+(y.start||''))).map(e=>defined({date:e.date,start:e.start,end:e.derivedEnd?undefined:e.end,title:text(e.title),address:e.address?text(planning.eventAddress(a,e)):undefined})),
      price:text(a.price),priceKind:a.priceKind,amount:Number.isFinite(a.amount)?a.amount:null,languages:a.languages,organiser:text(a.contacts?.[0]?.name),
      checked:a.checked,visitConditions:publicConditions(a,date),visitConditionsDerived:planning.derivedConditions(a).length?[...planning.derivedConditions(a)]:undefined,url:site+placeURL(a.id,ROOT_LANG),pages:Object.fromEntries(PAGE_LANGS.map(lang=>[lang,site+placeURL(a.id,lang)])),
      sources:a.sources.filter(s=>!s.repeated&&/^https:\/\//i.test(s.url)).map(s=>defined({url:liveURL(s.url)||s.url,label:s.replaced||planning.technicalSource(s.label)?languageLayer('en').t('card.source'):text(s.label),unavailableSince:liveURL(s.url)?undefined:LINKS()[s.url]?.gone})),summary});
  });
  return {about:{site:site+'/',generated:date,revision,language:'en',cards:cards.length,
    note:'Facts on each card were checked against the organiser\'s own public pages on the date in "checked" and may have changed since. '+
      'This file is a snapshot of the day in "generated": sessions lists the dates that were ahead then, so compare them with today. '+
      'Unknown values are absent or null, not guessed. visitConditions: what a first visit needs; a deadline marked "derived" was read from the booking sentence, and a rule for one session says nothing about the others. visitConditionsDerived, when present, names the conditions read from older checked wording of the card. Contacts are on the place pages, not here. status: active = current information, check = needs confirmation, '+
      'future = for later. Prices are in CHF; "amount" is the published amount for the unit the price text names. Ages are in years. Session times are Swiss local time.'},cards};
}
const LANGUAGE_WORDS={de:'German',fr:'French',en:'English'};
// /llms.txt: what the site is and where its data is, in plain words. count: the published cards.
export function llmsText(count,date){
  return `# Minitandem

> A directory of activities and places for families with children aged 0 to 6 in the canton of Fribourg, Switzerland: playgroups, parent-and-child courses, libraries and toy libraries, swimming, playgrounds, walks, cafés with play areas and dated events.

Each card is compiled from the organiser's own public pages and links to them. It gives the age range, schedule, dated sessions, price, address and languages where the organiser publishes them; what is not published is marked as unknown. Each card carries the date its facts were last checked ("checked"). Facts may have changed since; the organiser's page is the reference.

${count} cards are published (generated ${date}). The pages are in ${PAGE_LANGS.map(lang=>LANGUAGE_WORDS[lang]).join(', ')}.

## Data

- [catalogue.json](${site}/catalogue.json): every published card in English as JSON, with its sources, upcoming sessions and the date it was checked. No phone numbers or e-mail addresses.
- [research.md](${site}/research.md): the whole catalogue as Markdown, archived cards included, with the source of each finding and the organisers' contacts.
- [sitemap.xml](${site}/sitemap.xml): every page.

## Pages

- One page per card and language: ${site}${placeURL('<id>','en')} (English), ${site}${placeURL('<id>','de')} (German), ${site}${placeURL('<id>','fr')} (French). <id> is the card's "id" in catalogue.json.
- The directory of all cards: ${site}${directoryURL('en')}, ${site}${directoryURL('de')}, ${site}${directoryURL('fr')}.
- Each place page carries schema.org JSON-LD: Event items for its next dated sessions, otherwise one Place item.
- The app with filters, a week view and a map: ${site}/
`;
}
// The three versions of a page: {de, fr, en} -> address. id undefined: the directory.
const versions=id=>Object.fromEntries(PAGE_LANGS.map(lang=>[lang,id===undefined?directoryURL(lang):placeURL(id,lang)]));

function documentPage({lang,title,description,urls,body,data=''}){
  const {t}=languageLayer(lang),own=urls[lang],labels=LEGAL_LABELS[lang];
  const alternates=PAGE_LANGS.map(code=>`<link rel="alternate" hreflang="${code}" href="${site}${urls[code]}">`).join('')+`<link rel="alternate" hreflang="x-default" href="${site}${urls[ROOT_LANG]}">`;
  const switcher=`<nav class="langnav" aria-label="${esc(labels.language)}">${PAGE_LANGS.map(code=>`<a href="${urls[code]}" hreflang="${code}" lang="${code}"${code===lang?' aria-current="page"':''}>${LANGUAGE_NAMES[code]}</a>`).join('')}</nav>`;
  // The footer note of the app without its last sentence, which is about the notes and plans kept in the browser.
  const note=sentences(t('foot.note')).slice(0,-1).join(' ');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light"><title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="robots" content="index, follow"><link rel="canonical" href="${site}${own}">${alternates}${data}<meta property="og:site_name" content="Minitandem"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${site}${own}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="theme-color" content="${THEME_COLOR}"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png"><link rel="stylesheet" href="/styles.css"></head><body class="public-page"><a class="skip" href="#content">${esc(labels.skip)}</a><div class="topwrap"><header class="wrap top"><a class="mark" href="/" aria-label="Minitandem">${LOGO}</a>${switcher}</header></div><main id="content" class="public-content">${body}</main><footer class="public-footer"><p><a href="/">${esc(labels.app)}</a> · ${legalLinks(lang)} · ${projectLink(lang)}</p><p><a href="${directoryURL(lang)}">${esc(t('foot.places'))}</a> · <a href="/research.md">${esc(t('foot.catalogue'))}</a></p><p>${esc(note)}</p></footer></body></html>\n`;
}

// text: the cards of a language as languageLayer(lang).cards(all English cards) gives them. The build makes it once per language; alone,
// a card is matched against its own translation. links: what the link check found (data-links.js).
export function placePage(card,regions,date,lang='en',text=languageLayer(lang).cards([card]),links=LINKS()){
  const layer=languageLayer(lang),{t,F}=layer,words=PAGE_TEXT[lang],P=planning;
  const leadsTo=url=>liveURL(url,links),link=linker(links);
  const fallback=text.fallback(card),en=fallback?' lang="en"':'';
  // The card as the app shows it: translated first, then without the notices that are over.
  const a=P.forParents(P.current(text.shown(card),date),links);
  // Card text that is English although the page is not carries lang="en" (the app marks it the same way).
  const own=value=>fallback?`<span lang="en">${esc(value)}</span>`:esc(value);
  const tbc=t('common.addressTbc');
  const varyingAddress=P.variedAddress(a),addressByDate=P.addressByDate(a),target=P.placeTarget(card),organiser=a.sources.find(s=>/^https:\/\//i.test(s.url)&&leadsTo(s.url));
  const addressHtml=addressByDate?a.events.map(e=>{const where=P.eventAddress(a,e);return `${esc(F.dateLabel(e.date))}${colon(lang)} ${where?own(where):esc(tbc)}`;}).join('<br>'):P.hasAddress(a)?own(a.address):esc(tbc)+(organiser?'<br>'+link(organiser.url,t('fact.addressSource')):'');
  const bounded=F.bounds(a),limits=bounded?F.ageShort(a):'';
  const sameAge=limits.normalize('NFC').toLowerCase()===String(a.age).normalize('NFC').toLowerCase();
  const langs=F.langText(a);
  const facts=[[t('fact.age'),own(a.age)+(bounded&&!sameAge?`<br><span class="field-note">${esc(t('fact.publishedLimits',{value:limits}))}</span>`:'')],
    [t('fact.parent'),a.parentDetails?own(a.parentDetails):esc(F.parentLong(a))],
    [t('fact.languages'),langs?esc(langs):esc(t('common.notStated'))],
    ...(P.access(a)||P.noSingleVisit(a)||P.visitConditions(a).checkPlaces?[[t('filter.booking'),esc(F.accessText(a))]]:[]),[t('fact.schedule'),own(a.schedule)],[t('fact.price'),own(a.price)],[t('fact.address'),addressHtml]];
  const conditions=layer.practicalOrder.filter(key=>a.practical?.[key]?.text).map(key=>{const f=a.practical[key];return `<div><dt>${esc(t('practical.'+key))}</dt><dd>${own(f.text)}${/^https:\/\//i.test(f.source||'')&&f.source!==a.supersededFlyer?' '+link(f.source,t('card.source')):''}</dd></div>`;}).join('')
    +(a.notes.length?`<div><dt>${esc(t('card.goodToKnow'))}</dt><dd><ul${en}>${a.notes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul></dd></div>`:'');
  // The warnings the page has always shown: the card's own and the two about dates that are over or details that are due for a new check.
  const warnings=P.warnings(a,date).filter(w=>w.text||['scheduleExpired','datesPassed','reviewDue'].includes(w.code)).map(w=>w.text?`<li${en}>${esc(w.text)}</li>`:`<li>${esc(t('warning.'+w.code,w.date?{date:F.dateLabel(w.date)}:{}))}</li>`);
  const future=a.events.filter(e=>e.date>=date).sort((x,y)=>(x.date+(x.start||'')).localeCompare(y.date+(y.start||'')));
  const datesMarkup=future.map(e=>{const where=P.eventAddress(a,e);return `<li><time datetime="${esc(e.date)}">${esc(F.dateLabel(e.date))}</time> · ${esc(F.clockLabel(e))}${e.title?` · <span${en}>${esc(e.title)}</span>`:''}${addressByDate?`<br>${where?own(where):esc(tbc)}`:''}${varyingAddress&&where&&P.placeTarget(a,e)?` · ${link(googleSearch(P.placeTarget(a,e).query),`${t('card.map')}${colon(lang)} ${F.dateLabel(e.date)}`)}`:''}</li>`;}).join('');
  // Map searches use the English address, as the app's do: a translation may be worded for reading.
  const mapLink=a.addressPrecision==='area'?(a.areas||[]).map(area=>link(googleSearch(area.query),`${t('card.map')}${colon(lang)} ${area.name}`)).join(' · '):!varyingAddress&&target?link(googleSearch(target.query),t('card.map')):'';
  const sources=P.listedSources([...a.sources.map(s=>({...s,card:true})),...Object.values(a.practical||{}).filter(f=>f?.source&&f.source!==a.supersededFlyer).map(f=>({url:f.source,label:t('card.practical')}))],leadsTo);
  const dated=P.validDate(a.checked);
  const timeTag=`<time datetime="${esc(a.checked)}">${esc(F.dateLabel(a.checked))}</time>`,token='{{checked}}';
  const checked=dated?esc(t('card.checked',{date:token})).replace(token,timeTag):'';
  const sourceNote=dated?t('card.sourceNote',{date:F.dateLabel(a.checked)}):t('card.sourceNoteUndated');
  const description=clip([`${a.name}, ${a.town}.`,bounded?`${t('fact.age')}${colon(lang)} ${limits}.`:'',F.priceShort(a).replace(/[.\s]+$/,'')+'.',words.tail].filter(Boolean).join(' '),240);
  const body=`<nav class="public-breadcrumbs" aria-label="${esc(words.breadcrumb)}"><a href="${directoryURL(lang)}">${esc(words.places)}</a><span>${esc(regions[a.region])}</span></nav><article itemscope itemtype="https://schema.org/Article"><h1 itemprop="headline"${en}>${esc(a.name)}</h1><p class="activity-place">${esc(a.town)} · ${esc(regions[a.region])}</p>`
    +(fallback?`<p class="field-note">${esc(t('card.inEnglish'))}</p>`:'')
    +(checked?`<p class="field-note">${checked}</p>`:'')
    // A page is a file: it says of which day its dates are, and that the app shows what is ahead today.
    +(a.events.length||a.scheduleValidThrough?`<p class="field-note">${esc(words.snapshot).replace('{date}',`<time datetime="${esc(date)}">${esc(F.dateLabel(date))}</time>`)}</p>`:'')
    +(a.intro?`<p class="public-intro" itemprop="description"${en}>${esc(a.intro)}</p>`:'')
    +(warnings.length?`<ul class="visit-warnings">${warnings.join('')}</ul>`:'')
    +`<dl class="public-facts">${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`
    +`<div class="public-actions"><a class="go" href="/?lang=${lang}#view=catalog&amp;activity=${esc(a.id)}">${esc(t('saved.openCard'))}</a>${mapLink}</div>`
    +(conditions?`<section><h2>${esc(t('card.practical'))}</h2><dl class="visit-conditions">${conditions}</dl></section>`:'')
    +(future.length?`<section><h2>${esc(t('dates.title'))}</h2><p class="field-note">${esc(F.accessText(a))}</p><ul class="public-dates">${datesMarkup}</ul></section>`:'')
    +(a.research?.remaining.length?`<section><h2>${esc(t('card.toConfirm'))}</h2><ul${en}>${a.research.remaining.map(q=>`<li>${esc(q)}</li>`).join('')}</ul></section>`:'')
    +`<section><h2>${esc(t('card.contacts'))}</h2>${a.contacts.length?a.contacts.map(c=>`<p>${c.name?own(c.name):''}${c.phone?`${c.name?'<br>':''}<a href="tel:${esc(c.phone.replace(/[^+\d]/g,'').replace(/^0(?=\d{9}$)/,'+41').replace(/^\+410(?=\d{9}$)/,'+41'))}">${esc(c.phone)}</a>`:''}${c.email?`<br><a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`:''}</p>`).join(''):`<p>${esc(t('card.noContact'))}</p>`}</section>`
    +`<section><h2>${esc(t('card.sources'))}</h2>${sources.length?`<ul>${sources.map(s=>`<li>${s.replaced||s.card&&P.technicalSource(card.sources.find(e=>e.url===s.url)?.label)?link(s.url,t('card.source')):s.card&&fallback?`<span lang="en">${link(s.url,s.label)}</span>`:link(s.url,s.label)}${leadsTo(s.url)?'':` (${esc(t('link.gone',{date:F.dateLabel(links[s.url].gone)}))})`}</li>`).join('')}</ul><p class="field-note">${esc(sourceNote)}</p>`:`<p>${esc(t('card.noSources'))}</p>`}</section></article>`;
  const title=`${a.name} · ${a.town} | Minitandem`;
  return documentPage({lang,title,description,urls:versions(a.id),body,data:ldScript(structuredData({card,a,lang,url:site+placeURL(a.id,lang),title,future}))});
}

function directoryPage(items,regions,lang,text){
  const {t,F}=languageLayer(lang),words=PAGE_TEXT[lang];
  const cards=items.map(a=>({card:a,shown:text.shown(a),fallback:text.fallback(a)}));
  const groups=Object.entries(regions).filter(([region])=>items.some(a=>a.region===region));
  const english=cards.filter(c=>c.fallback).length;
  const intro=sentences(t('about.intro')).slice(0,2).join(' ');
  const body=`<h1>${esc(words.places)}</h1><p>${esc(intro)}</p><p class="field-note">${items.length} ${esc(t('count.label',{n:items.length}))}</p>${english?`<p class="field-note">${esc(t('cards.english',{n:english}))}</p>`:''}<nav class="public-regions" aria-label="${esc(t('place.districts'))}">${groups.map(([id,label])=>`<a href="#${id}">${esc(label)}</a>`).join('')}</nav>`
    +groups.map(([id,label])=>`<section id="${id}"><h2>${esc(label)}</h2><ul class="place-directory">${cards.filter(c=>c.card.region===id).sort((x,y)=>x.shown.name.localeCompare(y.shown.name,lang)).map(c=>`<li><a href="${placeURL(c.card.id,lang)}"${c.fallback?' lang="en"':''}>${esc(c.shown.name)}</a><span>${esc(c.shown.town)} · ${esc(F.bounds(c.shown)?F.ageShort(c.shown):t('age.notPublished'))}</span></li>`).join('')}</ul></section>`).join('');
  return documentPage({lang,title:`${words.placesTitle} · Minitandem`,description:t('meta.description'),urls:versions(),body});
}

// revision and summaries (data-summaries.js) go into catalogue.json: the build's catalogue revision and the cards' current short fields.
export function generatePublicPages(records,regions,output,date,{revision=null,summaries={}}={}){
  const items=records.filter(active);
  // A card named like a language would share its folder with that language's directory.
  if(items.some(a=>!/^[a-z0-9-]+$/.test(a.id)||PAGE_LANGS.includes(a.id)))throw Error('Invalid public page ID');
  const directory=path.join(output,'places');
  // This directory is entirely generated. Never clean the deployment linkage or private files.
  fs.rmSync(directory,{recursive:true,force:true});
  const write=(url,html)=>{const dir=path.join(output,url);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'index.html'),html);};
  for(const lang of PAGE_LANGS){
    // The translations are matched against every card, as the app does, so that one page never differs from the card in the app.
    const text=languageLayer(lang).cards(records);
    for(const a of items)write(placeURL(a.id,lang),placePage(a,regions,date,lang,text));
    write(directoryURL(lang),directoryPage(items,regions,lang,text));
  }
  const urls=[`${site}/`,...PAGE_LANGS.map(lang=>site+directoryURL(lang)),...[...CASE_STUDY_URLS,...LEGAL_URLS,...GUIDE_URLS].map(url=>site+url),...items.flatMap(a=>PAGE_LANGS.map(lang=>site+placeURL(a.id,lang)))];
  // Data for machines, next to the sitemap: not in the app's offline shell (sw.js), so a visitor's browser never stores them.
  fs.writeFileSync(path.join(output,'catalogue.json'),JSON.stringify(catalogueData(records,regions,{date,revision,summaries}),null,1)+'\n');
  fs.writeFileSync(path.join(output,'llms.txt'),llmsText(items.length,date));
  fs.writeFileSync(path.join(output,'sitemap.xml'),'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>`<url><loc>${esc(url)}</loc></url>`).join('')+'</urlset>\n');
  return items.length;
}
