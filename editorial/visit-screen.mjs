// Code-only screening of captured source pages for first-visit facts. A candidate is a pointer for an editorial worker to a passage, never a
// claim or an approval: whether it means this offer, session and condition is left to the worker and the independent reviewer. Nothing here
// fetches, registers, queues or writes. Only a few direct German, French and English wordings are read; no candidate does not mean "not stated".
import {isDeepStrictEqual} from 'node:util';
import {locateQuote,normalizeQuote,publicUrl,validateSnapshot} from './evidence.mjs';
import {quotePassage} from './open-access.mjs';
import {practicalFieldApplies} from './field-contract.mjs';
import {conditionCardProblem,conditionEvidenceProblem} from './visit-conditions.mjs';

const MAX_QUOTE=400;
// A calendar feed holds many events, most of them other offers: its lines say nothing about a particular card. It is recognised by the
// declared content type or by a BEGIN line of its own, and is left to the dedicated calendar evidence path (calendar-evidence.mjs).
const isCalendar=page=>/^\s*text\/calendar\b/i.test(page.contentType)||/^\s*BEGIN:V(?:CALENDAR|EVENT)[ \t]*\r?$/im.test(page.text);
const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/gu,' ');
// Each piece stays a substring of the page as locateQuote reads it. A full stop after a day or month number does not end a piece.
const segments=text=>text.normalize('NFC').split(/\n+|(?<=[!?;])\s+|(?<=(?:\d{4}|\d[:h]\d{2}|[^\d\s])\.)\s+/u).map(normalizeQuote)
  .filter(x=>x&&x.length<=MAX_QUOTE&&!x.endsWith('?'));

// Sentences about something else than attending this offer.
const UNRELATED=/parking|parkplatz|parkieren|stationnement|newsletter|ticket|billet|eintritt|\bentree\b|admission|\bapp\b|software|gutschein|voucher|bon cadeau|birthday|geburtstag|anniversaire|restaurant|saalmiete|room hire|location de salle|for groups|fur gruppen|pour (?:les )?groupes|schulklassen|school classes|classes scolaires|firmen|entreprises/;

