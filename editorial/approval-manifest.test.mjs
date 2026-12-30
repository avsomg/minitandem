// The private journal, its public form and the manifest that binds them, on one invented card in temporary folders. No file of this
// checkout is read as data, so the tests run the same with and without the private journal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {JobQueue,digest} from './jobs.mjs';
import {snapshot} from './evidence.mjs';
import {applyDraftRecord,commitResult,registerCaptured} from './workflow.mjs';
import {approvalSummary} from './catalogue-journal.mjs';
import {compileReview} from './compile-review.mjs';
import {JOURNAL_FILE,MANIFEST_FILE,RUNTIME_FILE,emptyJournal,parseManifest,parseRuntime,renderRuntime} from './approval-manifest.mjs';
import {PROJECT_ID} from './project-id.mjs';
import {root} from './quality.mjs';

const MARKER='PRIVATE-PAGE-TEXT',DAY='2026-10-02',URL_='https://example.org/course';
const RECEIPTS='editorial/external-review-receipts.json',VISITOR='editorial/family-venues-visitor-check-2026-09-27.json';
const EVIDENCE=['editorial/agent-artifacts','editorial/correction-versions',RECEIPTS,VISITOR];
const card={id:'made-course',name:'Made course',town:'Fribourg',status:'active',min:null,max:5,age:'Up to 5 years',parent:'yes',languages:[],days:[1],events:[],
  address:'Main 1',schedule:'Monday',priceKind:'unknown',price:'To be confirmed',amount:null,sources:[{url:URL_,label:'Official page'}],notes:[],contacts:[],
  practical:{},checked:'2026-09-29',reviewAfter:'2026-10-29'};
const page=snapshot({url:URL_,fetchedAt:'2026-10-02T08:00:00.000Z',text:`This exact course accepts children aged 2 to 5. ${MARKER}`});
const draft={cardId:card.id,patch:{min:2,age:'2–5 years'},findings:[{field:'Age',kind:'official',text:'Admission for ages 2–5.',url:URL_}],remaining:['The language is not established.'],
  snapshots:[page],bindings:['min','age','research.findings.0'].map(field=>({field,source:URL_,quote:'children aged 2 to 5',kind:'official',scope:'exact-card',snapshotId:page.id}))};
const approval={verdict:'approve',reason:'Checked against the source.',draftHash:digest(draft),checkedFields:['min','age','research.findings','research.remaining'],
  approvedBindings:['min','age','research.findings.0']};
const currentIds=()=>new Set([card.id]);

const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-approval-manifest-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const at=(base,name)=>path.join(base,...name.split('/'));
const readText=(base,name)=>fs.readFileSync(at(base,name),'utf8');
const writeText=(base,name,text)=>{fs.mkdirSync(path.dirname(at(base,name)),{recursive:true});fs.writeFileSync(at(base,name),text);};
const writeJson=(base,name,value)=>writeText(base,name,JSON.stringify(value,null,2)+'\n');
const remove=(base,name)=>fs.rmSync(at(base,name),{recursive:true});
const sha256=text=>createHash('sha256').update(text).digest('hex');
const outputs=base=>[RUNTIME_FILE,MANIFEST_FILE].map(name=>fs.existsSync(at(base,name))?readText(base,name):null);

// The owner's machine: the journal and all of its evidence. The first of the two updates was superseded by the second.
function privateCheckout(t){
  const base=temp(t),updates=['job-1','job-2'].map(jobId=>{
    const applied=applyDraftRecord(card,draft,DAY),artifact={project:PROJECT_ID,jobId,role:'verify',inputRevision:'test',result:approval};
    const update={jobId,editorJobId:'editor-'+jobId,approvalArtifact:digest(artifact),approval:approvalSummary('verify',approval),approvedOn:DAY,cardRevision:digest(card),
      baseRecord:card,appliedRecordRevision:digest(applied),research:applied.research,draft};
    writeJson(base,`editorial/agent-artifacts/${update.approvalArtifact}.json`,artifact);
    writeJson(base,`editorial/correction-versions/${update.appliedRecordRevision}.json`,applied);
    return update;
  });
  updates[0].supersededBy='job-2';
  writeJson(base,JOURNAL_FILE,{schema:1,project:PROJECT_ID,updates});
  writeJson(base,RECEIPTS,{});writeJson(base,VISITOR,{});
  return base;
}
// A clean clone: only the two generated files.
function publicClone(t){
  const source=privateCheckout(t);compileReview({base:source,currentIds});
  const base=temp(t);for(const name of [RUNTIME_FILE,MANIFEST_FILE])writeText(base,name,readText(source,name));
  return base;
}
const never=()=>{throw Error('The catalogue was loaded before the check');};
const publicBuild=base=>compileReview({base,publicOnly:true,currentIds:never});
// Changes the public file and makes the manifest agree with it, so that only the check of the structure can object.
function resign(base,text){
  writeText(base,RUNTIME_FILE,text);
  writeJson(base,MANIFEST_FILE,{...JSON.parse(readText(base,MANIFEST_FILE)),runtimeSha256:sha256(text)});
}

