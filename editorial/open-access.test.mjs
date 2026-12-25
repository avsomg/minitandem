// practical.openAccess from a quoted source to the page «Today», with a made-up place: no real card, queue or source is touched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {JobQueue,digest} from './jobs.mjs';
import {snapshot} from './evidence.mjs';
import {commitResult,registerCaptured,validateClaims,validateDraft} from './workflow.mjs';
import {verifyJournal} from './compile-review.mjs';
import {publicApprovedUpdates} from './catalogue-journal.mjs';
import {CLAIM_FIELDS,fieldDictionary,openAccessApplies,practicalFieldApplies,relevantPracticalFields,validateFieldValue} from './field-contract.mjs';
import {accessParts,quotePassage,unwrittenAccessParts} from './open-access.mjs';
import {promptFor} from './agent-run.mjs';
import {PROJECT_ID} from './project-id.mjs';
import {loadStack} from '../test-support.mjs';

const NOW='2026-07-06T09:00:00.000Z',DAY='2026-07-06',URL_='https://example.org/weg',FIELD='practical.openAccess';
const value=(parts={})=>({mode:'daylight',hours:null,days:null,season:null,closed:null,snow:null,...parts});
const LIMITS={season:{from:'04-01',to:'10-31'},closed:[{from:'2026-07-20',to:'2026-07-24'}]};
const QUOTE='Der Märchenweg ist vom 1. April bis 31. Oktober bei Tageslicht frei begehbar. Vom 20. bis 24. Juli 2026 bleibt er wegen Holzarbeiten geschlossen.';
const page=snapshot({url:URL_,fetchedAt:'2026-07-06T08:00:00.000Z',text:`Märchenweg Plaffeien. ${QUOTE} Der Eintritt ist frei.`});
const card={id:'made-walk',name:'Made walk',town:'Plaffeien',region:'sense',category:'nature',format:'self',status:'active',min:null,max:null,age:'All ages',parent:'yes',parentDetails:'An adult comes along.',languages:['none'],days:[],events:[],
  address:'',addressPrecision:'area',schedule:'Hours not published',scheduleValidThrough:'',price:'Free',priceKind:'free',amount:null,contacts:[],notes:[],warnings:[],sources:[{url:URL_,label:'Official page'}],practical:{indoor:{value:false,text:'Outdoors.',source:URL_,checked:'2026-06-01'}},checked:'2026-06-01',reviewAfter:'2026-09-01'};
const claim=(parts={},more={})=>({key:'access',field:FIELD,value:value({...LIMITS,...parts}),status:'supported',scope:'exact-card',kind:'official',source:URL_,quote:QUOTE,snapshotId:page.id,note:'Stated for this path.',...more});
const bundle=(...args)=>({project:PROJECT_ID,cardId:card.id,snapshots:[page],claims:[claim(...args)]});
const fact=(parts={},more={})=>({value:value({...LIMITS,...parts}),text:'Open in daylight from 1 April to 31 October; closed from 20 to 24 July 2026 for forestry work.',source:URL_,checked:DAY,...more});
const draftOf=(openAccess=fact(),more={})=>({cardId:card.id,patch:{},practicalPatch:{openAccess},findings:[{field:'Access',kind:'official',text:'Open in daylight from 1 April to 31 October.',url:URL_}],remaining:[],snapshots:[page],
  bindings:[FIELD,'research.findings.0'].map(field=>({field,source:URL_,quote:QUOTE,kind:'official',scope:'exact-card',snapshotId:page.id,claimKey:'access'})),...more});
