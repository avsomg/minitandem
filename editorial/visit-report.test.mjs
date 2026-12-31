// The first-visit report on invented cards and pages only.
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {syncBuiltinESMExports} from 'node:module';
import {fileURLToPath} from 'node:url';

// A model is reached through a process or the network. Both are trapped before the report and its imports load.
const {spawnSync}=childProcess,outside=[];
const trap=name=>()=>{outside.push(name);throw Error('outside call');};
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])childProcess[name]=trap(name);
for(const module of [http,https])for(const name of ['request','get'])module[name]=trap(name);
globalThis.fetch=trap('fetch');
syncBuiltinESMExports();
const {snapshot,normalizeQuote}=await import('./evidence.mjs');
const {visitReport,readSnapshots,parseArguments,run,ReportError}=await import('./visit-report.mjs');

const url='https://example.org/course',other='https://example.org/other',asOf='2099-01-08T23:59:59.999Z';
const page=(text,address=url,fetchedAt='2099-01-05T10:00:00Z',more={})=>snapshot({url:address,fetchedAt,text,parser:'plain-text-v1',...more});
const card=(more={})=>({id:'made',name:'Secretname Person',format:'group',status:'active',languages:[],events:[],sources:[{url}],practical:{},...more});
const report=(cards,pages,more)=>visitReport(cards,pages,{asOf,...more});
const code=expected=>error=>error instanceof ReportError&&error.code===expected&&error.message===expected;
const folder=t=>{
  const made=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'visit-report-')));
  t.after(()=>fs.rmSync(made,{recursive:true,force:true}));
  return made;
};
const save=(directory,value,name=value.id)=>fs.writeFileSync(path.join(directory,name+'.json'),JSON.stringify(value));

test('a candidate is a position in a snapshot, with no text, address, name or approval',()=>{
  const source=page('Private contact Jane Roe.\nRegistration is required.');
  const result=report([card()],[source]);
  const [row]=result.cards,[candidate]=row.candidates;
  assert.deepEqual([candidate.field,candidate.value,candidate.kind,candidate.snapshotId,candidate.blockers],
    ['practical.booking',true,'candidate',source.id,[]]);
  assert.equal(normalizeQuote(source.text).slice(candidate.offset,candidate.offset+candidate.length),'Registration is required.');
  assert.deepEqual(row.missing,['singleVisit','checkPlaces','trial','booking','commitment'].map(key=>'practical.'+key));
  assert.equal(result.approval,'none');
  assert.deepEqual([result.totals.reviewCandidates,result.totals.confirmations,result.totals.missingFields,result.totals.missingFieldsWithoutCandidate],[1,0,5,4]);
  assert.doesNotMatch(JSON.stringify(result),/https|example\.org|Jane|Secretname|Registration is/);
});

test('a confirmation of the held value is apart from a new or conflicting one',()=>{
  const held=value=>card({practical:{booking:{value,source:url}}});
  const source=page('Registration is required.');
  const same=report([held(true)],[source]);
  assert.deepEqual([same.cards[0].candidates[0].kind,same.cards[0].candidates[0].blockers],['confirmation',[]]);
  assert.ok(!same.cards[0].missing.includes('practical.booking'));
  // Booking is required, so the deadline is now a gap.
  assert.ok(same.cards[0].missing.includes('practical.deadline'));
  const differs=report([held(false)],[source]).cards[0].candidates[0];
  assert.deepEqual([differs.kind,differs.blockers],['candidate',['conflict']]);
});

test('mixed, inapplicable and card-problem findings are review blockers',()=>{
  const mixed=report([card()],[page('Baby class: registration is required.\nOpen play: no registration needed.')]);
  assert.deepEqual(mixed.cards[0].candidates.map(x=>x.blockers),[['conflict'],['conflict']]);
  assert.equal(mixed.totals.blockedCandidates,2);
  const self=report([card({format:'self'})],[page('Registration is required.')]);
  assert.deepEqual(self.cards[0].candidates[0].blockers,['inapplicable']);
  const deadline=report([card()],[page('Anmeldung bis 3. März 2099.')]);
  assert.deepEqual(deadline.cards[0].candidates.map(x=>[x.field,x.blockers]),[['practical.deadline',['cardProblem']]]);
});

