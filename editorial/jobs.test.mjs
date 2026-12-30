import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {JobQueue,digest,openChains} from './jobs.mjs';

function fixture(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-queue-test-'));let now='2026-10-02T08:00:00.000Z';
  const file=path.join(directory,'state','jobs.sqlite'),queue=new JobQueue(file,{now:()=>now});
  t.after(()=>{queue.close();fs.rmSync(directory,{recursive:true,force:true});});
  return {queue,directory,file,time:value=>now=value};
}
const spec=(kind='search',cardId='card',inputRevision='v1',priority=0)=>({kind,cardId,inputRevision,priority,payload:{cardRevision:'v1'}});

test('queue is project-scoped, private and idempotent',t=>{
  const {queue,file}=fixture(t),a=queue.enqueue(spec());
  assert.equal(queue.enqueue(spec()).id,a.id);assert.equal(queue.list().length,1);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  queue.db.prepare('UPDATE metadata SET value=? WHERE key=?').run('other-client','project');
  assert.throws(()=>new JobQueue(file),/Wrong queue project/);
});
test('new facts stop at the open-chain cap, while downstream and rework can finish',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('facts','first'));
  const first=queue.claim('search','one',{maxOpenChains:1});
  queue.finish(first.id,first.token,'search',{}, {followups:[{...spec('verify-facts','first'),payload:{chainId:first.id}}]});
  queue.enqueue(spec('facts','second','v1',1000));assert.equal(queue.openChains().length,1);
  assert.equal(queue.claim('search','two',{maxOpenChains:1}),null);
  const review=queue.claim('verify','verifier');queue.finish(review.id,review.token,'verify',{}, {state:'await-source'});
  assert.equal(queue.openChains().length,0);assert.ok(queue.claim('search','two',{maxOpenChains:1}));
});
test('urgent selection accepts closure, address and near events, not merely a large priority',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('facts','ordinary','r',999));
  const closure=queue.enqueue({...spec('facts','closure','r',5),payload:{sourceIssues:[{kind:'possible-closure'}]}});
  const chosen=queue.claim('search','urgent',{urgentOnly:true});assert.equal(chosen.id,closure.id);
  queue.finish(chosen.id,chosen.token,'search',{}, {state:'await-source'});
  for(const [id,payload] of [['address',{corrections:[{correction:{requiredFields:['address']}}]}],['soon',{card:{events:[{date:'2026-10-15'}]}}]]){
    queue.enqueue({...spec('facts',id),payload});const job=queue.claim('search','urgent',{urgentOnly:true});assert.equal(job.card_id,id);
    queue.finish(job.id,job.token,'search',{}, {state:'await-source'});
  }
  assert.equal(queue.claim('search','urgent',{urgentOnly:true}),null);
});
test('a queued new reason does not keep a completed previous chain open forever',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('facts','card'));
  const root=queue.claim('search','reader');queue.finish(root.id,root.token,'search',{});
  queue.enqueue({...spec('review-patch','card','patch'),payload:{chainId:root.id}});
  const review=queue.claim('verify','reviewer');queue.finish(review.id,review.token,'verify',{verdict:'approve'});
  queue.enqueue(spec('facts','card','new-version'));
  assert.equal(queue.openChains().length,0);assert.ok(queue.claim('search','reader',{maxOpenChains:1}));
});
// Synthetic history: rows in insertion order, each forced into the given state.
function history(queue,rows,{card='card',chained=true}={}){
  let root;
  return rows.map(([kind,state],index)=>{
    const job=queue.enqueue({...spec(kind,card,'h'+index),payload:chained&&root?{chainId:root}:{}});
    if(!root){root=job.id;if(chained)queue.db.prepare('UPDATE jobs SET payload=? WHERE id=?').run(JSON.stringify({chainId:root}),root);}
    queue.db.prepare('UPDATE jobs SET state=? WHERE id=?').run(state,job.id);
    return job.id;
  });
}
test('a summary that inherits the chain id does not reopen a finished chain',t=>{
  for(const state of ['attention','done']){
    const {queue}=fixture(t);
    history(queue,[['facts','done'],['verify-facts','done'],['integrate','done'],['review-patch',state],['summarize','done'],['review-summary','done']]);
    const before=queue.db.prepare('SELECT * FROM jobs ORDER BY rowid').all();
    assert.deepEqual(queue.openChains(),[],state);
    assert.deepEqual(queue.db.prepare('SELECT * FROM jobs ORDER BY rowid').all(),before,'no row or status changes');
    queue.enqueue(spec('facts','next'));assert.equal(queue.claim('search','reader',{maxOpenChains:1}).card_id,'next',state);
  }
});
test('unfinished rework stays open whatever a summary with the same chain id does',t=>{
  for(const chained of [true,false])for(const [kind,state] of [['facts','ready'],['verify-facts','retry'],['adjudicate-facts','ready'],['integrate','leased'],['review-patch','ready'],['qa','ready']]){
    const {queue}=fixture(t);
    history(queue,[['facts','done'],[kind,state]],{chained});
    // A historical chain has no ids; a later summary may still carry the root's id.
    const root=queue.list().find(job=>job.input_revision==='h0').id;
    queue.enqueue({...spec('review-summary','card','summary'),payload:{chainId:root}});
    queue.db.prepare("UPDATE jobs SET state='done' WHERE kind='review-summary'").run();
    const chains=queue.openChains();
    // qa closes a chain. An unstarted facts row without a chain id is not a member, so the historical root stays last.
    const last=kind==='facts'&&!chained?['facts','done']:[kind,state];
    assert.deepEqual(chains.map(chain=>[chain.chainId,chain.kind,chain.state]),kind==='qa'?[]:[[root,...last]],kind);
  }
});
test('openChains reads only the chain id and agrees with fully decoded rows, also read-only',t=>{
  const {queue,file}=fixture(t);
  history(queue,[['facts','done'],['verify-facts','ready']],{card:'open'});
  history(queue,[['facts','done'],['verify-facts','done'],['integrate','ready']],{card:'historical',chained:false});
  history(queue,[['facts','done'],['verify-facts','await-source']],{card:'waiting'});
  history(queue,[['facts','superseded']],{card:'abandoned'});
  queue.db.prepare("UPDATE jobs SET payload=json_set(payload,'$.bulk',?) WHERE card_id='open'").run('x'.repeat(100000));
  const rows=queue.db.prepare('SELECT * FROM jobs ORDER BY rowid').all().map(row=>({...row,payload:JSON.parse(row.payload)}));
  const expected=openChains(rows,queue.now());
  assert.deepEqual(expected.map(chain=>chain.card),['open','historical']);
  assert.deepEqual(queue.openChains(),expected);
  const reader=new JobQueue(file,{readOnly:true,now:queue.now});
  try{assert.deepEqual(reader.openChains(),expected);}finally{reader.close();}
});
test('summary counts each approved job and card once and honours rejected flags, also read-only',t=>{
  const {queue,file}=fixture(t);
  const add=(kind,card,revision,state,artifacts)=>{
    const job=queue.enqueue(spec(kind,card,revision));
    queue.db.prepare('UPDATE jobs SET state=? WHERE id=?').run(state,job.id);
    artifacts.forEach((value,index)=>queue.db.prepare('INSERT INTO artifacts VALUES (?,?,?,?,?)')
      .run(`${job.id}-${index}`,job.id,'verify',JSON.stringify(value),queue.now()));
  };
  const approve=(checkedCoverage,extra={})=>({result:{verdict:'approve',...(checkedCoverage&&{checkedCoverage})},...extra});
  add('review-patch','a','1','done',[approve(['age']),approve(),approve(['age'])]);
  add('review-patch','a','2','done',[approve()]);
  add('review-patch','b','1','done',[approve([],{rejected:null})]);
  add('review-patch','c','1','done',[approve(['age'],{rejected:true}),approve(['age'],{rejected:false})]);
  add('review-patch','d','1','done',[{result:{verdict:'reject',checkedCoverage:['age']}}]);
  add('review-patch','e','1','done',[approve(['age'],{rejected:true}),approve()]);
  add('review-patch','f','1','attention',[approve(['age'])]);
  add('verify','g','1','done',[approve(['age'])]);
  add('review-patch','h','1','done',[]);
  const summary=queue.summary();
  assert.equal(summary.appliedUpdates,4);assert.equal(summary.updatedCards,3);assert.equal(summary.fullyReviewedCards,1);
  assert.equal(summary.artifacts,12);assert.equal(summary.completedJobs,8);
  const reader=new JobQueue(file,{readOnly:true,now:queue.now});
  try{assert.deepEqual(reader.summary(),summary);}finally{reader.close();}
});
test('investigated circuit reset starts a new failure window without erasing history',t=>{
  const {queue}=fixture(t);
  for(const id of ['a','b','c']){
    queue.enqueue(spec('facts',id));const job=queue.claim('search','worker');queue.fail(job.id,job.token,'search','HTTP 429 quota');
  }
  assert.equal(queue.circuit().open,true);queue.resetCircuit('Provider limit investigated; resume a bounded probe.');
  for(const id of ['d','e']){
    queue.enqueue(spec('facts',id));const job=queue.claim('search','worker');queue.fail(job.id,job.token,'search','HTTP 429 quota');
    assert.equal(queue.circuit().open,false);
  }
  queue.enqueue(spec('facts','f'));const last=queue.claim('search','worker');queue.fail(last.id,last.token,'search','HTTP 429 quota');
  assert.equal(queue.circuit().open,true);
  assert.equal(queue.db.prepare("SELECT count(*) AS n FROM events WHERE kind='classified-failure'").get().n,6);
});
test('claims reserve one card across roles and reject wrong capabilities',t=>{
  const {queue}=fixture(t);queue.enqueue(spec());queue.enqueue(spec('verify','card','candidate'));
  const job=queue.claim('search','researcher');assert.equal(queue.claim('verify','verifier'),null);
  assert.throws(()=>queue.finish(job.id,job.token,'verify',{}),/wrong-role lease/);
  assert.throws(()=>queue.finish(job.id,'wrong','search',{}),/wrong-role lease/);
  queue.finish(job.id,job.token,'search',{ok:true});
  assert.ok(queue.claim('verify','verifier'));assert.equal(queue.claim('search','second'),null);
});
test('independent processes cannot claim the same task',t=>{
  const {queue,file}=fixture(t);queue.enqueue(spec());
  const run=spawnSync(process.execPath,['--input-type=module','-e',
    `import {JobQueue} from ${JSON.stringify(new URL('./jobs.mjs',import.meta.url).href)};
     const q=new JobQueue(${JSON.stringify(file)},{now:()=>"2026-10-02T08:00:00.000Z"});console.log(JSON.stringify(q.claim('search','other-process')));q.close();`],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.ok(JSON.parse(run.stdout));assert.equal(queue.claim('search','main-process'),null);
});
test('expired leases retry with backoff and stop after three failures',t=>{
  const {queue,time}=fixture(t);queue.enqueue(spec());
  const first=queue.claim('search','one',{leaseMs:1000});time('2026-10-02T08:00:02.000Z');
  assert.equal(queue.claim('search','two'),null);assert.equal(queue.get(first.id).state,'retry');
  assert.throws(()=>queue.finish(first.id,first.token,'search',{}),/lease/);
  time('2026-10-02T09:01:00.000Z');const second=queue.claim('search','two');queue.fail(second.id,second.token,'search','network');
  time('2026-10-02T12:00:00.000Z');const third=queue.claim('search','three');queue.fail(third.id,third.token,'search','network');
  assert.equal(queue.get(first.id).state,'attention');assert.equal(queue.claim('search','four'),null);
});
test('new revisions supersede stale leased results',t=>{
  const {queue}=fixture(t);queue.reconcile([spec()]);const old=queue.claim('search','one');
  queue.reconcile([spec('search','card','v2')]);assert.equal(queue.get(old.id).state,'superseded');
  assert.throws(()=>queue.finish(old.id,old.token,'search',{}),/lease/);
  assert.equal(queue.claim('search','two').input_revision,'v2');
});
test('reconciliation restores an unstarted exact revision but never resets an attempted job',t=>{
  const {queue}=fixture(t);const original=queue.reconcile([spec()])[0];
  queue.reconcile([]);assert.equal(queue.get(original.id).state,'superseded');
  const restored=queue.reconcile([spec()])[0];
  assert.equal(restored.id,original.id);assert.equal(restored.state,'ready');assert.equal(restored.attempt,0);
  const started=queue.claim('search','one');queue.reconcile([]);
  const attempted=queue.reconcile([spec()])[0];
  assert.equal(attempted.id,started.id);assert.equal(attempted.state,'superseded');assert.equal(attempted.attempt,1);
  assert.equal(queue.claim('search','two'),null);
});
test('backpressure holds ordinary discovery but allows urgent checks',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('search','ordinary'));
  queue.enqueue(spec('facts','urgent','v1',120));queue.enqueue(spec('verify','other'));
  const job=queue.claim('search','worker',{backpressure:1});assert.equal(job.card_id,'urgent');
  queue.finish(job.id,job.token,'search',{});assert.equal(queue.claim('search','worker',{backpressure:1}),null);
});
test('facts re-checks wait only for double backlog unless urgent; discovery waits for single backlog',t=>{
  const {queue}=fixture(t);
  queue.enqueue(spec('facts','soft','v1',85));queue.enqueue(spec('search','plain','v1',85));
  queue.enqueue(spec('verify','b1'));
  assert.equal(queue.claim('search','w',{backpressure:1}).card_id,'soft');
  queue.enqueue(spec('facts','soft2','v1',85));queue.enqueue(spec('verify','b2'));
  assert.equal(queue.claim('search','w',{backpressure:1}),null);
  queue.enqueue(spec('facts','alarm','v1',400));
  assert.equal(queue.claim('search','w',{backpressure:1}).card_id,'alarm');
});
test('waiting QA rows are no backlog: held QA does not stop fact checks',t=>{
  const {queue}=fixture(t);
  for(const card of ['q1','q2','q3'])queue.enqueue(spec('qa',card));
  queue.enqueue(spec('facts','soft','v1',85));
  assert.equal(queue.claim('search','w',{backpressure:1}).card_id,'soft');
});
test('artifacts and outbox survive reopening; followups are ready immediately',t=>{
  const {queue,directory,file}=fixture(t);queue.enqueue(spec());const job=queue.claim('search','one');
  const result=queue.finish(job.id,job.token,'search',{found:true},{writes:[{file:'editorial/external-candidates/card.json',data:{found:true}}],
    followups:[spec('verify','card','candidate')]});
  const reopened=new JobQueue(file);try{
    assert.ok(reopened.claim('verify','two'));assert.equal(reopened.summary().pendingWrites,2);
    reopened.flush(directory);assert.equal(reopened.summary().pendingWrites,0);
    assert.equal(reopened.db.prepare('SELECT count(*) AS count FROM outbox').get().count,0,'delivered writes are not kept');
    const artifact=JSON.parse(fs.readFileSync(path.join(directory,'editorial/agent-artifacts',result.artifact+'.json'),'utf8'));
    assert.equal(digest(artifact),result.artifact);assert.equal(artifact.role,'search');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory,'editorial/external-candidates/card.json'),'utf8')),{found:true});
  }finally{reopened.close();}
});
test('outbox rejects arbitrary filesystem paths and immutable overwrites',t=>{
  const {queue,directory}=fixture(t);queue.enqueue(spec());const job=queue.claim('search','one');
  queue.finish(job.id,job.token,'search',{}, {writes:[{file:'../private.json',data:{}}]});
  assert.throws(()=>queue.flush(directory),/Unsafe outbox path/);assert.equal(fs.existsSync(path.join(directory,'../private.json')),false);
});
test('transaction failure does not lose job or partially approve it',t=>{
  const {queue}=fixture(t);queue.enqueue(spec());const job=queue.claim('search','one');
  assert.throws(()=>queue.transaction(()=>{queue.finish(job.id,job.token,'search',{});throw Error('rollback');}),/rollback/);
  assert.equal(queue.get(job.id).state,'leased');assert.equal(queue.summary().artifacts,0);
});
test('QA, patch approval and release reserve a global publication boundary',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('qa','a'));queue.enqueue(spec('review-patch','b'));queue.enqueue(spec('release','catalogue'));queue.enqueue(spec('search','c'));
  const qa=queue.claim('qa','tester');assert.equal(queue.claim('verify','reviewer'),null);assert.equal(queue.claim('release','operator'),null);
  queue.finish(qa.id,qa.token,'qa',{});const release=queue.claim('release','operator');assert.ok(release);
  assert.equal(queue.claim('search','researcher'),null);queue.finish(release.id,release.token,'release',{});assert.ok(queue.claim('search','researcher'));
});
test('a rejected patch review is not counted as an applied update',t=>{
  const {queue}=fixture(t);queue.enqueue(spec('review-patch','a'));const rejected=queue.claim('verify','reviewer');
  queue.finish(rejected.id,rejected.token,'verify',{verdict:'reject'});assert.equal(queue.summary().appliedUpdates,0);
  queue.enqueue(spec('review-patch','b'));const approved=queue.claim('verify','reviewer');
  queue.finish(approved.id,approved.token,'verify',{verdict:'approve'});assert.equal(queue.summary().appliedUpdates,1);
});
test('repeat approvals of one card are distinct updates but one updated card',t=>{
  const {queue}=fixture(t);
  for(const revision of ['v1','v2']){
    queue.enqueue(spec('review-patch','a',revision));const job=queue.claim('verify','reviewer');
    queue.finish(job.id,job.token,'verify',{verdict:'approve'});
  }
  assert.equal(queue.summary().appliedUpdates,2);assert.equal(queue.summary().updatedCards,1);
  assert.equal(queue.summary().fullyReviewedCards,0);
});
test('systemic failures stop new model claims; one blocked venue does not stop the system',t=>{
  const {queue}=fixture(t);
  for(const id of ['a','b','c']){
    queue.enqueue(spec('facts',id));const job=queue.claim('search','worker');
    queue.fail(job.id,job.token,'search','Invalid field value type: notes');
  }
  assert.equal(queue.circuit().open,true);queue.enqueue(spec('facts','d'));
  assert.equal(queue.claim('search','worker'),null);queue.enqueue(spec('qa','catalogue'));assert.ok(queue.claim('qa','qa'));
  assert.throws(()=>queue.resetCircuit(''),/investigation/);
  queue.resetCircuit('Fixed notes normalization and added regression tests.');assert.ok(queue.claim('search','worker'));
});
test('a provider outage returns the attempt and retries soon; any other failure still counts',t=>{
  const {queue,time}=fixture(t);queue.enqueue(spec('facts','a','v1',2));queue.enqueue(spec('facts','b','v1',1));
  const limited=queue.claim('search','w');assert.equal(limited.attempt,1);
  const released=queue.releaseUncounted(limited.id,limited.token,'search',"You've hit your limit · usage limit resets 7pm");
  assert.equal(released.attempt,0);assert.equal(released.state,'retry');assert.equal(released.token,null);assert.match(released.error,/limit/);
  assert.equal(queue.db.prepare("SELECT count(*) AS n FROM events WHERE job_id=? AND kind='released-uncounted'").get(limited.id).n,1);
  // The other card goes first; the released one waits out its short delay and is claimed again with a fresh first attempt.
  const other=queue.claim('search','w');assert.equal(other.card_id,'b');
  queue.fail(other.id,other.token,'search','Invalid field value type: notes');
  assert.equal(queue.get(other.id).attempt,1);assert.equal(queue.get(other.id).state,'retry');
  assert.equal(queue.claim('search','w'),null);
  time('2026-10-02T08:11:00.000Z');const again=queue.claim('search','w');
  assert.equal(again.id,limited.id);assert.equal(again.attempt,1);
  // The outage also keeps a job on its third claim out of attention.
  queue.db.prepare('UPDATE jobs SET attempt=3 WHERE id=?').run(again.id);
  assert.equal(queue.releaseUncounted(again.id,again.token,'search','HTTP 401 unauthorized').state,'retry');
  assert.equal(queue.get(again.id).attempt,2);
});
test('only a provider failure is released, only with a live lease, and a job that keeps meeting one starts to count',t=>{
  const {queue,time}=fixture(t);queue.enqueue(spec('facts','a'));
  const job=queue.claim('search','w');
  assert.throws(()=>queue.releaseUncounted(job.id,job.token,'search','Invalid field value type: notes'),/Only a provider failure/);
  assert.throws(()=>queue.releaseUncounted(job.id,'wrong','search','HTTP 429 quota'),/lease/);
  assert.throws(()=>queue.releaseUncounted(job.id,job.token,'verify','HTTP 429 quota'),/lease/);
  assert.equal(queue.get(job.id).attempt,1);assert.equal(queue.get(job.id).state,'leased');
  let current=job;
  for(let i=0;i<10;i++){
    queue.releaseUncounted(current.id,current.token,'search','HTTP 429 quota');
    assert.equal(queue.get(job.id).attempt,0);time(`2026-10-02T${String(9+i).padStart(2,'0')}:00:00.000Z`);current=queue.claim('search','w');
  }
  queue.releaseUncounted(current.id,current.token,'search','HTTP 429 quota');
  assert.equal(queue.get(job.id).attempt,1);assert.match(queue.get(job.id).error,/429/);
  assert.equal(queue.db.prepare("SELECT count(*) AS n FROM events WHERE job_id=? AND kind='released-uncounted'").get(job.id).n,10);
});
test('released provider failures are still classified, so the circuit breaker keeps working',t=>{
  const {queue}=fixture(t);
  for(const id of ['a','b','c']){
    queue.enqueue(spec('facts',id));const job=queue.claim('search','worker');queue.releaseUncounted(job.id,job.token,'search','HTTP 429 quota');
    assert.equal(queue.get(job.id).attempt,0);
  }
  assert.equal(queue.circuit().open,true);assert.equal(queue.circuit().category,'provider-limit');
});
