// The morning after a night run, as one command: what used to be typed step by step. It builds, has the cards with a stale translation
// translated and cross-checked, compiles the catalogue's languages, runs the publication gates, the tests and the browser checks, and
// says which files the release would commit. It stops at the first step that fails and never commits, pushes or deploys: those stay
// with whoever runs it. It adds no gate and changes no rule; every step is a program that already exists, run in the usual order.
//
//   node ops/morning-release.mjs              run every step
//   node ops/morning-release.mjs --dry-run    print the steps, run nothing
//   node ops/morning-release.mjs --from=gates start at a step (links, build, translate, compile, gates, tests, browser), after fixing what stopped it
//   node ops/morning-release.mjs --no-browser leave the browser checks to CI
//   editorial/workflow-state/release/latest.json   what the last run did
//
// The translation pipeline lives outside this repository (MINITANDEM_TRANSLATION_DIR, by default ~/Documents/New project 3/activities-app).
// Its GPT cross-check runs the Codex CLI, which sends ~/.codex/AGENTS.md along with every request. That file belongs to the whole
// machine, so before a translation this program compares its SHA-256 with the one in editorial/workflow-state/release/codex-agents.sha256
// and stops if they differ. This program never writes that file: whoever has read AGENTS.md and found nothing of another project in it
// records the hash by hand (shasum -a 256 ~/.codex/AGENTS.md).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
export const STEPS=['links','build','translate','compile','gates','tests','browser'];
export const LANGS=['de','fr'];
// The publication gates, in the order the release has always run them.
export const GATES=[['editorial/compile-review.mjs'],['maintain.mjs'],['editorial/profile.mjs'],['editorial/public-audit.mjs','--strict'],['scripts/scan-public.mjs']];
// What a data release commits, if it changed. Anything else that changed is named apart, for a person to look at.
export const RELEASE_FILES=['data-de.js','data-fr.js','data-reviewed.js','data-summaries.js','data-links.js','editorial/agent-policy.json','editorial/approved-summaries.json',
  'editorial/approval-manifest.json','editorial/link-status.json','editorial/profile.json','editorial/source-inventory.generated.json','research.md'];
const CARD_ID=/^[a-z0-9][a-z0-9-]{0,119}$/;

// build.mjs prints one JSON object after whatever else it says.
export function buildReport(stdout){
  const start=stdout.indexOf('{');
  if(start<0)throw Error('the build printed no report');
  const report=JSON.parse(stdout.slice(start));
  if(!report.translations)throw Error('the build report has no translations');
  return report;
}
// The cards whose translation is stale or missing, per language. An id that is not a card id stops everything: it would go into a command line.
export function staleCards(report){
  const out={};
  for(const lang of LANGS){
    const t=report.translations[lang];
    // build.mjs names the stale cards only when there are some: a language with stale 0 has no list, and that is a complete language.
    if(!t||!Number.isInteger(t.stale)||(t.stale>0||t.staleCards!==undefined)&&!Array.isArray(t.staleCards))throw Error(`the build report does not list stale cards for ${lang}`);
    if((t.staleCards||[]).length!==t.stale)throw Error(`the build report counts ${t.stale} stale ${lang} cards and names ${(t.staleCards||[]).length}`);
    if(t.missing&&!Array.isArray(t.missingCards))throw Error(`${t.missing} cards have no ${lang} translation and the build does not name them`);
    const ids=[...new Set([...(t.staleCards||[]),...(t.missingCards||[])])];
    for(const id of ids)if(typeof id!=='string'||!CARD_ID.test(id))throw Error(`not a card id: ${JSON.stringify(id)}`);
    out[lang]=ids;
  }
  return out;
}
// The translation commands for one language. Never with an empty list: without --ids the tools take every card.
export function translationCommands(lang,ids){
  if(!LANGS.includes(lang))throw Error('unknown language '+lang);
  if(!ids.length)throw Error('no cards to translate: the translation tools must never run without --ids');
  const list='--ids='+ids.join(',');
  return [['translation/run-target.mjs',`--lang=${lang}`,list,'--parallel=3'],
    ...['typesafe','gpt','decide'].map(step=>['translation/cross-check.mjs',step,`--lang=${lang}`,list])];
}
export function translationsClean(report){
  return LANGS.every(lang=>{const t=report.translations[lang];return Boolean(t)&&t.stale===0&&t.missing===0;});
}
// Is the night run still working? Its record says so and names a process that is alive.
export function nightRunning(record,alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}}){
  return Boolean(record&&typeof record.state==='string'&&/^(running|waiting)/.test(record.state)&&Number.isInteger(record.pid)&&alive(record.pid));
}
// Is ~/.codex/AGENTS.md the file that was read? content: its text, or null when there is none (then nothing is sent). recorded: the hash on file.
export function codexUnchanged(content,recorded){
  if(content===null)return true;
  return /^[0-9a-f]{64}$/.test(recorded||'')&&crypto.createHash('sha256').update(content).digest('hex')===recorded;
}
// Which changed files belong to a data release, and which do not. lines: git status --porcelain.
export function sortChanges(lines){
  const changed=lines.filter(Boolean).map(line=>({mark:line.slice(0,2).trim(),file:line.slice(3)}));
  return {release:changed.filter(c=>RELEASE_FILES.includes(c.file)).map(c=>c.file),other:changed.filter(c=>!RELEASE_FILES.includes(c.file)).map(c=>`${c.mark} ${c.file}`)};
}

