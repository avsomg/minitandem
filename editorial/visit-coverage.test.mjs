import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publicUrl} from './evidence.mjs';
import {visitCoverage,planAdditions,parseArgs} from './visit-coverage.mjs';

const url=name=>`https://organiser.example.org/${name}`;
const fact=(name,value=true)=>({value,source:name&&url(name),text:'private evidence text'});
const card=(id,practical,extra={})=>({id,status:'active',format:'group',practical,...extra});
const source=(id,name,recordIds,extra={})=>({id,url:url(name),type:'html',recordIds,...extra});
const statuses=report=>Object.fromEntries(report.items.map(item=>[item.cardId,item.status]));

test('covered needs the exact address, a linked card and an HTML or PDF source',()=>{
  const report=visitCoverage([
    card('ok',{booking:fact('a'),commitment:fact('a',false)}),
    card('unlinked',{booking:fact('a')}),
    card('missing',{booking:fact('b')}),
    card('query',{booking:fact('a?x=1')}),
    card('image',{trial:fact('p.png')}),
    card('ics',{trial:fact('feed')}),
    card('bare',{trial:fact(null)}),
    card('closed',{booking:fact('b')},{status:'closed'}),
    card('empty',{booking:{value:null},observe:fact('b')})
  ],[source('s','a',['ok']),source('i','p.png',['image']),source('c','feed',['ics'],{type:'ics'})]);
  assert.deepEqual(statuses(report),{unlinked:'unlinked',missing:'missing',query:'missing',image:'unsupported-image',
    ics:'unsupported-calendar',bare:'no-source'});
  assert.deepEqual(report.total,{fields:8,cards:7,urls:5});
  assert.deepEqual(report.covered,{fields:2,urls:1});
  assert.deepEqual(report.cardCoverage,{complete:1,partial:0,none:6});
  assert.deepEqual(report.gaps,{fields:6,cards:6,urls:5});
  assert.deepEqual(report.unknownQualified,{fields:0,cards:0,urls:0});
});

test('a text without a value is counted as unknown; an entry without both is omitted',()=>{
  const unknown=(name,text='private qualification')=>({value:null,source:url(name),text});
  const report=visitCoverage([
    card('full',{booking:fact('a'),trial:unknown('a')}),
    card('part',{booking:fact('a'),trial:unknown('b')}),
    card('only',{trial:unknown('b')}),
    card('nothing',{booking:unknown('b',''),trial:unknown('b','  '),deadline:{value:null,source:url('b')}})
  ],[source('s','a',['full','part'])]);
  assert.deepEqual(report.total,{fields:5,cards:3,urls:2});
  assert.deepEqual(report.unknownQualified,{fields:3,cards:3,urls:2});
  assert.deepEqual(report.covered,{fields:3,urls:1});
  assert.deepEqual(report.cardCoverage,{complete:1,partial:1,none:1});
  assert.deepEqual(report.gaps,{fields:2,cards:2,urls:1});
  assert.doesNotMatch(JSON.stringify(report),/https|qualification|organiser/);
});

test('shared pages and duplicate sources are listed; the report names no address or evidence',()=>{
  const report=visitCoverage([card('one',{booking:fact('a?token=secret')}),card('two',{booking:fact('a?token=secret')})],
    [source('x','a?token=secret',['one'],{start:'A'}),source('y','a?token=secret',['two'],{start:'B'})]);
  assert.deepEqual(report.sharedPages.map(item=>item.cardIds),[['one','two']]);
  assert.deepEqual(report.duplicateSources,[{sourceIds:['x','y'],scoped:true}]);
  assert.equal(report.gaps.fields,0);
  assert.doesNotMatch(JSON.stringify(report),/https|secret|evidence text|organiser/);
});

