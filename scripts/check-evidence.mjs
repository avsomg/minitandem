// Inspect the actual commits leaving this checkout, including files that disappear again before the tip.
// Run from the project root with the last published SHA and the proposed SHA.
import {execFileSync} from 'node:child_process';
import {privateEvidence} from './scan-public.mjs';
import {trackedPrivateFiles} from '../editorial/public-audit.mjs';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:64_000_000});
const [base,tip]=process.argv.slice(2);
for(const sha of [base,tip])if(!/^[0-9a-f]{40}$/.test(sha))throw Error('Expected two full commit IDs');
git('merge-base','--is-ancestor',base,tip);
const commits=git('rev-list',base+'..'+tip).trim().split('\n').filter(Boolean);
if(!commits.length)throw Error('No new commits');
for(const sha of commits){
  const files=git('ls-tree','--name-only','-r','-z',sha).split('\0').filter(Boolean);
  if(trackedPrivateFiles('.',files).length)throw Error('Tracked private state in '+sha);
  const changed=git('diff-tree','--root','-m','--no-commit-id','--name-only','--no-renames','--diff-filter=ACMT','-r','-z',sha).split('\0').filter(Boolean);
  for(const file of new Set(changed)){
    const content=git('show',sha+':'+file);
    if(privateEvidence(file,content))throw Error('Private evidence in '+sha);
  }
}
console.log('Checked '+commits.length+' outgoing commit(s) through '+tip);
