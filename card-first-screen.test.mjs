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
  assert.equal(note(html),bare(S.t('first.places')+' '+S.t('first.groupFull',{group:S.P.groupFull(S.text.shown(S.byId.get('baby-bade-murten'))).groups[0].label,date:S.F.shortDate('2026-12-29')})));
  assert.match(note(html),/4–12\smois/);assert.ok(!/12–18/.test(note(html)),'only the group the card calls full');
  assert.equal(value(S,html,'fact.age').replace(/\s/g,' '),'4 mois–5 ans 6 groupes');
  assert.match(value(S,html,'first.price').replace(/\s/g,' '),/^198 CHF pour 11 séances/);
  const start=value(S,html,'first.start').replace(/\s/g,' ');assert.match(start,/^Samedi 9 janvier/);assert.ok(start.includes(bare(S.t('first.yearOpen'))));assert.ok(!/202\d/.test(start));
  assert.equal(value(S,html,'first.language'),bare(S.t('first.open')));
  assert.equal((fold(html).match(/<li>/g)||[]).length,6);for(const time of ['09:50','10:25','11:00','11:35','12:10','12:45'])assert.ok(fold(html).includes(time),time);
  // Places move: after two weeks the same line says that it may have changed.
  const later=stack('fr','2027-01-20');assert.ok(bare(later.html('baby-bade-murten')).includes(bare(later.t('first.groupFullOld',{group:later.P.groupFull(later.text.shown(later.byId.get('baby-bade-murten'))).groups[0].label,date:later.F.shortDate('2026-12-29')}))));
});

// The baby course with other words on its page: the full groups, the schedule and the dates are made up here, the catalogue is not touched.
const PROGRAMME={en:'Saturdays 9 January to 20 March 2027, 11 lessons of 30 minutes: 4–12 months 09:50–10:20, 12–18 months 10:25–10:55, 18–24 months 11:00–11:30, 2–3 years 11:35–12:05, 3–4 years 12:10–12:40 and 4–5 years 12:45–13:15.',
  de:'Samstags 9. Januar bis 20. März 2027, 11 Lektionen zu 30 Minuten: 4–12 Monate 09:50–10:20, 12–18 Monate 10:25–10:55, 18–24 Monate 11:00–11:30, 2–3 Jahre 11:35–12:05, 3–4 Jahre 12:10–12:40 und 4–5 Jahre 12:45–13:15.',
  fr:'Les samedis du 9 janvier au 20 mars 2027, 11 séances de 30 minutes : 4–12 mois 09:50–10:20, 12–18 mois 10:25–10:55, 18–24 mois 11:00–11:30, 2–3 ans 11:35–12:05, 3–4 ans 12:10–12:40 et 4–5 ans 12:45–13:15.'};
function course(S,lang,first,{schedule=null,events=[]}={}){
  const english=S.byId.get('baby-bade-murten'),shown=S.text.shown(english),with_=(a,l)=>({...a,events,notes:[...[first].flat(),...a.notes.slice(1)],...(schedule&&{schedule:schedule[l]})}),card=with_(shown,lang);
  if(lang!=='en')Object.defineProperty(card,'english',{value:with_(english,'en')});
  return card;
}
const seen=(text,day='2026-12-29')=>`On ${day} the course page showed ${text}.`,FULL=n=>seen(['4–12 months','12–18 months','18–24 months','2–3 years','3–4 years','4–5 years'].slice(0,n).join(', ').replace(/, ([^,]*)$/,' and $1').replace(/^/,'the ')+` group${n>1?'s':''} as full and the other ${6-n} groups with free places (4–5 years: 1)`);
const marks=html=>[...fold(html).matchAll(/<li>(.*?)<\/li>/gs)].map(m=>/<small>/.test(m[1]));

