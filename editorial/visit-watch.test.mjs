// Visit-condition changes through the monitor, on invented cards and pages only. No network and no file is read or written by the runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runMonitor,rebaseline,main} from './monitor.mjs';
import {pendingVisitSignals} from './visit-watch.mjs';
import {markVisitReviewed} from './visit-status.mjs';

const url='https://example.org/course';
const source={id:'course',url,type:'html',recordIds:['card-a'],intervalDays:1,minChars:10,required:['ElKi']};
const card=(more={})=>({id:'card-a',format:'group',status:'active',languages:[],events:[],sources:[{url}],practical:{},...more});
const html=(...lines)=>`<html><body><main><h1>ElKi Treff Beispieldorf</h1>${lines.map(line=>`<p>${line}</p>`).join('')}</main></body></html>`;
const reply=(body,{status=200,type='text/html',headers={},finalUrl}={})=>{
  const response=new Response(body,{status,headers:{'content-type':type,...headers}});
  if(finalUrl)Object.defineProperty(response,'url',{value:finalUrl});
  return response;
};
function site({records=[card()],watched=source}={}){
  let day=0;
  const world={state:{schema:1,sources:{},queue:[]},
    async run(body,{response,...options}={}){
      day++;
      const report=await runMonitor({sources:[watched],state:world.state,records,force:true,now:new Date(Date.UTC(2099,0,day,6)).toISOString(),
        fetchImpl:async()=>response??reply(body),...options});
      world.row=report.results[0];
      return report;
    },
    get signals(){return pendingVisitSignals(world.state);},
    brief(){return world.signals.map(x=>[x.field.slice(10),x.kind,x.before.values,x.after.values]);}
  };
  return world;
}
const REQUIRED='Registration is required.',NONE='No registration is required.';

test('the first reading is a baseline; identical, reordered and irrelevant changes raise nothing',async()=>{
  const world=site();
  await world.run(html(REQUIRED,'Single visits are possible.','CHF 5'));
  assert.deepEqual(world.row.visit,{status:'baseline'});
  await world.run(html(REQUIRED,'Single visits are possible.','CHF 5'));
  await world.run(html('Single visits are possible.','CHF 9',REQUIRED));
  assert.deepEqual(world.row.visit,{status:'unchanged'});
  assert.deepEqual(world.signals,[]);
});

for(const [language,key,before,after,from,to] of [
  ['EN','booking',REQUIRED,NONE,[true],[false]],
  ['DE','booking','Anmeldung erforderlich.','Keine Anmeldung erforderlich.',[true],[false]],
  ['FR','deadline','Inscription au plus tard 24 heures avant.','Inscription au plus tard 48 heures avant.',[{hours:24}],[{hours:48}]],
  ['DE','deadline','Anmeldung bis 3. März 2099.','Anmeldung bis 5. März 2099.',[{date:'2099-03-03'}],[{date:'2099-03-05'}]],
  ['DE','commitment','Hallo zusammen.','Nur semesterweise buchbar.',[],[true]],
  ['FR','trial','Pas de cours d’essai pour ce groupe.','Un cours d’essai gratuit est possible.',[false],[true]],
  ['DE','singleVisit','Willkommen bei uns.','Einzellektionen sind möglich.',[],[true]],
  ['EN','checkPlaces','Welcome to our group.','Please check availability before your visit.',[],[true]],
  ['FR','booking','Pas besoin de s’inscrire, entrée libre.','Gratuit, sur inscription.',[false],[true]],
  ['FR','commitment','Nous proposons des abonnements par trimestre.','Tout trimestre commencé est dû.',[],[true]],
  ['EN','trial','No trial lessons.','Free trial lesson, no obligation.',[false],[true]]
])test(`${language} ${key}: a recognised change is one review signal`,async()=>{
  const world=site();
  await world.run(html(before));await world.run(html(after));
  const signal=world.signals.find(x=>x.field==='practical.'+key);
  assert.ok(signal,JSON.stringify(world.row));
  assert.deepEqual([signal.before.values,signal.after.values,signal.kind],[from,to,from.length?'changed':'added']);
  assert.deepEqual([signal.sourceId,signal.cardIds,signal.review],['course',['card-a'],'required']);
  assert.match(signal.before.version,/^[0-9a-f]{12}$/);assert.notEqual(signal.before.version,signal.after.version);
});

test('a vanished sentence is review only, and a signal holds no page text, name or link',async()=>{
  const world=site({records:[card({name:'Secretname'})]});
  await world.run(html(REQUIRED,'Contact Jane Roe.'));
  await world.run(html('Contact Jane Roe.','Willkommen.'));
  const [signal]=world.signals;
  assert.deepEqual([signal.kind,signal.after.values,signal.reasons],['removed',[],['statement-not-recognised']]);
  assert.doesNotMatch(JSON.stringify([world.signals,world.state.sources.course.visit,world.row.visit]),/Jane|Secretname|https|example\.org|Registration/);
  assert.deepEqual(world.state.queue.map(q=>q.kind),['content-changed'],'no new task kind');
});