test('the private build writes the public file and a manifest of five fields without any private text',t=>{
  const base=privateCheckout(t);
  assert.deepEqual(compileReview({base,currentIds}),{journalUpdates:2,applied:1,superseded:1,privateCrossCheck:'checked'});
  const [runtime,manifest]=outputs(base);
  assert.deepEqual(JSON.parse(manifest),{schema:1,project:PROJECT_ID,updates:2,journalSha256:digest(JSON.parse(readText(base,JOURNAL_FILE))),runtimeSha256:sha256(runtime)});
  assert.ok(readText(base,JOURNAL_FILE).includes(MARKER));
  for(const text of [runtime,manifest])assert.ok(!text.includes(MARKER));
  // --public on the owner's machine checks just as much, and a second run changes nothing.
  assert.equal(compileReview({base,publicOnly:true,currentIds}).privateCrossCheck,'checked');
  assert.deepEqual(outputs(base),[runtime,manifest]);
});

test('a journal without all of its evidence fails, with --public too, and nothing is written',t=>{
  for(const publicOnly of [false,true]){
    for(const name of EVIDENCE){
      const base=privateCheckout(t);remove(base,name);
      assert.throws(()=>compileReview({base,publicOnly,currentIds}),/without its private evidence/,name);
      assert.deepEqual(outputs(base),[null,null]);
    }
    const bare=privateCheckout(t);for(const name of EVIDENCE)remove(bare,name);
    assert.throws(()=>compileReview({base:bare,publicOnly,currentIds}),/without its private evidence/);
    const gap=privateCheckout(t),[artifact]=fs.readdirSync(at(gap,EVIDENCE[0]));remove(gap,`${EVIDENCE[0]}/${artifact}`);
    assert.throws(()=>compileReview({base:gap,publicOnly,currentIds}),/ENOENT/);
    assert.deepEqual(outputs(gap),[null,null]);
  }
});

test('a failed private build leaves the previous public files alone',t=>{
  const base=privateCheckout(t);compileReview({base,currentIds});
  const before=outputs(base),journal=JSON.parse(readText(base,JOURNAL_FILE));
  journal.updates[1].draft.patch.min=3;writeJson(base,JOURNAL_FILE,journal);
  assert.throws(()=>compileReview({base,currentIds}),/does not match the draft/);
  assert.deepEqual(outputs(base),before);
});

test('private evidence without the journal blocks the build, whichever part of it is left',t=>{
  for(const kept of EVIDENCE){
    const base=privateCheckout(t);compileReview({base,currentIds});remove(base,JOURNAL_FILE);
    for(const name of EVIDENCE)if(name!==kept)remove(base,name);
    for(const publicOnly of [false,true])assert.throws(()=>compileReview({base,publicOnly,currentIds:never}),/journal is missing .* holds private evidence/,kept);
  }
});

test('a journal started anew cannot replace the published approvals',t=>{
  const base=privateCheckout(t);compileReview({base,currentIds});const before=outputs(base);
  writeJson(base,JOURNAL_FILE,{schema:1,project:PROJECT_ID,updates:[]});
  assert.throws(()=>compileReview({base,currentIds}),/holds 0 updates, .* records 2/);
  assert.deepEqual(outputs(base),before);
});

test('a clean clone checks the manifest, says what it skipped, and writes nothing',t=>{
  const base=publicClone(t),before=outputs(base),result=publicBuild(base);
  assert.equal(result.journalUpdates,2);assert.equal(result.applied,1);assert.equal(result.superseded,1);
  assert.match(result.privateCrossCheck,/^skipped: no private approval journal/);
  assert.deepEqual(outputs(base),before);
  assert.equal(fs.existsSync(at(base,JOURNAL_FILE)),false);
  assert.throws(()=>compileReview({base,currentIds:never}),/only a --public build/);
});

