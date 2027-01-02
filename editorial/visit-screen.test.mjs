// Screening on invented cards and pages only.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {locateQuote,snapshot} from './evidence.mjs';
import {screenVisitSources} from './visit-screen.mjs';

const url='https://example.org/course',other='https://example.org/other';
// A snapshot needs 20 characters: a shorter statement gets a neutral sentence of its own before it.
const page=(text,address=url,fetchedAt='2099-01-01T10:00:00Z')=>
  snapshot({url:address,fetchedAt,text:text.length<20?'Invented neutral page.\n'+text:text});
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
  assert.deepEqual(read('The whole term must be paid.'),[['commitment',true]]);
  // A sign-up for a term, without a stated payment, is not a purchase.
  for(const text of ['Registration is for the whole term.','L’inscription est valable pour tout le semestre.',
    'Die Anmeldung gilt für das ganze Semester.'])
    assert.deepEqual(read(text),[],text);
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

test('further direct DE, FR and EN wordings of booking, trial and a term purchase',()=>{
  for(const [key,value,texts] of [
    ['booking',true,['Eine Anmeldung ist nötig.','Der Kurs ist anmeldepflichtig.','Inscriptions obligatoires.','Réservation indispensable.',
      'Il est obligatoire de s’inscrire.']],
    ['booking',false,['Aucune inscription n’est nécessaire.','Inscription non requise.','Il n’est pas nécessaire de réserver.']],
    ['trial',true,['Free trial available.']],
    ['commitment',true,['Nur semesterweise buchbar.','Das ganze Semester muss bezahlt werden.','Tout le trimestre doit être payé.',
      'Payable uniquement au semestre.','The whole semester must be paid.']]
  ])for(const text of texts)assert.deepEqual(read(text),[[key,value]],text);
});

test('wishes, conditions, periods and plain prices stay without a candidate under the further wordings',()=>{
  for(const text of ['Anmeldung erwünscht.','Inscription souhaitée.','Anmeldung ist nicht zwingend nötig.','Der Kurs ist nicht anmeldepflichtig.',
    'Anmeldung nötig, wenn das Kind neu ist.','Ist eine Anmeldung nötig?','Inscriptions obligatoires pour la saison.',
    'Aucune inscription n’est nécessaire pour l’année.','Free trial period for new members.','No free trial.','Semesterpreis CHF 200.',
    'Fees are payable per term.','Optional annual membership.','Regular attendance is expected.','The number of places is limited.',
    'Nicht nur semesterweise buchbar.','Free visit.'])
    assert.deepEqual(read('Unsere Angebote im Überblick. '+text),[],text);
  // The passage guard still sees a denial that a line break cut off.
  assert.deepEqual(read('Il n’est pas vrai que les\ninscriptions obligatoires.'),[]);
});

test('a payment owed for a whole term or year, in DE, FR and EN',()=>{
  for(const text of ['Tout trimestre commencé est dû.','Chaque semestre entamé est facturé.','La cotisation annuelle est due en entier.',
    'L’inscription engage à payer toute l’année.','Angebrochene Semester werden voll verrechnet.','Der gesamte Semesterbeitrag ist geschuldet.',
    'Die Anmeldung verpflichtet zur Zahlung des ganzen Quartals.','Enrolment commits you to paying for the whole term.',
    'The full term fee is payable.','Every term started is charged in full.',
    'Mit der Anmeldung verpflichten sich die Eltern, das Kursgeld für die ganze Kursdauer zu entrichten.'])
    assert.deepEqual(read(text),[['commitment',true]],text);
});

test('prices, subscriptions, attendance, validity and discounts are not a payment obligation',()=>{
  for(const text of ['Nous proposons des abonnements par trimestre.','Der Preis pro Kind und Quartal beträgt CHF 245.',
    'L’inscription est valable pour une année scolaire.','Vous vous engagez à venir toute l’année.',
    'En inscrivant votre enfant, vous vous engagez à aider aux lotos.','La cotisation la plus élevée est due en entier.',
    'Registration commits you to attending the whole term.','La cotisation annuelle n’est pas due en entier.',
    'Angebrochene Semester werden nicht voll verrechnet.','If you cancel late, the full term fee is due.',
    'Cancellations are possible until one week before term.'])
    assert.deepEqual(read(text),[],text);
});