test('none, one, two, many or all groups full: a short dated notice, every age with its hours and only the full groups marked',()=>{
  for(const lang of LANGS){
    const S=stacks[lang],T=(key,p)=>bare(S.t(key,p)),date=S.F.shortDate('2026-12-29'),labels=S.P.ageGroups(S.text.shown(S.byId.get('baby-bade-murten'))).map(g=>g.label),and=S.t('common.and');
    const cases=[[seen('all six groups with free places'),0,null],['On 2026-12-29 none of the groups was full.',0,null],[FULL(1),1,T('first.groupFull',{group:labels[0],date})],[FULL(2),2,T('first.groupsFull',{groups:`${labels[0]} ${and} ${labels[1]}`,date})],
      [FULL(3),3,T('first.groupsFull',{groups:`${labels[0]}, ${labels[1]} ${and} ${labels[2]}`,date})],[FULL(5).replace('other 1 groups','other one group'),5,T('first.groupsMany',{n:5,total:6,date})],[seen('all six groups as full'),6,T('first.groupsAll',{n:6,date})],[seen('all groups as fully booked'),6,T('first.groupsAll',{n:6,date})]];
    for(const schedule of [null,PROGRAMME])for(const [text,n,said] of cases){
      const html=S.V.detail(course(S,lang,text,{schedule})),where=`${lang} ${n} ${text}`;
      assert.equal(note(html),said===null?note(html):T('first.places')+' '+said,where);
      if(said===null)assert.ok(note(html).startsWith(T('first.course'))&&!note(html).includes(T('first.places')),where);
      assert.deepEqual(marks(html),Array.from(labels,(_,i)=>i<n),where);
      assert.ok(note(html).length<160,where+': short');
      // Neither the notice nor the list of ages says how many places are left, and the course itself is not called full.
      assert.doesNotMatch(note(html)+bare(fold(html).split('</ul>')[0]),/free|frei|libre/i,where);assert.ok(!note(html).startsWith(T('first.full')+' '),where);
      for(const label of labels)assert.ok(fold(html).includes(label),`${where}: ${label}`);
      for(const time of schedule?['09:50–10:20','10:25–10:55','11:00–11:30','11:35–12:05','12:10–12:40','12:45–13:15']:['09:50','12:45'])assert.ok(fold(html).includes(`<strong>${time}</strong>`),`${where}: ${time}`);
    }
  }
});

test('a course of two groups, both full: they are named, not counted',()=>{
  const S=stacks.en,a={...course(S,'en',seen('the 4–12 months and 12–18 months groups as full')),age:'Two age groups: 4–12 months and 12–18 months.',schedule:'Saturdays: 4–12 months 09:50–10:20 and 12–18 months 10:25–10:55.'};
  assert.equal(note(S.V.detail(a)),bare(S.t('first.places')+' '+S.t('first.groupsFull',{groups:'4–12 months and 12–18 months',date:S.F.shortDate('2026-12-29')})));
});

test('after two weeks full groups are said as past, for one, several, many and all of them',()=>{
  for(const lang of LANGS)for(const [today,old] of [['2027-01-12',''],['2027-01-13','Old']]){
    const S=stack(lang,today),date=S.F.shortDate('2026-12-29'),labels=S.P.ageGroups(S.text.shown(S.byId.get('baby-bade-murten'))).map(g=>g.label);
    for(const [text,key,params] of [[FULL(1),'first.groupFull',{group:labels[0]}],[FULL(2),'first.groupsFull',{groups:`${labels[0]} ${S.t('common.and')} ${labels[1]}`}],[FULL(4),'first.groupsMany',{n:4,total:6}],[seen('all six groups as full'),'first.groupsAll',{n:6}]])
      assert.equal(note(S.V.detail(course(S,lang,text))),bare(S.t('first.places')+' '+S.t(key+old,{...params,date})),`${lang} ${today} ${key}`);
  }
});