test('a clean clone refuses a missing, foreign or extended manifest',t=>{
  const missing=publicClone(t);remove(missing,MANIFEST_FILE);
  assert.throws(()=>publicBuild(missing),/approval-manifest\.json is missing/);
  const base=publicClone(t),text=readText(base,MANIFEST_FILE),manifest=JSON.parse(text);
  const {updates,...short}=manifest;
  for(const [bad,reason] of [[{...manifest,note:MARKER},/exactly/],[short,/exactly/],[[manifest],/exactly/],[{...manifest,schema:2},/schema or project/],
    [{...manifest,project:'another-client'},/schema or project/],[{...manifest,updates:-1},/number of updates/],[{...manifest,updates:'2'},/number of updates/],
    [{...manifest,journalSha256:MARKER},/invalid journalSha256/],[{...manifest,runtimeSha256:[manifest.runtimeSha256]},/invalid runtimeSha256/],
    [{...manifest,updates:0},/more updates than/]]){
    writeJson(base,MANIFEST_FILE,bad);assert.throws(()=>publicBuild(base),reason);
  }
  assert.throws(()=>parseManifest('{'),/not valid JSON/);
  assert.throws(()=>parseManifest(text.replace('{',`{\n  "project": "${MARKER}",`)),/exactly|generated form/,'a repeated key');
});

test('a changed data-reviewed.js is refused by its digest and never executed',t=>{
  const base=publicClone(t),text=readText(base,RUNTIME_FILE);
  writeText(base,RUNTIME_FILE,text+'globalThis.approvalManifestExecuted=true;\n');
  assert.throws(()=>publicBuild(base),/differs from the digest/);
  resign(base,text+'globalThis.approvalManifestExecuted=true;\n');
  assert.throws(()=>publicBuild(base),/not in its generated form/);
  resign(base,text.replace('window.APPROVED_UPDATES = [','window.APPROVED_UPDATES = [].concat(globalThis.approvalManifestExecuted=true),['));
  assert.throws(()=>publicBuild(base),/not in its generated form/);
  assert.equal(globalThis.approvalManifestExecuted,undefined);
});

test('a saved page or a raw journal inside data-reviewed.js is refused even when the digest agrees',t=>{
  const base=publicClone(t),[update]=parseRuntime(readText(base,RUNTIME_FILE));
  const entry={jobId:'job-2',approvalArtifact:'0'.repeat(64),approval,approvedOn:DAY,baseRecord:card,research:update.research,draft};
  for(const [updates,reason] of [
    [[{...update,draft:{...update.draft,snapshots:[page]}}],/not public: snapshots/],
    [[{...update,draft:{...update.draft,bindings:draft.bindings}}],/not public: bindings/],
    [[{...update,approval}],/not public: approval/],
    [[{...update,baseRecord:{...card,practical:{indoor:{value:true,snapshots:[page]}}}}],/private evidence: snapshots/],
    [[{...update,research:{...update.research,findings:[{...draft.findings[0],quote:MARKER}]}}],/private evidence: quote/],
    [[{...update,draft:{...update.draft,patch:{pageText:MARKER}}}],/unknown field: pageText/],
    [[{...update,draft:{...update.draft,practicalPatch:{pageText:{value:MARKER}}}}],/unknown field: pageText/],
    [[{...update,baseRecord:{...card,id:'another'}}],/malformed/],
    [[entry],/not public/],
    [{schema:1,project:PROJECT_ID,updates:[entry]},/not in its generated form/]]){
    resign(base,renderRuntime(updates));assert.throws(()=>publicBuild(base),reason);
  }
});

test('the controller never starts an empty journal in a catalogue checkout; a separate project still does',t=>{
  const approve=outputRoot=>{
    const queue=new JobQueue(path.join(outputRoot,'queue/jobs.sqlite'),{now:()=>'2026-10-02T09:00:00.000Z'});
    try{
      registerCaptured(queue,page);
      queue.enqueue({kind:'integrate',cardId:card.id,inputRevision:'v1',payload:{card,cardRevision:digest(card)}});
      const context={outputRoot,getInputs:()=>({records:[card],receipts:[],candidates:new Map(),disputes:new Map(),decisions:new Map(),corrections:new Map()})};
      const editor=queue.claim('editor','editor');commitResult(queue,{jobId:editor.id,token:editor.token,role:'editor',result:{draft}},context);
      const reviewer=queue.claim('verify','independent');
      commitResult(queue,{jobId:reviewer.id,token:reviewer.token,role:'verify',result:approval},context);
    }finally{queue.close();}
  };
  const clone=publicClone(t);
  assert.throws(()=>approve(clone),/private approval journal is missing/);
  assert.equal(fs.existsSync(at(clone,JOURNAL_FILE)),false);
  assert.equal(fs.existsSync(at(clone,'editorial/correction-versions')),false);
  const project=temp(t);approve(project);
  assert.equal(JSON.parse(readText(project,JOURNAL_FILE)).updates.length,1);
  // This checkout itself counts as the catalogue even before it has a manifest.
  assert.throws(()=>emptyJournal(root),/private approval journal is missing/);
});
