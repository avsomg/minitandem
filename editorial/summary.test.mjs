// Short fields of the cards (summary-contract.mjs): the contract, the jobs that write and check them, and what the app shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {JobQueue,digest,ROLE_KINDS} from './jobs.mjs';
import {commitResult,taskSpecs} from './workflow.mjs';
import {promptFor} from './worker-prompt.mjs';
import {summaryProblems,summaryRevision,summaryCards,currentSummaries,summariesScript,summaryCheckFields,emptySummaries,SUMMARY_KINDS} from './summary-contract.mjs';
import {loadStack} from '../test-support.mjs';

const card={id:'swim',name:'Heim Linde · swimming with a parent',category:'water',town:'Tentlingen',format:'group',status:'active',min:1.5,max:3,age:'18–36 months',
  parent:'yes',parentDetails:'A parent is in the water with the child.',languages:['DE/FR'],schedule:'Friday 17:30–18:00 · 28.08–18.12.2026',days:[5],events:[],
  address:'Stersmühlestrasse 1, 1734 Tentlingen',price:'CHF 375 / 15 sessions of 30 minutes',priceKind:'course',amount:375,contacts:[{name:'School',phone:'',email:'office@example.org'}],
  intro:'Getting used to water with an adult.',notes:['The course price works out at CHF 25 per session.','Groups of up to 6 children.'],practical:{},
  research:{findings:[{field:'Age',text:'The 18–36 month range is still to be confirmed.'}],remaining:['Is the pool indoors?','Is a trial session possible?']},
  sources:[{url:'https://example.org/swim'}],checked:'2026-09-27',reviewAfter:'2026-12-27'};
const summary={kind:'Baby swimming with a parent',when:'Fri 17:30–18:00',price:'CHF 375 per course',priceNote:'15 sessions, about CHF 25 each',
  age:'18–36 months, to be confirmed',verdict:'Book a place: it is a course',action:'book',good:['Groups of up to 6 children'],
  ask:['Is the pool indoors?','Is a trial session possible?'],until:null};
const policy={summaries:{cards:['swim']}};

test('a summary takes its numbers from the card and does not hide what the card publishes',()=>{
  assert.deepEqual(summaryProblems(summary,card),[]);
  assert.match(summaryProblems({...summary,priceNote:'about CHF 41 each'},card).join(),/numbers not in the card: 41/);
  assert.match(summaryProblems({...summary,good:['Groups of up to 2 children']},card).join(),/numbers not in the card: 2$/,'a number is matched whole, not inside 2026');
  // The pilot's mistake: a course price that became "not published".
  assert.match(summaryProblems({...summary,price:null},card).join(),/price is null but the card publishes one/);
  assert.match(summaryProblems({...summary,age:null},card).join(),/age is null but the card publishes an age bound/);
  assert.match(summaryProblems({...summary,action:'maybe'},card).join(),/action is one of/);
  assert.match(summaryProblems({...summary,good:[]},card).join(),/good holds 1 to 5 points/);
  assert.match(summaryProblems({...summary,ask:['Is the pool indoors?','is the pool indoors?']},card).join(),/ask repeats a point/);
  assert.match(summaryProblems({...summary,kind:'x'.repeat(57)},card).join(),/kind is longer than 56/);
  assert.match(summaryProblems({...summary,extra:1},card).join(),/unknown field extra/);
  assert.match(summaryProblems({...summary,when:undefined},card).join(),/when is missing/);
  assert.match(summaryProblems({...summary,verdict:String.fromCharCode(0x417,0x430,0x43f,0x438,0x441,0x44c)},card).join(),/public text must be English/);
  assert.match(summaryProblems({...summary,good:['Phone 026 000 00 00.']},card).join(),/no phone numbers/);
  assert.match(summaryProblems({...summary,good:['Write to info@example.ch']},card).join(),/no phone numbers/);
  assert.match(summaryProblems({...summary,until:'2026-01-01'},card,{today:'2026-12-02'}).join(),/until is a future date/);
});

