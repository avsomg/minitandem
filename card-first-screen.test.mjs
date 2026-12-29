// The first screen of a card: at most one notice, then the facts in rows. Every card of the catalogue in three languages, with the rules that
// keep the short words true: nothing is invented, nothing that stands against the trip is lost, nothing unknown is called free or open.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {languageLayer} from './place-languages.mjs';

const LANGS=['en','de','fr'],TODAY='2026-12-29';
function stack(lang,today=TODAY,nowHm='08:00'){
  const S=loadStack({today,nowHm,lang,summaries:true}),text=languageLayer(lang).cards(S.records);
  return {...S,text,html:id=>S.V.detail(text.shown(S.byId.get(id)))};
}
const stacks=Object.fromEntries(LANGS.map(lang=>[lang,stack(lang)]));
const bare=html=>html.replace(/<svg.*?<\/svg>/gs,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').replaceAll('&#39;',"'").replaceAll('&quot;','"').replaceAll('&amp;','&').trim();
const note=html=>bare(html.match(/<div class="d-note" role="note">(.*?)<\/div>/s)?.[1]??'');
const rows=html=>[...html.matchAll(/<div class="kv-r">.*?<dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/gs)].map(m=>[bare(m[1]),bare(m[2])]);
const value=(S,html,key)=>rows(html).find(([label])=>label===bare(S.t(key)))?.[1];
const fold=html=>html.match(/<details class="fold">(.*?)<\/details>/s)?.[1]??'';

test('every card, three languages: one notice at most, rows with a value, the action below and no raw key',()=>{
  for(const lang of LANGS){
    const S=stacks[lang];
    for(const a of S.records){
      const html=S.html(a.id),where=`${lang} ${a.id}`,list=rows(html);
      assert.ok(html.split('class="d-note"').length<=2,where+': one notice');
      const silent=bare(html.match(/<p class="d-silent">[^<]*<\/p>/)?.[0]??'');assert.ok(list.length>=(silent?2:5),where+': rows');for(const [label,text] of list)assert.ok(label&&text,`${where}: ${label}`);
      // Every fact has its row or is named in the one line of what is not published.
      for(const [key,said] of [['fact.age','silent.age'],['first.price','silent.price'],['tile.when','silent.times'],['tile.adult','silent.adult']])assert.ok(value(S,html,key)||key==='tile.when'&&value(S,html,'first.start')||silent.includes(bare(S.t(said))),`${where}: ${key}`);
      assert.doesNotMatch(bare(html),/\b(?:first|price|terms|tile|row|silent)\.[a-z]+[A-Za-z]*\b|undefined|NaN|\{[a-z]+\}/,where);
      // What cannot be settled by this card is not dressed up: an unknown price is never free, a silent page never "no booking".
      if(S.P.access(a)!=='free')assert.ok(!list.some(([,text])=>text===bare(S.t('row.noBooking'))),where+': no invented "no booking"');
      if(a.priceKind==='unknown'&&S.F.noPrice(a))assert.notEqual(value(S,html,'first.price'),bare(S.t('price.free')),where);
      // A place without a booking rule gets no row and no notice about booking.
      if(!S.P.access(a)&&!S.C.isArchive(a)){assert.ok(!value(S,html,'practical.booking'),where);for(const key of ['first.book','first.course','first.full'])assert.ok(!note(html).startsWith(bare(S.t(key))),`${where}: ${key}`);}
    }
  }
});

test('a notice keeps its order: over, then a risk, then closed, then full, then booking',()=>{
  for(const lang of LANGS){
    const S=stacks[lang],starts=(id,key)=>assert.ok(note(S.html(id)).startsWith(bare(S.t(key))),`${lang} ${id}: ${note(S.html(id))}`);
    starts('aef-attalens-alimentation','warning.datesPassed');starts('fyfauter','first.risk');starts('saison-alpage-charmey','first.closedNow');
    starts('fsg-domdidier-parent','first.full');starts('sellenhof-private','first.book');starts('ski-private','first.ask');starts('billens-kids-natation','first.course');
    for(const id of ['tour-boyer-playground','vitromusee-romont','ne-pour-lire-granges-paccot','waldlehrpfad-fraeschels'])assert.equal(note(S.html(id)),'',`${lang} ${id}: nothing stands against the visit`);
  }
});

test('the baby course of Murten: one dated full group, a block price, a start without a year and the times by age',()=>{
  const S=stacks.fr,html=S.html('baby-bade-murten');
  assert.equal(note(html),bare(S.t('first.places')+' '+S.t('first.groupFull',{group:S.P.groupFull(S.text.shown(S.byId.get('baby-bade-murten'))).group,date:S.F.shortDate('2026-12-29')})));
  assert.match(note(html),/4–12\smois/);assert.ok(!/12–18/.test(note(html)),'only the group the card calls full');
  assert.equal(value(S,html,'fact.age').replace(/\s/g,' '),'4 mois–5 ans 6 groupes');
  assert.match(value(S,html,'first.price').replace(/\s/g,' '),/^198 CHF pour 11 séances/);
  const start=value(S,html,'first.start').replace(/\s/g,' ');assert.match(start,/^Samedi 9 janvier/);assert.ok(start.includes(bare(S.t('first.yearOpen'))));assert.ok(!/202\d/.test(start));
  assert.equal(value(S,html,'first.language'),bare(S.t('first.open')));
  assert.equal((fold(html).match(/<li>/g)||[]).length,6);for(const time of ['09:50','10:25','11:00','11:35','12:10','12:45'])assert.ok(fold(html).includes(time),time);
  // Places move: after two weeks the same line says that it may have changed.
  const later=stack('fr','2027-01-20');assert.ok(bare(later.html('baby-bade-murten')).includes(bare(later.t('first.groupFullOld',{group:later.P.groupFull(later.text.shown(later.byId.get('baby-bade-murten'))).group,date:later.F.shortDate('2026-12-29')}))));
});

test('Billens, Châtel and Domdidier keep their own terms on the first screen',()=>{
  for(const lang of LANGS){
    const S=stacks[lang],T=(key,p)=>bare(S.t(key,p)),billens=S.html('billens-kids-natation'),terms=value(S,billens,'first.terms').toLowerCase();
    assert.ok(value(S,billens,'first.price').includes('23')&&value(S,billens,'first.price').includes(T('price.lessonBound')),lang);
    assert.equal(value(S,billens,'practical.trial'),T('price.sessions',{price:S.F.francs(50),n:3}),lang);
    for(const key of ['certificate','advance','refund','renew'])assert.ok(terms.includes(T('terms.'+key).toLowerCase()),`${lang} ${key}`);
    const chatel=S.html('fsg-chatel-parent-remaufens');assert.equal(value(S,chatel,'practical.booking'),T('first.trials',{n:3})+' '+T('first.trialsThen'),lang);
    const domdidier=S.html('fsg-domdidier-parent');assert.ok(value(S,domdidier,'first.price').includes('120')&&value(S,domdidier,'first.price').includes(T('price.year')),lang);
  }
});

test('one series at two addresses: the row says so, each date leads to its own place',()=>{
  for(const lang of LANGS){
    const S=stacks[lang],html=S.html('ne-pour-lire-granges-paccot'),when=value(S,html,'tile.when');
    assert.ok(when.includes(bare(S.t('first.placesByDate'))),lang);
    const dates=[...html.matchAll(/<li class="drow">(.*?)<\/li>/gs)].map(m=>[bare(m[1]).match(/Chantemerle (\d+)/)?.[1],/<a [^>]*Chantemerle%20(\d+)/.exec(m[1])?.[1]]);
    assert.deepEqual(dates,[['60','60'],['66','66'],['60','60'],['66','66']],lang);
    assert.ok(value(S,html,'fact.address').startsWith(bare(S.t('fact.addressByDate'))),lang);
  }
});

test('a row starts with a day that opens, and a walk without hours has none that could fail',()=>{
  for(const id of ['charmey-family-pool','piscine-chatel'])for(const lang of LANGS){const S=stacks[lang],when=value(S,S.html(id),'tile.when');assert.match(when.slice(0,60),/\d{1,2}[:.]\d\d/,`${lang} ${id}: ${when}`);assert.ok(when.includes(bare(S.t('time.more'))),`${lang} ${id}: there is more`);}
  for(const id of ['waldlehrpfad-fraeschels','biberpfad-gurmels','sentier-botanique-vully']){const S=stacks.en,when=value(S,S.html(id),'tile.when');assert.ok(!when.includes(S.t('first.todayUsual'))&&!when.includes(S.t('first.todayUnsure')),id);}
});

test('no first screen ends in the middle of a date, as "9. Januar bis 20" would',()=>{
  // German only: its ordinal numbers end in a point. "Up to 6" is a whole statement in the other two.
  for(const lang of ['de'])for(const a of stacks[lang].records)for(const [,label,text] of [...stacks[lang].html(a.id).matchAll(/<dt>(.*?)<\/dt><dd><(?:strong|span class="long")[^>]*>(.*?)<\/(?:strong|span)>/gs)].map(m=>['',bare(m[1]),bare(m[2])]))assert.doesNotMatch(text,/(?:^|\s)(?:bis|vom)(?: zum)? \d{1,2}$/,`${lang} ${a.id} ${label}: ${text}`);
});

test('statements: a separator inside brackets or an abbreviation does not cut a sentence',()=>{
  const {F}=stacks.en;
  assert.deepEqual([...F.statements('Sundays 9:30 to 11:30 (municipal announcement; no dates at check time)')],['Sundays 9:30 to 11:30 (municipal announcement; no dates at check time)']);
  assert.deepEqual([...F.statements('Samstage, 9. Januar bis 20. März 2027. Preis folgt; vom 5. bis zum 16. Geburtstag')],['Samstage, 9. Januar bis 20. März 2027','Preis folgt','vom 5. bis zum 16. Geburtstag']);
  assert.deepEqual([...F.statements('Woche vom 15.–21. Dezember: Di 07:30–19:00. Mi 07:30–19:00')],['Woche vom 15.–21. Dezember: Di 07:30–19:00','Mi 07:30–19:00']);
  assert.deepEqual([...F.statements('Monday closed; Tuesday 11:00–21:30. Public holidays differ.')],['Monday closed','Tuesday 11:00–21:30','Public holidays differ']);
});

test('a place families visit on their own: what is known first, two or more unpublished facts in one quiet line',()=>{
  let sparse=0;
  for(const lang of LANGS){
    const S=stacks[lang],np=key=>`<span class="np">${S.V.esc(S.t(key))}</span></dd></div>`;
    for(const a of S.records){
      if(S.C.isArchive(a))continue;
      const html=S.html(a.id),lines=html.match(/<p class="d-silent">[^<]*<\/p>/g)||[],english=a.english||a;
      if(a.format!=='self'){assert.equal(lines.length,0,`${lang} ${a.id}: only for places visited on one's own`);continue;}
      // Rows without a value: age, price, hours and the adult. At most one is left as a row.
      const label=['fact.age','first.price','tile.when','tile.adult'].map(key=>`<span>${S.V.esc(S.t(key))}</span></dt><dd>`);
      const quiet=label.filter(l=>['tile.unknown','first.open'].some(key=>html.includes(l+np(key))));
      assert.ok(quiet.length<=1,`${lang} ${a.id}: ${quiet.length} empty rows`);
      if(!lines.length)continue;
      sparse++;assert.equal(lines.length,1,a.id);
      const line=bare(lines[0]);
      // Silence is never told as a fact, and a fact is never told as silence.
      if(line.includes(S.t('silent.price')))assert.ok(S.F.noPrice(a)||/to be confirmed|check the price/i.test(english.price)||S.window.MINITANDEM_SUMMARIES?.[a.id],`${lang} ${a.id}: ${english.price}`);
      if(line.includes(S.t('silent.adult')))assert.ok(!['yes','no'].includes(a.parent),`${lang} ${a.id}: the adult is published`);
      if(line.includes(S.t('silent.age')))assert.ok(!S.F.bounds(a)||S.window.MINITANDEM_SUMMARIES?.[a.id],`${lang} ${a.id}: the age is published`);
      const at=text=>html.indexOf(text),pin=at(`<span>${S.V.esc(S.t('fact.address'))}</span>`),format=at(`<span>${S.V.esc(S.t('fact.format'))}</span>`);
      assert.ok(pin>0&&pin<format&&format<at(lines[0]),`${lang} ${a.id}: address and format come first`);
      for(const key of ['access','playArea']){const f=S.text.shown(a).practical?.[key];if(f?.text&&f.value!=null){const i=at(S.V.esc(f.text));assert.ok(i>0&&i<at(lines[0]),`${lang} ${a.id}: ${key} is on the page before the line`);}}
    }
  }
  assert.ok(sparse/3>40,`the rule holds for many places, not for one: ${sparse/3}`);
  const S=stacks.fr,html=S.html('tour-boyer-playground');
  assert.equal(bare(html.match(/<p class="d-silent">[^<]*<\/p>/)[0]).replace(/\s/g,' '),'Non publié : âge, tarif, horaires, présence d’un adulte.');
  assert.ok(!html.includes(S.t('price.free'))&&!html.includes(S.t('row.noBooking')));
});
