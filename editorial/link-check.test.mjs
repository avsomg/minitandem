// What an answer means (page-state.mjs), what the link check keeps (link-check.mjs), what the monitor reports, and where a card then leads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pageState,notFoundLine} from './page-state.mjs';
import {ask,calendarPage,checkLinks,nextStatus} from './link-check.mjs';
import {linksScript,emptyStatus} from './link-status.mjs';
import {runMonitor} from './monitor.mjs';
import {issueWeight} from './quality.mjs';
import {loadStack} from '../test-support.mjs';

const page=(body,title='Swimming school')=>`<html><head><title>${title}</title></head><body><nav>Home</nav><main>${body}</main></body></html>`;
const COURSE=page('<h1>MINIS Level 2</h1><p>Mondays 09:00, Meyriez pool, CHF 273 for ten lessons with one parent in the water.</p>');
const NO_COURSE=page('<p>Kurs ist nicht selektiert oder falsch.</p><h2>Minis</h2><p>In diesem Kurs können Babys das Element Wasser mit all ihren Sinnen erleben, mit Unterstützung der Eltern.</p>');

test('404, 403, a server error, no answer, an empty 200, a 200 without the offer and a valid page are seven different things',()=>{
  assert.equal(pageState({status:404,html:COURSE}).state,'gone');
  assert.equal(pageState({status:410}).state,'gone');
  for(const status of [401,403,406,429])assert.equal(pageState({status}).state,'blocked');
  assert.equal(pageState({status:503}).state,'server');
  for(const error of ['TimeoutError','ENOTFOUND','DEPTH_ZERO_SELF_SIGNED_CERT'])assert.equal(pageState({error}).state,'no-answer');
  assert.equal(pageState({status:200,html:page('')}).state,'empty');
  assert.deepEqual(pageState({status:200,html:NO_COURSE}),{state:'offer-missing',why:'Kurs ist nicht selektiert oder falsch.'});
  assert.deepEqual(pageState({status:200,html:COURSE,required:['MINIS Level 2']}),{state:'ok',why:null});
  assert.equal(pageState({status:200,html:COURSE,required:['MAXIS']}).state,'changed','another season or layout, not a missing page');
  assert.equal(pageState({status:200,type:'application/pdf'}).state,'ok');
});
test('a "not found" page is known by its title, a heading or a short line in three languages; a sentence about something else is not one',()=>{
  for(const title of ['Page not found | Region Freiburg Tourismus','404 - Seite nicht gefunden','Page introuvable','Erreur 404 · Torny','404 Introuvable | Portail Jeunes','Brünisried - Ungültige Adresse'])
    assert.ok(notFoundLine(page('<p>Search</p>',title)),title);
  for(const text of ['Lost property that is not found within three months is given to the commune, and the page you signed at the entrance is kept with it for that time.','Places are no longer reserved after 10:00.','Der Kurs findet am 24. Dezember nicht statt.','Le cours n’a pas lieu le 25 décembre.','Tram 404 stops here'])
    assert.equal(notFoundLine(page(`<p>${text}</p>`)),null,text);
});
test('only a page that is dead twice is taken off, a failed connection changes nothing, and a page that is back returns',()=>{
  const dead={state:'gone',why:'HTTP 404'},a='https://a.example/x';
  const once=nextStatus(emptyStatus(),new Map([[a,[dead,{state:'no-answer',why:'TimeoutError'}]]]),'2026-12-25');
  assert.deepEqual(once.status.links,{});assert.equal(once.review.length,1);
  const twice=nextStatus(emptyStatus(),new Map([[a,[dead,dead]]]),'2026-12-25').status;
  assert.deepEqual(twice.links[a],{state:'gone',why:'HTTP 404',since:'2026-12-25'});
  const offline=nextStatus(twice,new Map([[a,[{state:'no-answer',why:'ENOTFOUND'}]]]),'2027-01-05');
  assert.deepEqual(offline.status.links,twice.links);
  assert.equal(nextStatus(twice,new Map([[a,[dead,dead]]]),'2027-01-05').status.links[a].since,'2026-12-25','the first day stays');
  assert.deepEqual(nextStatus(twice,new Map([[a,[{state:'ok',why:null}]]]),'2027-01-05').status.links,{});
  assert.equal(calendarPage('https://tockify.com/educationfamiliale/detail/754/1790838000000'),'https://tockify.com/educationfamiliale/agenda');
  assert.equal(calendarPage('https://tockify.com/api/feeds/ics/educationfamiliale'),'https://tockify.com/educationfamiliale/agenda');
  assert.equal(calendarPage('https://tockify.com/educationfamiliale/agenda'),null);
});
test('the check asks a dead page again and a live one once, and a fetch that throws is no answer',async()=>{
  const asked=[];
  const answers=await checkLinks(['https://a.example/1','https://a.example/2'],{pauseMs:0,againMs:0,askImpl:async url=>{asked.push(url);return url.endsWith('1')?{state:'gone'}:{state:'ok'};}});
  assert.deepEqual(asked,['https://a.example/1','https://a.example/2','https://a.example/1']);
  assert.equal(answers.get('https://a.example/1').length,2);
  assert.equal((await ask('https://a.example/',{fetchImpl:async()=>{throw Object.assign(Error('x'),{name:'TimeoutError'});}})).state,'no-answer');
});
test('the monitor names what happened, keeps the baseline, and a page without its offer goes before an outage',async()=>{
  const source={id:'s',url:'https://swim.example/course/1',type:'html',recordIds:['c']},versions=new Map();
  const answer=(html,status=200)=>async()=>new Response(html,{status,headers:{'content-type':'text/html; charset=utf-8'}});
  const pass=(state,now,fetchImpl)=>runMonitor({sources:[source],state,now,force:true,fetchImpl,snapshot:async(id,hash,text)=>{versions.set(hash.slice(0,12),text);},readVersion:async(id,version)=>versions.get(version)??null});
  const {state}=await pass(null,'2026-12-01T09:00:00Z',answer(COURSE)),hash=state.sources.s.hash;
  await pass(state,'2026-12-08T09:00:00Z',answer(NO_COURSE));
  const [task]=state.queue;
  assert.equal(state.queue.length,1);assert.equal(task.kind,'parser-failed');assert.equal(task.details.reason,'offer-missing');
  assert.equal(state.sources.s.hash,hash);
  assert.equal(issueWeight(task),150);
  for(const [status,reason,weight] of [[403,'blocked',60],[503,'server',60],[404,'gone',150]]){
    const own=structuredClone(state);own.queue=[];
    for(const now of ['2026-12-15T09:00:00Z','2026-12-22T09:00:00Z'])await pass(own,now,answer('x',status));
    assert.deepEqual([own.queue[0].kind,own.queue[0].details.reason,issueWeight(own.queue[0])],['source-unavailable',reason,weight]);
  }
  // Back again: the task is closed by itself, as after any outage.
  await pass(state,'2026-12-29T09:00:00Z',answer(COURSE));
  assert.equal(task.status,'resolved');
});
test('the cards of the audit: the button leads to a page that is there, a dead page is named without a link, in three languages',()=>{
  const status=JSON.parse(fs.readFileSync(new URL('./link-status.json',import.meta.url),'utf8'));
  for(const lang of ['en','de','fr']){
    const {V,records,window,t}=loadStack({today:'2026-12-25',lang}),byId=id=>records.find(a=>a.id===id);
    for(const [url,entry] of Object.entries(status.links))if(entry.since)for(const a of records.filter(a=>JSON.stringify(a).includes(url)))assert.ok(!V.detail(a).includes(`href="${V.esc(url)}"`),`${a.id} still links to ${url}`);
    assert.equal(V.organiserURL(byId('aef-centre')),'https://www.educationfamiliale.ch/fr/agenda');
    assert.equal(V.organiserURL(byId('aef-vignettaz')),'https://tockify.com/educationfamiliale/agenda');
    assert.match(V.organiserURL(byId('firstflow-meyriez-2026')),/kursorte\/kursdetail/);
    const dylan=V.detail(byId('swim-courtepin-babies'));
    assert.equal(V.organiserURL(byId('swim-courtepin-babies')),'https://www.dylan-bebesnageurs.ch/trouver-un-cours/courtepin');
    assert.ok(dylan.includes('href="https://www.dylan-bebesnageurs.ch/tarifs"')&&dylan.includes('324'));
    const market=V.detail(byId('grolley-autumn-market-2026'));
    assert.equal(V.organiserURL(byId('grolley-autumn-market-2026')),'');
    assert.ok(market.includes(V.esc(t('card.allGone')))&&market.includes('class="gone"'));
    assert.equal(byId('aquarell').status,'active','a dead link closes nothing');
  }
  assert.match(linksScript({links:{'https://x.example/':{since:'2026-12-25'}}},[]),/freeze\(\{\}\)/,'only links that a published card has');
});