// trial, booking and commitment have no evidence rule in visit-conditions.mjs; these accept direct statements only.
const NEGATION=/\b(?:nicht|nie|kein\w*|ohne|weder|unmoglich|not|no|never|without|cannot|impossible|ne|pas|non|jamais|aucune?|sans)\b|n't\b|\bn'/;
const HEDGE=/\b(?:usually|normally|in der regel|normalerweise|en principe|recommended|empfohlen|recommandee?|if|wenn|falls|si|ausser|ausgenommen|mit ausnahme|sauf|excepte|hormis|a l'exception|except|excluding|apart from|other than|unless|manche[nr]?|some|certaine?s?)\b/;
// A rule for schools or groups, or "only" for some audience, is not a rule for every visit.
const AUDIENCE=/\b(?:pour|fur|for) (?:les |die |the )?(?:ecoles|classes|groupes|schulen|klassen|gruppen|schools|groups)\b|\bnur fur\b|\b(?:uniquement|seulement|only) (?:pour|for)\b|\b(?:pour|for) [^.!?;]{1,40}? (?:uniquement|seulement|only)\b/;
// It depends on the event, the day or the attendance: not a statement about every visit.
const DEPENDS=/\b(?:je nach(?:dem)?|abhangig|selon|en fonction d\w*|suivant (?:le|la|les|l')|depend(?:s|ing)|varies|(?:einzelne|einige|gewisse|bestimmte|besondere|spezielle)[nrs]?|special|speciale?s?|speciaux|sometimes|manchmal|teilweise|parfois|erstmal\w*|erste[nrs]? (?:besuch|teilnahme)|premiere (?:visite|fois|participation)|first (?:visit|time)|regelmassig\w*|regulier\w*|regulierement|regular(?:ly)?|teilnehmerzahl|number of (?:participants|children)|nombre de participants)\b/;
// A sign-up for a season or year, or for the sessions held in one language, says nothing about booking a single visit.
const PERIOD=/\b(?:jahres\w+|jahrlich\w*|saison\w*|semest\w*|quartal\w*|schuljahr\w*|trimest\w*|annuel\w*|annual\w*|yearly|season\w*|term(?:ly)?|(?:a|pour|toute) l'annee|(?:ganze|gesamte)[ns]? jahr|fur (?:das |ein )?jahr|(?:per|a|each|whole|full|entire|school) year|for the year)\b/;
const LANGUAGE=/\b(?:deutsch\w*|franzosisch\w*|englisch\w*|francais\w*|allemande?s?|anglaise?s?|german|french|english)\b/;
// A bare "free trial" counts only where the phrase ends or is offered: not a "free trial period" or "free trial of" something.
const TRIAL=/probe(?:lektion|stunde|training)|schnupper|\b(?:cours|seances?|lecons?) d'essai|\bessai gratuit|\b(?:trial|taster) (?:lesson|class|session|visit)|\bfree (?:trial|taster)(?=[.!,;]|$| (?:is )?(?:available|possible|offered|welcome)\b)/;
// "No booking fees" is about money, not about whether to book.
const NO_FEE=/\b(?:no|without|zero) (?:(?:additional|extra) )?(?:booking|registration|reservation|enrol+ment)(?: ?(?:or|and|\/) ?(?:booking|registration|reservation))?[ -](?:fees?|charges?|costs?|deposits?)\b|(?:\bsans|\bpas d'|\baucune) ?(?:inscription|reservation) payante\b/g;
// A trial that is not free, or has no fee, is not denied.
const PRICE=/gratis|gratuit|kostenlos|kosten|gebuhr|payant|\bfree\b|\bfees?\b|\bcharges?\b|\bcosts?\b|\bfrais\b|\bchf\b/;
const NO_BOOKING=/\b(?:(?:keine (?:vor)?anmeldung|keine reservation)(?: ist)?(?: erforderlich| notig| notwendig)?|(?:anmeldung|reservation|reservierung) (?:ist )?nicht (?:erforderlich|notig|notwendig)|ohne (?:(?:vor)?anmeldung|einschreibung)|aucune (?:inscription|reservation) (?:prealable )?n'est (?:necessaire|obligatoire|requise)|(?:inscriptions?|reservations?) non (?:necessaires?|obligatoires?|requises?)|il n'est pas (?:necessaire|obligatoire) de (?:s'inscrire|reserver)|(?:sans|pas d'|aucune )\s?(?:inscription|reservation)s?(?: (?:prealable|necessaire|obligatoire|requise))*|(?:inscription|reservation) (?:n'est )?pas (?:necessaire|obligatoire|requise)|pas besoin de (?:s'inscrire|reserver)|no (?:prior )?(?:(?:pre-?)?registration|booking|reservation)(?: is)?(?: required| needed| necessary)?|(?:(?:pre-?)?registration|booking|reservation) is not (?:required|needed|necessary)|without (?:prior )?(?:(?:pre-?)?registration|booking))\b/;
// Signing up only after trial lessons says that there are trials; it says nothing about their price or about booking them.
const AFTER_TRIAL=/\binscription (?:seulement |uniquement )?apres (?:le|la|les|un|une|deux|trois|[1-3]) (?:(?:deux|trois|[23]) )?(?:cours|seances?|lecons?) d'essais?\b/;
// Another sign-up word beside a denial may be another activity on the same line: "open play without registration, please register for courses".
const SIGN_UP=/anmeld|angemeldet|einschreib|reservier|reservation|reserver|reservez|inscri|regist|booking|\bbook\b|sign[- ]?up/;
// The heading "Anmeldung / Kosten:" directly before a denial of sign-up is its label, not a second sign-up.
const BOOKING_HEADING=/\banmeldung ?\/ ?kosten ?:(?= ?(?:eine )?(?:anmeldung (?:ist )?nicht|(?:keine|ohne) (?:vor)?anmeldung)\b)/g;
// "A free trial, without obligation": what is denied is an obligation, not the trial. Only after a comma, "and" or the word "free", so that
// "no trial without commitment" is left alone.
const NO_STRINGS=/(?:,| et| und| and|(?<=gratuit|gratuite|gratis|kostenlos|free)) (?:sans (?:aucun )?(?:engagement|obligation)(?: d'achat)?|ohne (?:jede )?verpflichtung|with no (?:obligation|commitment)|without (?:any )?(?:obligation|commitment)|no (?:obligation|commitment))\b/g;
// Free admission beside a sign-up statement is not about tickets. It lifts UNRELATED for booking only.
const FREE_ENTRY=/\b(?:entree (?:libre|gratuite)|freier eintritt|eintritt frei|free (?:entry|admission))\b/g;
// A second denial, of an appointment, agrees with a denial of booking.
const NO_APPOINTMENT=/\b(?:sans rendez-vous|ohne (?:terminvereinbarung|termin)|no appointment (?:needed|required|necessary))\b/g;
// A payment owed for a whole term or year. A price per term, an offered subscription, a registration that is for, valid or binding for a term
// or year and a promise to attend are not read as one.
const OWED=/\b(?:(?:tout|chaque) (?:trimestre|semestre) (?:commence|entame) est (?:du|facture|a payer)|(?:l'ecolage|la cotisation) (?:annuel(?:le)?|semestriel(?:le)?|du (?:trimestre|semestre)) (?:est|reste) due? en (?:entier|totalite|integralite)|l'inscription (?:vous )?engage (?:au paiement de|a payer) (?:toute l'annee|tout le (?:semestre|trimestre))|angebrochene (?:semester|quartale) werden (?:voll|ganz|vollstandig) (?:verrechnet|berechnet)|(?:der |das )?(?:ganze|gesamte) (?:semester|quartals)(?:geld|beitrag) (?:ist|bleibt) (?:geschuldet|zu bezahlen)|anmeldung verpflichtet zur (?:be)?zahlung des (?:ganzen|gesamten) (?:semesters|quartals|schuljahre?s)|(?:registration|enrol+ment) commits you to pay(?:ing)? for the (?:whole|full|entire) (?:term|semester|year)|(?:full|whole|entire) (?:term|semester)(?:'s)? fees? (?:is|are) (?:payable|due)|(?:each|every) (?:term|semester) (?:started|begun) is (?:payable|charged) in full|anmeldung\b[^.!?]{0,60}\bverpflicht(?:et|en) sich (?:der|die) \w+,? das kursgeld fur die (?:gesamte|ganze) kursdauer zu (?:bezahlen|entrichten))\b/;
// Whole-line or whole-sentence labels, tariffs and walk-in statements. Lists and price tables have no full stops, so their passage runs into
// unrelated entries; these anchored forms are checked against the neighbouring lines instead. A price alone is none of them.
const WALK_IN=/^(?:chacun peut venir quand (?:il|elle) (?:le )?(?:desire|souhaite|veut), sans s'annoncer(?:, et peut rester le temps qu'(?:il|elle) veut)?)[.!]?$/;
const FREE_LABEL=/^(?:gratuit|gratis|kostenlos|free) ?(?:\||,|-|–|et|und|and)? ?(?:sans inscription|ohne (?:anmeldung|einschreibung)|no registration(?: (?:required|needed))?)[.!]?$/;
const FREE_ACTIVITY=/^(?:la participation est gratuite|toutes les activites sont gratuites|die teilnahme ist (?:gratis|kostenlos)|alle (?:aktivitaten|angebote) sind (?:gratis|kostenlos)|participation is free(?: of charge)?|all activities are free(?: of charge)?)(?: (?:et|und|and) (?:sans inscription|ohne (?:anmeldung|einschreibung)))?[.!]?$/;
const AMOUNT='(?:(?:chf|fr\\.) ?)?\\d+(?:\\.-|\\.–|[.,]\\d{2})?(?: ?chf)?';
// The alternative to a pass or subscription: a price for each use, or a formula that says it is paid by use.
const PAY_PER_USE=new RegExp('^(?:(?:location |tarif )?(?:sans abonnement|ohne abo(?:nnement)?|without (?:a )?(?:subscription|pass))'+
  ` ?(?::|de )? ?${AMOUNT}(?: ?(?:a|bis|to|-|–) ?${AMOUNT})? ?(?:\\/ ?|par |pro |per )(?:cours|seance|lecon|jeu|lektion|stunde|spiel|class|lesson|session|game)`+
  "|formule sans abonnement ?[-–—:] ?(?:credit (?:de )?location|paiement (?:au jeu|a la seance|a l'unite)))[.!]?$");
const OTHER_OFFER=/probe|schnupper|\bessai|\btrial|taster|\bfirst\b|\berste[nr]?\b|\bpremiere?\b|assurance|versicherung|insurance/;
// The line before breaks off in the middle of a sentence that the statement completes.
const DANGLING=/(?:\b(?:que|dass|that|not|ne|pas|nicht|if|si|wenn|falls)|\bqu'|,)$/;
const QUALIFIES=/^\(?(?:pour|fur|for|si|wenn|if|puis|ensuite|danach|then|n'est pas|ist nicht|is not|nicht|not|pas|impossible|unmoglich)\b/;
// An exception or restriction on the next line, which also qualifies a finished sentence.
const EXCEPTS=/^\(?(?:sauf|excepte|hormis|a l'exception|ausser|ausgenommen|mit ausnahme|except|excluding|apart from|mais|aber|but|uniquement|seulement|nur|only)\b|^\(?(?:pour|fur|for) [^.!?;]{1,40}? (?:uniquement|seulement|nur|only)\b/;
// Other things a page gives away or rents out beside the offer.
const EXTRA=/equipement|equipment|materiel|\bmaterial|ausrustung|parking|parkplatz|vestiaire|garderobe|\bentrees?\b|eintritt|admission|gouter|collation|znuni|zvieri|snack|boisson|getrank|transport|verleih|rental/;
// A label without a subject of its own: what stands before it says what is free or needs no sign-up.
const ELLIPTICAL=/^(?:gratuite?s?|gratis|kostenlos|free|sans|ohne|no|without|sur|formule|tarif|location)\b/;
// A finished sentence about insurance or equipment does not govern a complete statement after it, unless it is about a trial or first visit.
const ASIDE=/[^.!?\n]*\b(?:assurance|versicherung|insurance|materiel|material|equipement|ausrustung|equipment)\b[^.!?\n]*[.!](?=\s|$)/g;
const TRIAL_OR_FIRST=/probe|schnupper|\bessai|\btrial|taster|\bfirst\b|\berste[nr]?\b|\bpremiere?\b/;
// A line that only offers a choice of languages is the page's language switcher, not a condition of the sentence after it.
const SWITCHER=/^[ \t]*(?:Deutsch|Français|English|Italiano)(?:[ \t|\/·]+(?:Deutsch|Français|English|Italiano))+[ \t\r]*$/gm;
// A binding written or online sign-up that is how one joins a course.
const BINDING_SIGN_UP=/\bdie anmeldung zu (?:einem|jedem) kurs erfolgt (?:schriftlich|online|per \w+)(?: oder (?:schriftlich|online|per \w+))? und ist verbindlich\b/;
// The same switcher with one language to a line, only at the start of the page. One language alone may be a heading.
const LEADING_SWITCHER=/^\s*(?:(?:Deutsch|Français|English|Italiano)[ \t\r]*(?:\n\s*|$)){2,}/;
// A finished sentence that says who provides the snack does not govern a label that the page also sets under its price heading.
const SNACK=/\b(?:zvieri|znuni|gouter|collation|snack)\b/;
const PROVIDER=/\b(?:vom|von|durch|par|by|from)\b/;
const PRICE_HEADING=/^(?:preise?|kosten|prix|tarifs?|price|cost) ?:?$/;
const unmarked=text=>normalizeQuote(text.replace(/\u200b/g,''));
const direct=x=>WALK_IN.test(x)?[['booking',false]]:FREE_LABEL.test(x)?[['booking',false],['commitment',false]]:
  FREE_ACTIVITY.test(x)||PAY_PER_USE.test(x)?[['commitment',false]]:[];
// The fields a quote must not answer because of the lines around it. Lists have no full stops, so the sentence passage cannot show this.
// A quote repeated on a page is read as one: a qualified occurrence anywhere withholds all of them.
function withheld(quote,text){
  const needle=unmarked(quote),x=fold(needle),whole=direct(x).length>0,elliptical=ELLIPTICAL.test(x),keys=new Set();
  const lines=text.normalize('NFC').split(/\n+/).map(unmarked).filter(Boolean);
  const priced=lines.some((line,index)=>line===needle&&PRICE_HEADING.test(fold(lines[index-1]??'').trim()));
  const walkIn=WALK_IN.test(x);
  for(const [index,line] of lines.entries()){
    const at=line.indexOf(needle);
    if(at<0)continue;
    let before=[...lines.slice(Math.max(0,index-2),index),line.slice(0,at)].map(part=>fold(part).trim()).filter(Boolean).join('\n');
    if(!elliptical)before=before.replace(ASIDE,sentence=>TRIAL_OR_FIRST.test(sentence)?sentence:'').trim();
    if(priced)before=before.replace(/[^.!?\n]*[.!](?=\s|$)/g,sentence=>
      SNACK.test(sentence)&&PROVIDER.test(sentence)&&!OTHER_OFFER.test(sentence)&&!SIGN_UP.test(sentence)?'':sentence).trim();
    const after=fold(line.slice(at+needle.length).trim()||lines[index+1]||'').trim();
    const last=before.split('\n').at(-1),heading=/[.!?]$/.test(last)?'':last;
    // A label is governed by what stands before it; another sentence only by an unfinished heading directly above.
    const context=(whole||elliptical?before:heading).replace(FREE_ENTRY,' ');
    // A walk-in statement has its own subject: an entry or a venue term mentioned earlier is not what it is about. A heading still is:
    // the unfinished fragment after the last sentence of the line. A full stop after a short abbreviation does not end a sentence.
    const fragment=heading.split(/(?<=(?:\p{L}{3}|\d{4}|\d[:h]\d{2})[.!?])\s+/u).at(-1);
    if(OTHER_OFFER.test(context)||EXTRA.test(walkIn?fragment:context)||AUDIENCE.test(heading)||EXCEPTS.test(after)||
      whole&&(DANGLING.test(before)||QUALIFIES.test(after)))return new Set(['booking','commitment']);
    if(whole&&PERIOD.test(before))keys.add('booking');
  }
  return keys;
}
const RULES={
  trial:{
    no:/\b(?:keine (?:probe(?:lektion|stunde|training)|schnupper\w*)\w*|no (?:trial|taster) (?:lessons?|class(?:es)?|sessions?|visits?)|pas de (?:cours|seances?|lecons?) d'essai|(?:trial|taster) (?:lessons?|class(?:es)?|sessions?|visits?) (?:is|are) not (?:available|offered|possible))\b/,
    // "Just come by and try" offers a trial; it says nothing about booking the regular offer.
    yes:x=>AFTER_TRIAL.test(x)||/\bkomm(?:t)? einfach vorbei und schnupper/.test(x)||TRIAL.test(x)&&/moglich|angeboten|gratis|kostenlos|willkommen|vereinbar|possible|offert|propose|gratuit|bienvenu|available|offered|\bfree\b|welcome|\bcan\b|\bkann\b|\bkonnen\b|\bpeut\b|\bpouvez\b|\bchf\b/.test(x)},
  booking:{
    skip:[TRIAL,PERIOD,LANGUAGE],no:NO_BOOKING,
    yes:x=>/\b(?:(?:anmeldung|voranmeldung|reservation|reservierung) (?:ist )?(?:zwingend )?(?:erforderlich|notwendig|notig|obligatorisch|zwingend)|(?:anmelde|reservations|reservierungs)pflichtig|(?:mit|auf) voranmeldung|(?:inscriptions?|reservations?) (?:prealables? )?(?:(?:est|sont) )?(?:obligatoires?|requises?|necessaires?|indispensables?)|(?:obligatoire|necessaire|indispensable) de (?:s'inscrire|reserver)|(?:uniquement|seulement) sur (?:inscription|reservation)|sur (?:inscription|reservation) (?:uniquement|obligatoire)|(?:(?:pre-?)?registration|booking|reservation) (?:is )?(?:required|mandatory|compulsory|essential|necessary)|must (?:book|register|be booked) in advance|nur mit (?:vor)?anmeldung|teilnahme nur (?:nach|mit) (?:vorheriger )?(?:vor)?anmeldung|(?:by|with) (?:prior )?(?:registration|booking|reservation|appointment) only)\b/.test(x)
      // "Sur inscription" only where the line begins with it or with "gratuit": "pushchairs on reservation" is about something else.
      ||BINDING_SIGN_UP.test(x)
      ||/(?:^|\bgratuite?s?[ ,|]+)sur (?:inscription|reservation)(?: prealable)?(?=$|[.!]$|,? \+?\d{3})/.test(x)},
  commitment:{
    no:/\b(?:keine abo-?pflicht|ohne abo-?(?:pflicht|zwang)|keine verpflichtung|sans (?:abonnement obligatoire|engagement)|no (?:subscription (?:is )?(?:required|needed)|commitment))\b/,
    yes:x=>OWED.test(x)||/\b(?:nur als (?:ganzer|gesamter|kompletter) (?:kurs|block) buchbar|(?:whole|full|entire) (?:course|term|semester) (?:must|has to) be (?:booked|paid)|nur (?:semester|quartals)weise (?:buchbar|zahlbar)|(?:das )?(?:ganze|gesamte) (?:semester|quartal) muss bezahlt werden|muss das (?:ganze|gesamte) (?:semester|quartal) bezahlt werden|tout le (?:semestre|trimestre) doit etre (?:paye|regle)|payable (?:uniquement|seulement) (?:au|par) (?:semestre|trimestre))\b/.test(x)}
};
function stated(key,text){
  const {skip=[],no,yes}=RULES[key],raw=fold(text).replace(/\b(?:no|not) later than\b/g,'').replace(NO_FEE,' ');
  // "Trial lessons, no registration needed": the booking phrase does not deny the trial.
  const x=key==='trial'?raw.replace(NO_BOOKING,' ').replace(NO_STRINGS,' '):raw;
  if([HEDGE,DEPENDS,AUDIENCE,...skip].some(pattern=>pattern.test(x)))return null;
  if(no.test(x)){
    if(key==='trial'&&PRICE.test(x))return null;
    // "A trial lesson without commitment" says nothing about what the offer itself requires.
    if(key==='commitment'&&TRIAL.test(x))return null;
    const rest=(key==='booking'?x.replace(BOOKING_HEADING,' ').replace(NO_APPOINTMENT,' '):x).replace(no,' ');
    return NEGATION.test(rest)||yes(rest)||key==='booking'&&SIGN_UP.test(rest)||/\b(?:nur|only|uniquement|seulement)\b/.test(rest)?null:false;
  }
  return yes(x)&&!NEGATION.test(x)?true:null;
}

const MONTHS=['januar|janvier|january','februar|fevrier|february','marz|mars|march','april|avril','mai|may','juni|juin|june','juli|juillet|july',
  'august|aout','september|septembre','oktober|octobre|october','november|novembre','dezember|decembre|december'];
// Proposals for a deadline value; conditionEvidenceProblem decides which of them the quote writes.
function deadlineValues(quote,events){
  const x=fold(quote);
  // Without a registration word the evidence rule accepts no deadline: do not try every event, day and time.
  if(!/anmeld|angemeldet|reservier|reservation|reserver|reservez|inscri|regist|sign[- ]?up|book|rsvp/.test(x))return {sessions:[],plain:[]};
  const year=x.match(/(?<!\d)20\d{2}(?!\d)/)?.[0],days=new Set();
  const add=(d,m,y=year)=>{if(y&&m)days.add(`${y.length===2?'20'+y:y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`);};
  for(const [,d,m,y] of x.matchAll(/(?<![\d.:])(\d{1,2})[./](\d{1,2})(?!\d)(?:[./](\d{4}|\d{2})(?!\d))?/g))add(d,Number(m),y);
  for(const [,d,name,y] of x.matchAll(new RegExp(`(?<![\\d.:])(\\d{1,2})(?:\\.|er|st|nd|rd|th)? ?(${MONTHS.join('|')})\\b(?: (20\\d{2}))?`,'g')))
    add(d,MONTHS.findIndex(list=>list.split('|').includes(name))+1,y);
  for(const [,name,d,y] of x.matchAll(new RegExp(`\\b(${MONTHS.join('|')}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (20\\d{2}))?`,'g')))
    add(d,MONTHS.findIndex(list=>list.split('|').includes(name))+1,y);
  for(const [day] of x.matchAll(/(?<!\d)20\d{2}-\d{2}-\d{2}(?!\d)/g))days.add(day);
  const times=[null,...[...x.matchAll(/(?<![\d.:])(\d{1,2})[:h](\d{2})(?!\d)/g)].map(([,h,m])=>h.padStart(2,'0')+':'+m)];
  const sessions=events.flatMap(({date,start})=>[...days].flatMap(by=>times.map(time=>({sessions:[{date,start,by,time}]}))));
  const hours=[...x.matchAll(/(?<![\d.,:])(\d{1,3}) ?(?:hours?|hrs?|stunden?|std|heures?|h)\b/g)].map(match=>({hours:Number(match[1])}));
  return {sessions,plain:[...[...days].map(date=>({date})),...hours]};
}

// Every [field key, value] a quote writes. The three condition fields must also pass their evidence rule with the surrounding sentence.
function findings(quote,text,events){
  const folded=fold(quote),unrelated=UNRELATED.test(folded);
  if(unrelated&&UNRELATED.test(folded.replace(FREE_ENTRY,' ')))return [];
  let around;
  const passage=()=>{
    if(around!==undefined)return around;
    let page=text.normalize('NFC').replace(SWITCHER,'');
    if(BINDING_SIGN_UP.test(folded))page=page.replace(LEADING_SWITCHER,'');
    return around=quotePassage(page,quote);
  };
  const proven=(key,value)=>!conditionEvidenceProblem(key,value,[quote])&&!conditionEvidenceProblem(key,value,[quote],[passage()]);
  const found=[];
  if(!unrelated){
    for(const key of ['singleVisit','checkPlaces'])for(const value of [true,false])if(proven(key,value))found.push([key,value]);
    const {sessions,plain}=deadlineValues(quote,events),mapped=sessions.filter(value=>proven('deadline',value));
    // A quote that maps a session to its deadline does not also state a deadline for the whole card.
    for(const value of mapped.length?mapped:plain.filter(value=>proven('deadline',value)))found.push(['deadline',value]);
  }
  for(const key of unrelated?['booking']:Object.keys(RULES)){
    const value=stated(key,quote);
    // The whole sentence has to say the same, so that a denial on the line before is still seen.
    if(value!==null&&passage().split(' \n ').every(sentence=>stated(key,sentence)===value))found.push([key,value]);
  }
  if(!unrelated)found.push(...direct(fold(unmarked(quote))));
  if(!found.some(([key])=>key==='booking'||key==='commitment'))return found;
  const not=withheld(quote,text);
  return found.filter(([key])=>!not.has(key));
}

// Two values of one field can both hold. Session deadlines disagree only where they give one session different deadlines.
// Catalogue values come from a vm context: clone both sides here, so that the data is compared and not the prototypes of another realm.
const agree=(left,right)=>{
  const [a,b]=structuredClone([left,right]);
  return a?.sessions&&b?.sessions?
    a.sessions.every(x=>b.sessions.every(y=>x.date!==y.date||x.start!==y.start||isDeepStrictEqual(x,y))):isDeepStrictEqual(a,b);
};

function citedUrls(card){
  const cited=[...(card.sources||[]).map(source=>source?.url),
    ...Object.entries(card.practical||{}).filter(([key])=>key!=='photo').map(([,fact])=>fact?.source)];
  return [...new Set(cited.flatMap(url=>{try{return [publicUrl(url)];}catch{return [];}}))];
}

/**
 * cards: published English activity records. snapshots: captureUrl snapshots; of several for one URL the latest is read; an invalid one throws.
 * Returns [{id, missing:[cited URLs without a snapshot], candidates:[{field, value, url, quote, offset, snapshotId, fetchedAt, shared, stated,
 * cardValue, conflict, applies, cardProblem}]}] in card order. shared: another of the given cards cites this page. stated: the card already
 * has a value (cardValue). conflict: disagrees with cardValue, another candidate, or a single visit beside a mandatory purchase. applies: the
 * field is relevant to this kind of card. cardProblem: why the card could not hold the value as it stands.
 * skippedCalendars (only when there are any): cited URLs whose latest snapshot is a raw calendar. Nothing on them is screened, for any card;
 * they are not missing. Use the dedicated calendar evidence path for them.
 */
export function screenVisitSources(cards,snapshots){
  const pages=new Map();
  for(const page of snapshots){
    validateSnapshot(page);
    const held=pages.get(page.url);
    if(!held||Date.parse(page.fetchedAt)>Date.parse(held.fetchedAt))pages.set(page.url,page);
  }
  const addresses=url=>[url,pages.get(url)?.finalUrl??url];
  const owners=new Map();
  for(const card of cards)for(const url of citedUrls(card).flatMap(addresses))owners.set(url,(owners.get(url)||new Set()).add(card.id));
  return cards.map(card=>{
    const events=(card.events||[]).filter(event=>event.date&&event.start),candidates=[],missing=[],skippedCalendars=[];
    for(const url of citedUrls(card)){
      const page=pages.get(url);
      if(!page){missing.push(url);continue;}
      if(isCalendar(page)){skippedCalendars.push(url);continue;}
      for(const segment of new Set(segments(page.text)))for(const [key,value] of findings(segment,page.text,events)){
        const field='practical.'+key;
        const location=locateQuote(page,segment);
        // Every different passage stays for the reviewer: a shared page may say the same of separate offers.
        if(!location||candidates.some(x=>x.url===url&&x.field===field&&x.quote===location.quote&&isDeepStrictEqual(x.value,value)))continue;
        const cardValue=card.practical?.[key]?.value??null;
        candidates.push({field,value,url,quote:location.quote,offset:location.offset,snapshotId:page.id,fetchedAt:page.fetchedAt,
          shared:addresses(url).some(address=>owners.get(address).size>1),stated:cardValue!==null,cardValue,
          conflict:false,applies:practicalFieldApplies({...card,languages:card.languages||[]},key),
          cardProblem:conditionCardProblem({...card,practical:{...card.practical,[key]:{...card.practical?.[key],value}}})});
      }
    }
    const says=(field,value)=>card.practical?.[field]?.value===value||candidates.some(x=>x.field==='practical.'+field&&x.value===value);
    const purchaseClash=says('singleVisit',true)&&says('commitment',true);
    for(const candidate of candidates)candidate.conflict=candidate.stated&&!agree(candidate.value,candidate.cardValue)||
      candidates.some(other=>other.field===candidate.field&&!agree(candidate.value,other.value))||
      purchaseClash&&candidate.value===true&&['practical.singleVisit','practical.commitment'].includes(candidate.field);
    return {id:card.id,missing,candidates,...(skippedCalendars.length&&{skippedCalendars})};
  });
}