const found=text=>report([card()],[page(text)]).cards[0].candidates;

test('a course by the term or year beside single-session sign-up blocks every candidate of the page, for one card too',()=>{
  const sunday='Les séances sont proposées sans inscription annuelle. Vous choisissez librement les dimanches.\n'+
    'Inscription obligatoire en ligne ou par WhatsApp jusqu’au samedi à 18h pour le cours du dimanche suivant.';
  const text='Exempleville : cours annuel le mardi.\nAutreville : cours à la carte.\n'+sunday;
  const candidates=found(text);
  assert.ok(candidates.some(x=>x.field==='practical.booking'));
  for(const x of candidates){
    assert.ok(x.blockers.includes('mixedOffers'));
    assert.ok(normalizeQuote(text).slice(x.offset,x.offset+x.length).includes('Inscription obligatoire'));
  }
  for(const mixed of ['Jahreskurs am Dienstag.\nAm Sonntag einzeln buchbar.\nAnmeldung erforderlich.',
    'Term courses on Tuesdays.\nDrop-ins on Sundays.\nRegistration is required.'])
    assert.ok(found(mixed).every(x=>x.blockers.includes('mixedOffers'))&&found(mixed).length,mixed);
});

test('instrument lessons with a trial beside other course types block the candidates',()=>{
  const trial='Eine erste Probelektion ist für Sie kostenlos und unverbindlich möglich.';
  for(const others of ['Musikalische Früherziehung.','Kinderchor und Orchester.']){
    const candidates=found(`${others}\nDer Instrumentalunterricht ist in Quartale eingeteilt.\n${trial}`);
    assert.deepEqual(candidates.map(x=>[x.field,x.blockers]),[['practical.trial',['mixedOffers']]],others);
  }
});

test('a page about one kind of offer gets no mixed-offer warning',()=>{
  for(const text of [
    // Single sessions only, then a term course only.
    'Sans inscription annuelle. Vous choisissez librement les dimanches.\nInscription obligatoire pour le cours du dimanche suivant.',
    'Cours annuel le mardi. Pas de cours à la carte.\nInscription obligatoire.',
    'Annual course, no drop-ins.\nRegistration is required.',
    // Instrument lessons only, with one ensemble named in passing; an early-years course only.
    'Der Instrumentalunterricht ist in Quartale eingeteilt. Später im Orchester mitspielen.\nEine Probelektion ist kostenlos möglich.',
    'Musikalische Früherziehung.\nEine Probelektion ist kostenlos möglich.']){
    const candidates=found(text);
    assert.ok(candidates.length,text);
    assert.deepEqual(candidates.flatMap(x=>x.blockers),[],text);
  }
});

test('the shared mark counts every published card, whatever --ids selects, and no archived card',()=>{
  const cards=[card(),card({id:'second'}),card({id:'gone',status:'closed'}),card({id:'out',status:'excluded'})];
  const result=report(cards,[page('Registration is required.')],{ids:['made']});
  assert.deepEqual([result.totals.published,result.totals.selected,result.cards.map(x=>x.id)],[2,1,['made']]);
  assert.deepEqual(result.cards[0].candidates[0].blockers,['shared']);
  assert.deepEqual(report([card(),card({id:'gone',status:'closed'})],[page('Registration is required.')]).cards[0].candidates[0].blockers,[]);
  assert.throws(()=>report(cards,[],{ids:['gone']}),code('unknown-id'));
  assert.throws(()=>report(cards,[],{ids:[]}),code('unknown-id'));
});

test('stale, future, missing and calendar citations are counted apart and give no candidate',()=>{
  const at=name=>'https://example.org/'+name,text='Registration is required.';
  const cards=[card({sources:['stale','future','missing','calendar'].map(name=>({url:at(name)}))}),card({id:'bare',sources:[]})];
  const calendar=page('BEGIN:VCALENDAR\nRegistration is required.\nEND:VCALENDAR',at('calendar'));
  const result=report(cards,[page(text,at('stale'),'2098-12-01T10:00:00Z'),page(text,at('future'),'2099-02-01T10:00:00Z'),calendar,
    page(text,at('extra'))]);
  const row=result.cards.find(x=>x.id==='made');
  assert.deepEqual(row.coverage,{cited:4,usable:0,missing:1,stale:1,futureOnly:1,skippedCalendar:1});
  assert.deepEqual(row.candidates,[]);
  assert.deepEqual([result.totals.futureSnapshots,result.totals.unusedSnapshots,result.totals.cardsWithCoverageGaps,result.totals.cardsWithoutSources],
    [1,1,2,1]);
});