const APPROVED=['research.findings','research.remaining',FIELD,...accessParts(value(LIMITS))];
const approval=(draft,more={})=>({verdict:'approve',reason:'Every part is stated for this path.',draftHash:digest(draft),checkedFields:APPROVED,approvedBindings:[FIELD,'research.findings.0'],checkedCoverage:[],...more});
// The controller's own steps with a queue in a temporary folder: researcher, second researcher, editor, reviewer.
function chain(t){
  t.mock.timers.enable({apis:['Date'],now:new Date(NOW)});
  const outputRoot=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-access-'));
  const queue=new JobQueue(path.join(outputRoot,'queue/jobs.sqlite'),{now:()=>NOW});
  t.after(()=>{queue.close();fs.rmSync(outputRoot,{recursive:true,force:true});});
  registerCaptured(queue,page);
  const context={outputRoot,getInputs:()=>({records:[card],receipts:[],candidates:new Map(),disputes:new Map(),decisions:new Map(),corrections:new Map(),registry:{schema:1,groups:[]},receiptBaseline:{schema:1,cutoffOn:'2026-01-01',ids:[]},pipeline:{rows:[]}})};
  const step=(role,owner)=>{const job=queue.claim(role,owner);assert.ok(job,`a job for ${role}`);return {job,commit:result=>commitResult(queue,{jobId:job.id,token:job.token,role,result},context)};};
  queue.enqueue({kind:'facts',cardId:card.id,inputRevision:'v1',payload:{card,cardRevision:digest(card)}});
  const kinds=()=>queue.list().map(job=>job.kind);
  return {queue,outputRoot,step,kinds,claimed(){step('search','one').commit({bundle:bundle()});},
    verified(){this.claimed();step('verify','two').commit({verdicts:[{key:'access',verdict:'approve',reason:'Stated for this path.'}]});},
    drafted(draft=draftOf()){this.verified();step('editor','editor').commit({draft});return draft;}};
}

test('from a quoted source to «Today»: researcher, second check, editor, independent approval, journal, page',t=>{
  const c=chain(t),draft=c.drafted();
  c.step('verify','independent').commit(approval(draft));
  c.queue.flush(c.outputRoot);
  const journal=JSON.parse(fs.readFileSync(path.join(c.outputRoot,'editorial/approved-updates.json'),'utf8'));
  assert.equal(journal.updates.length,1);
  const check=mutate=>{const copy=structuredClone(journal);mutate?.(copy.updates[0]);return ()=>verifyJournal(copy,{currentIds:new Set([card.id]),privateRoot:path.join(c.outputRoot,'none'),publicOnly:true});};
  check()();
  // The journal alone is enough to see that a part was not approved, or was changed after the approval.
  assert.throws(check(u=>{u.approval.checkedFields=u.approval.checkedFields.filter(f=>f!==FIELD+'.season');}),/omits changed fields/);
  assert.throws(check(u=>{u.approval.approvedBindings=['research.findings.0'];}),/lacks binding approval/);
  assert.throws(check(u=>{u.draft.practicalPatch.openAccess.value.season=null;}),/does not match the draft/);
  assert.throws(check(u=>{u.draft.practicalPatch.openAccess.season={from:'01-01',to:'01-31'};u.approval.draftHash=digest(u.draft);}),/season is not part of a practical fact/);
  // The page: the same public form and the same regions.js that data-reviewed.js goes through, then the real catalogue and views.
  const stack=loadStack({today:DAY,nowHm:'10:00'}),W=stack.window;
  const layer={window:{ACTIVITIES:[structuredClone(card)],APPROVED_UPDATES:publicApprovedUpdates(journal)},structuredClone,URL};
  vm.runInNewContext(fs.readFileSync(new URL('../regions.js',import.meta.url),'utf8'),layer);
  assert.equal(layer.window.STALE_UPDATES.length,0);
  const made=layer.window.ACTIVITIES[0],catalogue=activities=>stack.K.create({activities,venues:[],regions:W.CATALOG_REGIONS,towns:W.CATALOG_TOWNS,coverage:W.CATALOG_COVERAGE,planning:stack.P,clock:{today:()=>DAY,nowHm:()=>'10:00'},t:stack.t,holidays:W.MINITANDEM_HOLIDAYS});
  const C=catalogue([made]),picks=date=>[...C.dayPicks(date,{limit:9}).picks].map(p=>[p.card.id,p.kind]);
  assert.deepEqual(picks(DAY),[[card.id,'open']]);assert.deepEqual(picks('2026-07-25'),[[card.id,'open']]);
  assert.deepEqual(picks('2026-07-22'),[],'closed on that day');assert.deepEqual(picks('2026-11-15'),[],'out of season');
  assert.deepEqual([...catalogue([card]).dayPicks(DAY,{limit:9}).picks],[],'without the approved fact the place is not offered');
  stack.state.age=null;
  const V=W.MinitandemViews.create({t:stack.t,C,P:stack.P,X:stack.X,F:stack.F,store:stack.store,state:()=>stack.state,shown:a=>a,inEnglish:()=>'',lang:()=>'en',origin:'https://minitandem.ch',syncConnected:()=>false});
  assert.match(V.today({date:DAY}),/In daylight, 05:4\d–21:2\d/);
});