test('a trial without obligation is a trial, and says nothing about the offer itself',()=>{
  for(const text of ['Nous proposons un cours d’essai gratuit et sans aucun engagement.','Cours d’essai gratuit sans engagement.',
    'Free trial lesson, no obligation.','Gratis Probelektion und ohne Verpflichtung.'])
    assert.deepEqual(read(text),[['trial',true]],text);
  for(const text of ['Cours d’essai impossible sans engagement.','No trial lesson without commitment.','Probetraining ohne Verpflichtung.',
    'Je réserve un cours d’essai.','Free trial equipment.'])
    assert.deepEqual(read(text),[],text);
});

test('further required booking, and optional links or other things on reservation are left unknown',()=>{
  for(const text of ['Nur mit Anmeldung.','Teilnahme nur nach vorheriger Anmeldung.','Visits are by appointment only.','With prior booking only.',
    'Sur inscription.','Gratuit, sur inscription.','Sur inscription 000 000 00 00'])
    assert.deepEqual(read(text),[['booking',true]],text);
  for(const text of ['Anmeldung','Online registration here.','Je m’inscris.','Poussettes disponibles sur réservation.','Tarif réduit sur inscription.',
    'Sur inscription, les membres reçoivent un rabais.','Nicht nur mit Anmeldung.','Offener Treff ohne Anmeldung, Kurse nur mit Anmeldung.',
    'Sans rendez-vous.'])
    assert.deepEqual(read(text),[],text);
});

test('free admission and no appointment beside a sign-up statement',()=>{
  for(const text of ['Pas besoin de s’inscrire, entrée libre.','Sans inscription, sans rendez-vous.','Eintritt frei, keine Anmeldung erforderlich.'])
    assert.deepEqual(read(text),[['booking',false]],text);
  assert.deepEqual(read('Free admission, booking is required.'),[['booking',true]]);
  // Tickets stay another subject, and free admission lifts nothing for the other fields.
  for(const text of ['Free admission ticket, no booking required.','Entrée libre, des séances individuelles sont possibles.'])
    assert.deepEqual(read(text),[],text);
});

test('no enrolment, sign-up after trials and annual registration',()=>{
  assert.deepEqual(read('Gratis und ohne Einschreibung!'),[['booking',false],['commitment',false]]);
  assert.deepEqual(read('Inscription seulement après trois cours d’essais.'),[['trial',true]]);
  assert.deepEqual(read('Inscription obligatoire avant chaque cours.'),[['booking',true]]);
  for(const text of ['Sans inscription annuelle. Vous choisissez vos dates.','Sans inscription à l’année. Vous choisissez vos dates.',
    'Ohne Einschreibung keine Teilnahme.','Gratis und ohne Einschreibung für das Semester.',
    'Pas d’inscription après trois cours d’essais.'])
    assert.deepEqual(read(text),[],text);
});

test('a denial of booking beside an address or an open start',()=>{
  for(const text of ['Sans inscription Salle Frêne, Condémine 28','Eine Anmeldung ist nicht erforderlich und der Einstieg ist jederzeit möglich.'])
    assert.deepEqual(read(text),[['booking',false]],text);
});

test('an "Anmeldung / Kosten:" heading beside a denial is not a second sign-up',()=>{
  const passage='Krabbelgruppen Wünnewil-Flamatt Wer: Willkommen sind alle Kinder im Alter von 0 bis 4 Jahren mit Mami, Papi oder sonst einer Begleitperson Anmeldung / Kosten: Eine Anmeldung ist nicht erforderlich und der Einstieg ist jederzeit möglich Unkostenbeitrag von Fr';
  assert.deepEqual(read(passage),[['booking',false]]);
  for(const text of ['Anmeldung / Kosten: Keine Anmeldung erforderlich.','Anmeldung/Kosten: Ohne Anmeldung.'])
    assert.deepEqual(read(text),[['booking',false]],text);
  // Another sign-up, a requirement or a condition under the same heading is still rejected.
  for(const text of ['Anmeldung / Kosten: Eine Anmeldung ist nicht erforderlich, für Kurse bitte anmelden.',
    'Anmeldung / Kosten: Ohne Anmeldung zum Treff, Kurse mit Anmeldung.',
    'Anmeldung / Kosten: Eine Anmeldung ist nicht erforderlich, wenn Plätze frei sind.',
    'Anmeldung / Kosten: Kurse bitte anmelden, Treff ohne Anmeldung.'])
    assert.ok(!read(text).some(([key,value])=>key==='booking'&&value===false),text);
  const mixed=screen('Anmeldung / Kosten: Eine Anmeldung ist nicht erforderlich.\nKurse: Anmeldung ist erforderlich.');
  assert.deepEqual(mixed.map(x=>[x.value,x.conflict]),[[false,true],[true,true]]);
});