test('a class that has ended does not take the page of the others away; a page whose own offer is gone is still found',async()=>{
  const more='<p>Tuesday 09:00–10:00, sports hall, CHF 120 per term with one parent.</p>';
  for(const body of ['<p>Monday classes are no longer available</p><p>Saturday classes available</p>','<h2>Monday classes are no longer available</h2>'+more,'<p>Der Kurs am Montag ist nicht mehr verfügbar.</p>'+more,
    '<p>Le cours du lundi n’est plus disponible.</p>'+more,'<p>This course is no longer available.</p><p>Saturday classes available</p>'+more,'<ul><li>Kurs A: Kurs nicht mehr verfügbar</li><li>Kurs B: Samstag 09:00–10:00</li></ul>']){
    const answer=pageState({status:200,html:page(body)});
    assert.notEqual(answer.state,'offer-missing',body);
    const url='https://a.example/x';
    assert.deepEqual(nextStatus(emptyStatus(),new Map([[url,[answer,answer]]]),'2026-12-25').status.links,{},body);
  }
  // Said to a person instead of being dropped without a word.
  const partial=pageState({status:200,html:page('<p>Monday classes are no longer available</p><p>Saturday classes available</p>')});
  assert.deepEqual(partial,{state:'partial',why:'Monday classes are no longer available'});
  assert.equal(nextStatus(emptyStatus(),new Map([['https://a.example/x',[partial]]]),'2026-12-25').review.length,1);
  for(const body of ['<p>This course is no longer available.</p>','<p>Dieser Kurs ist nicht mehr verfügbar.</p>','<h1>Cette offre n’est plus disponible</h1>','<p>Angebot nicht gefunden</p>','<p>Die Seite existiert nicht mehr oder wurde nicht gefunden. Seite nicht gefunden</p>'])
    assert.equal(pageState({status:200,html:page(body)}).state,'offer-missing',body);
});
