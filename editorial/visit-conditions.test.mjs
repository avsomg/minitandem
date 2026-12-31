// Visit conditions on invented cards and pages only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodeWorkerOutput} from './worker-schema.mjs';
import {loadCatalog} from './quality.mjs';
import {CONDITION_FIELDS} from './visit-conditions.mjs';
import {JobQueue,digest} from './jobs.mjs';
import {snapshot} from './evidence.mjs';
import {CLAIM_FIELDS,fieldDictionary,validateFieldValue} from './field-contract.mjs';
import {conditionCardProblem,conditionEvidenceProblem,conditionTextProblem,deadlineValueProblem} from './visit-conditions.mjs';
import {applyDraftRecord,assertConsistentClaims,commitResult,registerCaptured,today,validateBindings,validateClaims,validateDraft} from './workflow.mjs';
import {verifyJournal} from './compile-review.mjs';
import {parseRuntime,renderRuntime} from './approval-manifest.mjs';
import {promptFor} from './worker-prompt.mjs';
import {PROJECT_ID} from './project-id.mjs';
import {buildLedger} from './fact-ledger.mjs';
import {ledgerFixture,resealFixture} from './fact-ledger-fixture.mjs';

const url='https://example.org/course';
const session={date:'2099-03-10',start:'09:30',by:'2099-03-03',time:null};
const quote='Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis 3. März 2099';
const evidence=snapshot({url,fetchedAt:new Date().toISOString(),text:quote+'.'});
const fact=(value,text)=>({value,text,source:url,checked:today()});
const booking=fact(true,'Registration required');
const card={id:'made',name:'Made course',town:'Fribourg',format:'group',status:'active',min:null,max:null,age:'Age to be confirmed',parent:'unknown',
  languages:[],days:[],events:[{date:session.date,start:session.start,end:'10:30'}],address:'Main 1',schedule:'One session',priceKind:'unknown',price:'To be confirmed',
  amount:null,contacts:[],notes:[],sources:[{url}],practical:{booking},checked:'2026-09-29',reviewAfter:'2099-01-01'};
const deadline=fact({sessions:[session]},'Register by 3 March 2099 for the session of 10 March.');
const binding=field=>({field,source:url,quote,kind:'official',scope:'exact-card',snapshotId:evidence.id});
const draft={cardId:card.id,patch:{},practicalPatch:{deadline},findings:[{field:'Registration',kind:'official',text:'Registration closes before the session.',url}],
  remaining:[],snapshots:[evidence],bindings:['practical.deadline','research.findings.0'].map(binding)};
const withFacts=facts=>({...card,practical:{...card.practical,...facts}});
function temporary(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-conditions-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));return directory;
}
function queueFixture(t){
  const outputRoot=temporary(t),queue=new JobQueue(path.join(outputRoot,'queue/jobs.sqlite'));
  t.after(()=>queue.close());registerCaptured(queue,evidence);return {queue,outputRoot};
}

test('a deadline value has exactly one of three exact shapes with real, ordered dates',()=>{
  for(const value of [{date:'2099-03-03'},{hours:1},{hours:999},{sessions:[session]},{sessions:[{...session,by:session.date,time:'09:30'}]},null])
    validateFieldValue('practical.deadline',value);
  for(const value of ['2099-03-03',{},{date:'2099-02-30'},{date:'2099-03-03',hours:24},{hours:0},{hours:1.5},{hours:1000},{hours:'24'},{sessions:[]},
    {sessions:[{date:session.date,start:session.start,by:session.by}]},{sessions:[{...session,extra:1}]},{sessions:[{...session,start:'24:00'}]},
    {sessions:[{...session,by:'2099-03-11'}]},{sessions:[{...session,by:session.date,time:'09:31'}]},{sessions:[session,session]},
    {sessions:[{...session,date:'2099-03-17'},session]}])
    assert.throws(()=>validateFieldValue('practical.deadline',value),/practical\.deadline/,JSON.stringify(value));
  assert.equal(deadlineValueProblem({hours:48}),'');
});

