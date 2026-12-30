// Weekly hours that have run out and a closure with dates that still holds: the closure is said, the old hours stay unconfirmed. Synthetic card.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const NOTE='Holiday closure published for 20 December 2026 to 5 January 2027, reopening on 6 January 2027.';
const load=(today,lang,extra={})=>{
  const s=loadStack({today,nowHm:'10:00',lang});
  const a={...s.byId.get('sarrazin-lossy'),id:'synthetic-restaurant',status:'active',events:[],days:[3,4,5,6,7],schedule:'Wed–Sun 09:00–18:00',
    scheduleValidThrough:'2026-12-31',checked:'2026-12-15',reviewAfter:'2027-12-31',notes:[NOTE],practical:{},...extra};
  return {s,a,row:s.V.rows([a]),page:s.V.detail(a),says:(key,values)=>s.V.esc(s.t(key,values))};
};

for(const lang of ['en','de','fr']){
  test(`${lang}: a dated closure is said after the weekly hours ran out, on every weekday, and ends with the closure`,()=>{
    // Friday to Tuesday: 4 and 5 January are not days of the schedule.
    for(const date of ['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05']){
      const {s,a,row,page,says}=load(date,lang),ended=says('row.ended',{date:s.F.shortDate('2026-12-31')});
      assert.equal(s.C.closedToday(a),true,date);
      assert.ok(row.includes(says('row.closedToday')+'. '+ended),date);
      assert.ok(page.includes(says('card.todayClosed')),date);
      assert.ok(page.includes(says('first.hoursMore',{date:s.F.dateLabel('2026-12-31')})),date);
      assert.equal(s.C.repeatsOn(a,date),false,date);assert.equal(s.C.isOver(a),true,date);assert.equal(s.C.statusOf(a),'check',date);
    }
    for(const date of ['2027-01-06','2027-01-10']){
      const {s,a,row,page,says}=load(date,lang);
      assert.equal(s.C.closedToday(a),false,date);
      assert.ok(row.includes(says('row.ended',{date:s.F.shortDate('2026-12-31')})),date);
      assert.ok(!row.includes(says('row.closedToday'))&&!page.includes(says('card.todayClosed')),date);
      assert.ok(page.includes(says('first.hours')),date);
      assert.equal(s.C.repeatsOn(a,date),false,date);
    }
  });
  test(`${lang}: run-out hours are not closed by a month, a day of every year, an old year, a reservation or a missing weekday`,()=>{
    for(const extra of [{notes:['Closed in January.']},{notes:['Closed on 3 January.']},{notes:['Closed from 20 December to 5 January.']},
      {notes:['Closed from 20 December 2025 to 5 January 2026.']},{notes:['Usually closed from 20 December 2026 to 5 January 2027.']},
      {notes:[],schedule:'Wed–Sat 09:00–18:00; Sunday closed'},{notes:[]}]){
      const {a,s,row,page,says}=load('2027-01-03',lang,extra),where=JSON.stringify(extra);
      assert.equal(s.C.closedToday(a),false,where);
      assert.ok(!row.includes(says('row.closedToday'))&&!page.includes(says('card.todayClosed')),where);
    }
  });
}

test('a closure printed with its year in the schedule counts too; an archived card and a dated event keep their own wording',()=>{
  const closed=load('2027-01-03','en',{notes:[],schedule:'Wed–Sun 09:00–18:00; closed 20 December 2026 to 5 January 2027'});
  assert.equal(closed.s.C.closedToday(closed.a),true);
  for(const extra of [{status:'closed'},{events:[{date:'2026-12-20'}]}]){
    const {s,a}=load('2027-01-03','en',extra);
    assert.equal(s.C.closedToday(a),false,JSON.stringify(extra));
  }
});
