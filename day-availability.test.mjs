import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const date = '2026-12-30';
const {K, P, window: W, byId} = loadStack({today: date});
const domino = byId.get('domino-play');
function at(activities, time, traits = W.MINITANDEM_TRAITS) {
  return K.create({activities, regions: W.CATALOG_REGIONS, towns: W.CATALOG_TOWNS, planning: P,
    holidays: W.MINITANDEM_HOLIDAYS, traits, clock: {today: () => date, nowHm: () => time}});
}
const ids = cards => Array.from(cards, a => a.id);
const today = {...K.defaultFilters(), when: 'today'};

test('holiday hours end at the same minute in Today and the week, including places and courses', () => {
  for (const [id, before, end] of [
    ['pitchounes-romont','11:29','11:30'], ['bistro11-duedingen','13:59','14:00'], ['trip-trap-marly','11:14','11:15']
  ]) {
    const card = byId.get(id);
    for (const time of [before, end]) {
      const C = at([card], time), on = time === before, label = id + ' ' + time;
      assert.equal(C.hoursOn(card, date).state, 'usual', label);
      assert.equal(C.doneToday(card), !on, label);
      assert.equal(C.filter(today, {age: P.ageOfMonths(30)}).includes(card), on, label);
      assert.equal(C.weekCards(C.week([card], today)).includes(card), on, label);
      assert.equal(C.whenInfo(card, {when: 'week'}).date === date, on, label);
      assert.ok(C.filter(K.defaultFilters()).includes(card), label);
      if (P.admission(card) !== 'course') {
        const r = C.dayPicks(date);
        assert.equal(r.count, Number(on), label);
        if (on) assert.equal(r.picks[0].timing.state, '', 'holiday hours do not mean open now');
      }
    }
  }
});

test('only the remaining time is proposed between visits, including a midnight close', () => {
  const card = {...domino, days: [3], schedule: 'Wed 09:00–11:00 and 14:00–00:00'};
  for (const time of ['11:00', '13:00', '23:59']) {
    const C = at([card], time), [pick] = C.dayPicks(date).picks;
    assert.equal(pick.start, '14:00');
    assert.equal(pick.slot, '14:00–00:00');
    assert.equal(pick.ranges.length, 1);
    assert.equal(C.hoursOn(card, date).slot, '09:00–11:00, 14:00–00:00');
    assert.ok(C.filter(today).includes(card));
  }
});

test('skipping the week totals preserves the selection, order and count', () => {
  const C = at([byId.get('pitchounes-romont'), byId.get('bistro11-duedingen')], '10:45');
  const {picks, count} = C.dayPicks(date, {limit: 1});
  const result = C.dayPicks(date, {limit: 1, weekCounts: false});
  assert.equal(count, 2);
  assert.deepEqual({...result}, {date, picks, count});
});

test('the day respects a short season, a dated closure and an unknown end', () => {
  const card = {...domino, days: [3], schedule: 'Wed 09:00–15:00'};
  const C = at([{...card, id: 'season', schedule: 'Sep–Oct: Wed 09:00–15:00'},
    {...card, id: 'closed', notes: ['Closed 30.12.2026']},
    {...card, id: 'unknown', events: [{date, start: '09:00'}]},
    {...card, id: 'uncertain', schedule: 'Wed 08:00–09:00, weather permitting'}], '12:00');
  assert.deepEqual(ids(C.filter(today)).sort(), ['uncertain', 'unknown']);
  assert.equal(C.doneToday(C.byId.get('uncertain')), false);
  assert.equal(C.doneToday(C.byId.get('unknown')), false);
});

test('public playgrounds without hours are suggestions only, separate from dated picks and verified access', () => {
  const {C} = loadStack({today: date, nowHm: '10:45'});
  const options = {age: P.ageOfMonths(30), near: C.townCentre('Fribourg')};
  const places = C.walkUpPlaces(date, options);
  assert.ok(places.includes(C.byId.get('domino-play')));
  assert.equal(C.accessOn(C.byId.get('domino-play'), date), null);
  assert.equal(P.admission(C.byId.get('domino-play')), 'unknown');
  const picks = C.dayPicks(date, {...options, only: () => true, limit: Infinity}).picks;
  assert.ok(!picks.some(p => places.includes(p.card)));
  for (const a of places) {
    assert.ok(C.is(a, 'playground') && a.status === 'active', a.id);
    assert.match(a.intro, /^Public (?:outdoor )?playground\b/i);
    assert.equal(a.schedule, 'Schedule not published');
    assert.doesNotMatch(a.intro, /school/i);
  }
});