test('the resulting card needs booking, one event per deadline session and no course purchase beside a single visit',()=>{
  const held=withFacts({deadline});
  assert.equal(conditionCardProblem(held),'');
  assert.match(conditionCardProblem({...held,events:[]}),/exactly one event, not 0/);
  assert.match(conditionCardProblem({...held,events:[card.events[0],{...card.events[0],end:'11:00'}]}),/not 2/);
  assert.match(conditionCardProblem(withFacts({deadline,booking:{...booking,value:null}})),/requires practical\.booking true/);
  assert.match(conditionCardProblem(withFacts({singleVisit:{value:true},commitment:{value:true}})),/contradicts/);
  assert.equal(conditionCardProblem(withFacts({singleVisit:{value:true},commitment:{value:false}})),'');
  // A later edit of events or booking cannot leave the exception behind.
  const edit={...draft,practicalPatch:{},patch:{events:[{date:'2099-03-17',start:'09:30',end:'10:30'}]}};
  assert.throws(()=>validateDraft(edit,held),/exactly one event/);
  validateDraft({...edit,practicalPatch:{deadline:fact(null,'Not published')}},held);
  assert.throws(()=>validateDraft({...draft,practicalPatch:{booking:fact(false,'No registration')},patch:{}},held),/requires practical\.booking/);
  assert.throws(()=>assertConsistentClaims([{field:'practical.singleVisit',value:true},{field:'practical.commitment',value:true}]),/Conflicting/);
  assert.throws(()=>assertConsistentClaims([{field:'practical.deadline',value:{hours:24}},{field:'practical.deadline',value:{hours:48}}]),/Conflicting/);
});

test('booleans need an explicit statement in German, French or English',()=>{
  const ok=(key,value,text)=>assert.equal(conditionEvidenceProblem(key,value,[text]),'',text);
  const no=(key,value,text,passage)=>assert.notEqual(conditionEvidenceProblem(key,value,[text],[passage??text]),'',text);
  ok('singleVisit',true,'You can attend a single session.');
  ok('singleVisit',true,'Einzellektionen sind möglich.');
  ok('singleVisit',true,'Il est possible de participer à une seule séance.');
  ok('singleVisit',false,'Single sessions are not possible.');
  ok('singleVisit',false,'Only the whole course can be booked.');
  for(const text of ['Single session CHF 20.','Free entry, no booking needed.','Drop in any time.','A single trial lesson is possible.',
    'An optional subscription is available.','Single sessions are not possible.'])no('singleVisit',true,text);
  no('singleVisit',true,'attend a single session','It is not possible to attend a single session.');
  for(const text of ['No booking needed.','Single sessions are possible, no booking needed.'])no('singleVisit',false,text);
  ok('checkPlaces',true,'Please check availability before you come.');
  ok('checkPlaces',true,'Bitte prüfen Sie vor dem Besuch die Verfügbarkeit.');
  ok('checkPlaces',true,'Veuillez vérifier les disponibilités avant de venir.');
  ok('checkPlaces',false,'You do not need to check availability.');
  for(const text of ['3 places available.','Maximum 8 places.','Free entry.','No booking needed.','You do not need to check availability.'])no('checkPlaces',true,text);
  no('checkPlaces',false,'No booking needed.');
  assert.equal(conditionEvidenceProblem('checkPlaces',null,['anything']),'');
});

