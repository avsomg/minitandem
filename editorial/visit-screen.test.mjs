// Screening on invented cards and pages only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {locateQuote,snapshot} from './evidence.mjs';
import {screenVisitSources} from './visit-screen.mjs';

const url='https://example.org/course',other='https://example.org/other';
const page=(text,address=url,fetchedAt='2099-01-01T10:00:00Z')=>snapshot({url:address,fetchedAt,text});
const card=(more={})=>({id:'made',format:'group',languages:[],events:[],sources:[{url}],practical:{},...more});
const screen=(text,more)=>screenVisitSources([card(more)],[page(text)])[0].candidates;
const read=(text,more)=>screen(text,more).map(x=>[x.field.slice(10),x.value]);

test('direct statements become candidates with a quote located on the page',()=>{
  const text='Einzellektionen sind möglich.\nBitte prüfen Sie vor dem Besuch die Verfügbarkeit.\nAnmeldung bis 3. März 2099.\nProbelektionen sind möglich.\nAnmeldung erforderlich.';
  const found=screen(text);
  assert.deepEqual(found.map(x=>[x.field.slice(10),x.value]),
    [['singleVisit',true],['checkPlaces',true],['deadline',{date:'2099-03-03'}],['trial',true],['booking',true]]);
  for(const x of found){
    assert.ok(locateQuote(page(text),x.quote));
    assert.deepEqual([x.url,x.shared,x.stated,x.conflict,x.applies],[url,false,false,false,true]);
  }
});

test('French and English wordings, hours and a commitment',()=>{
  assert.deepEqual(read('Inscription au plus tard 24 heures avant.'),[['deadline',{hours:24}]]);
  assert.deepEqual(read('Inscription jusqu’au 3 mars 2099.'),[['deadline',{date:'2099-03-03'}]]);
  assert.deepEqual(read('No registration is required.'),[['booking',false]]);
  assert.deepEqual(read('Pas de cours d’essai pour ce groupe.'),[['trial',false]]);
  assert.deepEqual(read('Registration is for the whole term.'),[['commitment',true]]);
});

test('a session deadline is tied to the event of the card',()=>{
  const found=read('Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis 3. März 2099',{events:[{date:'2099-03-10',start:'09:30'}]});
  assert.deepEqual(found,[['deadline',{sessions:[{date:'2099-03-10',start:'09:30',by:'2099-03-03',time:null}]}]]);
});

test('other subjects, prices, hedges and denials cut off by a line break give nothing',()=>{
  for(const text of ['Single ticket CHF 5 for one visit.','Parking is possible for a single visit.','You can try our app in a free trial.',
    'It is not possible to\nattend a single session.','We do not\noffer trial lessons for free.','Ohne Anmeldung keine Teilnahme.',
    'Registration is usually required.','Is registration required for this course?','An optional subscription is available.'])
    assert.deepEqual(read(text),[],text);
});

test('a sign-up that depends on the season, event, attendance or language is not booking',()=>{
  for(const text of ['Les séances sont proposées sans inscription annuelle.','Inscription obligatoire pour la saison.','Sans inscription à l’année.',
    'Jahresanmeldung ist erforderlich.','Ohne Anmeldung für das Semester.','Registration is required for the school year.','No registration for the season.',
    'Je nach Veranstaltung ist eine Anmeldung notwendig.','Selon l’événement, inscription obligatoire.','Depending on the event, booking is required.',
    'Für einzelne Anlässe ist eine Anmeldung erforderlich.','For your first visit, registration is required.',
    'Bei regelmässiger Teilnahme ist eine Anmeldung erforderlich.','Booking is required for the English sessions.',
    'Anmeldung erforderlich für Kurse auf Französisch.','Sans inscription pour les séances en allemand.'])
    assert.deepEqual(read(text),[],text);
});

test('a fee is neither a sign-up nor a denial of a trial',()=>{
  for(const text of ['No booking fees.','There is no registration fee.','No booking or registration fees.','Keine Reservationsgebühr.',
    'Pas de cours d’essai gratuit.','No trial fee.','No trial class fee.','Keine Probelektionsgebühr.'])
    assert.deepEqual(read('Our classes. '+text),[],text);
  assert.deepEqual(read('Our classes. Booking is required, no booking fees.'),[['booking',true]]);
  assert.deepEqual(read('Our classes. No trial lessons.'),[['trial',false]]);
});