test('a summary belongs to the text of the card: a recheck that changes nothing a family reads keeps it, a new price does not',()=>{
  const revision=summaryRevision(card);
  assert.equal(summaryRevision({...card,checked:'2026-12-01',reviewAfter:'2027-03-01',sources:[{url:'https://example.org/other'}]}),revision);
  assert.notEqual(summaryRevision({...card,price:'CHF 400 / 15 sessions'}),revision);
  const journal={schema:1,project:'vmeste',summaries:[{cardId:'swim',sourceRevision:revision,summary}]};
  assert.deepEqual(currentSummaries(journal,[card]),{swim:summary});
  assert.deepEqual(currentSummaries(journal,[{...card,price:'CHF 400 / 15 sessions'}]),{},'a changed card shows its usual page');
  assert.deepEqual(currentSummaries(journal,[{...card,status:'closed'}]),{});
  assert.match(summariesScript(journal,[card]),/window\.MINITANDEM_SUMMARIES = Object\.freeze\(\{\n "swim"/);
  assert.equal(summaryCards([card,{...card,id:'other'}],policy).map(c=>c.id).join(),'swim');
  assert.equal(summaryCards([card],{}).length,0,'no policy, no summaries');
  assert.equal(summaryCards([card,{...card,id:'closed',status:'closed'}],{summaries:{cards:'all'}}).length,1);
});

test('the summary jobs belong to the editor and the verifier, and get the card text without web captures',async()=>{
  assert.ok(ROLE_KINDS.editor.includes('summarize')&&ROLE_KINDS.verify.includes('review-summary'));
  const {prepareEvidence}=await import('./agent-run.mjs');
  for(const kind of SUMMARY_KINDS){
    const job={id:'j',kind,input_revision:'r',payload:{card,summary,summaryHash:digest(summary)}};
    const prepared=await prepareEvidence(job,{captureImpl:()=>{throw Error('no capture expected');},sources:[]});
    assert.deepEqual(prepared.payload.preparedEvidence,[]);
    const prompt=promptFor(job);
    assert.match(prompt,/from the card text only|against the card text/);
    assert.match(prompt,/Do not edit files, open web pages/);
    assert.ok(prompt.includes('The course price works out at CHF 25 per session.'));
    assert.ok(!prompt.includes('example.org/swim'),'the card sources are not in a summary prompt');
    if(kind==='review-summary')assert.ok(prompt.includes(JSON.stringify(summaryCheckFields(summary))));
  }
});

function fixture(t){
  const outputRoot=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-summary-test-'));
  fs.mkdirSync(path.join(outputRoot,'editorial'));
  const queue=new JobQueue(path.join(outputRoot,'queue/jobs.sqlite'),{now:()=>'2026-12-02T09:00:00.000Z'});
  t.after(()=>{queue.close();fs.rmSync(outputRoot,{recursive:true,force:true});});
  const input={records:[card],approvedSummaries:{schema:1,project:'vmeste',summaries:[]},pipeline:{rows:[]},corrections:new Map(),approvedUpdates:[]};
  return {queue,outputRoot,input,getInputs:()=>input};
}
const journalOf=f=>JSON.parse(fs.readFileSync(path.join(f.outputRoot,'editorial/approved-summaries.json'),'utf8'));
const review=(f,result,owner='verifier')=>{const job=f.queue.claim('verify',owner);return commitResult(f.queue,{jobId:job.id,token:job.token,role:'verify',result:{summaryHash:digest(job.payload.summary),...result}},f);};

test('a card of the policy without a current summary gets one job, after all fact work, and none once it has one',t=>{
  const f=fixture(t);
  const specs=taskSpecs(f.input,{policy}).filter(s=>s.kind==='summarize');
  assert.equal(specs.length,1);assert.equal(specs[0].priority,40);assert.equal(specs[0].payload.summaryRevision,summaryRevision(card));
  assert.equal(taskSpecs(f.input,{}).filter(s=>s.kind==='summarize').length,0);
  const done={...f.input,approvedSummaries:{schema:1,project:'vmeste',summaries:[{cardId:'swim',sourceRevision:summaryRevision(card),summary}]}};
  assert.equal(taskSpecs(done,{policy}).filter(s=>s.kind==='summarize').length,0);
});

test('an independently approved summary is written to the journal; a rejected one goes back with the reasons, twice at most',t=>{
  const f=fixture(t);
  f.queue.reconcile(taskSpecs(f.input,{policy}).filter(s=>s.kind==='summarize'));
  const again=f.queue.claim('editor','editor');
  // Workers sometimes return the fields without the summary key: the same summary.
  commitResult(f.queue,{jobId:again.id,token:again.token,role:'editor',result:{...summary}},f);
  // The reviewer must name every field it checked, and cannot approve while it lists a problem.
  assert.throws(()=>review(f,{verdict:'approve',reason:'ok',checkedFields:['kind'],problems:[]}),/omits fields/);
  const pending=f.queue.list().find(j=>j.kind==='review-summary'&&j.state!=='done');
  f.queue.db.prepare("UPDATE jobs SET state='ready',token=NULL,lease_until=NULL WHERE id=?").run(pending.id);
  assert.throws(()=>review(f,{verdict:'approve',reason:'ok',checkedFields:summaryCheckFields(summary),problems:[{field:'price',issue:'x'}]}),/with problems cannot be approved/);
  f.queue.db.prepare("UPDATE jobs SET state='ready',token=NULL,lease_until=NULL WHERE id=?").run(pending.id);
  review(f,{verdict:'approve',reason:'Every field is in the card.',checkedFields:summaryCheckFields(summary),problems:[]});
  const journal=journalOf(f);
  assert.equal(journal.summaries.length,1);
  assert.equal(journal.summaries[0].sourceRevision,summaryRevision(card));
  assert.deepEqual(journal.summaries[0].summary,summary);

  const g=fixture(t);
  g.queue.reconcile(taskSpecs(g.input,{policy}).filter(s=>s.kind==='summarize'));
  for(let round=0;round<3;round++){
    const job=g.queue.claim('editor','editor');
    if(round)assert.equal(job.payload.reviewFeedback,'The course price is shown as a ticket.');
    commitResult(g.queue,{jobId:job.id,token:job.token,role:'editor',result:{summary}},g);
    review(g,{verdict:'reject',reason:'The course price is shown as a ticket.',checkedFields:[],problems:[{field:'price',issue:'shown as a ticket',cardText:'works out at CHF 25'}]});
  }
  assert.equal(g.queue.list().filter(j=>j.kind==='review-summary'&&j.state==='attention').length,1,'the third refusal goes to a person');
  assert.equal(g.queue.list().filter(j=>j.kind==='summarize'&&['ready','retry'].includes(j.state)).length,0);
  assert.ok(!fs.existsSync(path.join(g.outputRoot,'editorial/approved-summaries.json')));
});

test('a summary of a card that changed while it was written or reviewed is refused',t=>{
  const f=fixture(t);
  f.queue.reconcile(taskSpecs(f.input,{policy}).filter(s=>s.kind==='summarize'));
  const editor=f.queue.claim('editor','editor');
  commitResult(f.queue,{jobId:editor.id,token:editor.token,role:'editor',result:{summary}},f);
  const changed={...f.input,records:[{...card,price:'CHF 400 / 15 sessions of 30 minutes',amount:400}]};
  const job=f.queue.claim('verify','verifier');
  assert.throws(()=>commitResult(f.queue,{jobId:job.id,token:job.token,role:'verify',result:{verdict:'approve',reason:'ok',summaryHash:digest(summary),checkedFields:summaryCheckFields(summary),problems:[]}},
    {...f,getInputs:()=>changed}),/stale/);
});

test('the app shows the short fields in the card\'s language, and keeps every text of the card in one closed block',()=>{
  const en=loadStack({today:'2026-12-02',summaries:true});
  const a=en.records.find(r=>r.id==='swim-tentlingen');
  assert.ok(a,'the pilot card exists');
  const short={...summary,ask:[...summary.ask]};
  a.summary=short;en.window.MINITANDEM_SUMMARIES={[a.id]:short};
  const row=en.V.rows([a]),page=en.V.detail(a);
  assert.match(row,/class="row has-summary/);assert.ok(row.includes('Baby swimming with a parent'));
  assert.ok(page.includes(en.V.esc ? en.V.esc(summary.verdict) : summary.verdict));
  // The one notice under the title may say what stands against the trip (a full group); every other note stays in the closed block.
  const notices=page.match(/<div class="d-note"[\s\S]*?<\/div>/g)||[],rest=notices.reduce((html,one)=>html.replace(one,''),page);
  assert.ok(notices.length<=1);
  const fold=rest.indexOf('class="more how full-text"');
  assert.ok(fold>0);
  for(const note of a.notes)assert.ok(rest.indexOf(note.replace(/&/g,'&amp;').replace(/</g,'&lt;'))>fold||!rest.includes(note),'a note is in the closed block');
  // Past its date the card shows its usual page.
  en.window.MINITANDEM_SUMMARIES={[a.id]:{...short,until:'2026-12-01'}};
  assert.doesNotMatch(en.V.rows([a]),/has-summary/);
  // The summary is part of the card's translation unit: in German a translated card shows it translated, an untranslated one its usual page.
  const de=loadStack({today:'2026-12-02',lang:'de',summaries:true});
  const b=de.records.find(r=>r.id==='swim-tentlingen'),CI=de.window.MinitandemCatalogueI18n,order=de.window.MinitandemViews.PRACTICAL_ORDER;
  b.summary=short;de.window.MINITANDEM_SUMMARIES={[b.id]:short};
  const unit=CI.unitStrings(b,order);
  assert.equal(unit['summary.kind'],short.kind);assert.equal(unit['summary.good[0]'],short.good[0]);
  const shown=CI.overlay([b],{[b.id]:{rev:CI.revision(b,order),strings:{'summary.kind':'Babyschwimmen mit Elternteil','summary.verdict':'Kurs buchen.'}}},order);
  const view=inEnglish=>de.window.MinitandemViews.create({t:de.t,C:de.C,P:de.P,X:de.X,F:de.F,store:de.store,state:()=>de.state,shown:shown.card,inEnglish});
  const translated=view(x=>!shown.translated(x));
  assert.ok(translated.rows([b]).includes('Babyschwimmen mit Elternteil'));
  assert.ok(translated.detail(b).includes('Kurs buchen.'));
  assert.doesNotMatch(view(()=>'stale').rows([b]),/has-summary/);
});

test('a summary that is over is written anew although the card has not changed, once per expiry',t=>{
  const dated={...card,events:[{date:'2026-12-13',start:'09:00',end:'11:00'},{date:'2027-01-10',start:'09:00',end:'11:00'}],scheduleValidThrough:'2027-01-10'};
  const short={...summary,until:'2026-12-13'},journal={...emptySummaries('p'),summaries:[{cardId:dated.id,sourceRevision:summaryRevision(dated),summary:short,approvedOn:'2026-12-07'}]};
  const jobs=date=>taskSpecs({...fixture(t).input,records:[dated],approvedSummaries:journal},{policy,date}).filter(s=>s.kind==='summarize');
  assert.equal(jobs('2026-12-13').length,0);
  const [first]=jobs('2026-12-14'),[again]=jobs('2026-12-20');
  assert.ok(first);assert.equal(first.inputRevision,again.inputRevision,'the same job on every later day');
});