test('full groups that cannot be matched for certain are neither named nor marked',()=>{
  const full=S=>text=>Array.from(S.P.groupFull(course(S,'en',text)).groups,g=>g.english);
  assert.deepEqual(full(stacks.en)('On 2026-12-29 the 4–12 and 12–18 months groups were full.'),['4–12 months','12–18 months'],'one unit for both');
  assert.deepEqual(full(stacks.en)([seen('the 4–12 months group as full'),seen('the 2–3 years group as full')]),['4–12 months','2–3 years'],'two notes of one day');
  for(const text of [seen('the 4–12 months and 12–20 months groups as full'),seen('the 4–12 months and 12–18 months groups as full and the other five groups with free places'),seen('the 2–3 years group with free places and the other five groups as full'),seen('all five groups as full'),
    seen('almost all groups as full'),seen('all groups except 2–3 years as full'),seen('the 4–12 months group as full, and that the Saturday group was full'),'The 4–12 months and 12–18 months groups were full when the page was read.','On 2026-02-30 the 4–12 months group was full.',
    [seen('the 4–12 months group as full'),seen('the 12–18 months group as full','2026-12-20')]])
    for(const lang of LANGS){
      const S=stacks[lang],card=course(S,lang,text),part=S.P.groupFull(card),html=S.V.detail(card),where=`${lang} ${text}`;
      assert.equal(part.groups.length,0,where);assert.ok(!marks(html).includes(true),where);assert.equal(marks(html).length,6,where+': the times stay');
      assert.equal(note(html),bare(S.t('first.places')+' '+S.t(part.date?'first.groupsSome':'first.groupsSomeUndated',{date:part.date&&S.F.shortDate(part.date)})),where);
      assert.ok(bare(html).includes([text].flat()[0]),where+': the note itself stays below');
    }
});

test('the page in its own words: slots marked fully booked, the day of reading written out, a day of the course is no day of reading',()=>{
  const S=stacks.en,read=(text,today='2026-12-29')=>{const part=S.P.groupFull(course(S,'en',text),today);return part&&[part.date,Array.from(part.groups,g=>g.english)];},two=['4–12 months','12–18 months'];
  assert.deepEqual(read('On 29 December 2026 the booking page for 9 January 2027 marked the slots: the 4–12 months and 12–18 months slots are marked fully booked; the other four slots had places.'),['2026-12-29',two]);
  assert.deepEqual(read('On 2026-12-29 the 4–12 months and 12–18 months age-group slots were shown as fully booked.'),['2026-12-29',two]);
  assert.deepEqual(read('On 2026-12-29 all six slots were marked as fully booked.')[1].length,6);
  // Only the day of the course is given, or the only day lies ahead: nothing is dated or named.
  for(const text of ["On the operator's booking page for 9 January 2027, the 4–12 months and 12–18 months slots are marked fully booked; the other slots showed remaining places when checked.",'On 9 January 2027 the 4–12 months and 12–18 months groups are full.','On 2027-01-09 the 4–12 months group is full.']){
    assert.deepEqual(read(text),['',[]],text);
    assert.equal(note(S.V.detail(course(S,'en',text))),bare(S.t('first.places')+' '+S.t('first.groupsSomeUndated')),text);
  }
});

test('full groups named after a count are read when the count agrees',()=>{
  const S=stacks.en,read=text=>{const part=S.P.groupFull(course(S,'en',text),'2026-12-29');return part&&[part.date,Array.from(part.groups,g=>g.english)];};
  const said=(n,list)=>`On 29 December 2026 the booking page showed ${n} as fully booked: ${list}. Availability is shown per age group and can change, so check the page for the group you want.`,A='4–12 months (Saturday 9 January, 09:50)',B='12–18 months (Saturday 9 January, 10:25)';
  assert.deepEqual(read(said('two age groups',`${A} and ${B}`)),['2026-12-29',['4–12 months','12–18 months']]);
  assert.deepEqual(read(said('one age group',A)),['2026-12-29',['4–12 months']]);
  for(const text of [said('three age groups',`${A} and ${B}`),said('two age groups',`${A} and 5–6 years`),said('two age groups',`${A} and others`)])assert.deepEqual(read(text),['2026-12-29',[]],text);
});

test('six sessions of one Saturday are one date in the list, on the card and in its list of dates',()=>{
  const DAYS=['2027-01-09','2027-01-16','2027-01-23'],events=DAYS.flatMap(date=>['09:50','10:25','11:00','11:35','12:10','12:45'].map(start=>({date,start,end:''})));
  for(const lang of LANGS){
    const S=stacks[lang],card=course(S,lang,FULL(2),{schedule:PROGRAMME,events}),html=S.V.detail(card);
    assert.ok(bare(S.V.row(card)).includes(bare(S.t('date.more',{n:2})))&&!bare(S.V.row(card)).includes('+17'),lang);
    assert.ok(bare(html).includes(bare(S.t('dates.showAll',{n:3})))&&!bare(html).includes(bare(S.t('dates.showAll',{n:18}))),lang);
  }
});

