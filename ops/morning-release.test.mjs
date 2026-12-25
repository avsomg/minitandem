import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {buildReport,staleCards,translationCommands,translationsClean,nightRunning,codexUnchanged,sortChanges,runMorning,GATES,RELEASE_FILES} from './morning-release.mjs';

const translations=(de=[],fr=de,extra={})=>({translations:{de:{translated:300,stale:de.length,missing:0,unmapped:0,staleCards:de,...extra},fr:{translated:300,stale:fr.length,missing:0,unmapped:0,staleCards:fr}}});
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');

test('the build report is the JSON object after whatever the build says first',()=>{
  assert.deepEqual(buildReport('Translation note\n'+JSON.stringify(translations(['a']))).translations.de.staleCards,['a']);
  assert.throws(()=>buildReport('no report here'),/printed no report/);
  assert.throws(()=>buildReport('{"records":3}'),/no translations/);
});

test('stale cards: per language, with missing ones, and nothing that is not a card id',()=>{
  assert.deepEqual(staleCards(translations(['a','b'],['b'])),{de:['a','b'],fr:['b']});
  assert.deepEqual(staleCards(translations(['a'],[],{missing:1,missingCards:['c','a']})).de,['a','c']);
  for(const bad of ['a b','--lang=fr','x;rm -rf .','',' ','A','a,b',7,null])assert.throws(()=>staleCards(translations([bad])),/not a card id/,String(bad));
  assert.throws(()=>staleCards(translations(['a'],[],{missing:2})),/does not name them/);
  // What build.mjs really prints when nothing is stale: the count and no list (8 December 2026: the first real run stopped here).
  assert.deepEqual(staleCards({translations:{de:{translated:325,stale:0,missing:0,unmapped:0},fr:{translated:325,stale:0,missing:0,unmapped:0}}}),{de:[],fr:[]});
  assert.throws(()=>staleCards({translations:{de:{stale:2,missing:0},fr:{stale:0,missing:0}}}),/does not list stale cards for de/);
  assert.throws(()=>staleCards({translations:{de:{missing:0},fr:{stale:0,missing:0}}}),/does not list stale cards for de/);
  assert.throws(()=>staleCards({translations:{de:{stale:0,missing:0,staleCards:'a'},fr:{stale:0,missing:0}}}),/does not list stale cards for de/);
  assert.throws(()=>staleCards({translations:{de:{stale:2,missing:0,staleCards:['a']},fr:{stale:0,missing:0}}}),/counts 2 stale de cards and names 1/);
});

test('translation commands always carry the ids; an empty list is refused',()=>{
  assert.deepEqual(translationCommands('de',['a','b']),[
    ['translation/run-target.mjs','--lang=de','--ids=a,b','--parallel=3'],
    ['translation/cross-check.mjs','typesafe','--lang=de','--ids=a,b'],
    ['translation/cross-check.mjs','gpt','--lang=de','--ids=a,b'],
    ['translation/cross-check.mjs','decide','--lang=de','--ids=a,b']]);
  assert.throws(()=>translationCommands('fr',[]),/never run without --ids/);
  assert.throws(()=>translationCommands('it',['a']),/unknown language/);
});

test('clean means nothing stale and nothing missing in both languages',()=>{
  assert.equal(translationsClean(translations([])),true);
  assert.equal(translationsClean(translations([],['a'])),false);
  const missing=translations([]);missing.translations.fr.missing=1;
  assert.equal(translationsClean(missing),false);
});

test('the night run counts as working only while its process lives',()=>{
  const alive=()=>true,dead=()=>false;
  assert.equal(nightRunning({state:'running',pid:10},alive),true);
  assert.equal(nightRunning({state:'running: first card x',pid:10},alive),true);
  assert.equal(nightRunning({state:'waiting 40 min (provider)',pid:10},alive),true);
  assert.equal(nightRunning({state:'running',pid:10},dead),false);
  assert.equal(nightRunning({state:'stopped',pid:10},alive),false);
  assert.equal(nightRunning({state:'running'},alive),false);
  assert.equal(nightRunning(null,alive),false);
});

test('~/.codex/AGENTS.md passes only as the file whose hash was recorded, or when there is none',()=>{
  assert.equal(codexUnchanged(null,null),true);
  assert.equal(codexUnchanged('rules',sha('rules')),true);
  assert.equal(codexUnchanged('rules and a client name',sha('rules')),false);
  assert.equal(codexUnchanged('rules',null),false);
  assert.equal(codexUnchanged('rules',''),false);
  assert.equal(codexUnchanged('',sha('')),true);
});