test('quiet polls, a 304 and a restart keep the signal; a later revert is kept for review',async()=>{
  const world=site();
  await world.run(html(REQUIRED));await world.run(html(NONE));
  const [first]=world.signals;
  world.state=JSON.parse(JSON.stringify(world.state));
  const quiet=await world.run(html(NONE));
  assert.deepEqual(quiet.visitSignals,[first]);
  await world.run(null,{response:reply(null,{status:304})});
  assert.deepEqual(world.signals,[first]);
  await world.run(html(REQUIRED));
  assert.deepEqual(world.brief(),[['booking','reverted',[true],[true]]]);
  assert.equal(world.signals[0].changes,2);
});

test('one of two values disappearing is also only a sentence no longer recognised',async()=>{
  const world=site();
  await world.run(html(REQUIRED,NONE));await world.run(html(REQUIRED));
  const [signal]=world.signals;
  assert.deepEqual([signal.kind,signal.after.values],['removed',[true]]);
  assert.ok(signal.reasons.includes('statement-not-recognised'));
});

test('only the exact signal can be marked reviewed, with a reason code, and it does not come back',async()=>{
  const world=site();
  await world.run(html(REQUIRED));await world.run(html(NONE));
  const [old]=world.signals;
  await world.run(html('Willkommen.'));
  assert.throws(()=>markVisitReviewed(world.state,old.id,'no-card-change'),/not found/);
  const [{id}]=world.signals;
  assert.throws(()=>markVisitReviewed(world.state,id,'Read the page'),/--reason/);
  markVisitReviewed(world.state,id,'no-card-change');
  await world.run(html('Willkommen.','CHF 9'));
  assert.deepEqual(world.signals,[]);
});

test('a session deadline change is structured, and survives the catalogue dropping the event',async()=>{
  const events=[{date:'2099-03-10',start:'09:30'}],records=[card({events})],world=site({records});
  const line=day=>`Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis ${day}. März 2099`;
  await world.run(html(line(3)));
  records[0]=card();
  await world.run(html(line(3),'CHF 9'));
  assert.deepEqual(world.signals,[]);
  records[0]=card({events});
  await world.run(html(line(5)));
  const session=by=>({sessions:[{date:'2099-03-10',start:'09:30',by,time:null}]});
  assert.deepEqual(world.brief(),[['deadline','changed',[session('2099-03-03')],[session('2099-03-05')]]]);
});

test('added or moved events and added cards alone raise no deadline signal at a later cosmetic change',async()=>{
  const events=day=>[{date:`2099-03-${day}`,start:'09:30'}],records=[card()];
  const world=site({records,watched:{...source,recordIds:['card-a','card-b']}});
  const line=day=>`Kurs am 10. März 2099 um 09:30 Uhr: Anmeldung bis ${day}. März 2099`;
  await world.run(html(line(3)));
  records[0]=card({events:events(10)});
  await world.run(html(line(3),'CHF 9'));
  records.push(card({id:'card-b'}));
  await world.run(html(line(3),'CHF 10'));
  records[0]=card({events:events(17)});
  await world.run(html(line(3),'CHF 11'));
  assert.deepEqual(world.signals,[]);
  // A real change of the page is still seen.
  await world.run(html(line(5),'CHF 11'));
  assert.deepEqual(world.signals.map(x=>x.field),['practical.deadline']);
});

test('a PDF, a JSON error or bare text from an HTML source keeps the last good reading',async()=>{
  const world=site();
  await world.run(html(REQUIRED));
  const good=structuredClone(world.state.sources.course.visit);
  for(const response of [reply(`%PDF-1.7 ElKi <p>${NONE}</p>`),reply(JSON.stringify({error:`ElKi <p>${NONE}</p>`})),
    reply(`ElKi ${NONE}`,{type:'text/plain'})]){
    await world.run(null,{response});
    assert.deepEqual(world.row.visit,{status:'retained',reason:'not-html'});
    assert.deepEqual(world.state.sources.course.visit,good);
  }
});