test('a deadline is accepted only when its parts are written as a registration deadline',()=>{
  const ok=(value,text)=>assert.equal(conditionEvidenceProblem('deadline',value,[text]),'',text);
  const no=(value,text)=>assert.notEqual(conditionEvidenceProblem('deadline',value,[text]),'',text);
  const day={date:'2099-03-03'};
  ok(day,'Anmeldung bis 3. März 2099.');
  ok(day,'Inscription jusqu’au 3 mars 2099.');
  ok(day,'Please register by Tuesday, 3 March 2099.');
  ok({hours:24},'Anmeldung bis spätestens 24 Stunden vor Kursbeginn.');
  ok({hours:24},'Please book at least 24 hours in advance.');
  ok({hours:24},'Inscription au plus tard 24 heures avant.');
  ok({sessions:[session]},quote);
  ok({sessions:[{...session,time:'18:00'}]},'Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis 3. März 2099 um 18:00 Uhr.');
  for(const text of ['Anlass am 3. März 2099, Anmeldung erforderlich.','Anmeldung ab 3. März 2099.','Abmeldung bis 3. März 2099.',
    'Kurs vom 1. März bis 3. März 2099, mit Anmeldung.','Anmeldung erforderlich, geöffnet bis 3. März 2099.','Anmeldung bis 3. März.',
    'Anmeldung bis 4. März 2099.','Anmeldung bis 3. März 2099 um 12 Uhr.','Frühbucherrabatt bei Anmeldung bis 3. März 2099.',
    'Cancel your booking by 3 March 2099.','Register before 3 March 2099.'])no(day,text);
  for(const text of ['Open 24 hours, booking online.','Cancel your booking at least 24 hours in advance.','Please book at least 2 days in advance.'])no({hours:24},text);
  no({hours:48},'Please book at least 2 days in advance.');
  no({sessions:[{...session,time:'18:00'}]},quote);
  no({sessions:[{...session,start:'14:00'}]},quote);
  // A session and its deadline stand in one quote: two sessions cannot swap deadlines through separate quotes.
  assert.notEqual(conditionEvidenceProblem('deadline',{sessions:[session]},['Kurs am 10. März 2099 um 09:30 Uhr','Anmeldung bis 3. März 2099']),'');
});

test('the public sentence adds no number and no count of places',()=>{
  assert.equal(conditionTextProblem('deadline',deadline,[quote]),'');
  assert.match(conditionTextProblem('deadline',{...deadline,text:'Register 48 hours ahead.'},[quote]),/48/);
  assert.match(conditionTextProblem('checkPlaces',{value:true,text:'Only 3 places left.'},['3 places']),/number of places/);
});

test('a draft needs a matching exact official binding and a check date not older than the page',t=>{
  const {queue}=queueFixture(t);
  assert.ok(validateBindings(queue,draft).includes('practical.deadline'));
  validateDraft(draft,card);
  assert.throws(()=>validateBindings(queue,{...draft,bindings:draft.bindings.slice(1)}),/Missing evidence binding: practical\.deadline/);
  assert.throws(()=>validateBindings(queue,{...draft,bindings:[{...draft.bindings[0],scope:'venue-only'},draft.bindings[1]]}),/exact official/);
  assert.throws(()=>validateBindings(queue,{...draft,practicalPatch:{deadline:{...deadline,value:{hours:24}}}}),/24 hours/);
  assert.throws(()=>validateBindings(queue,{...draft,practicalPatch:{deadline:{...deadline,checked:'2026-01-01'}}}),/page captured/);
  assert.throws(()=>validateBindings(queue,draft,[{key:'d',field:'practical.deadline',value:{date:'2099-03-03'},source:url,quote}]),/contradicts approved/);
  assert.throws(()=>validateDraft({...draft,practicalPatch:{deadline:{...deadline,note:'x'}}},card),/not part of a practical fact/);
});

test('publication needs the independent reviewer to approve the new field itself',t=>{
  const context=queueFixture(t),options={outputRoot:context.outputRoot,getInputs:()=>({records:[card],corrections:new Map()})};
  context.queue.enqueue({kind:'integrate',cardId:card.id,inputRevision:'one',payload:{card,cardRevision:digest(card),primaryReviewStatus:'partial'}});
  const editor=context.queue.claim('editor','editor');
  commitResult(context.queue,{jobId:editor.id,token:editor.token,role:'editor',result:{draft}},options);
  const reviewer=context.queue.claim('verify','independent');
  const result={verdict:'approve',reason:'Checked.',draftHash:digest(draft),checkedFields:['practical.deadline','research.findings','research.remaining'],
    approvedBindings:['practical.deadline','research.findings.0']};
  const commit=change=>commitResult(context.queue,{jobId:reviewer.id,token:reviewer.token,role:'verify',result:{...result,...change}},options);
  assert.throws(()=>commit({checkedFields:result.checkedFields.slice(1)}),/omits changed fields/);
  assert.throws(()=>commit({approvedBindings:['research.findings.0']}),/binding approval/);
  commit({});
});