test('freshness ends after seven days, and a future capture does not hide a current one',()=>{
  const count=fetchedAt=>report([card()],[page('Registration is required.',url,fetchedAt)]).totals.reviewCandidates;
  assert.equal(count('2099-01-02T00:00:00Z'),1);
  assert.equal(count('2099-01-01T23:00:00Z'),0);
  const result=report([card()],[page('Registration is required.'),page('No registration is required.',url,'2099-02-01T10:00:00Z')]);
  assert.deepEqual(result.cards[0].candidates.map(x=>[x.value,x.blockers]),[[true,[]]]);
});

test('a stale page takes no part in conflicts but still marks a redirect as shared',()=>{
  const cards=[card({sources:[{url},{url:other}]}),card({id:'second',sources:[{url:'https://example.org/old'}]})];
  const old=page('No registration is required.','https://example.org/old','2098-12-01T10:00:00Z',{finalUrl:url});
  const [made]=report(cards,[page('Registration is required.'),old]).cards.filter(x=>x.id==='made');
  assert.deepEqual(made.candidates.map(x=>[x.value,x.blockers]),[[true,['shared']]]);
});

test('duplicates count once, a tie is deterministic and marked, and the order of input does not matter',()=>{
  const one=page('Registration is required.'),two=page('No registration is required.');
  const twice=report([card()],[one,one]);
  assert.deepEqual([twice.totals.duplicateSnapshots,twice.cards[0].candidates.length],[1,1]);
  const tied=report([card()],[one,two]);
  assert.deepEqual(tied,report([card()],[two,one]));
  assert.deepEqual(tied.cards[0].candidates[0].blockers,['ambiguousCapture']);
  assert.equal(tied.totals.ambiguousCitations,1);
  // The monitor's view of the same capture is not a tie.
  const view=page('Registration is required.\nAn alarm line.',url,'2099-01-05T10:00:00Z',{parser:'monitor-view-v2'});
  const beside=report([card()],[view,one]);
  assert.deepEqual([beside.cards[0].candidates[0].snapshotId,beside.cards[0].candidates[0].blockers],[one.id,[]]);
});

test('arguments are strict',()=>{
  assert.deepEqual(parseArguments(['--snapshots=/private/x','--ids=a,b,a','--as-of=2099-01-08']),
    {directory:'/private/x',ids:['a','b'],asOf});
  assert.equal(parseArguments(['--snapshots=/x'],new Date('2099-01-08T12:00:00Z')).asOf,'2099-01-08T12:00:00.000Z');
  for(const args of [[],['--ids=a'],['--snapshots=/x','--write'],['--snapshots=/x','--snapshots=/y']])
    assert.throws(()=>parseArguments(args),code('usage'));
  assert.throws(()=>parseArguments(['--snapshots=/x','--as-of=2099-02-30']),code('as-of-invalid'));
  assert.throws(()=>readSnapshots('relative'),code('snapshots-not-absolute'));
});

test('invalid files, monitor copies and symlinks fail the run with a code only',t=>{
  const good=page('Registration is required.');
  const cases={
    'not-json':directory=>fs.writeFileSync(path.join(directory,'private-name.json'),'{"secret text'),
    'changed-text':directory=>save(directory,{...good,text:'Secret changed text of the page.'}),
    'monitor-copy':directory=>save(directory,page('Registration is required.',url,'2099-01-05T10:00:00Z',{parser:'monitor-text-v2'}))
  };
  for(const [name,write] of Object.entries(cases)){
    const directory=folder(t);save(directory,good);write(directory);
    assert.throws(()=>readSnapshots(directory),code('snapshot-invalid'),name);
  }
  const target=folder(t),directory=folder(t);
  save(target,good);
  fs.symlinkSync(path.join(target,good.id+'.json'),path.join(directory,'link.json'));
  assert.throws(()=>readSnapshots(directory),code('snapshot-symlink'));
  fs.symlinkSync(target,path.join(directory,'folder'));
  assert.throws(()=>readSnapshots(path.join(directory,'folder')),code('snapshots-unreadable'));
  assert.throws(()=>readSnapshots(path.join(directory,'absent')),code('snapshots-unreadable'));
});

