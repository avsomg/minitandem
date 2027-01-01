// What people do with stored visit signals (visit-watch.mjs): count them and mark one as reviewed. Kept apart from the detector, so that
// the cycle and the reports do not load it, and so that a change here does not start new visit baselines.
import fs from 'node:fs';
import path from 'node:path';
import {takeProcessLock} from './process-lock.mjs';

export const VISIT_FIELDS=['booking','deadline','commitment','trial','singleVisit','checkPlaces'].map(key=>'practical.'+key);
export const VISIT_REASONS=['card-updated','no-card-change','other-offer','recognition-error'];
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

/**
 * Counts of unreviewed signals in one monitor state file. Read only, never throws, and returns numbers and field names only.
 * {state:'absent'} and {state:'invalid'} carry no counts: an unreadable state is not "nothing pending".
 */
export function visitStatus(file){
  try{
    const state=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!object(state)||!object(state.sources))return {state:'invalid'};
    const byField={};let pending=0,sources=0;
    for(const entry of Object.values(state.sources)){
      if(!object(entry))return {state:'invalid'};
      if(entry.visit===undefined)continue;
      const held=object(entry.visit)?entry.visit.pending??{}:null;
      if(!object(held))return {state:'invalid'};
      const signals=Object.entries(held);
      if(signals.some(([field,signal])=>!VISIT_FIELDS.includes(field)||signal?.field!==field))return {state:'invalid'};
      for(const [field] of signals)byField[field]=(byField[field]??0)+1;
      pending+=signals.length;if(signals.length)sources++;
    }
    return {state:'ok',pending,sources,byField};
  }catch(error){return {state:error.code==='ENOENT'?'absent':'invalid'};}
}

/** A person has read the page: drops exactly this signal. An id that has since changed is refused. Approves and changes no card. */
export function markVisitReviewed(state,id,reason,now=new Date().toISOString()){
  if(!VISIT_REASONS.includes(reason))throw Error(`a visit review requires --reason=${VISIT_REASONS.join('|')}`);
  for(const entry of Object.values(state.sources??{})){
    const signal=Object.values(entry?.visit?.pending??{}).find(item=>item.id===id);
    if(!signal)continue;
    delete entry.visit.pending[signal.field];
    entry.visit.lastReview={id,at:now,reason};
    return signal;
  }
  throw Error('Open visit signal not found');
}

/**
 * markVisitReviewed on <base>/monitor-state.json under the cycle lock, so that no cycle reads or writes the state meanwhile. A monitor
 * started by hand takes no lock: the file is compared again just before it is replaced, which narrows that race but does not close it.
 * beforeWrite is for tests.
 */
export function reviewVisitSignal({base,id,reason,now,beforeWrite}){
  const directory=path.join(base,'workflow-state','cycle');
  const lock=takeProcessLock(path.join(directory,'cycle.lock'),{legacyDirectory:path.join(directory,'lock')});
  if(!lock.ok)throw Error('The cycle lock is held; nothing was changed. Run this again when the cycle has finished.');
  const file=path.join(base,'monitor-state.json'),temp=`${file}.tmp-review-${process.pid}`;
  try{
    const raw=fs.readFileSync(file,'utf8'),state=JSON.parse(raw);
    const signal=markVisitReviewed(state,id,reason,now);
    fs.writeFileSync(temp,JSON.stringify(state,null,2)+'\n',{mode:0o600});
    beforeWrite?.();
    if(fs.readFileSync(file,'utf8')!==raw)throw Error('The monitor state changed meanwhile; nothing was changed. List the signals again.');
    fs.renameSync(temp,file);
    return signal;
  }finally{fs.rmSync(temp,{force:true});lock.release();}
}