test('journal replay and the public file refuse an unapproved or inconsistent new fact',t=>{
  const applied=applyDraftRecord(card,draft,today()),approval={role:'verify',verdict:'approve',draftHash:digest(draft),
    checkedFields:['practical.deadline','research.findings','research.remaining'],approvedBindings:['practical.deadline','research.findings.0']};
  const update={jobId:'job',approvalArtifact:'a'.repeat(64),approval,approvedOn:today(),cardRevision:digest(card),baseRecord:card,
    appliedRecordRevision:digest(applied),research:applied.research,draft};
  const privateRoot=temporary(t),replay=entry=>verifyJournal({schema:1,project:PROJECT_ID,updates:[entry]},{currentIds:new Set([card.id]),privateRoot,publicOnly:true});
  replay(update);
  assert.throws(()=>replay({...update,approval:{...approval,approvedBindings:['research.findings.0']}}),/lacks binding approval/);
  const runtime=(practicalPatch,baseRecord=card)=>parseRuntime(renderRuntime([{jobId:'job',approvedOn:today(),baseRecord,research:applied.research,
    draft:{patch:{},practicalPatch,cardId:card.id,findings:[],remaining:[]}}]));
  runtime({deadline});
  assert.throws(()=>runtime({deadline:{...deadline,value:{hours:0}}}),/hours/);
  assert.throws(()=>runtime({deadline:{...deadline,extra:1}}),/not public/);
  assert.throws(()=>runtime({deadline},{...card,events:[]}),/exactly one event/);
});

test('a refusal of single visits needs its own scope, not what a course price contains',()=>{
  assert.equal(conditionEvidenceProblem('singleVisit',true,['Single visits are allowed.']),'');
  for(const text of ['Only the full course price includes lunch.','Only the full course includes lunch.','Not only the whole course can be booked.'])
    assert.notEqual(conditionEvidenceProblem('singleVisit',false,[text]),'',text);
  assert.notEqual(conditionEvidenceProblem('singleVisit',true,['Single visits are not allowed.']),'');
});

test('a denied, opening, cancelled or weakened registration is no deadline, also when the quote cuts that off',()=>{
  const day={date:'2027-03-03'},hours={hours:24};
  const no=(value,quote,passage=quote)=>assert.notEqual(conditionEvidenceProblem('deadline',value,[quote],[passage]),'',passage);
  for(const text of ['Registration is not required at least 24 hours in advance.','Registration opens at least 24 hours in advance.',
    'Die Anmeldung ist nicht bis mindestens 24 Stunden vor Beginn nötig.',"L'inscription n'est pas nécessaire au moins 24 heures avant.",
    'Registration usually closes, book at least 24 hours in advance.'])no(hours,text);
  for(const text of ['Registration is not required by 3 March 2027.','Registration opens by 3 March 2027.','Registration is cancelled by 3 March 2027.',
    'Die Anmeldung öffnet spätestens am 3. März 2027.','Keine Anmeldung bis 3. März 2027.',"Les inscriptions ouvrent au plus tard le 3 mars 2027.",
    "L'inscription n'est pas requise jusqu'au 3 mars 2027."])no(day,text);
  no(day,'by 3 March 2027','Registration is not required by 3 March 2027.');
  no(hours,'at least 24 hours in advance','Registration is not required at least 24 hours in advance.');
  no(day,'Registration required by 3 March 2027','Registration required by 3 March 2027 at 18:00.');
  assert.equal(conditionEvidenceProblem('deadline',day,['Register no later than 3 March 2027.']),'');
});

test('one quote maps one session to one deadline; several sessions are bound separately',()=>{
  const first={date:'2027-03-04',start:'10:00',by:'2027-03-03',time:'18:00'},second={...first,start:'14:00',time:'17:00'};
  const one='Session 4 March 2027 at 10:00. Registration required by 3 March 2027 at 18:00.';
  const two='Session 4 March 2027 at 14:00. Registration required by 3 March 2027 at 17:00.';
  const check=(value,quotes)=>conditionEvidenceProblem('deadline',value,quotes);
  assert.equal(check({sessions:[first]},[one]),'');
  assert.equal(check({sessions:[first,second]},[one,two]),'');
  assert.notEqual(check({sessions:[{...first,start:'18:00'}]},[one]),'');
  for(const session of [first,second,{...first,time:'17:00'}])assert.notEqual(check({sessions:[session]},[one+' '+two]),'');
  assert.notEqual(check({sessions:[{...first,date:'2027-03-11'}]},['Sessions 4 and 11 March 2027 at 10:00. Registration required by 3 March 2027 at 18:00.']),'');
  for(const [value,quote] of [[{date:'2027-03-03'},'Session 4 March 2027. Registration required by 3 March 2027.'],
    [{date:'2027-03-03'},'For the session on 4 March, registration is required by 3 March 2027.'],
    [{hours:24},'Register for this session at least 24 hours in advance.']])assert.notEqual(check(value,[quote]),'',quote);
  assert.notEqual(check({date:'1999-03-03'},['Register by 3 March 1999.']),'');
});

