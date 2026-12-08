// What this Mac keeps of its own copies (the owner's decision of 8 December 2026: the current build and one backup, nothing older).
//   - release snapshots (editorial/workflow-state/release-snapshots/<64 hex>): the two newest, that is the current build and the one before;
//   - the server's nightly archives that pull-backups.sh copies here (~/Backups/minitandem/minitandem-<kind>-<stamp>.tgz): the newest of each kind.
// Called by ops/editorial-offsite.mjs after the day's copy has reached the server, and by hand:
//   node ops/retention.mjs [--dry-run]
// Before anything is removed a line goes to removed.jsonl in the same folder; when that line cannot be written the item stays.
// Nothing is removed that is younger than a day (a build check may still be reading a snapshot), that is not a direct child with
// the expected name, or that is a link. The queue copies are kept by `node editorial/workflow.mjs backup` itself (one copy).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT=/^[a-f0-9]{64}$/;
const ARCHIVE=/^minitandem-([a-z]+)-(\d{4}-\d{2}-\d{2}-\d{4})\.tgz$/;
export const KEEP_SNAPSHOTS=2,KEEP_ARCHIVES=1,MIN_AGE_MS=24*3600000;

const entries=(directory,accept)=>{
  let names;
  try{names=fs.readdirSync(directory);}catch(error){if(error.code==='ENOENT')return [];throw error;}
  const found=[];
  for(const name of names){
    if(!accept.test(name))continue;
    const stat=fs.lstatSync(path.join(directory,name));
    found.push({name,stat});
  }
  return found;
};

// Pure: which snapshot folders go. Newest first by modification time (the name breaks a tie), the first `keep` stay.
export function oldSnapshots(folders,{keep=KEEP_SNAPSHOTS,now=Date.now(),minAgeMs=MIN_AGE_MS}={}){
  const sorted=[...folders].sort((a,b)=>b.mtimeMs-a.mtimeMs||a.name.localeCompare(b.name));
  return sorted.slice(Math.max(1,keep)).filter(folder=>now-folder.mtimeMs>=minAgeMs).map(folder=>folder.name);
}

// Pure: which archives go. Per kind the newest `keep` stamps stay (the stamp in the name is the date and time of the archive).
export function oldArchives(names,{keep=KEEP_ARCHIVES}={}){
  const kinds=new Map();
  for(const name of names){
    const match=ARCHIVE.exec(name);
    if(!match)continue;
    if(!kinds.has(match[1]))kinds.set(match[1],[]);
    kinds.get(match[1]).push({name,stamp:match[2]});
  }
  const gone=[];
  for(const list of kinds.values()){
    list.sort((a,b)=>b.stamp.localeCompare(a.stamp));
    gone.push(...list.slice(Math.max(1,keep)).map(item=>item.name));
  }
  return gone.sort();
}

function remove(directory,name,kept,{dryRun,directoryExpected}){
  const target=path.join(directory,name);
  const stat=fs.lstatSync(target);
  if(stat.isSymbolicLink()||stat.isDirectory()!==directoryExpected)return {name,removed:false,reason:'not the expected kind of entry'};
  if(dryRun)return {name,removed:false,reason:'dry run'};
  try{fs.appendFileSync(path.join(directory,'removed.jsonl'),JSON.stringify({at:new Date().toISOString(),removed:name,modified:stat.mtime.toISOString(),kept})+'\n',{mode:0o600});}
  catch(error){return {name,removed:false,reason:'the removal could not be written down: '+error.code};}
  fs.rmSync(target,{recursive:directoryExpected,force:false});
  return {name,removed:true};
}

export function tidy({snapshotDir,archiveDir,dryRun=false,now=Date.now(),minAgeMs=MIN_AGE_MS}={}){
  const result={dryRun,snapshots:[],archives:[]};
  const folders=entries(snapshotDir,SNAPSHOT).filter(entry=>entry.stat.isDirectory()&&!entry.stat.isSymbolicLink()).map(entry=>({name:entry.name,mtimeMs:entry.stat.mtimeMs}));
  const goneFolders=oldSnapshots(folders,{now,minAgeMs});
  const keptFolders=folders.map(folder=>folder.name).filter(name=>!goneFolders.includes(name)).sort();
  for(const name of goneFolders)result.snapshots.push(remove(snapshotDir,name,keptFolders,{dryRun,directoryExpected:true}));
  const files=entries(archiveDir,ARCHIVE).filter(entry=>entry.stat.isFile()).map(entry=>entry.name);
  const goneFiles=oldArchives(files);
  const keptFiles=files.filter(name=>!goneFiles.includes(name)).sort();
  // An archive of a kind goes only while a newer one of that kind is here and not empty.
  const sound=new Set(keptFiles.filter(name=>fs.statSync(path.join(archiveDir,name)).size>0).map(name=>ARCHIVE.exec(name)[1]));
  for(const name of goneFiles){
    if(!sound.has(ARCHIVE.exec(name)[1])){result.archives.push({name,removed:false,reason:'the newer archive of this kind is empty'});continue;}
    result.archives.push(remove(archiveDir,name,keptFiles,{dryRun,directoryExpected:false}));
  }
  return result;
}

export const defaultFolders=(env=process.env,repo=path.join(here,'..'))=>({
  snapshotDir:env.MINITANDEM_SNAPSHOT_DIR||path.join(repo,'editorial','workflow-state','release-snapshots'),
  archiveDir:env.MINITANDEM_PULLED_BACKUPS||path.join(os.homedir(),'Backups','minitandem')
});

export const summary=result=>{
  const count=list=>list.filter(item=>item.removed).length;
  const left=[...result.snapshots,...result.archives].filter(item=>!item.removed&&item.reason!=='dry run');
  return `${result.dryRun?'would remove':'removed'} ${result.dryRun?result.snapshots.length:count(result.snapshots)} old release snapshot(s) and ${result.dryRun?result.archives.length:count(result.archives)} old nightly archive(s)`
    +(left.length?`; left in place: ${left.map(item=>`${item.name.slice(0,24)} (${item.reason})`).join(', ')}`:'');
};

if(process.argv[1]&&(()=>{try{return fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url);}catch{return false;}})()){
  const dryRun=process.argv.includes('--dry-run');
  const result=tidy({...defaultFolders(),dryRun});
  console.log(JSON.stringify(result,null,2));
  console.log(summary(result));
}
