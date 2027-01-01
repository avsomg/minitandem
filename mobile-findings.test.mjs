// Mobile study: Today without a scheduled event, list rows that say each thing once, and the way to the cards the map cannot show.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import {loadStack,root} from './test-support.mjs';

const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const quiet='2026-12-30';
function family(today,lang){
  const s=loadStack({today,nowHm:'10:45',lang,summaries:true});
  s.store.personal.age=s.P.ageOfMonths(30);
  Object.assign(s.state,{view:'today',near:{...s.C.townCentre('Fribourg'),kind:'town',name:'Fribourg'},dayRadius:5});
  return s;
}

for(const lang of ['de','fr','en']){
  test(lang+': without a scheduled event the note speaks of events, for today, tomorrow and a later day',()=>{
    // The quiet day seen as today, as tomorrow and five days ahead.
    for(const today of [quiet,'2026-12-29','2026-12-25']){
      const s=family(today,lang),html=s.V.today({date:quiet});
      assert.ok(!html.includes('id="day-events"'),today);
      assert.ok(html.includes(s.V.esc(s.t('day.noEvents'))),today);
      assert.match(html,/data-jump="next"[^]*id="day-places"[^]*data-id="/,today);
      assert.ok(html.includes(s.V.esc(s.t('day.places'))),today);
    }
  });
}

// A card made for the row: free, drop-in, one dated session.
const card=(S,patch={})=>({...S.byId.get('mpe'),id:'row-test',name:'Café parents-enfants · Bulle',town:'Bulle',region:'gruyere',price:'Free, no registration',priceKind:'free',amount:0,
  format:'group',schedule:'Wednesdays 15:00–17:00',events:[{date:'2027-01-06',start:'15:00',end:'17:00'},{date:'2027-01-13',start:'15:00',end:'17:00'}],scheduleValidThrough:'2027-01-13',
  practical:{booking:{value:false,text:'No registration.'}},...patch});
const priceOf=html=>html.match(/<span class="r-price[^"]*"[^>]*>([^<]*)<\/span>/)[1];
const count=(html,text)=>html.split(text).length-1;

test('a row names the town once and says "no registration" once',()=>{
  for(const [lang,price,short] of [['en','Free, no registration','Free'],['en','Free admission, no booking required','Free admission'],['fr','Gratuit, sans inscription','Gratuit'],
    ['fr','Gratuit et sans inscription','Gratuit'],['de','Kostenlos, ohne Anmeldung','Kostenlos'],
    // The wording of the Bulle café in English and German.
    ['en','Free of charge (Gratuit), no registration needed','Free of charge (Gratuit)'],['de','Kostenlos (Gratuit), keine Anmeldung nötig','Kostenlos (Gratuit)']]){
    const S=loadStack({today:'2027-01-01',lang}),a=card(S,{price}),html=S.V.row(a);
    assert.equal(priceOf(html),short,price);
    assert.equal(count(html,S.V.esc(S.t('row.noBooking'))),1,price);
    assert.ok(!html.includes('class="r-town-m"'),price);
    assert.ok(html.includes(`<span class="r-town-d">${S.V.esc(S.regions.gruyere)}</span>`),price);
    assert.equal(a.price,price,'the card itself is not changed');
  }
});

test('a price that says more stays whole, free alone never means walk-in, and another town stays',()=>{
  const S=loadStack({today:'2027-01-01'});
  for(const price of ['Free, no registration for adults','Free for members, no registration','CHF 5, no registration'])
    assert.equal(priceOf(S.V.row(card(S,{price}))),price);
  const unsaid=S.V.row(card(S,{price:'Free',practical:{}}));
  assert.ok(!unsaid.includes(S.t('row.noBooking')));
  // No "no booking" mark in the row: the words of the price are the only signal and stay.
  const book=S.V.row(card(S,{practical:{booking:{value:true,text:'Book by e-mail.'}}}));
  assert.ok(!book.includes(S.t('row.noBooking')));
  assert.equal(priceOf(book),'Free, no registration');
  assert.match(S.V.row(card(S,{name:'Café de Bulle',town:'Marly'})),/<span class="r-town-m">Marly<\/span>/);
});

test('the next date and its count are whole in the row and are not cut by the style sheet',()=>{
  const S=loadStack({today:'2027-01-01'}),a=card(S),html=S.V.row(a),upcoming=S.C.upcoming(a);
  assert.ok(html.includes(`<span class="w-full">${S.V.esc(S.F.nextText(a,upcoming,[]))}</span>`));
  assert.ok(html.includes(S.V.esc(S.t('date.more',{n:1}))));
  const css=read('styles.css');
  assert.doesNotMatch(css.match(/^\.r-when \{[^}]*\}/m)[0],/nowrap|ellipsis|hidden/);
  assert.match(css,/\.r-when:has\(> \.w-full\) \{ display: block; overflow: visible; \}/);
});

test('the map offers the list without an exact point by its count, once, with a way back',()=>{
  for(const lang of ['de','fr','en']){
    const S=loadStack({today:'2027-01-01',lang}),mpe=S.byId.get('mpe'),area={...S.byId.get('beaches'),geo:{lat:46.67,lon:7.28}};
    const html=S.V.mapBox([mpe,area]);
    assert.match(html,/<p class="hint">[^<]*<\/p><button type="button" class="linkbtn map-jump" data-map-missing>/,lang);
    assert.ok(html.includes(S.V.esc(S.t('map.showMissing',{n:1}))),lang);
    assert.equal(count(html,'class="more map-missing"'),1,lang);
    assert.equal(count(html,`data-open="${area.id}"`),1,lang+': no second list');
    assert.equal(count(html,'data-map-back'),1,lang);
    for(const without of [S.V.mapBox([mpe]),S.V.mapBox([area])])assert.doesNotMatch(without,/data-map-(missing|back)/,lang);
  }
});

test('the jump opens the list and moves focus and page, without motion where that is asked for, and draws nothing again',()=>{
  const source=read('app.js').match(/function mapJump\(button, toList\) \{[^]*?\n  \}/)[0];
  for(const reduce of [true,false]){
    const calls=[],node=name=>({focus:o=>calls.push(['focus',name,o.preventScroll]),scrollIntoView:o=>calls.push(['scroll',name,o.behavior])});
    const parts={'summary':node('summary'),'.map-jump':node('jump')},list={open:false},shell=Object.assign(node('shell'),{list});
    const $=(selector,within)=>selector==='.map-missing'?list:parts[selector];
    const jump=vm.runInNewContext(`(${source})`,{$,W:{matchMedia:()=>({matches:reduce})}}),button={closest:()=>shell},behavior=reduce?'auto':'smooth';
    jump(button,true);
    assert.equal(list.open,true);
    assert.deepEqual(calls.splice(0),[['focus','summary',true],['scroll','summary',behavior]]);
    jump(button,false);
    assert.deepEqual(calls,[['focus','jump',true],['scroll','shell',behavior]]);
  }
  assert.doesNotMatch(source,/render\(|state\./);
  assert.match(read('app.js'),/if \(d\.mapMissing !== undefined \|\| d\.mapBack !== undefined\) \{ mapJump\(el, d\.mapMissing !== undefined\); return; \}/);
});
