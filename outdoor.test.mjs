// Outings in the open air (outdoor.js and its use in catalogue.js and views.js): confirmed access, the public point of a card, the forecast the
// page keeps and what it says. Cards with access are made up here: no real card states it yet.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {accessFact, forecastFor, rain, dry} from './weather-fixture.mjs';

const TODAY = '2026-12-25', NOW = Date.parse('2026-12-25T08:20:00Z'), MIN = 60000, HOUR = 60 * MIN, plain = x => JSON.parse(JSON.stringify(x));
const base = loadStack({today: TODAY, nowHm: '09:20'}), O = base.window.MinitandemOutdoor, TOWNS = base.window.CATALOG_TOWNS;
const fact = (change = {}) => accessFact({text: 'Open to everyone at any time.', source: 'https://example.ch/walk', ...change});
// A stack with cards added to the catalogue, each made from a real outdoor place with its schedule taken out.
function withCards(cards, {today = TODAY, nowHm = '09:20', lang = 'en'} = {}) {
  const st = loadStack({today, nowHm, lang}), model = st.records.find(a => a.id === 'beaches');
  const made = cards.map(({openAccess, indoor = false, ...rest}, i) => {
    const card = {...structuredClone(plain(model)), id: 'made-' + i, name: 'Made ' + i, town: 'Plaffeien', region: 'sense', address: '', geo: null, format: 'self', status: 'active', days: [], events: [], schedule: 'Hours not published', notes: [], checked: '2026-12-01', scheduleValidThrough: '', ...rest};
    card.practical = {indoor: indoor === null ? {text: 'Not stated'} : {value: indoor, text: 'x'}, ...(openAccess ? {openAccess: fact(openAccess)} : {})};
    return card;
  });
  const W = st.window, C = st.K.create({activities: [...made], venues: [], regions: W.CATALOG_REGIONS, towns: TOWNS, coverage: W.CATALOG_COVERAGE, planning: st.P, clock: {today: () => today, nowHm: () => nowHm}, t: st.t, holidays: W.MINITANDEM_HOLIDAYS});
  return {...st, C, made, picks: (date = today, options = {}) => C.dayPicks(date, {limit: 99, ...options})};
}

test('Zurich time: sunrise and sunset, and the two nights the clocks change', () => {
  const near = (ms, hm) => assert.ok(Math.abs(O.minutes(O.local(ms).hm) - O.minutes(hm)) <= 3, O.local(ms).hm + ' ' + hm), bern = {lat: 46.948, lon: 7.447};
  for (const [date, rise, set] of [['2026-12-25', '08:15', '16:46'], ['2026-06-21', '05:35', '21:29'], ['2026-03-29', '07:15', '19:55'], ['2026-10-25', '07:03', '17:26']]) { const s = O.sun(date, bern); near(s.rise, rise); near(s.set, set); }
  assert.equal(O.moment('2026-03-29', '02:30'), null, 'that time does not exist');
  assert.equal(O.moment('2026-03-29', '03:00') - O.moment('2026-03-29', '01:00'), HOUR);
  assert.equal(O.moment('2026-10-25', '04:00') - O.moment('2026-10-25', '01:00'), 4 * HOUR);
  assert.equal(O.moment('2026-10-25', '24:00') - O.moment('2026-10-25', '00:00'), 25 * HOUR);
  assert.equal(O.sun('2026-12-25', null), null);
});