test('each step refuses what the source does not carry, and nothing moves on',t=>{
  const c=chain(t),facts=c.step('search','one');
  for(const [name,parts,reason] of [['a longer season',{season:{from:'03-01',to:'10-31'}},/season is not written/],['another closure',{closed:[{from:'2026-07-20',to:'2026-07-25'}]},/closed is not written/],['weekdays',{days:[6,7],closed:null},/days is not written/],
    ['any time',{mode:'free'},/mode is not written/],['snow',{snow:true},/snow is not written/],['hours',{mode:'hours',hours:{start:'10:00',end:'17:00'}},/hours is not written/],['30 February',{season:{from:'02-30',to:'10-31'}},/openAccess: bad season/]])
    assert.throws(()=>facts.commit({bundle:bundle(parts)}),reason,name);
  assert.throws(()=>facts.commit({bundle:bundle({}, {kind:'visitor'})}),/exact official evidence/);
  assert.throws(()=>facts.commit({bundle:bundle({}, {scope:'venue-only'})}),/exact official evidence/);
  assert.throws(()=>facts.commit({bundle:bundle({}, {quote:'Der Märchenweg ist immer offen.'})}),/quote missing/);
  assert.deepEqual(c.kinds(),['facts']);
  facts.commit({bundle:bundle()});
  c.step('verify','two').commit({verdicts:[{key:'access',verdict:'approve',reason:'Stated.'}]});
  const editor=c.step('editor','editor'),refuse=(draft,reason,name)=>assert.throws(()=>editor.commit({draft}),reason,name);
  refuse(draftOf(fact({season:null})),/contradicts approved value/,'a limit left out');
  refuse(draftOf({...fact(),season:{from:'01-01',to:'01-31'}}),/season is not part of a practical fact/);
  refuse(draftOf({...fact(),note:'x'}),/note is not part/);
  refuse(draftOf(fact({},{checked:'2026-07-05'})),/not checked on the date it names/,'before the page was captured');
  refuse(draftOf(fact({},{checked:'2026-07-07'})),/checked is in the future/);refuse(draftOf(fact({},{checked:'2026-02-30'})),/YYYY-MM-DD/);
  refuse(draftOf(fact({},{source:'https://example.org/other'})),/Citation does not match its evidence binding: practical.openAccess/,'a link nobody quoted');
  refuse(draftOf(fact(),{bindings:draftOf().bindings.slice(1)}),/Missing evidence binding: practical.openAccess/);
  refuse(draftOf(fact(),{patch:{events:[{date:'2026-07-12',start:'10:00',end:'11:00',title:'',address:''}]}}),/openAccess: only for a place outdoors/);
  const draft=draftOf();editor.commit({draft});
  const reviewer=c.step('verify','independent');
  for(const part of APPROVED)assert.throws(()=>reviewer.commit(approval(draft,{checkedFields:APPROVED.filter(f=>f!==part)})),/omits changed fields/,part);
  assert.throws(()=>reviewer.commit(approval(draft,{approvedBindings:['research.findings.0']})),/omits evidence binding approval/);
  assert.throws(()=>reviewer.commit({...approval(draft),draftHash:digest('other')}),/does not match draft/);
  assert.equal(fs.existsSync(path.join(c.outputRoot,'editorial/approved-updates.json')),false);
});

test('the editor of the access fact cannot approve it',t=>{
  const c=chain(t),draft=c.drafted();let refused='';
  try{const own=c.queue.claim('verify','editor');if(own)commitResult(c.queue,{jobId:own.id,token:own.token,role:'verify',result:approval(draft)},{outputRoot:c.outputRoot,getInputs:()=>({records:[card],corrections:new Map()})});else refused='no job';}catch(error){refused=error.message;}
  assert.match(refused,/no job|cannot approve its own draft/);
});

