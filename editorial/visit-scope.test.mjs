// Section readings of pages with several activities, on invented cards and pages only. No network and no file is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runMonitor} from './monitor.mjs';
import {visitContext,needsVisitBaseline,pendingVisitSignals} from './visit-watch.mjs';
import {markVisitReviewed} from './visit-status.mjs';
import {scopedReading} from './visit-scope.mjs';

const NOW='2099-01-01T06:00:00.000Z';
const url='https://example.org/centre';
const source={id:'centre',url,type:'html',recordIds:['cafe','atelier'],intervalDays:1,minChars:10,required:['Centre Exemple']};
const card=(id,name,more={})=>({id,name,town:'Bulle',format:'group',status:'active',languages:[],events:[],sources:[{url}],practical:{},...more});
const CAFE=card('cafe','Café parents-enfants · Bulle'),ATELIER=card('atelier','Ateliers thématiques · Bulle');
const MUST='Inscription obligatoire.',FREE='Gratuit et sans inscription.';
const workshop=(...says)=>['Ateliers thématiques','Des ateliers créatifs.',...says,'Les thèmes changent chaque mois.'];
const cafe=(...says)=>['Café parent-enfant','Un moment pour se rencontrer.','Le mardi de 9h à 11h','Salle des Tilleuls, 1630 Bulle',...says];
const lines=(...blocks)=>['Centre Exemple',...blocks.flat(),'Nos partenaires'];
const read=(all,cards=[CAFE,ATELIER])=>scopedReading(cards,all.join('\n'),[],NOW);
const values=(all,cards)=>Object.fromEntries(Object.entries(read(all,cards)).map(([id,x])=>[id,x.values]));
const booking=(all,cards)=>Object.fromEntries(Object.entries(read(all,cards)).map(([id,x])=>[id,x.values['practical.booking']??null]));
const NOTHING={cafe:null,atelier:null};

test('each card gets only what its own section states',()=>{
  assert.deepEqual(values(lines(workshop(MUST),cafe(FREE))),{
    atelier:{'practical.booking':[true]},
    cafe:{'practical.booking':[false],'practical.commitment':[false]}
  });
  // One linked card is still read beside the other sections, whatever the order.
  assert.deepEqual(booking(lines(cafe(FREE),workshop(MUST)),[CAFE]),{cafe:[false]});
  // A section without a statement takes none from its neighbours.
  assert.deepEqual(booking(lines(workshop(MUST),cafe())),{cafe:null,atelier:[true]});
  assert.deepEqual(booking(lines(cafe(),['Massage bébé',MUST])),NOTHING);
});

test('German and English headings and wordings',()=>{
  const cards=[card('cafe','Eltern-Kind Café · Bulle'),card('atelier','Family craft club · Bulle')];
  assert.deepEqual(booking(['Eltern-Kind Café','Keine Anmeldung erforderlich.','Family craft club','Registration is required.','Partner'],cards),
    {cafe:[false],atelier:[true]});
});

test('unknown, repeated, variant, general, foreign-town and unclear sections stay unknown',()=>{
  const none=(all,cards=[CAFE])=>assert.deepEqual(booking(all,cards),{cafe:null},all.join(' | '));
  none(lines(['Café des familles',FREE]));
  none(lines(['Café parent-enfant'],cafe(FREE)));
  none(lines(cafe(FREE),cafe(MUST)));
  none(lines(['Café parent-enfant 3-5 ans',MUST],cafe(FREE)));
  none(lines(['Café parent-enfant Romont',MUST]));
  none(lines(['Café parent-enfant','Route des Exemples 1, 1680 Romont',FREE]));
  none(lines(cafe('Toutes les activités sont gratuites.')));
  none(lines(cafe('Pour les ateliers, inscription obligatoire.')));
  none(lines(cafe(MUST,FREE)));
  none(lines(['Café parent-enfant','Envie de venir ?',FREE]));
  none(['Café parent-enfant','Un moment pour se rencontrer.',FREE,'suite']);
  none(lines(['Café parent-enfant',...Array(20).fill('Une longue description.'),FREE]));
  // One word is not distinctive.
  none(lines(['Café',FREE]),[card('cafe','Café · Bulle')]);
  // Two linked cards of one name need their town in the heading.
  const two=[CAFE,card('other','Café parents-enfants · Romont',{town:'Romont'})];
  assert.deepEqual(booking(lines(cafe(FREE)),two),{cafe:null,other:null});
  assert.deepEqual(booking(lines(['Café parent-enfant Bulle',FREE],['Café parent-enfant Romont',MUST]),two),{cafe:[false],other:[true]});
});

test('an exception on the following line stays with its statement',()=>{
  assert.deepEqual(booking(lines(cafe(FREE,'sauf pour la sortie')),[CAFE]),{cafe:null});
});