test('access: only a complete, sourced and recent statement counts, and every limit in it holds', () => {
  const bad = (fact, name) => { assert.notEqual(O.accessProblem(fact), '', name); assert.equal(O.accessOn(fact, TODAY, TOWNS.Plaffeien).state, 'unknown', name); };
  assert.equal(O.accessProblem(fact()), ''); assert.equal(O.accessProblem({...fact(), value: null}), '', 'nobody confirmed anything: a fact of its own');
  for (const [name, change] of Object.entries({'no text': {text: ' '}, 'no source': {source: 'http://x.ch'}, 'no date': {checked: '2026-13-01'}, 'a day that does not exist': {checked: '2026-02-30'}})) bad(fact(change), name);
  // Beside value nothing is allowed: it would be published without a check. That was the form of the first draft of this fact.
  for (const [name, beside] of Object.entries({season: {season: {from: '04-01', to: '10-31'}}, hours: {hours: {start: '10:00', end: '12:00'}}, note: {note: 'x'}, 'first draft': {mode: 'free'}, 'empty value': {value: {}}})) bad({...fact(), ...beside}, name);
  const {snow, ...short} = fact().value; bad({...fact(), value: short}, 'a part left out is not the same as no limit');
  for (const [name, parts] of Object.entries({'unknown mode': {mode: 'open'}, 'unknown part': {note: 'x'}, 'hours without hours': {mode: 'hours'}, 'free with hours': {hours: {start: '10:00', end: '12:00'}}, 'daylight with hours': {mode: 'daylight', hours: {start: '10:00', end: '12:00'}},
    'hours turned round': {mode: 'hours', hours: {start: '12:00', end: '10:00'}}, 'no such time': {mode: 'hours', hours: {start: '10:00', end: '25:00'}}, 'whole day as hours': {mode: 'hours', hours: {start: '00:00', end: '24:00'}}, 'extra key in hours': {mode: 'hours', hours: {start: '10:00', end: '12:00', note: 'x'}},
    'empty weekdays': {days: []}, 'weekday 8': {days: [8]}, 'weekday twice': {days: [1, 1]}, 'weekdays out of order': {days: [7, 1]}, 'all weekdays': {days: [1, 2, 3, 4, 5, 6, 7]},
    'month 13': {season: {from: '13-01', to: '02-01'}}, '30 February': {season: {from: '02-30', to: '10-31'}}, '31 April': {season: {from: '03-01', to: '04-31'}}, 'season of a year': {season: {from: '01-01', to: '12-31'}}, 'season of a year from April': {season: {from: '04-01', to: '03-31'}}, 'half a season': {season: {from: '04-01'}},
    'closure turned round': {closed: [{from: '2026-12-30', to: '2026-12-01'}]}, 'closure on no day': {closed: [{from: '2027-02-29', to: '2027-03-01'}]}, 'no closure': {closed: []}, 'closures overlap': {closed: [{from: '2026-12-01', to: '2026-12-31'}, {from: '2026-12-31', to: '2027-01-05'}]},
    'closures out of order': {closed: [{from: '2027-01-01', to: '2027-01-02'}, {from: '2026-12-24', to: '2026-12-26'}]}, 'closure outside the season': {season: {from: '04-01', to: '10-31'}, closed: [{from: '2026-12-24', to: '2026-12-26'}]}, 'closure on days that are shut anyway': {days: [6, 7], closed: [{from: '2026-12-28', to: '2026-12-30'}]}, snow: {snow: 'yes'}})) bad(fact(parts), name);
  const on = (change, date = TODAY, point = TOWNS.Plaffeien) => { assert.equal(O.accessProblem(fact(change)), ''); return O.accessOn(fact(change), date, point); };
  assert.equal(on({}).state, 'free');
  const light = on({mode: 'daylight'}); assert.equal(light.state, 'daylight'); assert.match(O.local(light.start).hm, /^08:1/); assert.match(O.local(light.end).hm, /^16:4/);
  assert.deepEqual(plain(on({mode: 'daylight'}, TODAY, null)), {state: 'daylight', start: null, end: null}, 'no point: no time is claimed');
  const winter = {season: {from: '12-15', to: '03-15'}};
  assert.equal(on(winter).state, 'free'); assert.equal(on(winter, '2027-02-01').state, 'free'); assert.equal(on(winter, '2027-04-01').state, 'season'); assert.equal(on(winter, '2027-03-15').state, 'free'); assert.equal(on(winter, '2027-03-16').state, 'season');
  assert.equal(on({season: {from: '04-01', to: '10-31'}}).state, 'season'); assert.equal(on({season: {from: '02-29', to: '10-31'}}).state, 'season', 'a leap day is a day of the year');
  assert.equal(on({closed: [{from: '2026-12-24', to: '2026-12-26'}, {from: '2026-12-27', to: '2026-12-27'}]}).state, 'closed'); assert.equal(on({days: [6, 7]}).state, 'closed'); assert.equal(on({days: [6, 7]}, '2026-12-26').state, 'free');
  assert.equal(O.accessOn({...fact(), value: null}, TODAY, TOWNS.Plaffeien).state, 'unknown'); assert.equal(on({checked: '2025-11-01'}).state, 'unknown', 'a confirmation older than a year'); assert.equal(on({checked: '2026-12-26'}).state, 'unknown', 'a confirmation from the future');
});

