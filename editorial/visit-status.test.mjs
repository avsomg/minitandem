// Counting and acknowledging stored visit signals, on invented state in a temporary folder only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {visitStatus,reviewVisitSignal} from './visit-status.mjs';
import {runCycle,acquireLock} from './cycle.mjs';
import {PROJECT_ID} from './project-id.mjs';

const signal=(id,field)=>({id,field,cardIds:['card-a'],before:{values:[true]},after:{values:[false]}});
const state=()=>({schema:1,queue:[{id:'task-1',status:'open'}],sources:{
  one:{visit:{pending:{'practical.booking':signal('visit-one-a','practical.booking'),'practical.trial':signal('visit-one-b','practical.trial')}}},
  two:{visit:{pending:{'practical.booking':signal('visit-two-a','practical.booking')}}},
  quiet:{visit:{pending:{}}},calendar:{hash:'x'}}});
const counts={state:'ok',pending:3,sources:2,byField:{'practical.booking':2,'practical.trial':1}};
function folder(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-visit-')),file=path.join(base,'monitor-state.json');
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const write=value=>fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
  return {base,file,write,read:()=>JSON.parse(fs.readFileSync(file,'utf8'))};
}

test('the summary holds counts only; an absent or invalid state is not reported as nothing pending',t=>{
  const f=folder(t);
  assert.deepEqual(visitStatus(f.file),{state:'absent'});
  for(const bad of ['{',null,[],{},{sources:[]},{sources:{one:null}},{sources:{one:{visit:'x'}}},{sources:{one:{visit:{pending:[]}}}},
    {sources:{one:{visit:{pending:{'free text':{}}}}}},{sources:{one:{visit:{pending:{'practical.trial':null}}}}}]){
    f.write(bad);assert.deepEqual(visitStatus(f.file),{state:'invalid'},JSON.stringify(bad));
  }
  f.write(state());
  const before=fs.readFileSync(f.file,'utf8');
  assert.deepEqual(visitStatus(f.file),counts);
  assert.equal(fs.readFileSync(f.file,'utf8'),before);
  f.write({schema:1,sources:{}});
  assert.deepEqual(visitStatus(f.file),{state:'ok',pending:0,sources:0,byField:{}});
});

test('a review removes one current signal, stores a code and leaves the tasks alone',t=>{
  const f=folder(t);f.write(state());
  const review=(id,reason='card-updated',more={})=>reviewVisitSignal({base:f.base,id,reason,now:'2099-01-01T00:00:00.000Z',...more});
  const untouched=fs.readFileSync(f.file,'utf8');
  assert.throws(()=>review('visit-old'),/not found/);
  assert.throws(()=>review('visit-one-a','some private remark'),/--reason/);
  assert.throws(()=>review(undefined),/not found/);
  assert.equal(fs.readFileSync(f.file,'utf8'),untouched);
  assert.equal(review('visit-one-a').field,'practical.booking');
  const saved=f.read();
  assert.deepEqual(saved.sources.one.visit.lastReview,{id:'visit-one-a',at:'2099-01-01T00:00:00.000Z',reason:'card-updated'});
  assert.deepEqual(Object.keys(saved.sources.one.visit.pending),['practical.trial']);
  assert.deepEqual(saved.queue,state().queue);
  assert.equal(visitStatus(f.file).pending,2);
  assert.throws(()=>review('visit-one-a'),/not found/);
  assert.deepEqual(fs.readdirSync(f.base).sort(),['monitor-state.json','workflow-state']);
  assert.deepEqual(fs.readdirSync(path.join(f.base,'workflow-state','cycle')),[],'the lock is released, also after a refusal');
});

test('a review is refused while the cycle lock is held, and when the state changes under it',t=>{
  const f=folder(t);f.write(state());
  const run=more=>reviewVisitSignal({base:f.base,id:'visit-one-a',reason:'no-card-change',...more});
  const untouched=fs.readFileSync(f.file,'utf8'),release=acquireLock(path.join(f.base,'workflow-state','cycle'));
  assert.throws(()=>run(),/lock is held/);
  assert.equal(fs.readFileSync(f.file,'utf8'),untouched);
  release();
  const newer={...state(),lastRun:'2099-01-02T00:00:00.000Z'};
  assert.throws(()=>run({beforeWrite:()=>f.write(newer)}),/changed meanwhile/);
  assert.deepEqual(f.read(),newer,'the other write is kept');
  assert.equal(fs.readdirSync(f.base).some(name=>name.includes('.tmp')),false);
});

test('every cycle record carries the current counts, and they change no decision',t=>{
  const f=folder(t),base=path.join(f.base,'editorial'),home=path.join(f.base,'home'),file=path.join(base,'monitor-state.json');
  fs.mkdirSync(base);
  fs.writeFileSync(path.join(base,'cycle-policy.json'),JSON.stringify({schema:1,project:PROJECT_ID,limitPerRun:1,maxJobsPerDay:1,
    leadRoles:['search'],dailyAfterHour:6,codexAutomationIds:[]}));
  const latest=()=>JSON.parse(fs.readFileSync(path.join(base,'workflow-state','cycle','latest.json'),'utf8'));
  const cycle=(hour,step=()=>{})=>runCycle({base,home,now:new Date(`2026-10-13T${hour}:30:00+02:00`),notify:()=>assert.fail('no notice'),
    run:(_root,item)=>{step(item);return {code:0,seconds:0,stdout:'',stderr:''};}});
  const daily=cycle('07',step=>{if(step.label==='monitor')fs.writeFileSync(file,JSON.stringify(state()));});
  assert.equal(daily.daily,true);assert.deepEqual(daily.visitSignals,counts);assert.deepEqual(latest().visitSignals,counts);
  const ordinary=cycle('11');
  assert.equal(ordinary.daily,false);assert.deepEqual(ordinary.visitSignals,counts);
  fs.writeFileSync(path.join(base,'cycle.pause'),'');
  assert.deepEqual(cycle('12').visitSignals,counts);assert.deepEqual(latest().visitSignals,counts);
  fs.rmSync(path.join(base,'cycle.pause'));
  const release=acquireLock(path.join(base,'workflow-state','cycle'));
  assert.deepEqual(cycle('13').visitSignals,counts);assert.match(latest().skipped,/still running/);
  release();
  fs.writeFileSync(file,'{');
  const broken=cycle('15');
  assert.deepEqual([broken.visitSignals,broken.failedSteps],[{state:'invalid'},[]]);
});