const commitment=text=>read(text).filter(([key])=>key==='commitment');

test('a binding course sign-up is booking, and the payment clause is a purchase',()=>{
  const signUp='1.1. Die Anmeldung zu einem Kurs erfolgt schriftlich oder per Onlineformular und ist verbindlich.';
  const pay='3.2. Bei der Anmeldung zu einem Kurs verpflichtet sich die Teilnehmerin, das Kursgeld für die gesamte Kursdauer zu bezahlen.';
  assert.deepEqual(read('1. Anmeldung\n'+signUp),[['booking',true]]);
  assert.deepEqual(read('3. Kursdauer\n'+pay),[['commitment',true]]);
  for(const text of ['Die Anmeldung zu einem Kurs erfolgt online und ist nicht verbindlich.',
    'Die Anmeldung zu einem Probetraining erfolgt online und ist verbindlich.','Bei der Anmeldung verpflichtet sich das Kind, jede Woche teilzunehmen.',
    'Bei Rücktritt nach Kursbeginn ist das gesamte Kursgeld geschuldet.','Das Kursgeld für die gesamte Kursdauer kann im Voraus bezahlt werden.'])
    assert.deepEqual(read(text),[],text);
});

test('free participation and a pay-per-use alternative are no financial commitment',()=>{
  for(const text of ['La participation est gratuite.','Toutes les activités sont GRATUITES!','TOUT AU LONG DU SEMESTRE\nToutes les activités sont GRATUITES!',
    'Sans abonnement : 18.-/cours','Location sans abonnement de 2.- à 9.- par jeu','Formule sans abonnement – crédit location.',
    'Ohne Abo: CHF 15.- pro Lektion','Adultes : CHF 99.-\nSans abonnement : 18.-/cours\nAbonnement annuel pour tous'])
    assert.deepEqual(read(text),[['commitment',false]],text);
  assert.deepEqual(read('L’assurance est à votre charge. La participation est gratuite et sans inscription.'),
    [['booking',false],['commitment',false]]);
  // The languages of the sessions on the line above do not qualify the label.
  assert.deepEqual(read('Quand : contes en allemand à 10h et en français à 11h\nGratuit | Sans inscription'),
    [['booking',false],['commitment',false]]);
});

test('a trial, extra, waiver, bare price or qualified statement is not read as free of commitment',()=>{
  for(const text of ['Cours d’essai gratuit et sans inscription.','Premier cours gratuit et sans inscription.','Assurance gratuite.',
    'L’assurance est gratuite.','Entrée gratuite pour tous.','Le matériel est gratuit.','Pas de frais d’inscription.',
    'La participation est gratuite pour les membres.','La participation est gratuite.\nPour les membres uniquement.',
    'Cours d’essai\nGratuit | Sans inscription','Cours d’essai\nSans abonnement : 18.-/cours','18.-/cours','Sans abonnement',
    'Sans abonnement : supplément de 5 CHF','Sans abonnement : 18.-','Il n’est pas vrai que\nla participation est gratuite.'])
    assert.deepEqual(commitment(text),[],text);
});

const blanket=text=>read(text).filter(([key])=>key==='booking'||key==='commitment');