test('the ages worded with their range first give the same groups',()=>{
  const S=stacks.en,groups=age=>Array.from(S.P.ageGroups({...course(S,'en',FULL(2),{schedule:PROGRAMME}),age}),g=>g.english+' '+g.time),list='4–12 months, 12–18 months, 18–24 months, 2–3 years, 3–4 years and 4–5 years.';
  assert.deepEqual(groups('4 months to 5 years, in six age-group slots: '+list),groups('Six age groups: '+list));assert.equal(groups('Six age groups: '+list).length,6);
  assert.deepEqual(groups('4 months to 5 years, in five age-group slots: '+list),[],'a count that does not agree');
});

test('the time of an age group is read only when it is certain',()=>{
  const S=stacks.en,times=schedule=>Array.from(S.P.ageGroups(course(S,'en',FULL(1),{schedule:{en:schedule}})),g=>g.time),ages=['4–12 months','12–18 months','18–24 months','2–3 years','3–4 years','4–5 years'];
  const from=['09:50','10:25','11:00','11:35','12:10','12:45'],to=['10:20','10:55','11:30','12:05','12:40','13:15'],spans=from.map((x,i)=>`${x}–${to[i]}`),none=Array(6).fill(''),list=a=>a.join(', ').replace(/, ([^,]*)$/,' and $1');
  assert.deepEqual(times(PROGRAMME.en),spans);
  assert.deepEqual(times(`Saturdays: ${spans.map((x,i)=>`${x} (${ages[i]})`).join(', ')}.`),spans,'the time before the age');
  assert.deepEqual(times(`Saturdays: ${ages.map((x,i)=>`${x} (${spans[i]})`).join('; ')}.`),spans,'the time in brackets');
  assert.deepEqual(times(`Six age groups starting at ${list(from)}.`),from);assert.deepEqual(times(`Six age groups starting at ${list(spans)}.`),spans);
  assert.deepEqual(times(`Six age groups starting at ${list(from)} and ending at ${list(to)}.`),spans,'starts and ends in two lists');
  // One group without a time, two times for one group, an end before its start, an impossible hour, five times for six groups, two answers.
  for(const text of [PROGRAMME.en.replace('2–3 years 11:35–12:05, ',''),PROGRAMME.en+' From March 4–12 months 10:00–10:30.',PROGRAMME.en.replace('10:20','09:20'),PROGRAMME.en.replace('12:45–13:15','25:45–26:15'),`Six age groups starting at ${list(from.slice(1))}.`,
    `Six age groups starting at ${list(from)} and ending at ${list(to.slice(1))}.`,PROGRAMME.en+` Six age groups starting at ${list([...from].reverse())}.`])assert.deepEqual(times(text),none,text);
});

test('the programme with its dates: the row says the first day and counts days, the times stand by age',()=>{
  const DAYS=['2027-01-09','2027-01-16','2027-01-23'],each=DAYS.flatMap(date=>[['09:50','10:20'],['10:25','10:55'],['11:00','11:30']].map(([start,end])=>({date,start,end}))),whole=DAYS.map(date=>({date,start:'09:50',end:'13:15'}));
  for(const lang of LANGS){
    const S=stacks[lang],T=(key,p)=>bare(S.t(key,p));
    for(const events of [each,whole]){
      const html=S.V.detail(course(S,lang,FULL(2),{schedule:PROGRAMME,events})),start=value(S,html,'first.start');
      assert.ok(start.includes(T('first.timesByAge'))&&start.includes(T('first.moreDates',{n:2}))&&!/\d\d:\d\d/.test(start),`${lang}: ${start}`);assert.deepEqual(marks(html),[true,true,false,false,false,false]);
    }
    const plainHtml=S.V.detail(course(S,lang,FULL(2),{schedule:PROGRAMME})),when=value(S,plainHtml,'tile.when');
    assert.ok(when.includes('2027')&&when.includes(T('first.timesByAge'))&&!/\d\d:\d\d/.test(when),`${lang}: ${when}`);
    // When the last lesson is over nothing is said about places any more.
    const past=stack(lang,'2027-03-01');assert.ok(!note(past.V.detail(course(past,lang,FULL(2),{schedule:PROGRAMME,events:each}))).includes(T('first.places')));
  }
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