test('changed files are sorted into the release and the rest',()=>{
  const sorted=sortChanges([' M data-de.js',' M editorial/agent-policy.json','?? editorial/cycle.pause',' M views.js','']);
  assert.deepEqual(sorted.release,['data-de.js','editorial/agent-policy.json']);
  assert.deepEqual(sorted.other,['?? editorial/cycle.pause','M views.js']);
  assert.ok(RELEASE_FILES.includes('data-summaries.js'));
});

// A root with its state folder, and a run() that records every command and answers from a script.
function fixture(t,{builds=[translations([])],fail=()=>false,agents=null,recorded=null,night=null,status=' M data-de.js\n?? editorial/cycle.pause\n'}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'morning-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const translationDir=path.join(root,'translation-pipeline');
  fs.mkdirSync(path.join(translationDir,'translation'),{recursive:true});fs.writeFileSync(path.join(translationDir,'translation','run-target.mjs'),'');
  fs.mkdirSync(path.join(root,'editorial','workflow-state','night'),{recursive:true});
  if(night)fs.writeFileSync(path.join(root,'editorial','workflow-state','night','latest.json'),JSON.stringify(night));
  const codexFile=path.join(root,'codex-agents.md');
  if(agents!==null)fs.writeFileSync(codexFile,agents);
  if(recorded!==null){fs.mkdirSync(path.join(root,'editorial','workflow-state','release'),{recursive:true});fs.writeFileSync(path.join(root,'editorial','workflow-state','release','codex-agents.sha256'),recorded+'\n');}
  const calls=[];let build=0;
  const run=(cwd,args,{command='node'}={})=>{
    const line=(command==='node'||command===process.execPath?'node ':command+' ')+args.join(' ');
    calls.push({where:cwd===root?'repo':cwd===translationDir?'translation':cwd,line});
    if(fail(line))return {code:1,stdout:''};
    if(line==='node build.mjs --public')return {code:0,stdout:'note\n'+JSON.stringify(builds[Math.min(build++,builds.length-1)])};
    if(line==='git status --porcelain')return {code:0,stdout:status};
    return {code:0,stdout:''};
  };
  const said=[];
  const go=(options={})=>runMorning({root,translationDir,codexFile,run,say:line=>said.push(line),...options});
  const latest=()=>JSON.parse(fs.readFileSync(path.join(root,'editorial','workflow-state','release','latest.json'),'utf8'));
  return {root,calls,said,go,latest,lines:()=>calls.map(call=>call.line)};
}
const GATE_LINES=GATES.map(args=>'node '+args.join(' '));

test('nothing stale: the links, build, compile, a second build, the gates in order, the tests, the browser checks, then the files',t=>{
  const f=fixture(t);
  const record=f.go();
  assert.equal(record.ok,true);
  assert.deepEqual(f.lines(),['node editorial/link-check.mjs','node build.mjs --public','node scripts/compile-catalogue-i18n.mjs','node build.mjs --public',...GATE_LINES,'npm test','npm run test:browser','git status --porcelain']);
  assert.ok(f.calls.every(call=>call.where==='repo'));
  assert.deepEqual(record.release,['data-de.js']);assert.deepEqual(record.other,['?? editorial/cycle.pause']);
  assert.match(record.result,/commit and push are yours/);
  assert.equal(f.latest().ok,true);
  assert.ok(!f.lines().some(line=>/git (commit|push|add)|deploy/.test(line)),'it never commits, pushes or deploys');
});

test('stale cards are translated and cross-checked per language, in the translation folder, with their ids',t=>{
  const f=fixture(t,{builds:[translations(['a','b'],['b']),translations([])],agents:'machine rules',recorded:sha('machine rules')});
  const record=f.go({browser:false});
  assert.equal(record.ok,true);
  const translation=f.calls.filter(call=>call.where==='translation').map(call=>call.line);
  assert.deepEqual(translation,[...translationCommands('de',['a','b']),...translationCommands('fr',['b'])].map(args=>'node '+args.join(' ')));
  assert.equal(f.lines().indexOf('node scripts/compile-catalogue-i18n.mjs'),2+translation.length);
  assert.ok(!f.lines().includes('npm run test:browser'));
});