test('a label about an extra, a first lesson or an exception answers neither booking nor commitment',()=>{
  for(const text of ['Équipement\nGratuit | Sans inscription','Matériel de jeu\nGratuit | Sans inscription','Goûter\nGratuit et sans inscription.',
    'Parking\nSans inscription','Cours d’essai\nSans inscription.','La première leçon est offerte. Gratuit et sans inscription.',
    'Le matériel est fourni. Gratuit et sans inscription.','Gratuit | Sans inscription\nexcepté le mercredi','Gratuit | Sans inscription\nhormis en juillet',
    'Gratuit | Sans inscription\nmais pas le mercredi','Gratuit | Sans inscription\npour les membres','Gratuit | Sans inscription\nimpossible',
    'La participation est gratuite.\nSauf le mercredi.','Aucune inscription n’est nécessaire.\nExcepté pour les ateliers.'])
    assert.deepEqual(blanket(text),[],text);
});

test('a rule for schools or groups, or an exception on the next line, is not a rule for every visit',()=>{
  for(const text of ['Sur inscription obligatoire pour les écoles uniquement.','Sur inscription obligatoire\npour les écoles uniquement.',
    'Inscription obligatoire.\nPour les écoles uniquement.','Pour les écoles uniquement\nInscription obligatoire.',
    'Anmeldung erforderlich nur für Schulen.','Registration is required for groups only.',
    'Anmeldung erforderlich.\nAusgenommen am Mittwoch.','Booking is required\nexcluding Mondays.'])
    assert.deepEqual(blanket(text),[],text);
});

test('one qualified occurrence of a repeated label withholds it for the whole page',()=>{
  const label='Gratuit | Sans inscription';
  for(const text of ['Accueil\n'+label+'\nÉquipement\n'+label,'Équipement\n'+label+'\nAccueil\nLe lundi\n'+label,
    label+'\nAccueil\n'+label+'\nexcepté le mercredi'])
    assert.deepEqual(blanket(text),[],text);
});

test('complete statements of an ordinary rule are still read after an aside',()=>{
  for(const aside of ['L’assurance est à votre charge. ','Le matériel est fourni.\n','Versicherung ist Sache der Teilnehmenden.\n']){
    assert.deepEqual(blanket(aside+'La participation est gratuite et sans inscription.'),[['booking',false],['commitment',false]],aside);
    assert.deepEqual(blanket(aside+'Anmeldung erforderlich.'),[['booking',true]],aside);
  }
  assert.deepEqual(blanket('Gratuit | Sans inscription\nChaque mercredi à 9h'),[['booking',false],['commitment',false]]);
});

test('a language switcher before a sentence does not hide a booking rule',()=>{
  const signUp='1.1. Die Anmeldung zu einem Kurs erfolgt schriftlich oder per Onlineformular und ist verbindlich.';
  assert.deepEqual(read('Deutsch Français\n1. Anmeldung\n'+signUp),[['booking',true]]);
  assert.deepEqual(read('Deutsch | Français\n'+signUp),[['booking',true]]);
  // One language alone may be the heading of the courses held in it.
  assert.deepEqual(read('Français\n'+signUp),[]);
  // A switcher with one language to a line, at the start of the page only.
  assert.deepEqual(read('Deutsch\nFrançais\n1. Anmeldung\n'+signUp),[['booking',true]]);
  assert.deepEqual(read('Invented course page\nDeutsch\nFrançais\n'+signUp),[]);
});

test('a sentence about who brings the snack does not hide a label also set under the price',()=>{
  const label='Gratis und ohne Einschreibung!',snack='Mit einem Zvieri vom Quartierverein klingt der Nachmittag aus.';
  const priced='Preis\n'+label+'\nAblauf\nWir spielen gemeinsam.\n';
  assert.deepEqual(blanket(priced+snack+'\n'+label),[['booking',false],['commitment',false]]);
  for(const text of [snack+'\n'+label,priced+'Zvieri\n'+label,priced+'Der Zvieri ist im Angebot inbegriffen.\n'+label,
    priced+snack+'\n'+label+'\nausser am Mittwoch','Preis\n'+label+'\nCours d’essai\n'+label])
    assert.deepEqual(blanket(text),[],text);
});

