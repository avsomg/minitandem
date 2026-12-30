import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStack} from './test-support.mjs';

const quiet='2026-12-30', busy='2026-12-03';
function family(date, lang='fr'){
  const s=loadStack({today:date,nowHm:'10:45',lang,summaries:true});
  s.store.personal.age=s.P.ageOfMonths(30);
  Object.assign(s.state,{view:'today',near:{...s.C.townCentre('Fribourg'),kind:'town',name:'Fribourg'},dayRadius:10});
  return s;
}
for(const lang of ['de','fr','en']){
  test(lang+': on a day with no session, show places first and keep playground hours unknown',()=>{
    const s=family(quiet,lang), html=s.V.today({date:quiet});
    assert.ok(!html.includes('id="day-events"'));
    assert.match(html,/id="day-places"[^]*data-id="domino-play"[^]*id="day-next"/);
    assert.ok(html.includes(s.V.esc(s.t('day.noTime'))));
    assert.ok(html.includes(s.V.esc(s.t('day.cafe'))));
    assert.ok(!html.includes('data-id="pitchounes-romont"'));
    s.state.dayOpen={places:quiet};
    const expanded=s.V.today({date:quiet}).split('id="rows-places"')[1].split('</ul>')[0];
    const ids=Array.from(expanded.matchAll(/data-id="([^"]+)"/g),m=>m[1]);
    assert.equal(ids.length,new Set(ids).size);
    assert.ok(ids.includes('alice-marly'));
    for(const id of ids)assert.ok(s.C.distanceOf(s.byId.get(id),s.state.near).km<=10);
  });
  test(lang+': family drop-ins first, places still visible, no hidden relaxation of booking or age',()=>{
    const s=family(busy,lang);
    s.state.dayMeet=true;
    assert.match(s.V.today({date:busy}),/id="day-events"[^]*data-id="mpe"[^]*id="day-places"/);
    const q=family(quiet,lang); Object.assign(q.state,{dayFree:true,dayMeet:true});
    const filtered=q.V.today({date:quiet});
    assert.ok(!filtered.includes('id="day-places"'));
    assert.match(filtered,/data-day-restore[^]*id="day-next"[^]*data-plan-day="2027-01-04"[^]*data-id="cafe-marly"[^]*data-date="2027-01-06"/);
    const marly=filtered.split('data-id="cafe-marly"')[1].split('</li>')[0];
    assert.ok(marly.includes(q.V.esc(q.t('ask.language'))));
    assert.ok(marly.includes(q.V.esc(q.t('ask.age'))));
    assert.ok(!marly.includes(q.V.esc(q.t('today.fits',{age:q.F.ageLabel(q.store.personal.age)}))));
    q.state.dayStrict=true;
    assert.ok(!q.V.today({date:quiet}).includes('data-id="cafe-marly"'));
  });
}
test('map uses the full filtered set of places, even when the list is collapsed',()=>{
  const s=family(quiet);
  s.state.mapDate=quiet;
  let places;
  const html=s.V.today({date:quiet,onPlaces:items=>{places=items;}});
  assert.ok(html.includes('id="places-map"'));
  s.state.dayOpen={places:quiet};
  const rows=s.V.today({date:quiet}).split('id="rows-places"')[1].split('</ul>')[0];
  assert.deepEqual(Array.from(places,c=>c.id),Array.from(rows.matchAll(/data-id="([^"]+)"/g),m=>m[1]));
});