test('B01: five places visited on one\'s own: free, daylight, out of season, nothing confirmed, closed', () => {
  const st = withCards([{openAccess: {}}, {openAccess: {mode: 'daylight'}}, {openAccess: {season: {from: '04-01', to: '10-31'}}}, {}, {openAccess: {closed: [{from: TODAY, to: TODAY}]}}]);
  const day = st.picks();
  assert.deepEqual(plain(day.picks.map(p => [p.card.id, p.kind])).sort(), [['made-0', 'open'], ['made-1', 'open']]);
  assert.equal(day.count, 2); assert.equal(day.more, 0); assert.equal(day.places, 0);
  st.state.age = null;
  const html = loadView(st).today({date: TODAY});
  assert.match(html, /<b>Freely accessible<\/b>/); assert.match(html, /<b>In daylight, 08:1\d–16:4\d<\/b>/); assert.ok(!/open now/i.test(html), 'never "open now"');
  // An empty list of weekdays, the format or a free price prove nothing; a place that meets every day by its hours but is closed is left out.
  assert.equal(withCards([{priceKind: 'free'}]).picks().count, 0);
  const daily = {days: [1, 2, 3, 4, 5, 6, 7], schedule: 'Daily 10:00–17:00'};
  assert.equal(withCards([daily]).picks('2026-12-29').picks[0].kind, 'place'); assert.equal(withCards([{...daily, openAccess: {closed: [{from: '2026-12-29', to: '2026-12-29'}]}}]).picks('2026-12-29').count, 0);
  // Daylight is over at 17:00; without a point the current day is not offered at all.
  assert.equal(withCards([{openAccess: {mode: 'daylight'}}], {nowHm: '17:00'}).picks().count, 0); assert.equal(withCards([{openAccess: {}}], {nowHm: '17:00'}).picks().count, 1);
  assert.equal(withCards([{openAccess: {mode: 'daylight'}, town: 'Nowhere'}]).picks().count, 0);
  // Age, course, archive and a closure in the card's own words still hold.
  assert.equal(withCards([{openAccess: {}, status: 'closed'}, {openAccess: {}, status: 'future'}]).picks().count, 0);
  assert.equal(withCards([{openAccess: {}, scheduleValidThrough: '2026-12-01'}]).picks().count, 0);
});
const loadView = st => st.window.MinitandemViews.create({t: st.t, C: st.C, P: st.P, X: st.X, F: st.F, store: st.store, state: () => st.state, shown: a => a, inEnglish: () => '', lang: () => 'en', origin: 'https://minitandem.ch', syncConnected: () => false});

test('no real card states access yet, so none is promoted; places stay findable', () => {
  assert.equal(base.records.filter(a => a.practical?.openAccess).length, 0);
  for (let n = 0; n < 7; n++) assert.ok(!base.C.dayPicks(base.K.addDays(TODAY, n), {limit: 99}).picks.some(p => p.kind === 'open'));
});

test('B03: the point of a card: one per place, the session\'s own town, nothing where it is not certain', () => {
  const card = change => ({id: 'x', town: 'Plaffeien', address: 'Dorf 1, 1716 Plaffeien', geo: null, events: [], practical: {indoor: {value: false}}, ...change}), at = (change, event) => O.pointFor(card(change), TOWNS, event);
  assert.equal(at({}).id, 't-plaffeien'); assert.equal(at({}).exact, false);
  const exact = {geo: {lat: 46.74012, lon: 7.28849}}; assert.equal(at(exact).id, at({...exact, id: 'y'}).id); assert.equal(at(exact).exact, true);
  assert.equal(at({...exact, addressPrecision: 'area'}).id, 't-plaffeien');
  assert.equal(at(exact, {address: 'Seestrasse 2, 1711 Schwarzsee'}).id, 't-schwarzsee', 'a session elsewhere takes its own town');
  assert.equal(at(exact, {address: 'at the forest hut'}), null, 'elsewhere, but not said where'); assert.equal(at({town: 'Giffers / Tentlingen'}), null); assert.equal(at({town: 'Atlantis'}), null);
  for (const indoor of [{value: true}, {text: 'both'}, undefined]) assert.equal(at({practical: {indoor}}), null, 'only what is confirmed to be outdoors');
  assert.equal(at({id: 'riggli', town: 'Schwarzsee'}), null, 'a top station far above its village');
  assert.ok(base.records.some(a => a.id === 'riggli'));
  assert.notEqual(O.townPoint(TOWNS, 'Schwarzsee').id, O.townPoint(TOWNS, 'Tafers').id);
});