test('a run writes nothing, repeats byte for byte and ignores other entries',t=>{
  const directory=folder(t),source=page('Registration is required.');
  save(directory,source);save(directory,source,'copy');
  fs.writeFileSync(path.join(directory,'notes.txt'),'not a snapshot');
  fs.mkdirSync(path.join(directory,'images'));
  const before=fs.readdirSync(directory).sort();
  const args=['--snapshots='+directory,'--as-of=2099-01-08'],load=()=>({ACTIVITIES:[card()]});
  const first=run(args,{load});
  assert.equal(run(args,{load}),first);
  assert.ok(!first.includes('\n'));
  const {totals}=JSON.parse(first);
  assert.deepEqual([totals.snapshotFiles,totals.duplicateSnapshots,totals.ignoredEntries,totals.reviewCandidates],[2,1,2,1]);
  assert.deepEqual(fs.readdirSync(directory).sort(),before);
  assert.throws(()=>run(args,{load:()=>{throw Error('/private/path');}}),code('catalogue-unreadable'));
});

const archiveRun=(directory,cards,...more)=>JSON.parse(run(['--snapshots='+directory,'--as-of=2099-01-08',...more],{load:()=>({ACTIVITIES:cards})}));
const skippedParsers=['calendar-selected-zurich-v1','synthetic-fixture-v1','monitor-text-v1','monitor-text-v2'];

test('the archive option is explicit and takes no value',()=>{
  assert.deepEqual(parseArguments(['--snapshots=/x','--controller-archive','--as-of=2099-01-08']),
    {directory:'/x',ids:null,asOf,controllerArchive:true});
  for(const args of [['--controller-archive'],['--snapshots=/x','--controller-archive=yes'],['--snapshots=/x','--controller-archive','--controller-archive']])
    assert.throws(()=>parseArguments(args),code('usage'));
  assert.throws(()=>readSnapshots('/x',{controllerArchive:true}),code('as-of-invalid'));
});

test('archive mode counts the skipped parsers, which change no freshness, coverage or owner',t=>{
  const directory=folder(t),old='https://example.org/old';
  const cards=[card(),card({id:'second',sources:[{url:other}]}),card({id:'third',sources:[{url:old}]})];
  save(directory,page('Registration is required.'));
  save(directory,page('Registration is required.',old,'2098-12-01T10:00:00Z'));
  const plain=archiveRun(directory,cards);
  const skip=(parser,address,fetchedAt,more)=>save(directory,page('No registration is required.',address,fetchedAt,{parser,...more}));
  skip('calendar-selected-zurich-v1',url,'2099-01-06T10:00:00Z',{finalUrl:other});
  skip('calendar-selected-zurich-v1',old,'2099-01-06T10:00:00Z');
  skip('synthetic-fixture-v1',url,'2099-02-01T10:00:00Z');
  skip('monitor-text-v1',other,'2099-01-06T10:00:00Z');
  skip('monitor-text-v2',url,'2099-01-06T10:00:00Z');
  assert.throws(()=>readSnapshots(directory),code('snapshot-invalid'));
  const result=archiveRun(directory,cards,'--controller-archive');
  assert.deepEqual(result.cards,plain.cards);
  const {ignoredByParser,supersededSnapshots,...totals}=result.totals;
  assert.deepEqual(totals,plain.totals);
  assert.deepEqual([ignoredByParser,supersededSnapshots],
    [{'calendar-selected-zurich-v1':2,'synthetic-fixture-v1':1,'monitor-text-v1':1,'monitor-text-v2':1},0]);
});