test('invisible blank lines and a weekly time do not end or generalise a section',()=>{
  const page=(atelier,own)=>['Ateliers thématiques',atelier,'Café parent-enfant','De nombreux jeux pour les familles du quartier.','\u200b',
    'Horaire : tous les mercredis, de 15h à 17h, pendant la période scolaire.','\u200b',
    'Pour les parents et leurs enfants âgés de 0 à 7 ans.','\u200b',own,'\u200b','Au programme : des activités ludiques à partager.',
    'Permanences',MUST];
  assert.deepEqual(booking(page(MUST,FREE)),{cafe:[false],atelier:[true]});
  assert.deepEqual(booking(page(FREE,MUST)),{cafe:[true],atelier:[false]});
});

test('a labelled place has to be in the town of the card',()=>{
  const at=(...place)=>booking(['Café parent-enfant',...place,FREE,'Nos partenaires'],[CAFE]);
  for(const place of [['Lieu : Romont'],['Lieu : Route de Bulle, Romont'],['Lieu :','Romont'],['Où ? À Romont'],['Venue: Romont'],['Ort: Romont / Bulle']])
    assert.deepEqual(at(...place),{cafe:null},place.join(' | '));
  for(const place of ['Lieu : Centre, 1630 Bulle','Lieu : Bulle','Adresse : Rue des Exemples 1, 1630 Bulle'])
    assert.deepEqual(at(place),{cafe:[false]},place);
  // A place after the statement counts as well.
  assert.deepEqual(booking(['Café parent-enfant',FREE,'Lieu : Romont'],[CAFE]),{cafe:null});
});

test('lower-case and unrelated headings, twin cards, calendars and general statements pass on no condition',()=>{
  const none=(all,cards=[CAFE])=>assert.deepEqual(booking(all,cards),{cafe:null},all.join(' | '));
  none(lines(['Café parent-enfant','Activités variées.','atelier bricolage',MUST]));
  none(lines(['Café parent-enfant','Activités variées','atelier bricolage',MUST]));
  none(lines(['café parent-enfant 3-5 ans',MUST],cafe(FREE)));
  none(lines(['Café parent-enfant','Un moment pour se rencontrer.','Inscription aux activités du centre',MUST]));
  none(lines(['Café parent-enfant','Un moment pour se rencontrer.','Informations générales',MUST]));
  none(lines(cafe('Nos activités sont gratuites et sans inscription.')));
  none(['BEGIN:VCALENDAR',...lines(cafe(FREE)),'END:VCALENDAR']);
  assert.deepEqual(booking(lines(['Café parent-enfant Bulle',FREE]),[CAFE,card('other',CAFE.name)]),{cafe:null,other:null});
  // A sentence broken over two lines stays one section.
  assert.deepEqual(booking(lines(['Café parent-enfant','Public : les parents et','leurs enfants',FREE]),[CAFE]),{cafe:[false]});
});

const html=all=>`<html><body><main>${all.map(line=>`<p>${line}</p>`).join('')}</main></body></html>`;
function site({records=[CAFE,ATELIER],readVersion}={}){
  let day=0;
  const versions=new Map();
  const world={state:{schema:1,sources:{},queue:[]},versions,
    async run(all){
      day++;
      const report=await runMonitor({sources:[source],state:world.state,records,force:true,now:new Date(Date.UTC(2099,0,day,6)).toISOString(),
        snapshot:async(id,hash,text)=>{versions.set(hash.slice(0,12),text);},
        ...readVersion&&{readVersion:async(id,version)=>readVersion(versions.get(version))},
        fetchImpl:async()=>new Response(html(all),{status:200,headers:{'content-type':'text/html'}})});
      world.row=report.results[0];
    },
    get visit(){return world.state.sources.centre.visit;},
    get signals(){return pendingVisitSignals(world.state);},
    signal(field){return world.signals.find(x=>x.field==='practical.'+field);}
  };
  return world;
}
const BEFORE=lines(workshop(MUST),cafe(FREE)),SWAPPED=lines(workshop(FREE),cafe(MUST));
const entry=(cardId,kind,before,after)=>({cardId,kind,before,after});

test('a swap that leaves the page values unchanged is flagged for both cards; a reread adds nothing',async()=>{
  const world=site();
  await world.run(BEFORE);
  assert.deepEqual(world.row.visit,{status:'baseline'});
  await world.run(SWAPPED);
  const signal=world.signal('booking');
  assert.deepEqual(signal.before.values,signal.after.values);
  assert.deepEqual([signal.kind,signal.cardIds,signal.review],['changed',['atelier','cafe'],'required']);
  assert.deepEqual(signal.scoped,[entry('atelier','changed',[true],[false]),entry('cafe','changed',[false],[true])]);
  assert.ok(['scoped-only','scoped-section','shared'].every(reason=>signal.reasons.includes(reason)));
  assert.doesNotMatch(JSON.stringify(world.visit),/Café|Atelier|Tilleuls|https/);
  const held=structuredClone(world.visit);
  await world.run(SWAPPED);
  assert.deepEqual(world.visit,held);
  markVisitReviewed(world.state,signal.id,'no-card-change');
  await world.run([...SWAPPED,'Merci.']);
  assert.equal(world.signal('booking'),undefined);
});