test('a full walk-in statement does not depend on an entry mentioned earlier',()=>{
  const open='chacun peut venir quand il le désire, sans s’annoncer.';
  const rules='Les horaires figurent au tableau de l’entrée.\nLes enfants restent sous la garde des adultes.\n';
  assert.deepEqual(read(rules+open),[['booking',false]]);
  for(const text of ['Entrée\n'+open,rules+'Cours d’essai\n'+open,rules+'Il n’est pas vrai que\n'+open,rules+open+'\nsauf le lundi.'])
    assert.deepEqual(read(text),[],text);
});

test('only the unfinished fragment of a line of several sentences heads a walk-in statement',()=>{
  const open='chacun peut venir quand il le désire, sans s’annoncer.';
  const sentences='Les horaires sont affichés à l’entrée. Les enfants restent sous la garde des adultes. ';
  assert.deepEqual(read(sentences+'Chaque famille range les jeux\n'+open),[['booking',false]]);
  for(const last of ['Entrée','Il n’est pas vrai que'])
    assert.deepEqual(read(sentences+last+'\n'+open),[],last);
});

test('an open walk-in in a list, and an invitation to come and try',()=>{
  const open='chacun peut venir quand il le désire, sans s’annoncer, et peut rester le temps qu’il veut.';
  assert.deepEqual(read('aucune information n’est transmise à des tiers\n'+open),[['booking',false]]);
  assert.deepEqual(read('Komm einfach vorbei und schnuppere unverbindlich in unser Angebot.'),[['trial',true]]);
  for(const text of ['Personne ne peut partir sans s’annoncer.','Chacun peut venir quand il le désire, sans s’annoncer, sauf le lundi.',
    'Il n’est pas vrai que\n'+open,'Cours d’essai\n'+open,'Komm einfach vorbei und schau dich unverbindlich um.',
    'Komm einfach vorbei und schnuppere, wenn Plätze frei sind.'])
    assert.deepEqual(read(text),[],text);
});

test('a negative or conditional statement is never a trial',()=>{
  for(const text of ['Schnuppern ist nicht möglich.','Probelektionen sind möglich, wenn Plätze frei sind.',
    'Trial lessons are possible if places are free.','Cours d’essai possible sauf pendant les vacances.'])
    assert.deepEqual(read(text),[],text);
});

test('mixed activities are not read as free of booking without a mark',()=>{
  for(const text of ['Offener Treff ohne Anmeldung, für Kurse bitte anmelden.','Spieltreff ohne Einschreibung, Kurse mit Einschreibung.',
    'Accueil libre sans inscription, ateliers avec inscription.','No registration for open play, please register for courses.'])
    assert.deepEqual(read(text),[],text);
  const found=screen('Treff: gratis und ohne Einschreibung!\nAteliers: inscription obligatoire.');
  assert.deepEqual(found.map(x=>[x.value,x.conflict]),[[false,true],[true,true]]);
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

test('a card value from another vm context is compared as data',()=>{
  const conflicts=(text,value,events=[])=>{
    const made=vm.runInNewContext(`(${JSON.stringify(card({events,practical:{deadline:{value,source:url}}}))})`);
    return screenVisitSources([made],[page(text)])[0].candidates.map(x=>x.conflict);
  };
  const hours='Inscription au plus tard 24 heures avant.',date='Inscription jusqu’au 3 mars 2099.';
  assert.deepEqual(conflicts(hours,{hours:24}),[false]);
  assert.deepEqual(conflicts(date,{date:'2099-03-03'}),[false]);
  for(const value of [{hours:48},{hours:'24'},{hours:24,date:'2099-03-03'},{date:'2099-03-03'}])
    assert.deepEqual(conflicts(hours,value),[true],JSON.stringify(value));
  for(const value of [{date:'2099-03-04'},{date:['2099-03-03']},'2099-03-03'])
    assert.deepEqual(conflicts(date,value),[true],JSON.stringify(value));

  const text='Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis 3. März 2099',events=[{date:'2099-03-10',start:'09:30'}];
  const session={date:'2099-03-10',start:'09:30',by:'2099-03-03',time:null};
  assert.deepEqual(conflicts(text,{sessions:[session]},events),[false]);
  for(const change of [{by:'2099-03-04'},{time:'12:00'},{time:'null'},{by:['2099-03-03']},{extra:true}])
    assert.deepEqual(conflicts(text,{sessions:[{...session,...change}]},events),[true],JSON.stringify(change));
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
