import test from 'node:test';
import assert from 'node:assert/strict';
import {captureUrl,locateQuote} from './evidence.mjs';

const PAGE='https://vitromusee.ch/infos-pratiques/',MIB=1024*1024,lookupImpl=async()=>[{address:'93.184.216.34'}];
const body=size=>{const text='<html><body><p>Ouvert le 1er janvier de 13h00 à 16h00</p><!--',end='--></body></html>';return text+'x'.repeat(size-Buffer.byteLength(text+end))+end;};
const answer=(size,{type='text/html; charset=UTF-8',declared=true}={})=>new Response(body(size),{headers:{'content-type':type,...(declared&&{'content-length':String(size)})}});
const capture=(url,answers,options={})=>captureUrl(url,{lookupImpl,fetchImpl:async at=>{const next=answers[at];if(!next)throw Error('unexpected '+at);return next();},...options});
const moved=to=>()=>new Response('',{status:302,headers:{location:to}});

test('the listed page is read up to 3 MiB, declared or streamed, and not a byte further',async()=>{
  for(const declared of [true,false]){
    const page=await capture(PAGE,{[PAGE]:()=>answer(3*MIB,{declared})});
    assert.equal(page.finalUrl,PAGE);assert.ok(locateQuote(page,'Ouvert le 1er janvier de 13h00 à 16h00'));
    await assert.rejects(capture(PAGE,{[PAGE]:()=>answer(3*MIB+1,{declared})}),/exceeds byte limit/);
  }
});
test('every other address keeps 2 MB: a neighbour, a query, a missing slash, another host',async()=>{
  for(const url of ['https://vitromusee.ch/','https://vitromusee.ch/de/praktische-infos/',PAGE+'?print=1',PAGE.slice(0,-1),PAGE+'x/','https://www.vitromusee.ch/infos-pratiques/','https://example.org/infos-pratiques/']){
    await assert.rejects(capture(url,{[url]:()=>answer(2_000_001)}),/exceeds byte limit/,url);
    assert.ok(await capture(url,{[url]:()=>answer(2_000_000)}),url);
  }
});
test('a redirect to or from the listed page gives no larger limit',async()=>{
  const other='https://example.org/page';
  await assert.rejects(capture(PAGE,{[PAGE]:moved(other),[other]:()=>answer(2_000_001)}),/exceeds byte limit/);
  await assert.rejects(capture(other,{[other]:moved(PAGE),[PAGE]:()=>answer(2_000_001)}),/exceeds byte limit/);
  await assert.rejects(capture(PAGE,{[PAGE]:moved('https://localhost/x')}),/Non-public/);
});
test('the other checks stay: content type, private address, identity marker, access challenge, a smaller limit of the caller',async()=>{
  await assert.rejects(capture(PAGE,{[PAGE]:()=>answer(2_000_001,{type:'text/plain'})}),/exceeds byte limit/);
  await assert.rejects(capture(PAGE,{[PAGE]:()=>answer(100_000,{type:'application/json'})}),/Unsupported/);
  await assert.rejects(capture(PAGE,{},{lookupImpl:async()=>[{address:'10.0.0.4'}]}),/non-public/);
  await assert.rejects(capture(PAGE,{[PAGE]:()=>answer(2_500_000)},{required:['Another museum']}),/marker missing/);
  await assert.rejects(capture(PAGE,{[PAGE]:()=>new Response('<body>Just a moment</body>',{headers:{'content-type':'text/html'}})}),/challenge/);
  await assert.rejects(capture(PAGE,{[PAGE]:()=>answer(60_000)},{maxBytes:50_000}),/exceeds byte limit/);
});