test('a later revert is kept, with the first and newest value of each card',async()=>{
  const world=site();
  await world.run(BEFORE);await world.run(SWAPPED);
  const first=world.signal('booking').id;
  await world.run(BEFORE);
  const signal=world.signal('booking');
  assert.equal(signal.kind,'reverted');assert.notEqual(signal.id,first);
  assert.deepEqual(signal.scoped,[entry('atelier','reverted',[true],[true]),entry('cafe','reverted',[false],[false])]);
});

test('a removed statement and a heading that became ambiguous are flagged for that card only',async()=>{
  for(const after of [lines(workshop(MUST),cafe(),['Accueil libre',FREE]),[...BEFORE,'Café parent-enfant']]){
    const world=site();
    await world.run([...lines(workshop(MUST),cafe(FREE)),'Accueil libre',FREE]);
    await world.run(after);
    const signal=world.signal('booking');
    assert.deepEqual(signal.scoped,[entry('cafe','removed',[false],[])]);
    assert.deepEqual([signal.cardIds,signal.kind],[['cafe'],'removed']);
    assert.ok(signal.reasons.includes('statement-not-recognised'));
  }
});

test('a page-level signal on one field is not replaced by section changes of another',async()=>{
  const world=site();
  await world.run(lines(workshop(MUST),cafe(MUST)));
  await world.run(lines(workshop(MUST),cafe(FREE)));
  const signal=world.signal('booking');
  assert.deepEqual([signal.before.values,signal.after.values,signal.cardIds],[[true],[false,true],['atelier','cafe']]);
  assert.deepEqual(signal.scoped,[entry('cafe','changed',[true],[false])]);
  assert.ok(!signal.reasons.includes('scoped-only'));
});

test('page values that are back do not hide card sections that still differ; a full revert does',async()=>{
  const world=site();
  await world.run(BEFORE);
  await world.run(lines(workshop(MUST),cafe(MUST)));
  assert.equal(world.signal('booking').kind,'removed');
  await world.run(SWAPPED);
  let signal=world.signal('booking');
  assert.deepEqual([signal.kind,signal.cardIds],['changed',['atelier','cafe']]);
  assert.deepEqual(signal.scoped,[entry('atelier','changed',[true],[false]),entry('cafe','changed',[false],[true])]);
  assert.ok(!signal.reasons.includes('scoped-only')&&!signal.reasons.includes('statement-not-recognised'));
  await world.run(BEFORE);
  signal=world.signal('booking');
  assert.equal(signal.kind,'reverted');
  assert.deepEqual(signal.scoped,[entry('atelier','reverted',[true],[true]),entry('cafe','reverted',[false],[false])]);
});

// The state as 4db016f stored it: its key, no section readings.
function asLegacy(world){
  const context=visitContext(source,[CAFE,ATELIER],'v2');
  assert.notEqual(context.key,context.legacyKey);
  world.visit.baseline.key=context.legacyKey;
  delete world.visit.baseline.scoped;
  assert.equal(needsVisitBaseline(context,world.visit),true);
  return context;
}

test('an old baseline gains section readings from the same text without a signal or a reset',async()=>{
  const world=site();
  await world.run(BEFORE);
  const context=asLegacy(world),{at,values:page}=world.visit.baseline;
  await world.run(BEFORE);
  assert.deepEqual(world.row.visit,{status:'unchanged'});
  assert.deepEqual([world.visit.baseline.at,world.visit.baseline.values,world.visit.baseline.key],[at,page,context.key]);
  assert.equal(needsVisitBaseline(context,world.visit),false);
  await world.run(SWAPPED);
  assert.equal(world.signal('booking').scoped.length,2);
});

test('a change on the first read of an old baseline is still compared at page level',async()=>{
  const world=site();
  await world.run(lines(workshop(MUST),cafe(MUST)));
  asLegacy(world);
  await world.run(lines(workshop(FREE),cafe(FREE)));
  assert.equal(world.row.visit.status,'signals');
  assert.deepEqual([world.signal('booking').before.values,world.signal('booking').after.values],[[true],[false]]);
  assert.equal(world.signal('booking').scoped,undefined);
  assert.ok(world.visit.baseline.scoped);
});