test('which quotes write which parts, in three languages; what is not written is named',()=>{
  const missing=(parts,quotes)=>unwrittenAccessParts(value(parts),quotes),none=(parts,...quotes)=>assert.deepEqual(missing(parts,quotes),[],quotes.join(' | ')),lacks=(parts,part,...quotes)=>assert.deepEqual(missing(parts,quotes),[part],quotes.join(' | '));
  for(const q of ['Jederzeit zugänglich','Accessible en tout temps','Open 24 hours','Ouvert 24h/24','Rund um die Uhr offen'])none({mode:'free'},q);
  for(const q of ['Frei zugänglich','Entrée libre','Free admission','Public playground','Accès libre et gratuit'])lacks({mode:'free'},'mode',q);
  for(const q of ['Vom Sonnenaufgang bis Sonnenuntergang','Du lever au coucher du soleil','Open from dawn to dusk'])none({},q);
  const hours=(start,end)=>({mode:'hours',hours:{start,end}});
  for(const q of ['8–20 Uhr','von 8.00 bis 20.00 Uhr','de 8h à 20h','de 8h00 à 20h00','8 am to 8 pm','08:00-20:00'])none(hours('08:00','20:00'),q);
  lacks(hours('08:00','20:00'),'hours','8–18 Uhr');lacks(hours('08:00','20:00'),'hours','Weg 20 00, 8 Plätze');
  none({days:[6,7],mode:'free'},'Am Wochenende jederzeit');none({days:[1,2,3,4,5],mode:'free'},'Montag bis Freitag jederzeit');none({days:[2,3,4,5,6,7],mode:'free'},'Jederzeit, montags geschlossen');
  lacks({days:[1,2,3],mode:'free'},'days','Montag bis Freitag jederzeit');
  none({season:{from:'04-01',to:'10-31'},mode:'free'},'April bis Oktober jederzeit');none({season:{from:'04-15',to:'10-15'},mode:'free'},'à toute heure du 15 avril au 15 octobre');none({season:{from:'12-15',to:'03-15'},mode:'free'},'any time from 15 December to 15 March');
  lacks({season:{from:'04-15',to:'10-31'},mode:'free'},'season','April bis Oktober jederzeit');lacks({season:{from:'04-01',to:'10-31'},mode:'free'},'season','15. April bis 31. Oktober, jederzeit');lacks({season:{from:'06-01',to:'08-31'},mode:'free'},'season','Im Sommer jederzeit');
  const shut={mode:'free',closed:[{from:'2026-12-24',to:'2027-01-02'}]};
  none(shut,'Jederzeit, geschlossen vom 24. Dezember bis 2. Januar 2027');none(shut,'Any time.','Closed 24.12.2026–2.1.2027');lacks(shut,'closed','Jederzeit, geschlossen vom 24. Dezember bis 2. Januar');lacks(shut,'closed','Jederzeit, Fest vom 24. Dezember bis 2. Januar 2027');
  none({mode:'free',snow:true},'Schlittelhang, jederzeit');lacks({mode:'free',snow:false},'snow','Jederzeit');
});