test('research claims cover all three fields through the native schema, from intake to the claim check',t=>{
  for(const field of CONDITION_FIELDS)assert.ok(CLAIM_FIELDS.has(field),field);
  const job={id:'job',kind:'facts',input_revision:'r',card_id:card.id};
  const native=value=>decodeWorkerOutput({project:PROJECT_ID,jobId:job.id,inputRevision:'r',result:{bundle:{project:PROJECT_ID,cardId:card.id,snapshots:[],
    claims:[{key:'d',field:'practical.deadline',value,status:'supported',scope:'exact-card',kind:'official',source:url,quote,snapshotId:null,note:'Stated.'}]}}},job);
  for(const value of [{date:'2099-03-03'},{hours:24},{sessions:[session]},{sessions:[{...session,time:'18:00'}]}])native(value);
  for(const value of [null,{},'2099-03-03',{date:'1999-03-03'},{hours:0},{hours:1000},{hours:1.5},{date:'2099-03-03',hours:24},{sessions:[]},
    {sessions:[{date:session.date,start:session.start,by:session.by}]},{sessions:[{...session,start:'24:00'}]},{sessions:[{...session,extra:1}]}])
    assert.throws(()=>native(value),/schema mismatch/,JSON.stringify(value));
  validateClaims({project:PROJECT_ID,cardId:card.id,snapshots:[evidence],claims:[{key:'d',field:'practical.deadline',value:{sessions:[session]},status:'supported',
    scope:'exact-card',kind:'official',source:url,quote,snapshotId:evidence.id,note:'Stated.'}]},card);
  // The editors' own report may name the three fields.
  const directory=temporary(t),input=path.join(directory,'report.json');
  fs.writeFileSync(input,JSON.stringify({type:'vmeste-correction',version:1,activity:loadCatalog().ACTIVITIES[0].id,topic:'Other',message:'Check the visit conditions.',date:'2026-12-01'}));
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('./intake.mjs',import.meta.url)),input,'--fields='+CONDITION_FIELDS.join(',')],
    {encoding:'utf8',env:{...process.env,MINITANDEM_CORRECTION_DIR:path.join(directory,'corrections')}});
  assert.equal(run.status,0,run.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(JSON.parse(run.stdout).file,'utf8')).fields,[...CONDITION_FIELDS]);
  const page=snapshot({url,fetchedAt:new Date().toISOString(),text:'Please check availability before you come. Entry is free.'});
  const claim={key:'places',field:'practical.checkPlaces',value:true,status:'supported',scope:'exact-card',kind:'official',source:url,
    quote:'Please check availability before you come.',snapshotId:page.id,note:'Stated advice.'};
  const bundle=change=>({project:PROJECT_ID,cardId:card.id,snapshots:[page],claims:[{...claim,...change}]});
  validateClaims(bundle({}),card);
  assert.throws(()=>validateClaims(bundle({quote:'Entry is free.'}),card),/check for free places/);
  assert.throws(()=>validateClaims(bundle({field:'practical.deadline',value:{hours:24}}),card),/24 hours/);
});

// Two sessions of one day with different deadlines, one claim and one quote each.
const sessions=[session,{date:session.date,start:'14:00',by:'2099-03-04',time:null}];
const quotes=[quote,'Kurs am 10. März 2099 um 14:00 Uhr: Anmeldung bis 4. März 2099'];
const twoPage=snapshot({url,fetchedAt:new Date().toISOString(),text:quotes.join('.\n')+'.'});
const rules=sessions.map((row,index)=>({key:'rule-'+index,field:'practical.deadline',value:{sessions:[row]},status:'supported',scope:'exact-card',kind:'official',
  source:url,quote:quotes[index],snapshotId:twoPage.id,note:'Stated.'}));