test('a link check that fails does not stop the release: the last list stays',t=>{
  const f=fixture(t,{fail:line=>line.includes('link-check')});
  assert.equal(f.go().ok,true);
  assert.equal(f.latest().steps[0].ok,false);
});

test('only the stale language is translated',t=>{
  const f=fixture(t,{builds:[translations([],['x']),translations([])]});
  assert.equal(f.go().ok,true);
  const translation=f.calls.filter(call=>call.where==='translation').map(call=>call.line);
  assert.equal(translation.length,4);assert.ok(translation.every(line=>line.includes('--lang=fr')&&line.includes('--ids=x')));
});

test('a changed or unrecorded ~/.codex/AGENTS.md stops before any translation command',t=>{
  for(const recorded of [null,sha('what was read')]){
    const f=fixture(t,{builds:[translations(['a'])],agents:'what is there now',recorded});
    const record=f.go();
    assert.equal(record.ok,false);assert.match(record.result,/translation was not started/);
    assert.deepEqual(f.lines(),['node editorial/link-check.mjs','node build.mjs --public']);
    assert.match(f.latest().steps.at(-1).error,/record its hash there by hand/);
  }
});

test('this program never writes the recorded hash',t=>{
  const f=fixture(t,{builds:[translations(['a'])],agents:'new text'});
  f.go();
  assert.equal(fs.existsSync(path.join(f.root,'editorial','workflow-state','release','codex-agents.sha256')),false);
});

test('a translation step that fails stops everything after it',t=>{
  const f=fixture(t,{builds:[translations(['a'])],fail:line=>line.includes('cross-check.mjs gpt')});
  const record=f.go();
  assert.equal(record.ok,false);assert.match(record.result,/de translation stopped/);
  assert.equal(f.lines().at(-1),'node translation/cross-check.mjs gpt --lang=de --ids=a');
});

test('translations still stale after compiling: no gate runs',t=>{
  const f=fixture(t,{builds:[translations(['a']),translations(['a'])]});
  const record=f.go();
  assert.equal(record.ok,false);assert.match(record.result,/languages are not complete/);
  assert.ok(!f.lines().some(line=>GATE_LINES.includes(line)));
});

test('a failed gate stops before the tests; a failed test stops before the browser checks',t=>{
  const gate=fixture(t,{fail:line=>line==='node editorial/public-audit.mjs --strict'});
  const first=gate.go();
  assert.equal(first.ok,false);assert.match(first.result,/gate failed: editorial\/public-audit\.mjs/);
  assert.equal(gate.lines().at(-1),'node editorial/public-audit.mjs --strict');
  const tests=fixture(t,{fail:line=>line==='npm test'});
  const second=tests.go();
  assert.equal(second.ok,false);assert.equal(tests.lines().at(-1),'npm test');
  const browser=fixture(t,{fail:line=>line==='npm run test:browser'});
  const third=browser.go();
  assert.equal(third.ok,false);assert.match(third.result,/browser checks failed/);
  assert.ok(!browser.lines().includes('git status --porcelain'));
});

test('while the night run works nothing is run',t=>{
  const f=fixture(t,{night:{state:'running',pid:process.pid}});
  const record=f.go();
  assert.equal(record.ok,false);assert.match(record.result,/night run is still working/);
  assert.deepEqual(f.lines(),[]);
  const stopped=fixture(t,{night:{state:'stopped',pid:process.pid}});
  assert.equal(stopped.go().ok,true);
});

test('--from=gates builds for the report and skips translation and compiling',t=>{
  const f=fixture(t,{builds:[translations(['a'])]});
  const record=f.go({from:'gates',browser:false});
  assert.equal(record.ok,true);
  assert.deepEqual(f.lines(),['node build.mjs --public',...GATE_LINES,'npm test','git status --porcelain']);
  assert.throws(()=>f.go({from:'deploy'}),/--from must be one of/);
});

test('a dry run names the steps, runs nothing and writes nothing',t=>{
  const f=fixture(t,{night:{state:'running',pid:process.pid}});
  const record=f.go({dryRun:true});
  assert.equal(record.ok,true);
  assert.deepEqual(f.lines(),[]);
  assert.equal(fs.existsSync(path.join(f.root,'editorial','workflow-state','release')),false);
  const text=f.said.join('\n');
  for(const word of ['build.mjs --public','run-target.mjs --lang=de','cross-check.mjs decide --lang=fr','compile-catalogue-i18n','public-audit.mjs --strict','npm test','npm run test:browser'])assert.ok(text.includes(word),word);
});
