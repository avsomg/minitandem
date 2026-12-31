import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadCatalog} from './quality.mjs';
import {digest} from './jobs.mjs';
import {validateDraft,validateFullReview,applyDraftRecord} from './workflow.mjs';
import {fullReviewFields} from './field-contract.mjs';
import {draftAccessParts} from './open-access.mjs';
import {CONDITION_KEYS} from './visit-conditions.mjs';
import {publicApprovedUpdates,approvalSummary} from './catalogue-journal.mjs';
import {JOURNAL_FILE,present,verifyPublicApprovals,assertJournalNotShorter,writeApprovals} from './approval-manifest.mjs';
import {PROJECT_ID} from './project-id.mjs';

// The English base in data.js already holds everything the old deep-review receipts and the old update journal contributed
// (migration/rebase-manifest.json lists them per card). This compiles only the journal of approvals made on top of that base.
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.dirname(here);
const PRIVATE_DIRS=['agent-artifacts','correction-versions'];
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));

// Every journal entry carries what is needed to apply and check it: the approved draft, the base record, the verifier's
// approval summary and the digests of the approval artifact and of the applied record. verifyJournal checks that, and each entry against
// the private agent artifacts and frozen records; a missing or different file fails. The journal and those files are private: compileReview
// below never accepts a journal without them, and a clean clone (CI, Docker) has the approval manifest instead (approval-manifest.mjs).
export function verifyJournal(updates,{currentIds,privateRoot=here,publicOnly=false}={}){
  assert.equal(updates.schema,1);assert.equal(updates.project,PROJECT_ID);assert.ok(Array.isArray(updates.updates));
  const privateAvailable=PRIVATE_DIRS.every(dir=>fs.existsSync(path.join(privateRoot,dir)));
  if(!privateAvailable&&!publicOnly&&updates.updates.length)
    throw Error('Private approval artifacts are missing ('+PRIVATE_DIRS.map(d=>'editorial/'+d).join(', ')+'); only a --public build may skip the cross-check');
  for(const update of updates.updates){
    assert.match(update.approvalArtifact,/^[a-f0-9]{64}$/);
    assert.match(update.appliedRecordRevision,/^[a-f0-9]{64}$/);
    const approval=update.approval;
    assert.ok(approval,`Journal entry ${update.jobId} lacks its approval summary`);
    assert.equal(approval.role,'verify');assert.equal(approval.verdict,'approve');
    assert.equal(approval.draftHash,digest(update.draft),'Approval does not match the draft');
    assert.equal(digest(update.baseRecord),update.cardRevision,'Approved base revision mismatch');
    assert.ok(currentIds.has(update.draft.cardId),'Unknown approved card');
    validateDraft(update.draft,update.baseRecord,{historical:true});
    const changed=['research.findings','research.remaining',...Object.keys(update.draft.patch),
      ...Object.keys(update.draft.practicalPatch||{}).map(k=>'practical.'+k),...(update.draft.warnings?['practical.warnings']:[]),...draftAccessParts(update.draft)];
    assert.ok(changed.every(field=>approval.checkedFields?.includes(field)),'Approval omits changed fields');
    if(update.draft.practicalPatch?.openAccess)assert.ok(approval.approvedBindings?.includes('practical.openAccess'),'Access fact lacks binding approval');
    for(const key of CONDITION_KEYS)if(Object.hasOwn(update.draft.practicalPatch||{},key))
      assert.ok(approval.approvedBindings?.includes('practical.'+key),'Visit condition lacks binding approval: '+key);
    if(update.draft.reviewCoverage){
      validateFullReview(update.draft,update.baseRecord,{date:update.approvedOn});
      assert.ok(fullReviewFields(update.baseRecord).every(field=>approval.checkedCoverage?.includes(field)),'Full review lacks independent coverage approval');
      assert.ok(approval.approvedBindings?.includes('review.coverage'),'Full review lacks coverage binding approval');
    }
    const applied=applyDraftRecord(update.baseRecord,update.draft,update.approvedOn);
    assert.equal(digest(applied),update.appliedRecordRevision,'Applied snapshot differs from approved patch');
    assert.deepEqual(applied.research,update.research);
    if(privateAvailable){
      const artifact=readJson(path.join(privateRoot,'agent-artifacts',update.approvalArtifact+'.json'));
      assert.equal(digest(artifact),update.approvalArtifact);assert.equal(artifact.project,PROJECT_ID);
      assert.equal(artifact.jobId,update.jobId);
      assert.deepEqual(approvalSummary(artifact.role,artifact.result),approval,'Journal approval differs from the private approval artifact');
      const frozen=readJson(path.join(privateRoot,'correction-versions',update.appliedRecordRevision+'.json'));
      assert.equal(digest(frozen),update.appliedRecordRevision);
      assert.deepEqual(frozen,applied,'Frozen applied record differs from the journal');
    }
  }
  return {privateCrossCheck:privateAvailable?'checked':updates.updates.length?'skipped: no private approval artifacts in this checkout':'nothing to check'};
}

// A checkout is either private (the journal and all of its evidence) or public (none of it). Anything in between fails, with and
// without --public. Only the private build writes data-reviewed.js and the manifest; the public one checks them and writes nothing.
const EVIDENCE=[...PRIVATE_DIRS,'external-review-receipts.json','family-venues-visitor-check-2026-09-27.json'];
export function compileReview({base=root,publicOnly=false,currentIds=()=>new Set(loadCatalog({base}).ACTIVITIES.map(a=>a.id))}={}){
  const editorial=path.join(base,'editorial'),journalFile=path.join(base,JOURNAL_FILE);
  const found=EVIDENCE.filter(name=>present(path.join(editorial,name))),missing=EVIDENCE.filter(name=>!found.includes(name));
  const names=list=>list.map(name=>'editorial/'+name).join(', ');
  if(!present(journalFile)){
    if(found.length)throw Error(`The private approval journal is missing (${JOURNAL_FILE}), but this checkout holds private evidence (${names(found)}); restore the journal`);
    if(!publicOnly)throw Error(`The private approval journal is missing (${JOURNAL_FILE}); only a --public build may use the approval manifest instead`);
    const {manifest,updates}=verifyPublicApprovals(base);
    return {journalUpdates:manifest.updates,applied:updates.length,superseded:manifest.updates-updates.length,
      privateCrossCheck:'skipped: no private approval journal in this checkout; the approval manifest and the digest of data-reviewed.js were checked'};
  }
  if(missing.length)throw Error(`The approval journal is here without its private evidence (${names(missing)}); restore the evidence or remove the journal from this checkout`);
  const journal=readJson(journalFile);
  const {privateCrossCheck}=verifyJournal(journal,{currentIds:currentIds(),privateRoot:editorial});
  assertJournalNotShorter(journal,base);
  const approved=publicApprovedUpdates(journal);
  writeApprovals(journal,approved,base);
  return {journalUpdates:journal.updates.length,applied:approved.length,superseded:journal.updates.length-approved.length,privateCrossCheck};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(compileReview({publicOnly:process.argv.includes('--public')}),null,2));