const twoCard={...card,events:sessions.map((row,index)=>({date:row.date,start:row.start,end:['10:30','15:00'][index]}))};
const bound=(field,index,claimKey)=>({field,source:url,quote:quotes[index],kind:'official',scope:'exact-card',snapshotId:twoPage.id,claimKey});
const twoDraft={...draft,snapshots:[twoPage],practicalPatch:{deadline:fact({sessions},'Register by 3 March for 09:30 and by 4 March for 14:00.')},
  bindings:[bound('practical.deadline',0,'rule-0'),bound('practical.deadline',1,'rule-1'),bound('research.findings.0',0,null)]};

test('two session claims of one day pass research, verification, drafting and independent review together',t=>{
  const context=queueFixture(t),{queue,outputRoot}=context,options={outputRoot,getInputs:()=>({records:[twoCard],corrections:new Map()})};
  registerCaptured(queue,twoPage);
  queue.enqueue({kind:'facts',cardId:card.id,inputRevision:'two',payload:{card:twoCard,cardRevision:digest(twoCard),requestedReview:'partial'}});
  const step=(role,owner,result)=>{const job=queue.claim(role,owner);commitResult(queue,{jobId:job.id,token:job.token,role,result},options);return job;};
  step('search','researcher',{bundle:{project:PROJECT_ID,cardId:card.id,snapshots:[twoPage],claims:rules}});
  step('verify','verifier',{verdicts:rules.map(rule=>({key:rule.key,verdict:'approve',reason:'Stated for this session.'}))});
  step('editor','editor',{draft:twoDraft});
  step('verify','independent',{verdict:'approve',reason:'Checked.',draftHash:digest(twoDraft),checkedFields:['practical.deadline','research.findings','research.remaining'],
    approvedBindings:['practical.deadline','research.findings.0']});
  const journal=JSON.parse(fs.readFileSync(path.join(outputRoot,'editorial/approved-updates.json'),'utf8'));
  assert.deepEqual(journal.updates.at(-1).draft.practicalPatch.deadline.value,{sessions});
});

test('session claims combine only whole, ordered, proven and without conflict',t=>{
  const {queue}=queueFixture(t);registerCaptured(queue,twoPage);
  const [first,second,finding]=twoDraft.bindings;
  const withValue=value=>({...twoDraft,practicalPatch:{deadline:{...twoDraft.practicalPatch.deadline,value}}});
  const reject=(change,pattern,approved=rules)=>assert.throws(()=>validateBindings(queue,change,approved),pattern);
  assertConsistentClaims([...rules].reverse());
  validateBindings(queue,twoDraft,[...rules].reverse());
  for(const value of [{sessions:[sessions[0]]},{sessions:[...sessions].reverse()},{sessions:[...sessions,{...sessions[1],date:'2099-03-17'}]},
    {sessions:[sessions[0],{...sessions[1],by:'2099-03-03'}]},null,{hours:24}])reject(withValue(value),/contradicts approved value/);
  reject({...twoDraft,bindings:[first,finding]},/Missing evidence binding for approved claim of the session 2099-03-10 14:00/);
  reject({...twoDraft,bindings:[first,{...second,claimKey:null},finding]},/approved claim of the session 2099-03-10 14:00/);
  reject({...twoDraft,bindings:[first,{...second,claimKey:'rule-0'},finding]},/does not match an approved claim/);
  reject({...twoDraft,bindings:[first,{...second,quote:'Anmeldung bis 4. März 2099'},finding]},/does not match an approved claim/);
  reject({...twoDraft,bindings:[first,second,second,finding]},/bound twice/);
  for(const change of [{status:'unknown'},{scope:'venue-only'},{kind:'visitor'}])
    reject(twoDraft,/approved claim of the session/,[rules[0],{...rules[1],...change}]);
  const conflicts=[[rules[0],{...rules[1],value:{sessions:[{...sessions[0],by:'2099-03-02'}]}}],[...rules,{key:'all',field:'practical.deadline',value:{hours:24}}],
    [...rules,{key:'all',field:'practical.deadline',value:{date:'2099-03-03'}}],[...rules,{key:'both',field:'practical.deadline',value:{sessions}}],
    [rules[0],{...rules[1],key:'rule-0'}],[...rules,{key:'no-booking',field:'practical.booking',value:false}]];
  for(const approved of conflicts){
    assert.throws(()=>assertConsistentClaims(approved),/Conflicting approved scalar claims: practical\.deadline/);
    // A reused key also leaves a binding without its claim, which is refused first.
    reject(twoDraft,/Conflicting approved scalar claims|does not match an approved claim/,approved);
  }
});