test('hours: rain belongs to the hour before its time stamp; a gap or an unknown code is not a dry hour', () => {
  const t0 = Date.parse('2026-12-25T12:00:00Z') / 1000, read = (point, hours = [0, 1, 2, 3].map(i => t0 + i * 3600)) => O.readHours({version: 2, source: 'Open-Meteo', blocks: [{updated: '2026-12-25T11:50:00Z', hours, points: [{id: 'a', code: [1, 1, 61, 3], temp: [5, 6, 7, 8], prob: [0, 10, 80, 5], mm: [0, 0, 2, 0], ...point}]}]});
  const h = read({}).points.get('a').hours;
  assert.deepEqual(plain(h.map(x => [O.local(x.at).hm, x.temp, x.kind, O.wetness(x)])), [['13:00', 5, 'clear', 'none'], ['14:00', 6, 'rain', 'likely'], ['15:00', 7, 'cloudy', 'none']]);
  const gap = read({mm: [0, null, 2, 0]}).points.get('a').hours; assert.equal(O.wetness(gap[0]), ''); assert.equal(O.together(gap).wet, '');
  assert.equal(read({code: [1, 42, 61, 3]}).points.get('a').hours[1].kind, 'rain'); assert.equal(read({code: [42, 42, 42, 42]}).points.get('a').hours[0].kind, '');
  assert.equal(read({temp: [5, 6, 7]}), null, 'a short series'); assert.equal(read({temp: [5, 600, 7, 8]}), null); assert.equal(read({}, [t0, t0 + 7200, t0 + 10800, t0 + 14400]).points.get('a').hours.length, 2, 'a missing hour leaves a gap');
  assert.equal(O.covering(h, h[0].at, h[2].at + HOUR).length, 3); assert.equal(O.covering([h[0], h[2]], h[0].at, h[2].at + HOUR).length, 0);
  assert.equal(O.wetness({prob: 20, mm: 0, kind: 'cloudy'}), 'possible'); assert.equal(O.wetness({prob: 60, mm: 0, kind: 'cloudy'}), 'likely');
});

test('B05, B08: any other answer is no forecast, without an error; another version is not read; the flag off asks nothing', async () => {
  const json = (body, {status = 200, type = 'application/json'} = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'Content-Type': type}});
  const good = {version: 2, source: 'Open-Meteo', blocks: [{updated: '2026-12-25T08:00:00Z', dates: [TODAY], points: [{id: 'a', name: 'A', code: [0], min: [0], max: [0]}]}]};
  const make = (answer, enabled = true) => { const calls = []; return {calls, f: O.forecast({enabled: () => enabled, now: () => NOW, fetch: async (...a) => { calls.push(a); return answer(); }})}; };
  const ok = make(() => json(good)); assert.equal(await ok.f.loadDays(), true); assert.deepEqual(plain(ok.f.day('a', TODAY)), {kind: 'clear', min: 0, max: 0, updated: Date.parse('2026-12-25T08:00:00Z'), age: 'fresh'}); assert.equal(ok.f.day('b', TODAY), null);
  assert.equal(ok.calls[0][0], '/api/v1/weather/days'); assert.equal(ok.calls[0][1].credentials, 'omit');
  for (const [name, answer] of Object.entries({404: () => json({}, {status: 404}), 503: () => json({error: 'x'}, {status: 503}), offline: () => { throw new TypeError('Failed to fetch'); }, malformed: () => json('{"blocks":['), html: () => json('<html>', {type: 'text/html'}), empty: () => json({}), 'no blocks': () => json({...good, blocks: []}),
    'version 1': () => json({updated: '2026-12-25T08:00:00Z', source: 'Open-Meteo', points: [{id: 'a', days: []}]}), 'version 3': () => json({...good, version: 3}), 'short series': () => json({...good, blocks: [{...good.blocks[0], points: [{id: 'a', code: [], min: [1], max: [2]}]}]})})) {
    const {f, calls} = make(answer); await f.loadDays(); assert.equal(f.day('a', TODAY), null, name); await f.loadDays(); assert.equal(calls.length, 1, name + ': not asked again at once');
  }
  const off = make(() => json(good), false); await off.f.loadDays(); await off.f.loadHours(); assert.equal(off.calls.length, 0); assert.equal(off.f.day('a', TODAY), null);
});

