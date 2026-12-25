// What an answer of a source means for a family that follows the link. One reading for the monitor (monitor.mjs) and the link check
// (link-check.mjs), because the status code alone does not say it: a booking system answers 200 to "no such course", a server that blocks
// robots answers 403 for a page that is fine, and a network failure says nothing about the page.
//   ok             the page is there
//   gone           404 or 410: this address has no page
//   offer-missing  200, but the page itself says that it was not found or that the offer is not there
//   partial        200, and the page says that something on it is no longer offered, while it offers other things or names only a part
//                  ("Monday classes are no longer available"): the page is there, a person reads what is left
//   empty          200 with next to no text (a page drawn by a script, or an emptied one): a person has to look
//   blocked        401, 403, 406, 429 or a challenge page: the page may be fine
//   server         5xx
//   no-answer      timeout, DNS, certificate: nothing is known
// Only gone and offer-missing say something about the page. None of them says that the activity has ended.
import {load} from 'cheerio';
import {compact,htmlTextV2} from './page-text.mjs';

export const DEAD_STATES=['gone','offer-missing'];
// Whole phrases of a "not found" page, for its title, its headings or a short line of its own. A long sentence that contains one is not enough.
const NOT_FOUND=[
  /\b(?:page|site) (?:was )?not found\b/i,/\bpage (?:does not|doesn.t) exist\b/i,/\b(?:page|site)\b.{0,40}\bno longer (?:available|exists?)\b/i,
  /\b(?:seite|angebot|kurs|veranstaltung|eintrag|inhalt)\b.{0,30}\bnicht gefunden\b/i,/\bseite\b.{0,30}\b(?:existiert nicht|nicht mehr (?:verfügbar|vorhanden|online)|nicht vorhanden)\b/i,/\bungültige adresse\b/i,
  /\bkurs ist nicht (?:selektiert|ausgewählt)\b/i,
  /\b(?:page|offre|cours|événement|évènement|contenu)\b.{0,30}\b(?:introuvable|non trouvée?)(?![\p{L}])/iu,/\bpage\b.{0,30}\b(?:n.existe (?:pas|plus)|n.est plus disponible)\b/i,/^(?:erreur|error|fehler)? ?404\b/i];
// "No longer available" is said of a page, but also of one group of many. It speaks for the whole page only when the line names the offer
// of the page and nothing narrower ("This course is no longer available", not "Monday classes …"), and the page offers nothing else.
const WITHDRAWN=/\bno longer (?:available|offered|exists?)\b|\b(?:existiert nicht|nicht mehr (?:verfügbar|vorhanden|online)|nicht vorhanden)\b|\bn.(?:existe (?:pas|plus)|est plus disponible)\b/i;
const WHOLE_OFFER=/^(?:(?:sorry|leider|désolé)[,:!]? )?(?:(?:this|the|diese[rs]?|der|die|das|cet(?:te)?|ce|le|la) |l.)?(?:offer|course|class|event|entry|content|angebot|kurs|veranstaltung|eintrag|inhalt|offre|cours|événement|évènement|contenu)(?: (?:is|ist|has|hat|wurde))?(?: leider| unfortunately)? (?:no longer|nicht|existiert|n.e)/iu;
const STILL_OFFERED=/\b\d{1,2}[:.h]\d{2}\b|(?<![\p{L}])(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|montags?|dienstags?|mittwochs?|donnerstags?|freitags?|samstags?|sonntags?|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?|available|verfügbar|disponibles?)(?![\p{L}])/iu;
// {line, whole}: the line that says it, and whether it speaks for the whole page. null when no line does.
export function absence(html){
  const $=load(String(html)),lines=[$('head>title').first().text(),...$('h1,h2').toArray().slice(0,6).map(el=>$(el).text())].map(line=>compact(line));
  // The page's own words, without navigation and footer; a line of ordinary length is a sentence about something else.
  for(const line of htmlTextV2(html).split('\n'))if(line.length<=90)lines.push(line);
  const short=lines.filter(line=>line.length<=160),gone=short.find(line=>NOT_FOUND.some(pattern=>pattern.test(line)));
  if(gone)return {line:gone,whole:true};
  const withdrawn=short.filter(line=>WITHDRAWN.test(line));
  if(!withdrawn.length)return null;
  const line=withdrawn.find(text=>WHOLE_OFFER.test(text)),rest=short.concat(htmlTextV2(html).split('\n')).filter(text=>!WITHDRAWN.test(text));
  return {line:line||withdrawn[0],whole:Boolean(line)&&!rest.some(text=>STILL_OFFERED.test(text))};
}
export const notFoundLine=html=>{const found=absence(html);return found?.whole?found.line:null;};
const CHALLENGE=/^(just a moment|access denied|verify you are human)|checking your browser|enable javascript and cookies/i;
// answer: {status, html} or {error}. required: the words a watched source must hold (source-watch.json).
export function pageState({status=null,html=null,error=null,type='text/html',required=[]}={}){
  if(status===404||status===410)return {state:'gone',why:'HTTP '+status};
  if([401,403,406,429].includes(status))return {state:'blocked',why:'HTTP '+status};
  if(status>=500)return {state:'server',why:'HTTP '+status};
  if(error||!status)return {state:'no-answer',why:String(error||'no status')};
  if(status>=400)return {state:'blocked',why:'HTTP '+status};
  if(!/html/i.test(type)||html===null)return {state:'ok',why:null};
  const text=compact(load(html)('body').text()),found=absence(html);
  if(CHALLENGE.test(text.slice(0,2000)))return {state:'blocked',why:'challenge page'};
  if(found?.whole)return {state:'offer-missing',why:found.line};
  if(htmlTextV2(html).length<40)return {state:'empty',why:'next to no text'};
  const missing=required.find(term=>!text.includes(term));
  return missing?{state:'changed',why:'does not name '+missing}:found?{state:'partial',why:found.line}:{state:'ok',why:null};
}
