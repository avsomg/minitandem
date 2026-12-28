// agent-run.test.mjs must not change the repository: the other test files run at the same time and read the same data files. Until
// 25 December 2026 one of its tests started the real QA run, which rewrote data-reviewed.js and other files under them.
// The check runs the test file in a temporary copy, so files written meanwhile by anything else cannot confuse it. It compares change times
// as well as names, because a rewrite with the same bytes is just as harmful to a parallel reader and git status does not show it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here);
const MARKER='qa-compile-started';
function copyRepository(t){
  const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-isolation-'))),copy=path.join(base,'repository');
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  // The files of the two code directories are all that the runner and its tests read; the private folders of the owner's machine stay out.
  for(const [from,to] of [[root,copy],[here,path.join(copy,'editorial')]]){
    fs.mkdirSync(to,{recursive:true});
    for(const entry of fs.readdirSync(from,{withFileTypes:true}))
      if(entry.isFile()&&/\.(mjs|js|json|html|css|md)$/.test(entry.name))
        fs.copyFileSync(path.join(from,entry.name),path.join(to,entry.name),fs.constants.COPYFILE_FICLONE);
  }
  fs.symlinkSync(path.join(here,'node_modules'),path.join(copy,'editorial','node_modules'));
  // QA starts with this script. On a clean clone the real one stops before it writes anything, so here it always leaves a trace.
  fs.writeFileSync(path.join(copy,'editorial','compile-review.mjs'),
    `import fs from 'node:fs';fs.writeFileSync(new URL('../${MARKER}',import.meta.url),'');process.exit(1);\n`);
  return {base,copy};
}
function fileState(directory){
  const files={};
  for(const entry of fs.readdirSync(directory,{withFileTypes:true,recursive:true})){
    const file=path.join(entry.parentPath,entry.name),stat=fs.lstatSync(file,{bigint:true});
    // A directory counts by its name only; its entries are compared themselves.
    files[path.relative(directory,file)]=entry.isDirectory()?'directory':`${stat.ino} ${stat.size} ${stat.ctimeNs}`;
  }
  return files;
}
function node(copy,args){
  const env={...process.env};delete env.NODE_TEST_CONTEXT;// otherwise the inner test run would report to this one and be skipped
  return spawnSync(process.execPath,args,{cwd:copy,env,encoding:'utf8',maxBuffer:12000000});
}
test('running agent-run.test.mjs changes no repository file',t=>{
  const {copy}=copyRepository(t),before=fileState(copy);
  const run=node(copy,['--test','--test-reporter=tap','editorial/agent-run.test.mjs']);
  assert.equal(run.status,0,run.stdout+run.stderr);assert.match(run.stdout,/^# pass [1-9]/m);
  assert.deepEqual(fileState(copy),before);
});
test('without a stand-in runJobs still starts the real QA run, and the check above would see it',t=>{
  const {base,copy}=copyRepository(t),before=fileState(copy);
  const script=`import {JobQueue} from './editorial/jobs.mjs';import {runJobs} from './editorial/agent-run.mjs';
    const [file,reportFile]=process.argv.slice(1),queue=new JobQueue(file);
    queue.enqueue({kind:'qa',cardId:'catalogue',inputRevision:'qa'});
    const {results}=await runJobs({queue,role:'qa',limit:1,syncImpl:()=>{},reportFile});
    queue.close();console.log(JSON.stringify(results));`;
  const run=node(copy,['--input-type=module','-e',script,path.join(base,'jobs.sqlite'),path.join(base,'report.json')]);
  assert.equal(run.status,0,run.stderr);
  assert.match(JSON.parse(run.stdout)[0].error,/compile-review\.mjs/);
  const after=fileState(copy);
  assert.deepEqual(Object.keys(after).filter(file=>after[file]!==before[file]),[MARKER]);
});
test('a change of calendar-series.json while a model works stops the commit; the same run without a change commits',t=>{
  const {base,copy}=copyRepository(t);
  const script=`import fs from 'node:fs';import {JobQueue} from './editorial/jobs.mjs';import {runJobs} from './editorial/agent-run.mjs';
    const [directory,change]=process.argv.slice(1),queue=new JobQueue(directory+'/'+change+'.sqlite'),file='editorial/calendar-series.json';let commits=0;
    queue.enqueue({kind:'verify-facts',cardId:'card',inputRevision:'one',payload:{card:{id:'card'},bundle:{claims:[]}}});
    const {results}=await runJobs({queue,role:'verify',limit:1,syncImpl:()=>{},reportFile:directory+'/report.json',prepareImpl:async job=>({...job,payload:{...job.payload,preparedEvidence:[]}}),
      worker:async()=>{if(change==='yes'){const registry=JSON.parse(fs.readFileSync(file,'utf8'));registry.links.pop();fs.writeFileSync(file,JSON.stringify(registry));}return {result:{verdicts:[]},usage:{}};},
      commitImpl:()=>{commits++;return {};}});
    queue.close();console.log(JSON.stringify({commits,error:results[0].error||null}));`;
  const run=change=>{const result=node(copy,['--input-type=module','-e',script,base,change]);assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);};
  assert.deepEqual(run('no'),{commits:1,error:null});
  const changed=run('yes');assert.equal(changed.commits,0);assert.match(changed.error,/Editorial runtime changed/);
});