test('a playground needs current, public and unrestricted evidence even when the trait still matches', () => {
  const changes = [
    {status: 'check'}, {status: 'closed'}, {status: 'future'}, {reviewAfter: '2026-12-29'},
    {scheduleValidThrough: '2026-12-29'}, {schedule: 'Open in summer only'}, {days: [3]},
    {events: [{date, start: '09:00'}]}, {min: 4}, {intro: 'Private playground'},
    {intro: 'Public playground on school grounds'}, {notes: ['Only for residents']},
    {notes: ['Closed 30.12.2026']}, {practical: {...domino.practical, booking: {value: true}}},
    {practical: {...domino.practical, openAccess: {value: null}}},
    {practical: {...domino.practical, warnings: ['Winter closure']}},
    {practical: {...domino.practical, playArea: {value: null}}}
  ];
  const cards = changes.map((change, i) => ({...domino, id: String(i), ...change}));
  const far = {...domino, id: 'far', town: 'Bulle'}, near = {...domino, id: 'near'};
  const unknown = {...domino, id: 'unknown', name: 'A', min: null, max: null, age: ''};
  const playground = Object.fromEntries([...cards, far, near, unknown].map(a => [a.id, 'Public playground']));
  const C = at([...cards, far, near, unknown, {...domino, id: 'no-trait'}], '12:00', {playground});
  assert.deepEqual(ids(C.walkUpPlaces(date, {age: P.ageOfMonths(30), near: C.townCentre('Fribourg')})), ['near', 'unknown', 'far']);
});

test('a weekly pattern alone cannot establish individual dates or an alternating venue', () => {
  for (const [id, day] of [['bulles-familles-murten', '2027-01-04'], ['family-cafe-murten', '2027-01-13']]) {
    const card = byId.get(id);
    const a = {...card, id:'group', events:[], days:[K.weekdayOf(day)], schedule:id.startsWith('bulles')
      ? 'Mondays 09:00–11:00. No season end date, holiday pauses or individual session dates are published.'
      : 'Wednesdays 09:00–11:00', notes:id.startsWith('bulles') ? [] : ['Meetings alternate between two venues.']};
    const make = item => K.create({activities:[item], regions:W.CATALOG_REGIONS, towns:W.CATALOG_TOWNS, planning:P,
      holidays:W.MINITANDEM_HOLIDAYS, traits:W.MINITANDEM_TRAITS, clock:{today:()=>day,nowHm:()=>'08:00'}});
    const C = make(a);
    assert.equal(C.dayPicks(day).count,0,id);
    assert.equal(C.whenInfo(a,today),null);
    assert.equal(C.week([a],today)[0].regular.length,0);
    assert.equal(C.closedToday(a),false);
    assert.ok(C.filter(K.defaultFilters()).includes(a));
    assert.equal(make({...a, events:[{date:day,start:'09:00',end:'11:00',address:'Venue A'}]}).dayPicks(day).count,1);
  }
});

test('an unpublished schedule or an appointment window is not an occurrence', () => {
  for (const [id, day, schedule] of [
    ['playgrounds-marly', '2027-02-07', 'Sundays 9:30 to 11:30 (municipal announcement; organiser page lists no dates at check time)'],
    ['kibim-murten', '2027-02-07', 'Schedule not published'],
    ['ptites-bottes-mamans', '2027-02-09', 'By arrangement, Mon–Sat; no fixed dates']
  ]) {
    const card = {...byId.get(id), schedule, events:[], days:[K.weekdayOf(day)], scheduleValidThrough:null};
    const C = K.create({activities:[card], regions:W.CATALOG_REGIONS, towns:W.CATALOG_TOWNS, planning:P,
      holidays:W.MINITANDEM_HOLIDAYS, traits:W.MINITANDEM_TRAITS, clock:{today:()=>day,nowHm:()=>'08:00'}});
    assert.equal(C.repeatsOn(card, day), false, id);
    assert.equal(C.repeatsOn({...card, english:card, schedule:'Traduction'}, day), false);
    assert.equal(C.week([card], K.defaultFilters())[0].regular.length, 0);
    assert.equal(C.dayPicks(day).count, 0);
    assert.ok(C.filter(K.defaultFilters()).includes(card));
    const dated = {...card, events:[{date:day,start:'09:00',end:'11:00'}]};
    assert.equal(C.requiresSessionDate(dated), false);
    assert.equal(C.sessionsOn(dated, day).length, 1);
    assert.equal(C.requiresSessionDate({...card, schedule:'Sundays 09:30–11:30; no dates for holiday workshops'}), false);
  }
});