test('a denied or doubtful passage never counts as written: German, French, English, both ways for snow',t=>{
  const missing=(parts,q,passage)=>unwrittenAccessParts(value({mode:'free',...parts}),[q],passage?[passage]:undefined),ok=(parts,q)=>assert.deepEqual(missing(parts,q),[],q),no=(parts,part,q)=>assert.ok(missing(parts,q).includes(part),`${part}: ${q}`);
  // Astra's three, on f9a0dd6 all of them passed.
  assert.deepEqual(missing({snow:true},'Not open 24 hours. Closed in snow.'),['mode','snow']);
  assert.deepEqual(missing({snow:true},'Open 24 hours. No access in snow.'),['snow']);
  assert.deepEqual(missing({snow:true},'Ouvert 24h/24. Fermé en cas de neige.'),['snow']);
  for(const q of ['Jederzeit offen. Bei Schnee geschlossen.','Jederzeit offen. Bei Schnee nicht begehbar.','Rund um die Uhr offen, bei Schnee gesperrt.','Jederzeit offen. Kein Zugang bei Schnee.','Ouvert 24h/24. Fermé en cas de neige.','Accessible en tout temps. Pas accessible en cas de neige.','Accessible en tout temps, sauf en cas de neige.','Accès interdit par temps de neige. Ouvert 24h/24.','Open 24 hours. Closed in snow.','Open 24 hours. No access in snow.',"Open 24 hours. It isn't accessible in snow.",'Open 24 hours, except in snow.']){
    ok({snow:false},q);no({snow:true},'snow',q);no({},'snow',q);}
  for(const q of ['Jederzeit offen. Auch bei Schnee begehbar.','Jederzeit offen. Schlittelhang im Winter.','Accessible en tout temps. Praticable même en cas de neige.','Ouvert 24h/24. Piste de luge.','Open 24 hours. Also accessible in snow.','Open 24 hours. Sledging hill.']){
    ok({snow:true},q);no({snow:false},'snow',q);}
  // Neither yes nor no: goes back, whatever the value says. The last one is a yes to a reader; the check does not guess, a clearer passage or a person decides.
  for(const q of ['Jederzeit offen. Schnee wird nicht geräumt.','Jederzeit offen. Nicht nur im Sommer, nicht nur bei Schnee zugänglich.','Jederzeit offen. Ohne Schnee geschlossen.','Jederzeit offen. Bei Schnee nie geschlossen.','Jederzeit offen. Schlitteln verboten.','Ouvert 24h/24. Chemin non déneigé.','Ouvert 24h/24. Fermé sans neige.','Open 24 hours. Snow is not cleared.','Open 24 hours. Closed when there is no snow.','Open 24 hours. Accessible in snow. Closed in deep snow.','Open 24 hours. Beware of snow.','Open 24 hours. Hardly accessible in snow.','Open 24 hours. Accessible until the first snow.','Jederzeit offen. Bei Schnee nur eingeschränkt begehbar.','Ouvert 24h/24. Difficilement praticable en cas de neige.','Open 24 hours. Unusable in snow.','Open 24 hours, even in snow.'])
    for(const snow of [true,false])no({snow},'snow',q);
  for(const q of ['Nicht jederzeit zugänglich','Nie rund um die Uhr offen','Rund um die Uhr geschlossen','Pas accessible en tout temps',"N'est pas ouvert 24h/24",'Fermé jour et nuit','Not open 24 hours','Never open 24 hours',"The park isn't open at any time",'Closed 24 hours','Fast immer offen','Presque toujours accessible','Almost always open'])no({},'mode',q);
  for(const q of ['Nicht bei Tageslicht zugänglich','Pas accessible de jour','Not accessible in daylight'])no({mode:'daylight'},'mode',q);
  for(const q of ['Jederzeit offen, keine Anmeldung nötig','Ouvert 24h/24, sans réservation','Open 24 hours, no booking required','Ouvert non-stop, 24h/24'])ok({},q);
  const hours={mode:'hours',hours:{start:'08:00',end:'20:00'}},season={season:{from:'04-01',to:'10-31'}},shut={closed:[{from:'2026-07-20',to:'2026-07-24'}]};
  for(const q of ['Nicht geöffnet von 8 bis 20 Uhr','Fermé de 8h à 20h','Not open 8 am to 8 pm'])no(hours,'hours',q);
  for(const q of ['Jederzeit. Geschlossen vom 1. April bis 31. Oktober.','En tout temps. Pas accessible du 1er avril au 31 octobre.','Any time. Closed from April to October.'])no(season,'season',q);
  for(const q of ['Jederzeit. Montag geschlossen.','En tout temps. Fermé le lundi.','Any time. Not open on Monday.'])no({days:[1]},'days',q);
  ok({days:[2,3,4,5,6,7]},'En tout temps. Fermé le lundi.');
  no(shut,'closed','Jederzeit. Vom 20. bis 24. Juli 2026 nicht geschlossen.');ok(shut,'Any time. Closed from 20 to 24 July 2026.');
  // A quote cut short keeps the sentence it was cut from.
  const text='Welcome. The path is not open 24 hours in winter. Dogs on a lead.';
  assert.equal(quotePassage(text,'open 24 hours'),'The path is not open 24 hours in winter');
  assert.deepEqual(missing({},'open 24 hours',quotePassage(text,'open 24 hours')),['mode']);
  const denied=snapshot({url:URL_,fetchedAt:page.fetchedAt,text}),cut={...bundle(),snapshots:[denied],claims:[claim({},{value:value({mode:'free'}),quote:'open 24 hours',snapshotId:denied.id})]};
  assert.throws(()=>validateClaims(cut,card,{now:NOW}),/openAccess mode is not written in its quote, or its passage denies it/);
});

