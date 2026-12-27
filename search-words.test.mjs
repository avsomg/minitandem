// The search words families type for farms and animals, in the three interface languages, on the real catalogue and on made-up cards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {loadStack} from './test-support.mjs';

const today='2026-12-27';
// The real catalogue with the translated card text attached to the search, as app.js does.
function stack(lang){
  const s=loadStack({today,lang});
  if(lang!=='en'){
    const box={window:{}};vm.runInNewContext(fs.readFileSync(new URL(`./data-${lang}.js`,import.meta.url),'utf8'),box);
    const overlay=s.window.MinitandemCatalogueI18n.overlay(s.window.ACTIVITIES,box.window.MINITANDEM_CARDS[lang],s.window.MinitandemViews.PRACTICAL_ORDER);
    s.C.setLocalText(a=>overlay.text(a));
  }
  const find=(query,more={},context={})=>[...s.C.filter({...s.K.defaultFilters(),query,...more},context)].map(a=>a.id);
  return {...s,find,horses:find('',{categories:new Set(['horses'])})};
}
const S={fr:stack('fr'),de:stack('de'),en:stack('en')},LANGS=Object.keys(S);
// One made-up card that carries only this text.
const blank={id:'x',name:'X',town:'Bulle',region:'gruyere',address:'',age:'',schedule:'',price:'',intro:'',parentDetails:'',status:'active',category:'play',format:'self',priceKind:'free',parent:'yes',min:null,max:null,
  languages:[],days:[],events:[],notes:[],sources:[],practical:{},checked:'2026-12-01',reviewAfter:'2027-06-01'};
const hits=(text,query,more={})=>S.en.C.matches({...blank,notes:[text],...more},{...S.en.K.defaultFilters(),query},{});
const yes=(query,...texts)=>{for(const text of texts)assert.equal(hits(text,query),true,`${query} finds: ${text}`);};
const no=(query,...texts)=>{for(const text of texts)assert.equal(hits(text,query),false,`${query} leaves out: ${text}`);};

test('ferme finds farms, not closing times',()=>{
  for(const q of ['ferme','Ferme','FERMES','fermes']){
    yes(q,'Visite à la ferme','Ferme Verte Vallée','La Ferme 1794','les fermes de la région','ferme-auberge','l’ancienne «ferme»');
    no(q,'Fermé le lundi','fermée en hiver','fermés','fermées','Fermeture annuelle','fermetures','Le parc ferme à 18:00','La place ferme-t-elle en hiver ?','Ferme\u0301 le lundi');
  }
  yes('ferme','Fermé le lundi. Visite de la ferme.');
  // With its accent the word means closing times, as before; so does any other part of it.
  yes('fermé','Fermé le lundi','fermée en hiver');yes('fermeture','Fermeture annuelle');yes('ferm','Fermé le lundi');yes('fermee','fermée en hiver');
  yes('ferme bulle','Visite à la ferme');no('ferme romont','Visite à la ferme');
  // The marks behind these words cannot be typed as a word of their own.
  no('farm','Visite à la ferme');assert.equal(hits('Reitstunde','horses',{category:'horses',town:'Bulle'}),true,'the category name itself');no('horses','Visite à la ferme');
  // A date title of its own is held to the same rule.
  const dated=title=>({events:[{date:'2027-01-10',start:'10:00',end:'11:00',title,address:''}]});
  assert.equal(hits('','ferme',dated('Matin à la ferme')),true);assert.equal(hits('','ferme',dated('Fermé')),false);
});
test('ferme as a verb with a length of time, or as "firm", is not a farm',()=>{
  for(const q of ['ferme','fermes']){
    no(q,'La ludothèque ferme 3 semaines en été','Le musée ferme 2 mois','Le lieu ferme 10 jours','l’inscription vaut pour l’année scolaire et est ferme ; les absences ne sont pas remboursées','L’inscription est ferme.','Les inscriptions sont fermes, sans remboursement');
    yes(q,'La Ferme 1794','La Ferme 1794 · bistro','Notre lieu est une ferme.','La maison est ferme pédagogique depuis 2010','L’Est, ferme et jardin','Ouest ferme.','L’inscription est ferme ; visite de la ferme');
  }
  const found=S.fr.find('ferme');
  for(const id of ['ludo-marly','trip-trap-marly'])assert.ok(!found.includes(id),id);
  for(const id of ['laferme-murten','ferme-verte-vallee-vuisternens','ptites-bottes-family-visit','ondena','gros-chaumiaux-cerniat','pflueck-kerzers','sellenhof-group','pferde-oberschrot'])assert.ok(found.includes(id),id);
});
test('Tier and Tiere find animals and their compounds, not the end of another word',()=>{
  yes('Tier','Ein Tier','Tiere','Tierpark Jeuss','Tierhappy','tiergestützt','Wildtier','Hoftiere','Bauernhoftieren','Klein-Tiere','Haustiere','Nutztier');
  yes('Tiere','Tiere','bei den Tieren','Hoftiere','Bauernhoftiere','Wildtiere','Säugetiere');
  for(const q of ['Tier','tiere'])no(q,'Quartier','Quartiere','sentier','garantiert','kontaktieren','datierte Liste','undatierten','Môtier','forestière','fruitière','Orientierung','asphaltierter Weg','experimentieren','un tiers','une tierce personne');
  yes('Tierpark','Tierpark');yes('quartier','Quartier');yes('sentier','sentier');
});
test('pony and ponies are one word, both ways',()=>{
  for(const q of ['pony','ponies','Pony','PONIES'])yes(q,'a pony','two ponies','Ponykurs','Ponys');
  yes('pony ride','ponies to ride');no('pony','a horse');
});
test('animaux, Tiere and animals include the category of horses; nothing else does',()=>{
  const horse={category:'horses'};
  for(const q of ['animaux','Tiere','animals','ANIMAUX','tiere'])assert.equal(hits('Reitstunde',q,horse),true,q);
  for(const q of ['animal','Tier','animaux romont','caresser','zoo','ferme','animauxx'])assert.equal(hits('Reitstunde',q,horse),false,q);
  assert.equal(hits('Reitstunde','animaux bulle',horse),true);assert.equal(hits('Reitstunde','animaux'),false);
  yes('animaux','Rencontre avec les animaux');
});
test('accents and case stay free for every other word',()=>{
  yes('gruyeres','Gruyères');yes('Gruyères','GRUYERES');yes('foret','forêt');yes('foret','fore\u0302t');yes('chevre','chèvres');yes('kafi','Kafi8');
});

