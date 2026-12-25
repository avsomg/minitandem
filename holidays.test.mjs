// Canton Fribourg's school and public holidays: the data in data-holidays.js, the logic in catalogue.js (holidaysOn, holidayMark,
// holidaysKnown), the lines and marks of the week view and the day filters in views.js, and the coverage check in maintain.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadStack,root} from './test-support.mjs';

const S=loadStack();
const H=S.window.MINITANDEM_HOLIDAYS;
const K=()=>S.K;
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const addDays=(date,n)=>S.K.addDays(date,n);
// A made-up card with everything the logic reads; extra overrides.
const card=(id,extra={})=>({id,name:id,town:'Plaffeien',region:'sense',status:'active',events:[],days:[1,2,3,4,5,6,7],min:null,max:null,languages:[],category:'play',format:'group',
  priceKind:'free',parent:'yes',notes:[],sources:[],practical:{},checked:'2026-10-01',reviewAfter:'2027-12-31',address:'',schedule:'Daily 09:00–11:00',price:'',age:'',...extra});
// A catalogue of made-up cards on a given day, with or without the holiday data, and the views over it in the language of the stack.
// The loaded modules are shared per language (loading them takes a second); the catalogue and the views are made new each time.
const loaded={};
const plain=value=>JSON.parse(JSON.stringify(value));
function stack(activities,{today='2026-12-03',holidays=H,lang='en'}={}){
  const T=loaded[lang]||=loadStack({lang});
  const C=T.K.create({activities,regions:{sense:'Sense',see:'See',outside:'Outside the canton'},towns:{},planning:T.P,clock:{today:()=>today,nowHm:()=>'08:00'},t:T.t,holidays});
  const F=T.window.MinitandemFormat.create({t:T.t,locale:T.I.locale});
  const state={view:'week',f:T.K.defaultFilters(),near:null,weekOpen:new Set()};
  const V=T.window.MinitandemViews.create({t:T.t,C,P:T.P,X:T.window.MinitandemExchange,F,store:{personal:{favorites:[],age:null}},state:()=>state});
  return {...T,C,F,V,state};
}
const dayOf=(html,date)=>{const start=html.indexOf(`id="wd-${date}"`);const end=html.indexOf('<section class="wday"',start);return html.slice(start,end<0?undefined:end);};