test('additions create marked pages, group one page, and flag what code must not decide',()=>{
  const records=[card('linked',{booking:fact('a')}),card('new1',{booking:fact('b')}),card('new2',{trial:fact('b')},{format:'event'}),
    card('unmarked',{booking:fact('c')}),card('part',{booking:fact('d')}),card('flyer',{booking:fact('f.pdf')}),card('picture',{booking:fact('p.png')})];
  const config={schema:1,sources:[source('a','a',[]),source('d','d',['x'],{start:'A',end:'B'})]};
  const before=structuredClone(config);
  const markers={[url('b')]:{required:['Offer']},[url('f.pdf')]:{required:['Flyer']},[url('p.png')]:{required:['Never']}};
  const plan=planAdditions(records,config,markers);
  assert.deepEqual(config,before);
  assert.deepEqual(plan.linked,[]);
  assert.deepEqual(plan.config.sources[0],before.sources[0]);
  assert.deepEqual(plan.added.map(item=>[item.type,item.recordIds,item.intervalDays]),
    [['html',['new1','new2'],14],['pdf',['flyer'],30]]);
  assert.deepEqual(plan.flagged.map(item=>[item.reason,item.cardIds]),
    [['needs-link',['linked']],['needs-marker',['unmarked']],['scoped-source-only',['part']]]);
  assert.deepEqual(plan.config.sources[1],before.sources[1]);
  const again=planAdditions(records,plan.config,markers);
  assert.deepEqual([again.added,again.linked],[[],[]]);
  // The id depends on the address only, not on card order.
  assert.deepEqual(planAdditions([...records].reverse(),config,markers).added.map(item=>item.id),plan.added.map(item=>item.id));
});

test('a listed source gets a card only through an explicit valid link',()=>{
  const records=[card('old',{booking:fact('a')}),card('wanted',{booking:{value:null,source:url('a'),text:'open'}}),
    card('later',{booking:fact('a')}),card('elsewhere',{booking:fact('z')}),card('gone',{booking:fact('a')},{status:'closed'}),
    card('part',{booking:fact('d')})];
  const config={schema:1,sources:[source('a','a',['old']),source('d','d',[],{start:'A'}),source('c','a',[],{type:'ics'})]};
  const before=structuredClone(config);
  const link=(sourceId,cardId)=>({sourceId,cardId});
  const plan=planAdditions(records,config,{},[link('a','wanted')]);
  assert.deepEqual(config,before);
  assert.deepEqual(plan.linked,[{sourceId:'a',cardIds:['wanted']}]);
  assert.deepEqual(plan.config.sources,[{...before.sources[0],recordIds:['old','wanted']},before.sources[1],before.sources[2]]);
  assert.deepEqual(plan.added,[]);
  assert.deepEqual(plan.flagged.filter(item=>item.reason==='needs-link').map(item=>[item.cardIds,item.sourceIds]),[[['later'],['a']]]);
  // Running the same command again changes nothing.
  const again=planAdditions(records,plan.config,{},[link('a','wanted')]);
  assert.deepEqual([again.linked,again.config],[[],plan.config]);
  for(const bad of [link('none','wanted'),link('a','elsewhere'),link('a','gone'),link('a','nobody'),link('d','part'),link('c','wanted')])
    assert.throws(()=>planAdditions(records,config,{},[link('a','wanted'),bad]),Error,bad.sourceId+':'+bad.cardId);
  assert.deepEqual(config,before);
});

test('--link is explicit and only for --plan or --write',()=>{
  assert.deepEqual(parseArgs([]),{mode:null,links:[]});
  assert.deepEqual(parseArgs(['--write','--link=a:b']),{mode:'--write',links:[{sourceId:'a',cardId:'b'}]});
  for(const args of [['--link=a:b'],['--check','--link=a:b'],['--plan','--write'],['--plan','--link=a'],['--plan','--link=a:b:c'],['--force']])
    assert.throws(()=>parseArgs(args),Error,args.join(' '));
});

test('the marker table holds public addresses once, each with non-empty markers',()=>{
  const markers=JSON.parse(fs.readFileSync(new URL('./visit-markers.json',import.meta.url),'utf8'));
  const urls=Object.keys(markers).map(publicUrl);
  assert.equal(new Set(urls).size,urls.length);
  for(const entry of Object.values(markers))
    assert.ok(entry.required.length&&entry.required.every(value=>typeof value==='string'&&value.trim().length>=4));
});