test('the real catalogue: farms and animals are found in every language, closing times are not',()=>{
  const fr=S.fr.find('ferme');
  for(const id of ['laferme-murten','ferme-verte-vallee-vuisternens','gros-chaumiaux-cerniat','ptites-bottes-family-visit','ondena'])assert.ok(fr.includes(id),id);
  for(const id of ['minigolf','ludo-tafers','library-kerzers','mpe','beo-funpark'])assert.ok(!fr.includes(id),id);
  for(const lang of LANGS){
    const {find,horses}=S[lang];assert.ok(horses.length>0);
    for(const q of ['animaux','Tiere','animals'])for(const id of horses)assert.ok(find(q).includes(id),`${lang} ${q} ${id}`);
    assert.deepEqual(find('pony'),find('ponies'),lang);
    assert.ok(find('Tier').includes('jeuss-animal-park'));
    for(const q of ['Tier','Tiere'])for(const id of ['neuveville-school-play','domino-play','lutins-paccots'])assert.ok(!find(q).includes(id),`${lang} ${q} ${id}`);
  }
});
test('the words combine with every other filter, and clearing the search brings the list back',()=>{
  for(const lang of LANGS){
    const {find,C,K,byId}=S[lang],word={fr:'animaux',de:'Tiere',en:'animals'}[lang],all=find(''),found=find(word);
    assert.ok(found.length&&found.length<all.length);
    for(const [name,more] of [['place',{place:'d:sense'}],['town',{place:'t:'+[...C.localityByKey.keys()].find(k=>k.endsWith('|plaffeien'))}],['category',{categories:new Set(['nature'])}],['horses',{categories:new Set(['horses'])}],
      ['format',{formats:new Set(['self'])}],['price',{price:'free'}],['status',{status:'active'}],['adult',{parentMatch:true}],['indoor',{indoor:true}]]){
      const without=find('',more);assert.deepEqual(find(word,more).sort(),found.filter(id=>without.includes(id)).sort(),`${lang} ${name}`);
    }
    for(const age of [0,2,5])for(const includeUnknownAge of [true,false]){
      const without=find('',{includeUnknownAge},{age}),got=find(word,{includeUnknownAge},{age});
      assert.deepEqual([...got].sort(),found.filter(id=>without.includes(id)).sort(),`${lang} age ${age}`);
      assert.ok(got.every(id=>C.ageFit(byId.get(id),age)!==false));
    }
    // A pony course for ages 6 to 9 does not come back through the synonym.
    assert.ok(!find(word,{},{age:2}).includes('pony-entdecken'));
    assert.deepEqual(find(K.defaultFilters().query),all);assert.deepEqual(find('   '),all);
    assert.equal(C.restoreFilters(JSON.parse(JSON.stringify(C.serializeFilters({...K.defaultFilters(),query:word})))).query,word);
  }
});