test('shared, multi-card, mixed, contradictory and inapplicable readings carry their reasons',async()=>{
  const reasons=async(options,after)=>{
    const world=site(options);await world.run(html('Willkommen.'));await world.run(html(...after));
    return world.signals.find(x=>x.field==='practical.booking');
  };
  const two=[card(),card({id:'card-b'}),card({id:'gone',status:'closed'})];
  const multi=await reasons({records:two,watched:{...source,recordIds:['card-a','card-b','gone','unknown']}},[REQUIRED]);
  assert.deepEqual([multi.cardIds,multi.reasons],[['card-a','card-b'],['shared']]);
  assert.deepEqual((await reasons({records:[card(),card({id:'other'})]},[REQUIRED])).reasons,['shared']);
  assert.deepEqual((await reasons({},[REQUIRED,NONE])).reasons,['conflict','contradiction']);
  assert.deepEqual((await reasons({},['Term courses on Tuesdays.','Drop-ins on Sundays.',REQUIRED])).reasons,['mixed-offers']);
  assert.deepEqual((await reasons({records:[card({format:'self'})]},[REQUIRED])).reasons,['inapplicable']);
});

test('no watching without an active card or for a calendar source',async()=>{
  for(const options of [{records:[]},{records:[card({status:'closed'})]},{records:[card({status:'excluded'})]},
    {watched:{...source,type:'ics',required:[]}}]){
    const world=site(options);
    await world.run(null,{response:reply(options.watched?'BEGIN:VEVENT\nSUMMARY:Registration is required.\nEND:VEVENT':html(REQUIRED),
      {type:options.watched?'text/calendar':'text/html'})});
    assert.equal('visit' in world.row,false);assert.equal('visit' in world.state.sources.course,false);
  }
});

test('errors, bad, partial, truncated, calendar and redirected pages keep the last good reading',async()=>{
  const world=site();
  await world.run(html(REQUIRED));
  const good=structuredClone(world.state.sources.course.visit);
  const bad=[
    reply('no',{status:500}),reply('no',{status:404}),
    reply(html('Just a moment... Checking your browser')),
    reply('<html><main></main></html>'),
    reply(html(NONE).replace('ElKi','Other')),
    reply(html(NONE),{status:206}),
    reply('<html><body><main><h1>ElKi</h1><p>Welcome to our group'),
    reply('BEGIN:VCALENDAR\nElKi\nEND:VCALENDAR',{type:'text/plain'}),
    reply(html(NONE),{finalUrl:'https://elsewhere.example.net/course'}),
    reply(html(NONE),{finalUrl:'https://example.org/course__trashed'})
  ];
  for(const response of bad){
    await world.run(null,{response});
    assert.deepEqual(world.state.sources.course.visit,good,JSON.stringify(world.row));
  }
  await world.run(html(NONE));
  assert.deepEqual(world.brief(),[['booking','changed',[true],[false]]]);
});

test('both fuses keep the last good reading, and a held alarm delivers the change later',async()=>{
  const world=site();
  await world.run(html(REQUIRED));
  const good=structuredClone(world.state.sources.course.visit);
  await world.run(html(NONE,'Die Gruppe ist bis auf Weiteres sistiert.'),{alarmFuse:0});
  assert.deepEqual(world.row.visit,{status:'retained',reason:'alarm-fuse'});
  assert.deepEqual(world.state.sources.course.visit,good);
  await world.run(null,{outageFuse:20,fetchImpl:async()=>{throw Error('offline');}});
  assert.deepEqual(world.state.sources.course.visit,good);
  await world.run(html(NONE,'Die Gruppe ist bis auf Weiteres sistiert.'));
  assert.equal(world.signals[0].kind,'changed');
});

test('migration asks for the full page once, then conditionally again',async()=>{
  const world=site(),sent=[];
  const fetchImpl=async(_url,{headers})=>{
    sent.push(headers['if-none-match']??null);
    return headers['if-none-match']?reply(null,{status:304}):reply(html(REQUIRED),{headers:{etag:'v1'}});
  };
  // State written before this feature: a hash and validators, no visit reading.
  await world.run(null,{fetchImpl,records:[]});
  assert.equal(world.state.sources.course.visit,undefined);
  await world.run(null,{fetchImpl});await world.run(null,{fetchImpl});
  assert.deepEqual(sent,[null,null,'v1']);
  assert.deepEqual([world.row.result,world.signals],['unchanged-304',[]]);
});

test('a changed scope, reader or rebaseline starts a new baseline and keeps unreviewed signals',async()=>{
  const watched={...source},world=site({watched});
  await world.run(html(REQUIRED));await world.run(html(NONE));
  const held=world.signals;
  watched.ignoreLines=['^CHF'];
  await world.run(html(REQUIRED,'CHF 1'));
  assert.deepEqual(world.row.visit,{status:'baseline',reason:'reader-changed'});
  assert.deepEqual(world.signals,held);
  rebaseline(world.state,['course'],'New block');
  await world.run(html(NONE));
  assert.deepEqual([world.row.visit,world.signals],[{status:'baseline'},held]);
});