test('B06: a stored or open copy keeps the time the service fetched it: old after 90 minutes, gone after six hours', async () => {
  let now = NOW, up = true; const calls = [], store = new Map(), storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  const body = () => ({version: 2, source: 'Open-Meteo', blocks: [{updated: new Date(NOW).toISOString(), dates: [TODAY], points: [{id: 'a', name: 'A', code: [0], min: [1], max: [2]}]}]});
  const page = () => O.forecast({enabled: () => true, now: () => now, storage, fetch: async () => { calls.push(now); return up ? new Response(JSON.stringify(body()), {headers: {'Content-Type': 'application/json'}}) : new Response('', {status: 503}); }});
  const f = page(); await Promise.all([f.loadDays(), f.loadDays()]); assert.equal(calls.length, 1, 'one request at a time');
  now += 30 * MIN; const second = page(); assert.equal(await second.loadDays(), true); assert.equal(calls.length, 1, 'a new page reads the copy'); assert.equal(second.day('a', TODAY).updated, NOW);
  now = NOW + 95 * MIN; assert.equal(f.day('a', TODAY).age, 'old'); up = false; await f.loadDays(); assert.equal(calls.length, 2); await f.loadDays(); assert.equal(calls.length, 2, 'a minute between tries'); now += MIN; await f.loadDays(); assert.equal(calls.length, 3);
  up = true; now += MIN; await f.loadDays(); assert.equal(f.day('a', TODAY).age, 'old', 'reading it again does not make it fresh');
  const n = calls.length; now += 5 * MIN; await f.loadDays(); assert.equal(calls.length, n, 'the service had nothing newer: ten minutes'); now += 6 * MIN; await f.loadDays(); assert.equal(calls.length, n + 1);
  now = NOW + 6 * HOUR + MIN; assert.equal(f.day('a', TODAY), null); const third = page(); up = false; await third.loadDays(); assert.equal(third.day('a', TODAY), null);
});

