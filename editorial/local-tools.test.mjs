import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {findTool,toolCommand,missingSourceTools,requireSourceTools,localToolFailure,SOURCE_TOOLS,TOOL_FOLDERS} from './local-tools.mjs';

function folders(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-tools-test-')),a=path.join(base,'a'),b=path.join(base,'b');
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  for(const dir of [a,b])fs.mkdirSync(dir);
  const put=(dir,name,mode=0o755)=>{fs.writeFileSync(path.join(dir,name),'#!/bin/sh\n',{mode});return path.join(dir,name);};
  return {a,b,put};
}
test('a reader is found in its own folders when the short PATH of the timer leaves them out',t=>{
  const {a,b,put}=folders(t),file=put(b,'pdftotext');
  // What launchd and the night run give: neither folder of the reader.
  const env={PATH:`${a}:/usr/bin:/bin`};
  assert.equal(findTool('pdftotext',{env,folders:[]}),null);
  assert.equal(toolCommand('pdftotext',{env,folders:[]}),'pdftotext');
  assert.equal(findTool('pdftotext',{env,folders:[b]}),file);
  assert.equal(toolCommand('pdftotext',{env,folders:[b]}),file);
  // PATH wins when it has the program; a file that cannot be run, a folder of that name and a relative PATH entry do not count.
  const own=put(a,'pdftotext');assert.equal(findTool('pdftotext',{env,folders:[b]}),own);
  fs.chmodSync(own,0o644);assert.equal(findTool('pdftotext',{env,folders:[b]}),file);
  fs.rmSync(own);fs.mkdirSync(own);assert.equal(findTool('pdftotext',{env,folders:[b]}),file);
  assert.equal(findTool('pdftotext',{env:{PATH:'.:relative'},folders:[]}),null);
  assert.equal(findTool('pdftotext',{env:{},folders:[b]}),file);
});
test('a run that reads sources refuses to start without its readers and names what is missing',t=>{
  const {a,b,put}=folders(t),env={PATH:a};
  assert.deepEqual(SOURCE_TOOLS,['pdftotext','tesseract']);assert.ok(TOOL_FOLDERS.includes('/opt/homebrew/bin'));
  assert.deepEqual(missingSourceTools({env,folders:[b]}),['pdftotext','tesseract']);
  assert.throws(()=>requireSourceTools({env,folders:[b]}),error=>error.code==='LOCAL_TOOL_MISSING'&&/without pdftotext and tesseract/.test(error.message)&&error.message.includes(b));
  put(b,'pdftotext');
  assert.throws(()=>requireSourceTools({env,folders:[b]}),error=>/without tesseract \(/.test(error.message)&&!/pdftotext and/.test(error.message));
  put(b,'tesseract');assert.deepEqual(missingSourceTools({env,folders:[b]}),[]);assert.doesNotThrow(()=>requireSourceTools({env,folders:[b]}));
});
test('a program that did not start is told apart from a source that failed',()=>{
  assert.equal(localToolFailure(Object.assign(Error('spawn pdftotext ENOENT'),{code:'ENOENT',syscall:'spawn pdftotext'})),true);
  assert.equal(localToolFailure(Object.assign(Error('missing'),{code:'LOCAL_TOOL_MISSING'})),true);
  // A file that is not there, a server that does not answer and a broken PDF are not the Mac's reader failing to start.
  assert.equal(localToolFailure(Object.assign(Error('ENOENT: no such file'),{code:'ENOENT',syscall:'open'})),false);
  assert.equal(localToolFailure(Error('HTTP 503')),false);assert.equal(localToolFailure(Error('Syntax Error')),false);assert.equal(localToolFailure(null),false);
});
test('every reader is started through the lookup and both entry points check before they read',()=>{
  const here=path.dirname(new URL(import.meta.url).pathname);
  const code=name=>fs.readFileSync(path.join(here,name),'utf8');
  for(const name of fs.readdirSync(here).filter(name=>name.endsWith('.mjs')&&!name.endsWith('.test.mjs')&&name!=='local-tools.mjs')){
    assert.doesNotMatch(code(name),/(?:runFile|run|execFile|spawn|spawnSync)\(\s*'(?:pdftotext|tesseract)'/,`${name} starts a reader by its bare name`);
  }
  assert.match(code('evidence.mjs'),/runFile\(toolCommand\('pdftotext'\),/);
  assert.match(code('monitor.mjs'),/runFile\(toolCommand\('pdftotext'\),/);
  assert.match(code('image-evidence.mjs'),/run\(toolCommand\('tesseract'\),/);
  assert.match(code('monitor.mjs'),/async function cli\(\)\{\s*requireSourceTools\(\);/);
  // In agent-run the check stands after the maintenance commands (they read no source) and before any job is taken.
  const agent=code('agent-run.mjs'),check=agent.indexOf('requireSourceTools();');
  assert.ok(check>agent.indexOf("includes('--check-worker')")&&check<agent.indexOf("const role=process.argv.find(x=>x.startsWith('--role='))"));
});
