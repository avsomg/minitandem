// What an answer of a source means for a family that follows the link. One reading for the monitor (monitor.mjs) and the link check
// (link-check.mjs), because the status code alone does not say it: a booking system answers 200 to "no such course", a server that blocks
// robots answers 403 for a page that is fine, and a network failure says nothing about the page.
//   ok             the page is there
//   gone           404 or 410: this address has no page
//   offer-missing  200, but the page itself says that it was not found or that the offer is not there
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
  /\b(?:page|site) (?:was )?not found\b/i,/\bpage (?:does not|doesn.t) exist\b/i,/\bno longer (?:available|exists?)\b/i,
  /\b(?:seite|angebot|kurs|veranstaltung|eintrag|inhalt)\b.{0,30}\b(?:nicht gefunden|existiert nicht|nicht mehr (?:verfügbar|vorhanden|online)|nicht vorhanden)\b/i,/\bungültige adresse\b/i,
  /\bkurs ist nicht (?:selektiert|ausgewählt)\b/i,
  /\b(?:page|offre|cours|événement|évènement|contenu)\b.{0,30}\b(?:introuvable|non trouvée?|n.existe (?:pas|plus)|n.est plus disponible)\b/i,/^(?:erreur|error|fehler)? ?404\b/i];
export function notFoundLine(html){
  const $=load(String(html)),lines=[$('head>title').first().text(),...$('h1,h2').toArray().slice(0,6).map(el=>$(el).text())].map(line=>compact(line));
  // The page's own words, without navigation and footer; a line of ordinary length is a sentence about something else.
  for(const line of htmlTextV2(html).split('\n'))if(line.length<=90)lines.push(line);
  return lines.find(line=>line.length<=160&&NOT_FOUND.some(pattern=>pattern.test(line)))||null;
}
const CHALLENGE=/^(just a moment|access denied|verify you are human)|checking your browser|enable javascript and cookies/i;
// answer: {status, html} or {error}. required: the words a watched source must hold (source-watch.json).
export function pageState({status=null,html=null,error=null,type='text/html',required=[]}={}){
  if(status===404||status===410)return {state:'gone',why:'HTTP '+status};
  if([401,403,406,429].includes(status))return {state:'blocked',why:'HTTP '+status};
  if(status>=500)return {state:'server',why:'HTTP '+status};
  if(error||!status)return {state:'no-answer',why:String(error||'no status')};
  if(status>=400)return {state:'blocked',why:'HTTP '+status};
  if(!/html/i.test(type)||html===null)return {state:'ok',why:null};
  const text=compact(load(html)('body').text()),line=notFoundLine(html);
  if(CHALLENGE.test(text.slice(0,2000)))return {state:'blocked',why:'challenge page'};
  if(line)return {state:'offer-missing',why:line};
  if(htmlTextV2(html).length<40)return {state:'empty',why:'next to no text'};
  const missing=required.find(term=>!text.includes(term));
  return missing?{state:'changed',why:'does not name '+missing}:{state:'ok',why:null};
}
