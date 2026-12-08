import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {oldSnapshots,oldArchives,tidy,summary,defaultFolders} from './retention.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const DAY=24*3600000,NOW=Date.parse('2026-12-08T06:00:00Z');
const hex=letter=>letter.repeat(64);
function box(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-retention-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const snapshotDir=path.join(base,'release-snapshots'),archiveDir=path.join(base,'Backups','minitandem');
  fs.mkdirSync(snapshotDir,{recursive:true});fs.mkdirSync(archiveDir,{recursive:true});
  const snapshot=(name,daysOld)=>{
    const folder=path.join(snapshotDir,name);fs.mkdirSync(path.join(folder,'places'),{recursive:true});
    fs.writeFileSync(path.join(folder,'index.html'),'page');fs.writeFileSync(path.join(folder,'places','a.html'),'place');
    const at=new Date(NOW-daysOld*DAY);fs.utimesSync(folder,at,at);return folder;
  };
  const archive=(name,body='archive')=>fs.writeFileSync(path.join(archiveDir,name),body);
  const list=directory=>fs.readdirSync(directory).sort();
  const written=directory=>fs.existsSync(path.join(directory,'removed.jsonl'))?fs.readFileSync(path.join(directory,'removed.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line)):[];
  return {base,snapshotDir,archiveDir,snapshot,archive,list,written};
}

test('oldSnapshots keeps the two newest folders and never names one younger than a day',()=>{
  const folders=[{name:hex('a'),mtimeMs:NOW-9*DAY},{name:hex('b'),mtimeMs:NOW-2*DAY},{name:hex('c'),mtimeMs:NOW-5*DAY},{name:hex('d'),mtimeMs:NOW-3*DAY}];
  assert.deepEqual(oldSnapshots(folders,{now:NOW}),[hex('c'),hex('a')]);
  assert.deepEqual(oldSnapshots(folders.slice(0,2),{now:NOW}),[]);
  assert.deepEqual(oldSnapshots([],{now:NOW}),[]);
  // three builds within one day: the third is not yet a day old, so it stays for now
  const fresh=[{name:hex('a'),mtimeMs:NOW-3600000},{name:hex('b'),mtimeMs:NOW-7200000},{name:hex('c'),mtimeMs:NOW-10800000},{name:hex('d'),mtimeMs:NOW-2*DAY}];
  assert.deepEqual(oldSnapshots(fresh,{now:NOW}),[hex('d')]);
  // a keep of 0 or less never empties the folder
  assert.deepEqual(oldSnapshots(folders,{now:NOW,keep:0}),[hex('d'),hex('c'),hex('a')]);
});

test('oldArchives keeps the newest archive of each kind and ignores other files',()=>{
  const names=['minitandem-state-2026-12-06-0315.tgz','minitandem-state-2026-12-07-0315.tgz','minitandem-state-2026-12-08-0315.tgz',
    'minitandem-caddy-2026-12-07-0315.tgz','minitandem-caddy-2026-12-08-0315.tgz','minitandem-caddy-2026-12-08-0915.tgz','notes.txt','removed.jsonl','minitandem-state-latest.tgz'];
  assert.deepEqual(oldArchives(names),['minitandem-caddy-2026-12-07-0315.tgz','minitandem-caddy-2026-12-08-0315.tgz','minitandem-state-2026-12-06-0315.tgz','minitandem-state-2026-12-07-0315.tgz']);
  assert.deepEqual(oldArchives(['minitandem-state-2026-12-08-0315.tgz']),[]);
  assert.deepEqual(oldArchives(names,{keep:0}).length,4,'a keep of 0 still leaves the newest');
});

test('tidy removes old snapshots and old archives, writes each removal down first and leaves everything else',t=>{
  const b=box(t);
  b.snapshot(hex('a'),30);b.snapshot(hex('b'),6);b.snapshot(hex('c'),5);b.snapshot(hex('d'),2);
  fs.mkdirSync(path.join(b.snapshotDir,'notes'));fs.writeFileSync(path.join(b.snapshotDir,'readme.txt'),'keep');
  for(const day of ['05','06','07'])for(const kind of ['state','caddy'])b.archive(`minitandem-${kind}-2026-12-${day}-0315.tgz`);
  b.archive('other.tgz');
  const result=tidy({snapshotDir:b.snapshotDir,archiveDir:b.archiveDir,now:NOW});
  assert.deepEqual(b.list(b.snapshotDir),[hex('c'),hex('d'),'notes','readme.txt','removed.jsonl'].sort());
  assert.deepEqual(b.list(b.archiveDir),['minitandem-caddy-2026-12-07-0315.tgz','minitandem-state-2026-12-07-0315.tgz','other.tgz','removed.jsonl']);
  const snapshots=b.written(b.snapshotDir),archives=b.written(b.archiveDir);
  assert.deepEqual(snapshots.map(line=>line.removed).sort(),[hex('a'),hex('b')]);
  for(const line of snapshots){assert.deepEqual(line.kept,[hex('c'),hex('d')]);assert.match(line.at,/^\d{4}-\d{2}-\d{2}T/);assert.match(line.modified,/^2026-1[12]-/);}
  assert.equal(archives.length,4);
  assert.equal(result.snapshots.filter(item=>item.removed).length,2);assert.equal(result.archives.filter(item=>item.removed).length,4);
  assert.match(summary(result),/^removed 2 old release snapshot\(s\) and 4 old nightly archive\(s\)$/);
  // a second run finds nothing to do
  const again=tidy({snapshotDir:b.snapshotDir,archiveDir:b.archiveDir,now:NOW});
  assert.deepEqual([again.snapshots,again.archives],[[],[]]);
});

test('tidy --dry-run names what would go and removes nothing; missing folders are not an error',t=>{
  const b=box(t);
  b.snapshot(hex('a'),30);b.snapshot(hex('b'),6);b.snapshot(hex('c'),5);
  b.archive('minitandem-state-2026-12-06-0315.tgz');b.archive('minitandem-state-2026-12-07-0315.tgz');
  const before=[b.list(b.snapshotDir),b.list(b.archiveDir)];
  const result=tidy({snapshotDir:b.snapshotDir,archiveDir:b.archiveDir,now:NOW,dryRun:true});
  assert.deepEqual([b.list(b.snapshotDir),b.list(b.archiveDir)],before);
  assert.deepEqual(result.snapshots.map(item=>item.name),[hex('a')]);assert.deepEqual(result.archives.map(item=>item.name),['minitandem-state-2026-12-06-0315.tgz']);
  assert.match(summary(result),/^would remove 1 old release snapshot\(s\) and 1 old nightly archive\(s\)$/);
  const none=tidy({snapshotDir:path.join(b.base,'absent'),archiveDir:path.join(b.base,'absent-too'),now:NOW});
  assert.deepEqual([none.snapshots,none.archives],[[],[]]);
});

test('tidy leaves a link, a file with a snapshot name, an item whose removal cannot be written down, and archives behind an empty newest one',t=>{
  const b=box(t);
  const outside=path.join(b.base,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'precious.txt'),'x');
  b.snapshot(hex('c'),3);b.snapshot(hex('d'),2);
  const longAgo=new Date(NOW-60*DAY);fs.utimesSync(outside,longAgo,longAgo);   // the folder behind the link is the oldest of all
  fs.symlinkSync(outside,path.join(b.snapshotDir,hex('a')));
  fs.writeFileSync(path.join(b.snapshotDir,hex('b')),'a file, not a folder');
  const old=new Date(NOW-40*DAY);fs.utimesSync(path.join(b.snapshotDir,hex('b')),old,old);
  b.archive('minitandem-state-2026-12-06-0315.tgz');b.archive('minitandem-state-2026-12-07-0315.tgz','');
  const result=tidy({snapshotDir:b.snapshotDir,archiveDir:b.archiveDir,now:NOW});
  assert.ok(fs.existsSync(path.join(outside,'precious.txt')),'nothing behind a link is touched');
  assert.deepEqual(result.snapshots,[],'a link and a file are not even counted as snapshots');
  assert.ok(fs.lstatSync(path.join(b.snapshotDir,hex('a'))).isSymbolicLink());
  assert.ok(fs.existsSync(path.join(b.snapshotDir,hex('b'))));
  assert.deepEqual(result.archives,[{name:'minitandem-state-2026-12-06-0315.tgz',removed:false,reason:'the newer archive of this kind is empty'}]);
  assert.ok(fs.existsSync(path.join(b.archiveDir,'minitandem-state-2026-12-06-0315.tgz')));
  // the removal cannot be written down: removed.jsonl is a folder
  const mute=box(t);
  mute.snapshot(hex('a'),30);mute.snapshot(hex('b'),6);mute.snapshot(hex('c'),5);
  fs.mkdirSync(path.join(mute.snapshotDir,'removed.jsonl'));
  const kept=tidy({snapshotDir:mute.snapshotDir,archiveDir:mute.archiveDir,now:NOW});
  assert.ok(fs.existsSync(path.join(mute.snapshotDir,hex('a'))),'not written down, not removed');
  assert.equal(kept.snapshots[0].removed,false);assert.match(kept.snapshots[0].reason,/could not be written down/);
  assert.match(summary(kept),/left in place: a{24} \(the removal could not be written down/);
});

test('the folders come from the repository and the home folder unless the environment names others; the command prints what it did',t=>{
  const b=box(t);
  assert.deepEqual(defaultFolders({},'/repo'),{snapshotDir:path.join('/repo','editorial','workflow-state','release-snapshots'),archiveDir:path.join(os.homedir(),'Backups','minitandem')});
  assert.deepEqual(defaultFolders({MINITANDEM_SNAPSHOT_DIR:'/s',MINITANDEM_PULLED_BACKUPS:'/a'},'/repo'),{snapshotDir:'/s',archiveDir:'/a'});
  b.snapshot(hex('a'),30);b.snapshot(hex('b'),6);b.snapshot(hex('c'),5);
  const env={PATH:process.env.PATH,HOME:b.base,MINITANDEM_SNAPSHOT_DIR:b.snapshotDir,MINITANDEM_PULLED_BACKUPS:b.archiveDir};
  const dry=spawnSync(process.execPath,[path.join(here,'retention.mjs'),'--dry-run'],{env,encoding:'utf8'});
  assert.equal(dry.status,0,dry.stderr);assert.match(dry.stdout,/would remove 1 old release snapshot/);assert.ok(fs.existsSync(path.join(b.snapshotDir,hex('a'))));
  const real=spawnSync(process.execPath,[path.join(here,'retention.mjs')],{env,encoding:'utf8'});
  assert.equal(real.status,0,real.stderr);assert.match(real.stdout,/removed 1 old release snapshot/);assert.equal(fs.existsSync(path.join(b.snapshotDir,hex('a'))),false);
});
