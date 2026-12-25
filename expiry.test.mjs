// Published dates run out while a release stays live. The same files are read here before and after the date boundary, without a rebuild:
// the app stops advising a visit by itself, and the static files never did. Found by the audit of 25 December 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadStack} from './test-support.mjs';
import {generatePublicPages} from './public-pages.mjs';
import {pointedDays,shownUntil,summaryProblems} from './editorial/summary-contract.mjs';

const BUILD='2026-12-15';
const stack=(today,lang='en')=>loadStack({today,lang,summaries:true});
const verdictOf=html=>[...html.matchAll(/<p class="verdict (ok|ask)">(.*?)<\/p>/g)].map(m=>[m[1],m[2].replace(/<[^>]+>/g,'')]);

test('a day named without a year, in a list or as a number is read; history and the start of a range are not',()=>{
  const days=(verdict,rest={})=>pointedDays({verdict,when:null,good:[],...rest},'2026-12-02');
  assert.deepEqual(days('Two sessions left: 9 and 16 December.'),['2026-12-09','2026-12-16']);
  assert.deepEqual(days('Next session Sunday 13 December, then none until 10 January.'),['2026-12-13','2027-01-10']);
  assert.deepEqual(days('First listed session: Sunday 06.12.2026, 09:00.'),['2026-12-06']);
  assert.deepEqual(days('The booking page showed an error on 10 November 2026.'),[]);
  assert.deepEqual(days('Ask first.',{when:'Fridays, 28 Aug–18 Dec 2026'}),['2026-12-18']);
  assert.deepEqual(days('Ask first.',{when:'Listed Sundays, 06.12.2026–21.03.2027'}),['2027-03-21']);
  assert.deepEqual(days('Ask first.',{good:['Dates seen on 4 December.','Fridays; next 11 December.']}),['2026-12-11']);
});
test('a summary is shown until the first day it points to, and a new one may not outlive that day',()=>{
  const card={id:'x',events:[{date:'2027-01-10'},{date:'2027-03-21'}],scheduleValidThrough:'2027-03-21',notes:['Session on 13 December 2026']};
  const summary={kind:'Play',when:'Sundays',price:null,priceNote:null,age:null,verdict:'Next session 13 December.',action:'go',good:['Bring shoes.'],ask:[],until:'2027-03-21'};
  assert.equal(shownUntil(summary,card,'2026-12-07'),'2026-12-13');
  assert.equal(shownUntil({...summary,verdict:'Just come.',until:null},card,'2026-12-07'),'2027-03-21');
  assert.match(summaryProblems(summary,card,{today:'2026-12-07'}).join(),/point to 2026-12-13, but until is 2027-03-21/);
  assert.deepEqual(summaryProblems(summary,card),[],'an approved one stays valid and is cut off instead');
  assert.deepEqual(summaryProblems({...summary,verdict:'Just come.'},card,{today:'2026-12-07'}),[]);
});
for(const lang of ['en','de','fr'])test(`${lang}: after the last date no card invites, before it the card is as written`,()=>{
  const before=stack(BUILD,lang),after=stack('2026-12-25',lang),later=stack('2027-04-01',lang);
  const card=(s,id)=>s.records.find(a=>a.id===id),detail=(s,id)=>s.V.detail(card(s,id));
  assert.equal(before.C.isOver(card(before,'krabbel-plaffeien')),false);
  assert.ok(verdictOf(detail(before,'krabbel-plaffeien')).some(([tone])=>tone==='ok'));
  for(const s of [after,later]){
    const over=s.records.filter(a=>!s.C.isArchive(a)&&s.C.isOver(a));
    assert.ok(over.length>10);
    for(const a of over){
      const verdicts=verdictOf(s.V.detail(a));
      assert.ok(['scheduleExpired','datesPassed'].some(code=>verdicts[0]?.[1]===s.V.esc?.(s.t('warning.'+code))||verdicts[0]?.[1]===s.t('warning.'+code)),`${a.id}: ${JSON.stringify(verdicts)}`);
      assert.ok(verdicts.every(([tone])=>tone==='ask'),a.id);
      assert.ok(!s.V.rows([a]).includes(s.t('row.noBooking')),a.id);
    }
  }
  // MiniMove: the season runs to March, the short text named a December Sunday; the app gives the next date itself.
  const mini=detail(after,'minimove-schonberg');
  assert.ok(mini.includes(after.F.nextShort(after.C.upcoming(card(after,'minimove-schonberg')))));
  assert.equal(after.C.upcoming(card(after,'minimove-schonberg'))[0].date,'2027-01-10');
});
test('the static files of one release: the same dates in HTML, JSON and JSON-LD, marked with their day, and no advice that expires',t=>{
  const {window,records}=stack(BUILD),output=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-expiry-'));
  t.after(()=>fs.rmSync(output,{recursive:true,force:true}));
  generatePublicPages(records,window.CATALOG_REGIONS,output,BUILD,{revision:'r',summaries:window.MINITANDEM_SUMMARIES});
  const catalogue=JSON.parse(fs.readFileSync(path.join(output,'catalogue.json'),'utf8'));
  assert.equal(catalogue.about.generated,BUILD);assert.match(catalogue.about.note,/snapshot/);
  let dated=0;
  for(const entry of catalogue.cards){
    const s=window.MINITANDEM_SUMMARIES[entry.id];
    if(s?.until){assert.ok(!('verdict' in entry.summary)&&!('action' in entry.summary),entry.id);assert.doesNotMatch(JSON.stringify(entry.summary),/\b\d{1,2} (?:Dec|Jan)/,entry.id);}
    for(const file of ['index.html','de/index.html','fr/index.html']){
      const html=fs.readFileSync(path.join(output,'places',entry.id,file),'utf8');
      const listed=[...(html.match(/<ul class="public-dates">.*?<\/ul>/)?.[0]||'').matchAll(/datetime="([^"]+)"/g)].map(m=>m[1]);
      const events=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])['@graph'].filter(x=>x['@type']==='Event').map(x=>x.startDate.slice(0,10));
      assert.deepEqual(listed,entry.sessions.map(e=>e.date),entry.id);assert.deepEqual(events,listed.slice(0,10),entry.id);
      if(!listed.length)continue;
      dated++;assert.ok(html.includes(`<time datetime="${BUILD}">`),entry.id+' says of which day its dates are');
    }
  }
  assert.ok(dated>30);
});