test('an editor cannot bind a cut quote either, and an unknown claim passes on for a check',t=>{
  const text='The path is not open 24 hours.',denied=snapshot({url:URL_,fetchedAt:page.fetchedAt,text}),c=chain(t);registerCaptured(c.queue,denied);
  c.step('search','one').commit({bundle:{...bundle(),snapshots:[denied],claims:[{...claim(),status:'unknown',value:null,quote:'',snapshotId:null,note:'The page denies access at any time; needs a check.'}]}});
  c.step('verify','two').commit({verdicts:[{key:'access',verdict:'await-source',reason:'Not stated.'}]});
  assert.deepEqual(c.kinds().sort(),['facts','verify-facts'],'no draft is made of it');
  c.queue.enqueue({kind:'editorial',cardId:card.id,inputRevision:'v2',payload:{card,cardRevision:digest(card)}});
  const bad=draftOf(fact({mode:'free',season:null,closed:null}),{snapshots:[denied],bindings:[FIELD,'research.findings.0'].map(field=>({field,source:URL_,quote:'open 24 hours',kind:'official',scope:'exact-card',snapshotId:denied.id,claimKey:null}))});
  assert.throws(()=>c.step('editor','editor').commit({draft:bad}),/denied or ambiguous there: practical.openAccess: mode/);
});

test('the field is known to the contract, applies only outdoors on one\'s own, and asks nothing of other cards',()=>{
  assert.ok(CLAIM_FIELDS.has(FIELD));assert.equal(fieldDictionary()[FIELD].validate,undefined);validateFieldValue(FIELD,value(LIMITS));validateFieldValue(FIELD,null);
  assert.throws(()=>validateFieldValue(FIELD,{...value(),extra:1}),/unknown part extra/);assert.throws(()=>validateFieldValue(FIELD,'free'),/not an object/);
  assert.equal(openAccessApplies(card),true);assert.ok(relevantPracticalFields(card).includes('openAccess'));
  for(const other of [{...card,format:'group'},{...card,practical:{}},{...card,practical:{indoor:{value:true}}},{...card,events:[{date:DAY}]}]){
    assert.equal(practicalFieldApplies(other,'openAccess'),false);assert.ok(!relevantPracticalFields(other).includes('openAccess'));}
  assert.throws(()=>validateDraft(draftOf(),{...card,practical:{}}),/only for a place outdoors/);
  assert.throws(()=>validateClaims(bundle({days:[7,6]}),card,{now:NOW}),/bad weekdays/);
  const job={id:'x',card_id:card.id,kind:'facts',role:'facts',input_revision:'v1',payload:{card,cardRevision:digest(card)}},prompt=(kind,payload)=>promptFor({...job,kind,payload:{card,...payload}});
  assert.match(prompt('facts',{}),/this place is visited on one's own/);assert.doesNotMatch(prompt('facts',{card:{...card,format:'group'}}),/openAccess/);
  assert.match(prompt('verify-facts',{bundle:bundle()}),/approve only when the source states every non-null part/);
  assert.match(prompt('review-patch',{draft:draftOf()}),/practical\.openAccess\.mode, practical\.openAccess\.season, practical\.openAccess\.closed/);
  assert.doesNotMatch(prompt('review-patch',{draft:draftOf(fact(),{practicalPatch:{}})}),/states when a place can be visited/);
});