test('B02: every outdoor card has the forecast of its own place and time; a place indoors has no line', async () => {
  const session = (town, start, end) => ({format: 'dropin', town, events: [{date: TODAY, start, end, title: ''}]});
  const st = withCards([session('Plaffeien', '14:00', '15:00'), session('Schwarzsee', '14:00', '15:00'), session('Murten', '14:00', '17:00'), {...session('Bulle', '14:00', '15:00'), indoor: true}, {...session('Bulle', '14:00', '15:00'), indoor: null}, {openAccess: {}, town: 'Murten', category: 'nature'}]);
  const V = loadView(st), lat = name => TOWNS[name].lat, is = (p, name) => Math.abs(p.lat - lat(name)) < 0.001;
  const weather = await forecastFor(st, {now: () => NOW, sky: (p, t) => is(p, 'Plaffeien') ? rain : is(p, 'Schwarzsee') ? {code: 0, temp: -1} : is(p, 'Murten') ? (t > Date.parse('2026-12-25T14:00:00Z') ? rain : {...dry, temp: 5}) : dry});
  const line = (html, id) => (html.match(new RegExp(`data-wx="pick:${id}"[^>]*>([^]*?)</span></span></span><span class="r-marks"`))?.[1] || '').replace(/<svg[^]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const all = {}; for (const {id} of st.made) all[id] = line(withOnly(st, id).today({date: TODAY, weather}), id);
  assert.equal(all['made-0'], 'Weather forecast for Plaffeien: 4° rain likely · 14:00–15:00'); assert.equal(all['made-1'], 'Weather forecast for Schwarzsee: −1° clear · 14:00–15:00');
  assert.equal(all['made-2'], 'Weather forecast for Murten: 4–5° rain likely · 14:00–17:00'); assert.equal(all['made-3'], ''); assert.equal(all['made-4'], '');
  assert.equal(all['made-5'], 'Weather forecast for Murten: 5° clear · 10:00', 'at one\'s own time: the next full hour that suits');
  assert.ok(!/data-wx="pick:made-[34]"/.test(V.today({date: TODAY, weather})), 'and no empty place either');
  // Another day: beyond the hours only the day; without a departure the forecast of the place stays.
  const later = withCards([{openAccess: {}}]), html = loadView(later).today({date: '2026-12-29', weather}); assert.match(html, /<b>4°<\/b> rain possible <span class="p-dist">· whole day<\/span><\/span><\/span>/); assert.match(html, /open-meteo\.com/, 'the source is there although the header is empty');
  assert.match(html, /data-wx="start"><\/div>/);
});
function withOnly(st, id) { const C = st.K.create({activities: st.made.filter(a => a.id === id), venues: [], regions: st.window.CATALOG_REGIONS, towns: TOWNS, coverage: {}, planning: st.P, clock: {today: () => TODAY, nowHm: () => '09:20'}, t: st.t, holidays: st.window.MINITANDEM_HOLIDAYS}); return loadView({...st, C}); }

test('the page of a card: place, date, hours from now on, time and source; old data without a suggestion; nothing for a day beyond the forecast', async () => {
  const st = withCards([{openAccess: {}}, {}, {indoor: true}, {town: 'Murten', format: 'dropin', events: [{date: '2026-12-26', start: '15:00', end: '16:00', title: ''}, {date: '2027-02-01', start: '15:00', end: '16:00', title: ''}]}]), V = loadView(st);
  let now = NOW; const weather = await forecastFor(st, {now: () => now, sky: (p, t) => t > Date.parse('2026-12-25T13:00:00Z') ? rain : dry}), box = (a, options) => V.detail(a, {weather, ...options}).match(/<section class="dsec d-wx">([^]*?)<\/section>/)?.[1] || '';
  const free = box(st.made[0]);
  assert.match(free, /Plaffeien · Friday 25 December/); assert.match(free, /Next dry hour, from 10:00: <b>6°<\/b>/); assert.match(free, /<ol class="wx-hours"[^>]*><li><span>09:00/); assert.ok(!free.includes('<span>08:00')); assert.match(free, /centre of Plaffeien/); assert.match(free, /Fetched Fri 25 Dec, 09:20/); assert.match(free, /open-meteo\.com/); assert.ok(!free.includes('not confirmed'));
  assert.match(box(st.made[1]), /not confirmed/); assert.ok(!box(st.made[1]).includes('Next dry')); assert.equal(box(st.made[2]), '');
  assert.ok(!/<li[^>]*><span>(?:1[89]|2[01]):00<\/span><svg[^>]*><circle cx="16"/.test(free), 'no sun after sunset');
  const session = box(st.made[3]); assert.match(session, /Murten · Saturday 26 December/, 'a direct link shows the next session'); assert.match(session, /At 15:00–16:00: <b>4°<\/b> rain likely/); assert.equal((session.match(/class="on"/g) || []).length, 1);
  assert.equal(box(st.made[3], {date: '2027-02-01'}), ''); assert.match(box(st.made[0], {date: '2026-12-30'}), /Whole day/); assert.ok(!box(st.made[0], {date: '2026-12-30'}).includes('wx-hours'), 'no invented hours');
  st.state.near = {...TOWNS.Bulle, kind: 'town', name: 'Bulle'}; assert.match(box(st.made[0]), /Where you start, Bulle: /); st.state.near = null;
  now += 2 * HOUR; const old = box(st.made[0]); assert.match(old, /older than usual/); assert.ok(!old.includes('Next dry')); now += 5 * HOUR; assert.match(box(st.made[0]), /No forecast at the moment/);
  // The two answers may be of different age: the page names the older time, never the newer one for both.
  let later = NOW; const mixed = await forecastFor(st, {now: () => later, load: false}); await mixed.loadDays(); later += 2 * HOUR; await mixed.loadHours();
  const both = V.detail(st.made[0], {weather: mixed}); assert.match(both, /wx-hours/); assert.match(both, /Fetched Fri 25 Dec, 09:20/); assert.match(both, /older than usual/);
  assert.equal(V.detail(st.made[0]).includes('d-wx'), false, 'no forecast service: nothing');
});

test('B07: the two requests are the same for everyone', async () => {
  const seen = [];
  for (const near of [{kind: 'geo', lat: 46.1234, lon: 7.4321}, {...TOWNS.Bulle, kind: 'town', name: 'Bulle'}, null]) {
    const calls = [], f = O.forecast({enabled: () => true, now: () => NOW, fetch: async (...args) => { calls.push(args); return new Response('{}'); }});
    base.state.near = near; base.V.today({date: TODAY, weather: f}); await f.loadDays(); await f.loadHours(); seen.push(JSON.stringify(calls));
  }
  base.state.near = null; assert.equal(new Set(seen).size, 1); assert.ok(!/46\.|7\.4|Bulle/.test(seen[0]));
});