test('archive mode holds only the latest current captures and reports the cards as a full read does',t=>{
  const directory=folder(t),second='https://example.org/second',cards=[card({sources:[{url},{url:other}]})];
  const current=page('Registration is required.'),ahead=page('No registration is required.',url,'2099-02-01T10:00:00Z');
  const view=page('Registration is required.\nAn alarm line.',url,'2099-01-05T10:00:00Z',{parser:'monitor-view-v2'});
  // Names fix the reading order: older files come both after and before the newer one.
  const files={a:current,b:page('No registration is required.',url,'2099-01-02T10:00:00Z'),
    c:page('No registration is required.',url,'2099-01-03T10:00:00Z'),d:page('Registration is required.',second,'2099-01-02T10:00:00Z'),
    e:page('Registration is required.',second),f:view,g:ahead,h:ahead,i:page('Registration is required.',other,'2099-02-01T10:00:00Z')};
  for(const [name,value] of Object.entries(files))save(directory,value,name);
  const read=readSnapshots(directory,{controllerArchive:true,asOf});
  assert.deepEqual(read.snapshots.map(x=>x.id).sort(),[current.id,view.id,files.e.id].sort());
  const full=visitReport(cards,Object.values(files),{asOf}),result=archiveRun(directory,cards,'--controller-archive');
  assert.deepEqual(result.cards,full.cards);
  assert.deepEqual([result.cards[0].coverage.usable,result.cards[0].coverage.futureOnly],[1,1]);
  const {totals}=result;
  assert.deepEqual([totals.snapshotFiles,totals.supersededSnapshots,totals.duplicateSnapshots,totals.futureSnapshots,totals.unusedSnapshots],[6,3,1,2,1]);
});

test('archive mode still fails on any other parser, an invalid file of any age or parser, and a symlink',t=>{
  const good=page('Registration is required.');
  const read=directory=>readSnapshots(directory,{controllerArchive:true,asOf});
  const older=page('Registration is required.',url,'2099-01-01T10:00:00Z');
  const bad={
    'not-json':'{"secret text',
    'view-v1':JSON.stringify(page('Registration is required.',url,'2099-01-05T10:00:00Z',{parser:'monitor-view-v1'})),
    'new-parser':JSON.stringify(page('Registration is required.',url,'2099-01-05T10:00:00Z',{parser:'calendar-selected-zurich-v2'})),
    'changed-older':JSON.stringify({...older,text:'Secret changed text of the page.'}),
    ...Object.fromEntries(skippedParsers.flatMap(parser=>{
      const skipped=page('Registration is required.',url,'2099-01-05T10:00:00Z',{parser});
      return [['changed '+parser,JSON.stringify({...skipped,text:'Secret changed text of the page.'})],
        ['project '+parser,JSON.stringify({...skipped,project:'elsewhere'})],['identity '+parser,JSON.stringify({...skipped,id:good.id})]];
    }))
  };
  for(const [name,content] of Object.entries(bad)){
    const directory=folder(t);save(directory,good);fs.writeFileSync(path.join(directory,'z.json'),content);
    assert.throws(()=>read(directory),code('snapshot-invalid'),name);
  }
  const target=folder(t),directory=folder(t);
  save(target,good);
  fs.symlinkSync(path.join(target,good.id+'.json'),path.join(directory,'link.json'));
  assert.throws(()=>read(directory),code('snapshot-symlink'));
});

test('the command reads the standard catalogue and prints a sanitized error',t=>{
  const script=fileURLToPath(new URL('./visit-report.mjs',import.meta.url)),directory=folder(t);
  const command=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',maxBuffer:20_000_000});
  const good=command('--snapshots='+directory,'--as-of=2099-01-08');
  assert.equal(good.status,0,good.stderr);
  const result=JSON.parse(good.stdout);
  assert.ok(result.totals.published>0);
  assert.deepEqual([result.totals.reviewCandidates,result.totals.usableCitations],[0,0]);
  fs.writeFileSync(path.join(directory,'private-name.json'),'secret raw content');
  const bad=command('--snapshots='+directory);
  assert.deepEqual([bad.status,bad.stdout,bad.stderr],[1,'','visit-report failed: snapshot-invalid\n']);
});

test('no process or network call, so no model call, was made in this process',()=>{
  assert.deepEqual(outside,[]);
});