test('the parser rebaseline pass moves the reading to v2 without a signal',async()=>{
  const world=site();
  await world.run(html(REQUIRED));
  delete world.state.sources.course.parser;
  world.state.sources.course.visit.baseline.key='old-reader';
  await world.run(html(NONE),{rebaselineParser:{note:'v2'}});
  assert.deepEqual([world.row.visit.status,world.state.sources.course.visit.baseline.parser,world.signals],['baseline','v2',[]]);
});

// A PDF source with a fake text reader. `sent` holds the validator of each request; a matching one is answered with 304.
function pdfSite(){
  const watched={...source,url:'https://example.org/course.pdf',type:'pdf'},world=site({watched}),sent=[];
  const pdfImpl=async bytes=>bytes.toString('utf8');
  const poll=(line,etag,options={})=>world.run(null,{pdfImpl,...options,fetchImpl:async(_url,{headers})=>{
    sent.push(headers['if-none-match']??null);
    if(headers['if-none-match']===etag)return reply(null,{status:304});
    return reply(`ElKi Treff Beispieldorf\n${line}`,{type:'application/pdf',headers:{etag}});
  }});
  return {world,watched,sent,poll,get entry(){return world.state.sources.course;}};
}

test('PDF: a change between the first and second poll is one signal with both versions, then quiet',async()=>{
  const pdf=pdfSite(),{world,sent,poll}=pdf;
  await poll(REQUIRED,'a');
  assert.deepEqual(world.row.visit,{status:'baseline'});
  const first=pdf.entry.version;
  await poll(NONE,'b');
  assert.deepEqual([world.row.result,world.row.visit.status],['changed','signals']);
  assert.deepEqual(world.brief(),[['booking','changed',[true],[false]]]);
  const [signal]=world.signals;
  assert.deepEqual([signal.before.version,signal.after.version],[first,pdf.entry.version]);
  assert.notEqual(signal.before.version,signal.after.version);
  // The same text again with new validators (200), then a 304.
  await poll(NONE,'c');
  assert.deepEqual([world.row.result,world.row.visit],['unchanged',{status:'unchanged'}]);
  await poll(NONE,'c');
  assert.equal(world.row.result,'unchanged-304');
  assert.deepEqual(world.signals,[signal]);
  assert.deepEqual(world.state.queue.map(q=>[q.kind,q.occurrences]),[['content-changed',1]]);
  assert.deepEqual(sent,[null,'a','b','c']);
});

test('PDF: a stored hash without a visit reading stays stable, and another reader is still detected',async()=>{
  const pdf=pdfSite(),{world,watched,sent,poll}=pdf;
  await poll(REQUIRED,'a',{records:[]});
  await poll(REQUIRED,'a');
  assert.deepEqual(world.row.visit,{status:'baseline'});
  await poll(NONE,'b');
  assert.deepEqual(world.brief(),[['booking','changed',[true],[false]]]);
  assert.deepEqual(sent,[null,null,'a']);
  const held=world.signals;
  watched.ignoreLines=['^CHF'];
  await poll(REQUIRED,'d');
  assert.deepEqual(world.row.visit,{status:'baseline',reason:'reader-changed'});
  assert.deepEqual(world.signals,held);
  assert.equal(sent.at(-1),null);
});

test('main: signals are reported on later runs, and a dry run writes nothing',async t=>{
  const files=new Map([['/synthetic/source-watch.json',JSON.stringify({sources:[{...source,intervalDays:0}]})]]),writes=[];
  t.mock.method(fs,'readFile',async file=>{
    if(!files.has(file))throw Object.assign(Error('missing'),{code:'ENOENT'});
    return files.get(file);
  });
  t.mock.method(fs,'writeFile',async(file,data)=>{writes.push(file);files.set(file,data);});
  t.mock.method(fs,'rename',async(from,to)=>{files.set(to,files.get(from));files.delete(from);});
  t.mock.method(fs,'mkdir',async()=>{});
  t.mock.method(fs,'rm',async()=>{});
  t.mock.method(fs,'access',async()=>{throw Error('missing');});
  let line=REQUIRED;
  t.mock.method(globalThis,'fetch',async()=>reply(html(line)));
  const run=(...args)=>main(['--host-delay-ms=0',...args],'/synthetic',{records:[card()]});
  await run();
  line=NONE;writes.length=0;
  const saved=files.get('/synthetic/monitor-state.json');
  const dry=await run('--dry-run');
  assert.equal(dry.visitSignals.length,1);assert.deepEqual(writes,[]);assert.equal(files.get('/synthetic/monitor-state.json'),saved);
  const real=await run(),quiet=await run();
  assert.deepEqual(quiet.visitSignals,real.visitSignals);assert.equal(quiet.visitSignals.length,1);
});