test('booking words are matched whole',()=>{
  for(const text of ['Désinscription obligatoire.','Keine Reservationspflicht.','Piano registration is not requiredness.'])
    assert.deepEqual(read(text),[],text);
  assert.deepEqual(read('Pre-registration is required.'),[['booking',true]]);
});

test('different passages with one value are all kept, exact repeats once, and mixed classes conflict',()=>{
  const same=screen('Baby class: registration is required.\nToddler class: booking is required.\nBaby class: registration is required.');
  assert.deepEqual(same.map(x=>[x.quote,x.value,x.conflict]),
    [['Baby class: registration is required.',true,false],['Toddler class: booking is required.',true,false]]);
  const mixed=screen('Baby class: registration is required.\nOpen play: no registration needed.');
  assert.deepEqual(mixed.map(x=>[x.value,x.conflict]),[[true,true],[false,true]]);
});

test('shared pages, stated values and conflicts are marked',()=>{
  const cards=[card({practical:{booking:{value:true,source:url+'#part'}}}),card({id:'second',sources:[{url:other},{url:url+'#x'}]})];
  const [first,second]=screenVisitSources(cards,[page('No registration is required.'),page('Registration is required.',other)]);
  assert.equal(first.candidates.length,1);
  assert.deepEqual([first.candidates[0].shared,first.candidates[0].stated,first.candidates[0].conflict],[true,true,true]);
  assert.deepEqual(second.candidates.map(x=>[x.url,x.shared,x.conflict]),[[other,false,true],[url,true,true]]);
});

test('a raw calendar is screened for no card and is reported apart from missing pages',()=>{
  const event='BEGIN:VEVENT\r\nSUMMARY:Another meeting\r\nDESCRIPTION:Registration is required.\r\nEND:VEVENT\r\n';
  const calendar='BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+event+'END:VCALENDAR\r\n';
  // The control: without the calendar markers these lines do give a candidate.
  assert.deepEqual(read(calendar.replace(/BEGIN:/g,'START:')),[['booking',true]]);
  const typed=snapshot({url,fetchedAt:'2099-01-01T10:00:00Z',contentType:'Text/Calendar; charset=utf-8',text:'SUMMARY:Another meeting\nRegistration is required.'});
  for(const feed of [page(calendar),page('\uFEFF'+calendar),page(event),typed]){
    const results=screenVisitSources([card(),card({id:'second'})],[feed]);
    assert.deepEqual(results,['made','second'].map(id=>({id,missing:[],candidates:[],skippedCalendars:[url]})));
  }
});

test('other sources of a card with a calendar are still screened, and the calendar still counts for shared pages',()=>{
  const feed=page('BEGIN:VCALENDAR\nRegistration is required.\nEND:VCALENDAR');
  const [result]=screenVisitSources([card({sources:[{url},{url:other}]})],[feed,page('No registration is required.',other)]);
  assert.deepEqual([result.missing,result.skippedCalendars],[[],[url]]);
  assert.deepEqual(result.candidates.map(x=>[x.url,x.value,x.conflict]),[[other,false,false]]);
  // One card cites a page that the calendar address redirects to: the other card's citation of the calendar still marks it shared.
  const redirected=snapshot({url,finalUrl:other,fetchedAt:'2099-01-01T10:00:00Z',contentType:'text/calendar',text:feed.text});
  const [,second]=screenVisitSources([card(),card({id:'second',sources:[{url:other}]})],[redirected,page('Registration is required.',other)]);
  assert.equal(second.candidates[0].shared,true);
  assert.equal('skippedCalendars' in second,false);
});

test('a page that only mentions the calendar marker in a sentence is still read',()=>{
  const [result]=screenVisitSources([card()],[page('The file starts with BEGIN:VCALENDAR.\nRegistration is required.')]);
  assert.equal(result.candidates.length,1);
  assert.equal('skippedCalendars' in result,false);
});

test('only the latest capture of a cited page is read, and missing pages are listed',()=>{
  const old=page('Registration is required.'),fresh=page('Nothing about this is written here.',url,'2099-02-01T10:00:00Z');
  const [result]=screenVisitSources([card({sources:[{url},{url:other}]})],[fresh,old]);
  assert.deepEqual(result,{id:'made',missing:[other],candidates:[]});
  assert.throws(()=>screenVisitSources([card()],[{...old,text:'Changed text of the captured page.'}]),/Invalid evidence/);
});