test('the data: real dates inside its span, three school calendars, scopes the code knows, the canton\'s own pages as sources',()=>{
  assert.ok(Object.isFrozen(H)&&Object.isFrozen(H.school)&&Object.isFrozen(H.publicHolidays));
  for(const key of ['checked','coversFrom','coversUntil'])assert.ok(isDate(H[key]),key);
  assert.ok(H.coversFrom<H.coversUntil);
  const calendars=new Set(['majority',...Object.keys(H.schoolCalendars)]);
  assert.deepEqual([...calendars],['majority','murten','kerzers']);
  for(const p of H.school){
    assert.ok(isDate(p.from)&&isDate(p.to)&&p.from<=p.to,JSON.stringify(p));
    assert.ok(p.from>=H.coversFrom&&p.to<=H.coversUntil,JSON.stringify(p));
    assert.ok(p.calendars.length&&p.calendars.every(id=>calendars.has(id)),JSON.stringify(p));
  }
  for(const h of H.publicHolidays){
    assert.ok(isDate(h.date)&&h.date>=H.coversFrom&&h.date<=H.coversUntil,JSON.stringify(h));
    assert.ok(['canton','catholic','reformed'].includes(h.scope),JSON.stringify(h));
  }
  assert.equal(new Set(H.publicHolidays.map(h=>h.date)).size,H.publicHolidays.length,'one entry per day');
  for(const url of Object.values(H.sources).flat())assert.match(url,/^https:\/\/www\.fr\.ch\//);
  // Every day without school of one day has a name, and so has every public holiday, in every language.
  const names=new Set([...H.school.filter(p=>p.from===p.to).map(p=>p.key),...H.publicHolidays.map(h=>h.key)]);
  for(const lang of ['en','de','fr'])for(const key of names)assert.ok(S.window.MINITANDEM_STRINGS[lang]['holiday.name.'+key],lang+' '+key);
});

test('a day inside a school holiday period, first and last day included; outside it nothing; where the canton\'s calendars differ',()=>{
  const {C}=stack([]);
  // Christmas 2026/27 is the same in all three calendars: 21 December to 1 January, both included.
  assert.deepEqual(plain(C.holidaysOn('2026-12-20')),{school:null,public:[]},'the Sunday before');
  assert.deepEqual(plain(C.holidaysOn('2026-12-21').school),{key:'christmas',to:'2027-01-01',single:false,where:'canton'});
  assert.deepEqual(plain(C.holidaysOn('2027-01-01').school),{key:'christmas',to:'2027-01-01',single:false,where:'canton'});
  assert.equal(C.holidaysOn('2027-01-04').school,null,'school starts again');
  // Carnival: the majority and Murten calendars a fortnight before Kerzers.
  assert.equal(C.holidaysOn('2027-02-08').school.where,'most');
  assert.equal(C.holidaysOn('2027-02-22').school.where,'kerzers');
  // Easter: one start, two ends; the day names the end of the majority calendar while Kerzers' is later, and Kerzers alone after it.
  assert.deepEqual(plain(C.holidaysOn('2027-03-30').school),{key:'easter',to:'2027-04-09',single:false,where:'most'});
  assert.deepEqual(plain(C.holidaysOn('2027-04-12').school),{key:'easter',to:'2027-04-16',single:false,where:'kerzers'});
  // A day without school that is not a public holiday everywhere.
  assert.deepEqual(plain(C.holidaysOn('2027-05-07').school),{key:'ascensionBridge',to:'2027-05-07',single:true,where:'canton'});
  assert.equal(C.holidaysOn('2027-06-23').school.where,'murten');
  // Outside the data nothing is known, and without the data neither.
  assert.equal(C.holidaysOn(addDays(H.coversUntil,1)),null);
  assert.equal(C.holidaysOn(addDays(H.coversFrom,-1)),null);
  assert.equal(stack([],{holidays:null}).C.holidaysOn('2026-12-21'),null);
});

test('a public holiday with each scope, and the towns of the reformed part matched by their exact names only',()=>{
  const {C}=stack([]);
  assert.deepEqual(plain(C.holidaysOn('2026-12-08').public),[{key:'immaculateConception',scope:'catholic'}]);
  assert.deepEqual(plain(C.holidaysOn('2026-12-25').public),[{key:'christmas',scope:'canton'}]);
  assert.deepEqual(plain(C.holidaysOn('2026-12-26').public),[{key:'stStephen',scope:'reformed'}]);
  const at=(town,date,extra={})=>C.holidayMark(card('x',{town,...extra}),date);
  // Immaculate Conception: a public holiday in the Catholic part, not in the reformed communes; school is on there and in Plaffeien alike.
  assert.equal(at('Plaffeien','2026-12-08'),'public');
  assert.equal(at('Murten','2026-12-08',{region:'see'}),'');
  assert.equal(at('Morat','2026-12-08',{region:'see'}),'','the other name of the same commune');
  assert.equal(at('Flamatt','2026-12-08'),'','a locality the list names');
  assert.equal(at('Wünnewil-Flamatt','2026-12-08'),'public','the rest of that commune is in the Catholic part');
  assert.equal(at('Sugiez','2026-12-08',{region:'see'}),'public','a locality the list does not name counts as the general case');
  // St Stephen's Day: a public holiday in the reformed communes only; elsewhere the Christmas school holidays still mark the day.
  assert.equal(at('Kerzers','2026-12-26',{region:'see'}),'public');
  assert.equal(at('Plaffeien','2026-12-26'),'school');
  // Christmas Day everywhere; a card in two towns counts as reformed when one of them is.
  assert.equal(at('Murten','2026-12-25',{region:'see'}),'public');
  assert.equal(at('Giffers / Tentlingen','2026-12-25'),'public');
  // School holidays by the card's calendar: carnival in Plaffeien and Murten in the week of 8 February, in Kerzers two weeks later.
  assert.equal(at('Plaffeien','2027-02-10'),'school');
  assert.equal(at('Murten','2027-02-10',{region:'see'}),'school');
  assert.equal(at('Kerzers','2027-02-10',{region:'see'}),'');
  assert.equal(at('Ried bei Kerzers','2027-02-24',{region:'see'}),'school');
  assert.equal(at('Plaffeien','2027-02-24'),'');
  assert.equal(at('Plaffeien','2027-03-03'),'','an ordinary school day');
  // Outside canton Fribourg only the holidays of the whole canton (Christmas) count: a neighbouring canton keeps them too or the row asks to check.
  assert.equal(at('Oleyres','2026-12-25',{region:'outside'}),'public');
  assert.equal(at('Oleyres','2026-12-08',{region:'outside'}),'');
  assert.equal(at('Oleyres','2026-12-28',{region:'outside'}),'');
});

test('the week view: a line under the heading of a holiday, a mark on rows from weekly hours, none on a dated session or outside the canton',()=>{
  const dated=card('Dated',{days:[],events:[{date:'2026-12-08',start:'09:30',end:'11:00',title:'Advent morning'}]});
  const group=card('Group',{days:[2]}),place=card('Museum',{format:'self',days:[2],schedule:'Tue–Sun 10:00–17:00'});
  const outside=card('Outside',{town:'Oleyres',region:'outside',days:[2]}),reformed=card('Reformed',{town:'Murten',region:'see',days:[2]});
  const {C,V,t}=stack([dated,group,place,outside,reformed],{today:'2026-12-07'});
  const days=C.week(C.activities,K().defaultFilters());
  const html=V.week(days),tuesday=dayOf(html,'2026-12-08');
  const heading=tuesday.indexOf('</h3>');
  const note='Public holiday in most communes of canton Fribourg (Immaculate Conception): opening hours may differ.';
  assert.ok(tuesday.startsWith(`id="wd-2026-12-08" tabindex="-1">Tomorrow · Tuesday 8 December</h3><p class="wholiday">${V.esc(note)}</p>`),'directly under the heading');
  assert.equal(heading,tuesday.indexOf('<p class="wholiday">')-5);
  assert.ok(!dayOf(html,'2026-12-07').includes('wholiday'),'an ordinary Monday has no line');
  // The dated session: its row has no mark, a published date stands.
  assert.ok(tuesday.includes('Advent morning')&&!tuesday.includes('r-hol'));
  // Opened: the group and the place carry the mark; the card outside the canton and the one in a reformed commune do not.
  const regular=V.weekGroup(days.find(d=>d.date==='2026-12-08'),'regular'),open=V.weekGroup(days.find(d=>d.date==='2026-12-08'),'places');
  const rowOf=(markup,id)=>markup.slice(markup.indexOf(`data-id="${id}"`),markup.indexOf('</li>',markup.indexOf(`data-id="${id}"`)));
  const mark=`<span class="r-hol">${V.esc(t('row.holiday.public'))}</span>`;
  assert.ok(rowOf(regular,'Group').includes(`<b>${V.esc(t('week.regularMark'))}</b> · <span>Daily 09:00–11:00</span> · ${mark}`));
  assert.ok(rowOf(open,'Museum').includes(mark));
  assert.ok(!rowOf(regular,'Outside').includes('r-hol'),'outside canton Fribourg');
  assert.ok(!rowOf(regular,'Reformed').includes('r-hol'),'Murten is in the reformed part and its school is open');
  assert.ok(open.includes(V.esc(t('week.regularNoteKnown'))));
  // Christmas holidays: the school line says until when; St Stephen's Day is said with its scope.
  const late=stack([group],{today:'2026-12-21'}),lateHtml=late.V.week(late.C.week(late.C.activities,K().defaultFilters()));
  assert.ok(dayOf(lateHtml,'2026-12-21').includes('<p class="wholiday">School holidays in canton Fribourg (until Fri 1 Jan): regular groups often pause. Check before you go.</p>'));
  const boxing=dayOf(lateHtml,'2026-12-26');
  assert.ok(boxing.includes('Public holiday in some communes of canton Fribourg (St Stephen’s Day): opening hours may differ.')&&boxing.includes('School holidays in canton Fribourg (until Fri 1 Jan)'));
  assert.ok(boxing.indexOf('Public holiday')<boxing.indexOf('School holidays'),'the public holiday first');
  const christmasRows=late.V.weekGroup(late.C.week(late.C.activities,K().defaultFilters()).find(d=>d.date==='2026-12-22'),'regular');
  assert.ok(christmasRows.includes(`<span class="r-hol">${late.V.esc(late.t('row.holiday.school'))}</span>`));
});

test('the general line above the week: shorter while every day lies inside the data, today\'s wording after it or without data',()=>{
  const group=card('Group');
  const line=(today,holidays=H)=>{const T=stack([group],{today,holidays});return T.V.week(T.C.week(T.C.activities,K().defaultFilters())).match(/<p class="hint week-note">([^<]*)<\/p>/)[1];};
  assert.equal(line('2026-12-03'),S.V.esc(S.t('week.noteKnown')));
  assert.equal(line(addDays(H.coversUntil,-6)),S.V.esc(S.t('week.noteKnown')),'the last week of the data');
  assert.equal(line(addDays(H.coversUntil,-5)),S.V.esc(S.t('week.note')),'a week that runs past the data');
  assert.equal(line(addDays(H.coversUntil,1)),S.V.esc(S.t('week.note')));
  assert.equal(line('2026-12-03',null),S.V.esc(S.t('week.note')),'no data');
  // Past the data, no day has a line and no row a mark, even on a date that is a holiday every year.
  const T=stack([group],{today:addDays(H.coversUntil,1)}),days=T.C.week(T.C.activities,K().defaultFilters());
  assert.ok(!T.V.week(days).includes('wholiday')&&!T.V.weekGroup(days[0],'regular').includes('r-hol'));
  // One or two sentences, and shorter than today's wording.
  for(const lang of ['en','de','fr']){
    const W=S.window.MINITANDEM_STRINGS[lang];
    assert.ok((W['week.noteKnown'].match(/[.!?](?=\s|$)/g)||[]).length<=2,lang);
    assert.ok(W['week.noteKnown'].length<=W['week.note'].length+40,lang);
  }
});

test('the day filters of the list: a row from weekly hours carries the mark of its day, a dated session none, and the line says what is marked',()=>{
  const dated=card('Dated',{days:[],events:[{date:'2026-12-08',start:'09:30',end:'11:00',title:'Advent morning'}]}),group=card('Group');
  const T=stack([dated,group],{today:'2026-12-08'});
  T.state.f.when='today';
  const items=T.C.filter(T.state.f,{});
  assert.deepEqual(items.map(a=>a.id).sort(),['Dated','Group']);
  const html=T.V.rows(items);
  const rowOf=id=>html.slice(html.indexOf(`data-id="${id}"`),html.indexOf('</li>',html.indexOf(`data-id="${id}"`)));
  assert.ok(rowOf('Group').includes(`<span class="r-hol">${T.V.esc(T.t('row.holiday.public'))}</span>`));
  assert.ok(!rowOf('Dated').includes('r-hol'));
  assert.equal(T.C.holidaysKnown(T.C.whenDates('week')),true);
  assert.equal(T.C.holidaysKnown(['2026-12-08',addDays(H.coversUntil,1)]),false);
  assert.ok(T.V.panel().includes(T.V.esc(T.t('filter.whenHintKnown'))));
  assert.ok(stack([group],{today:addDays(H.coversUntil,1)}).V.panel().includes(S.V.esc(S.t('filter.whenHint'))));
});

test('three languages: the lines read with the canton\'s own names, German without sharp s, French with its no-break spaces',()=>{
  const group=card('Group');
  const day=(lang,today,date)=>{const T=stack([group],{today,lang});return dayOf(T.V.week(T.C.week(T.C.activities,K().defaultFilters())),date);};
  assert.ok(day('de','2026-12-07','2026-12-08').includes('Feiertag in den meisten Gemeinden des Kantons Freiburg (Maria Empfängnis): Öffnungszeiten können abweichen.'));
  assert.ok(day('fr','2026-12-07','2026-12-08').includes('Jour férié dans la plupart des communes du canton de Fribourg (Immaculée Conception) : les horaires peuvent changer.'));
  assert.ok(day('de','2026-12-21','2026-12-21').includes('Schulferien im Kanton Freiburg (bis Fr., 1. Jan.)'));
  assert.ok(day('fr','2026-12-21','2026-12-21').includes('Vacances scolaires dans le canton de Fribourg (jusqu’au ven. 1 janv.) :'));
  assert.ok(day('en','2027-05-03','2027-05-07').includes('No school in canton Fribourg (Ascension bridge day)'));
  assert.ok(day('de','2027-05-03','2027-05-07').includes('Schulfrei im Kanton Freiburg (Brücke Auffahrt)'));
  const W=S.window.MINITANDEM_STRINGS;
  const keys=Object.keys(W.en).filter(k=>/^holiday\.|^row\.holiday\.|Known$/.test(k));
  assert.ok(keys.length>=30);
  for(const k of keys){
    assert.ok(W.de[k]&&W.fr[k],k);
    assert.ok(!/ß/.test(W.de[k]),'de '+k);
    assert.ok(!/ [;:!?»]|« /.test(W.fr[k]),'fr '+k+' needs a no-break space');
  }
  // Every "where" the logic can give has its words.
  for(const lang of ['en','de','fr'])for(const where of ['canton','most','some',...Object.keys(H.schoolCalendars)])assert.ok(W[lang]['holiday.where.'+where],lang+' '+where);
});

test('maintain.mjs warns when the holiday data ends in less than 60 days and fails once it has ended',()=>{
  const run=date=>{const r=spawnSync(process.execPath,[path.join(root,'maintain.mjs'),'--date='+date],{encoding:'utf8'});return {status:r.status,report:JSON.parse(r.stdout)};};
  const holiday=list=>list.filter(line=>line.startsWith('data-holidays.js:'));
  const sixty=run(addDays(H.coversUntil,-60)),fiftyNine=run(addDays(H.coversUntil,-59)),last=run(H.coversUntil),after=run(addDays(H.coversUntil,1));
  assert.deepEqual([holiday(sixty.report.warnings),holiday(sixty.report.failures)],[[],[]],'60 days ahead: nothing yet');
  assert.equal(sixty.report.holidays.daysLeft,60);
  assert.match(holiday(fiftyNine.report.warnings)[0]||'',new RegExp(`ends on ${H.coversUntil}, in 59 days`));
  assert.deepEqual(holiday(fiftyNine.report.failures),[]);
  assert.equal(holiday(last.report.warnings).length,1,'the last day is still covered');
  assert.deepEqual(holiday(last.report.failures),[]);
  assert.match(holiday(after.report.failures)[0]||'',new RegExp(`ended on ${H.coversUntil}`));
  assert.equal(after.status,1,'a failure stops the build');
});