test('the fact ledger verifies a session union only with proof for every approved session',async t=>{
  const f=ledgerFixture(t),source=f.evidence.url,page=snapshot({...f.evidence,text:quotes.join('.\n')+'.'});
  const claims=rules.map(rule=>({...rule,source,snapshotId:page.id}));
  f.claims.splice(0,f.claims.length,...claims);f.bundle.snapshots=[page];
  f.verdicts.splice(0,f.verdicts.length,...claims.map(claim=>({key:claim.key,verdict:'approve',reason:'Invented.'})));
  f.base.events=twoCard.events;
  const bindings=claims.map(claim=>({field:claim.field,claimKey:claim.key,quote:claim.quote,source,snapshotId:page.id,kind:claim.kind,scope:claim.scope}));
  const read=async(value,used)=>{
    Object.assign(f.draft,{patch:{},practicalPatch:{deadline:{value,text:'Register before your session.',source,checked:'2026-10-15'}},snapshots:[page],bindings:used});
    f.draft.findings[0].url=source;resealFixture(f);f.setCards([applyDraftRecord(f.base,f.draft,'2026-10-15')]);
    return (await buildLedger({root:f.root})).cards[0].fields.find(row=>row.field==='practical.deadline');
  };
  const row=await read({sessions},bindings);
  assert.equal(row.origin,'verified');assert.deepEqual(row.evidence.map(proof=>proof.claimId),['rule-0','rule-1']);
  assert.equal((await read({sessions},bindings.slice(0,1))).origin,'inherited');
  assert.equal((await read({sessions:[sessions[0]]},bindings.slice(0,1))).origin,'inherited');
});

test('session directions reach only jobs that deal with session deadlines',()=>{
  const prompt=(kind,payload)=>promptFor({id:'j',kind,input_revision:'r',payload:{card:twoCard,...payload}});
  assert.match(prompt('facts',{}),/one supported practical\.deadline claim per date and start/);
  for(const kind of ['integrate','review-patch']){
    assert.match(prompt(kind,{approved:rules}),/give each claim its own binding/);
    assert.doesNotMatch(prompt(kind,{approved:[]}),/give each claim its own binding/);
  }
  assert.match(prompt('verify-facts',{bundle:{claims:rules,snapshots:[]}}),/judge each separately/);
  assert.doesNotMatch(prompt('verify-facts',{bundle:{claims:[],snapshots:[]}}),/judge each separately/);
});

test('workers learn the three fields only for a card they can apply to',()=>{
  for(const key of ['singleVisit','checkPlaces','deadline'])assert.ok(fieldDictionary()['practical.'+key],key);
  const read=(kind,value)=>{const prompt=promptFor({id:'j',kind,input_revision:'r',payload:{card:value}});
    return {prompt,dictionary:JSON.parse(prompt.split('TASK DATA:\n')[1]).fieldDictionary};};
  for(const kind of ['facts','integrate','review-patch'])
    for(const key of ['singleVisit','checkPlaces','deadline'])assert.ok(read(kind,card).dictionary['practical.'+key],kind+' '+key);
  assert.match(read('facts',card).prompt,/Visit condition field names allowed here as well: practical\.singleVisit, practical\.checkPlaces, practical\.deadline\./);
  assert.ok(read('facts',{...card,format:'event'}).dictionary['practical.singleVisit']);
  for(const key of ['singleVisit','checkPlaces','deadline'])assert.ok(read('facts',{...card,format:'self'}).dictionary['practical.'+key],key);
  for(const other of [{...card,format:'self',practical:{}},{format:'event'}])assert.doesNotMatch(read('facts',other).prompt,/singleVisit|checkPlaces|practical\.deadline/);
});