const readJSON=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
const readText=file=>{try{return fs.readFileSync(file,'utf8');}catch{return null;}};
const spawnStep=(cwd,args,{capture=false,env=process.env,command=process.execPath}={})=>{
  const result=spawnSync(command,args,{cwd,env,encoding:'utf8',stdio:capture?['ignore','pipe','inherit']:'inherit',maxBuffer:64*1024*1024});
  return {code:result.status??1,stdout:result.stdout||'',error:result.error?.message};
};

export function runMorning({root=path.join(here,'..'),translationDir=process.env.MINITANDEM_TRANSLATION_DIR||path.join(os.homedir(),'Documents','New project 3','activities-app'),
  codexFile=path.join(os.homedir(),'.codex','AGENTS.md'),from='links',dryRun=false,browser=true,now=()=>new Date(),say=line=>console.log(line),run=spawnStep}={}){
  if(!STEPS.includes(from))throw Error('--from must be one of '+STEPS.join(', '));
  const state=path.join(root,'editorial','workflow-state'),dir=path.join(state,'release');
  const record={startedAt:now().toISOString(),from,dryRun,steps:[],stale:null,result:null,ok:false};
  const save=()=>{if(dryRun)return;fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});};
  const finish=(result,ok)=>{record.result=result;record.ok=ok;record.finishedAt=now().toISOString();save();say((ok?'\nDone: ':'\nStopped: ')+result);return record;};
  const step=(name,what,work)=>{
    const started=now().getTime();say(`\n== ${name}: ${what}`);
    const entry={name,what,ok:false};record.steps.push(entry);
    if(dryRun){entry.ok=true;entry.skipped='dry run';return true;}
    try{const note=work();entry.ok=true;if(note)entry.note=note;}catch(error){entry.error=String(error.message||error).slice(0,600);say(entry.error);}
    entry.seconds=Math.round((now().getTime()-started)/1000);save();
    return entry.ok;
  };
  const must=(cwd,args,options)=>{const result=run(cwd,args,options);if(result.code!==0)throw Error(`${args.join(' ').slice(0,200)} exited with ${result.code}${result.error?': '+result.error:''}`);return result;};
  const active=name=>STEPS.indexOf(name)>=STEPS.indexOf(from);

  // While the night run works, the queue and the approvals still move: a release made now would be made of half a night.
  if(!dryRun&&nightRunning(readJSON(path.join(state,'night','latest.json'))))return finish('the night run is still working (editorial/workflow-state/night/latest.json); run this after it has stopped',false);

  // links: which links of the cards lead to a page that is gone. A network in trouble is no reason to stop a release: the last list stays.
  if(active('links'))step('links','node editorial/link-check.mjs',()=>{must(root,['editorial/link-check.mjs'],{capture:true});});
  // build: always, because the later steps read its report.
  let report=null;
  const build=()=>{report=buildReport(must(root,['build.mjs','--public'],{capture:true}).stdout);record.stale=staleCards(report);return LANGS.map(lang=>`${lang}: ${record.stale[lang].length} stale`).join(', ');};
  if(!step('build','node build.mjs --public, then the cards whose translation is stale',build))return finish('the build failed',false);

  if(active('translate')){
    const todo=dryRun?LANGS:LANGS.filter(lang=>record.stale[lang].length);
    if(!todo.length)say('\n== translate: nothing is stale');
    else{
      const ready=step('translate','~/.codex/AGENTS.md is the file that was read, and the translation pipeline is there',()=>{
        if(!codexUnchanged(readText(codexFile),readText(path.join(dir,'codex-agents.sha256'))?.trim()))
          throw Error('~/.codex/AGENTS.md is not the file whose hash is in editorial/workflow-state/release/codex-agents.sha256. Read it (it must hold nothing of another project), then record its hash there by hand.');
        if(!fs.existsSync(path.join(translationDir,'translation','run-target.mjs')))throw Error('no translation pipeline at '+translationDir);
      });
      if(!ready)return finish('the translation was not started',false);
      for(const lang of todo){
        const commands=translationCommands(lang,dryRun?['<stale ids>']:record.stale[lang]);
        for(const args of commands)if(!step('translate',`${lang}: node ${args.join(' ').slice(0,160)}`,()=>{must(translationDir,args);}))return finish(`the ${lang} translation stopped`,false);
      }
    }
  }
  if(active('compile')){
    if(!step('compile','node scripts/compile-catalogue-i18n.mjs, then a build that must find nothing stale',()=>{
      must(root,['scripts/compile-catalogue-i18n.mjs']);
      report=buildReport(must(root,['build.mjs','--public'],{capture:true}).stdout);record.stale=staleCards(report);
      if(!translationsClean(report))throw Error('translations are still stale or missing: '+LANGS.map(lang=>`${lang} ${record.stale[lang].join(',')||'-'}`).join('; '));
    }))return finish('the languages are not complete',false);
  }
  if(active('gates'))for(const args of GATES)if(!step('gates','node '+args.join(' '),()=>{must(root,args);}))return finish('a publication gate failed: '+args[0],false);
  if(active('tests')&&!step('tests','npm test',()=>{must(root,['test'],{command:'npm'});}))return finish('the tests failed',false);
  if(active('browser')){
    if(!browser)say('\n== browser: left to CI (--no-browser)');
    else{
      const playwright=readText(path.join(root,'.playwright-path'))?.split('\n')[0].trim();
      const env=playwright?{...process.env,MINITANDEM_PLAYWRIGHT_DIR:playwright}:process.env;
      if(!step('browser','npm run test:browser',()=>{must(root,['run','test:browser'],{command:'npm',env});}))return finish('the browser checks failed; CI runs them too, compare before deciding',false);
    }
  }
  if(dryRun)return finish('dry run, nothing was run',true);
  const changes=sortChanges(must(root,['status','--porcelain'],{capture:true,command:'git'}).stdout.split('\n'));
  record.release=changes.release;record.other=changes.other;
  say('\nFiles of the release: '+(changes.release.join(' ')||'none changed'));
  if(changes.other.length)say('Changed and not part of a data release, look before committing: '+changes.other.join(', '));
  return finish(changes.release.length?'every step passed; commit and push are yours':'every step passed and no release file changed',true);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const flag=name=>process.argv.includes('--'+name),value=name=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.slice(name.length+3);
  const record=runMorning({from:value('from')||'build',dryRun:flag('dry-run'),browser:!flag('no-browser')});
  process.exit(record.ok?0:1);
}