test('a swap on the first read of an old baseline is found from its stored text',async()=>{
  const world=site({readVersion:text=>text});
  await world.run(BEFORE);
  asLegacy(world);
  const old=structuredClone(world.visit.baseline);
  await world.run(SWAPPED);
  const signal=world.signal('booking');
  assert.deepEqual(signal.scoped,[entry('atelier','changed',[true],[false]),entry('cafe','changed',[false],[true])]);
  assert.deepEqual([signal.before.values,signal.before.version,signal.before.at],[old.values['practical.booking'],old.version,old.at]);
  assert.deepEqual(signal.after.values,signal.before.values);
  assert.ok(signal.reasons.includes('scoped-only'));
  const held=structuredClone(world.visit);
  await world.run(SWAPPED);
  assert.deepEqual(world.visit,held);
});

test('a missing, altered, oversized or unreadable old version leaves the comparison at page level',async()=>{
  const bad=[()=>null,text=>text+'\naltered',()=>'x'.repeat(300_001),()=>{throw Error('unreadable');},()=>42];
  for(const readVersion of bad){
    const world=site({readVersion});
    await world.run(BEFORE);
    asLegacy(world);
    await world.run(SWAPPED);
    assert.deepEqual(world.row.visit,{status:'unchanged'});
    assert.deepEqual(world.signals,[]);
    assert.ok(world.visit.baseline.scoped);
    // A change of the page values is still flagged, without a section comparison.
    asLegacy(world);
    await world.run(lines(workshop(FREE),cafe(FREE)));
    assert.equal(world.signal('booking').scoped,undefined);
  }
});

test('a short exclamation belongs to a section only as a sign-up sentence',()=>{
  const romont=[card('cafe','Café parents-enfants · Romont',{town:'Romont'})];
  const page=line=>['Cafe parents-enfants','Un temps pour jouer ensemble.','Partagez un moment avec nous.',line,'En savoir plus'];
  assert.deepEqual(booking(page('Passez quand vous voulez, c’est sans inscription!'),romont),{cafe:[false]});
  assert.deepEqual(booking(page('Inscription obligatoire!'),romont),{cafe:[true]});
  for(const headline of ['Grande fête sans inscription!','Nouveau : atelier sans inscription!','Venez nombreux!'])
    assert.deepEqual(booking(page(headline),romont),{cafe:null},headline);
});

const TOWN='Granges-Paccot';
const dated=(name,venue,...body)=>[name,'07.03.2099, 14:00 - 16:00',venue,'Kalenderdatei herunterladen','Zum Google Kalender hinzufügen',
  'Zum Outlook-Web Kalender hinzufügen',...body,'Weiterlesen'];
const LIBRARY=`Bibliothèque de ${TOWN}`;
const meet=(...says)=>['Un temps de jeu entre familles.','(0-7 ans)',...says];
const listed=[card('cafe',`Café parents-enfants · ${TOWN}`,{town:TOWN}),card('atelier',`Né·e pour lire · ${TOWN}`,{town:TOWN})];
const story=dated('Né·e pour lire',LIBRARY,'Des histoires pour les petits.');

test('a dated entry in the town of the card is read past its calendar links; another entry gets nothing',()=>{
  const own=dated('Cafés parents-enfants',LIBRARY,...meet('Libre et sans inscription.'));
  assert.deepEqual(booking([...own,...story],listed),{cafe:[false],atelier:null});
  assert.deepEqual(booking([...story,...own],listed),{cafe:[false],atelier:null});
});

test('a dated entry does not bridge to other activities, and doubt stays unknown',()=>{
  const none=all=>assert.deepEqual(booking(all,listed),{cafe:null,atelier:null},all.join(' | '));
  const own=dated('Cafés parents-enfants',LIBRARY,...meet(FREE));
  // No description of its own: the next entry's condition is not taken.
  none([...dated('Cafés parents-enfants',LIBRARY),...dated('Autre rencontre',LIBRARY,FREE)]);
  none(dated('Cafés parents-enfants','Bibliothèque de Bulle',...meet(FREE)));
  none(dated('Cafés parents-enfants',`Autre activité à ${TOWN}`,...meet(FREE)));
  // A date and a venue without the calendar links head nothing.
  none(['Café parents-enfants','07.03.2099, 14:00 - 16:00',LIBRARY,...meet(FREE),'Weiterlesen']);
  none(['Cafés parents-enfants',...meet(FREE),'Weiterlesen']);
  none([...own,...own]);
  none(dated('Cafés parents-enfants',LIBRARY,...meet(MUST,FREE)));
  none([...own,'Cafés parents-enfants 3-5 ans',MUST]);
});

test('a renamed card is read anew and not compared with its former name',async()=>{
  const records=[CAFE,ATELIER],world=site({records});
  await world.run(BEFORE);
  records[0]=card('cafe','Accueil des familles · Bulle');
  await world.run(BEFORE);
  await world.run([...BEFORE,'Merci.']);
  assert.deepEqual(world.signals,[]);
});
