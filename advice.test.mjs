// Suggestions from the forecast (outdoor.js plan, views.js outings and visitPlan), behind a switch of their own that is off by default. All weather
// and all places here are invented.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {forecastFor, rain, dry} from './weather-fixture.mjs';
import {adviceEnabled, weatherEnabled} from './features.mjs';

const TODAY = '2026-12-25', MIN = 60000, HOUR = 60 * MIN, base = loadStack({today: TODAY, nowHm: '10:00'}), O = base.window.MinitandemOutdoor, TOWNS = base.window.CATALOG_TOWNS;
const at = (hm, date = TODAY) => O.moment(date, hm), hm = ms => O.local(ms).hm;
// Hours from 09:00 to 22:00; change(h, clock) alters one.
const hours = (change = () => ({}), age = 'fresh', date = TODAY) => ({age, updated: at('09:00', date), hours: Array.from({length: 13}, (_, i) => { const t = at('09:00', date) + i * HOUR; return {at: t, temp: 5, kind: 'clear', icy: false, prob: 5, mm: 0, ...change(hm(t))}; }).filter(h => !h.gone)});
const WET = {kind: 'rain', prob: 85, mm: 1}, until13 = c => c >= '13:00' ? WET : {}, FREE = [{start: at('11:00'), end: at('16:00')}];
const plan = more => O.plan({exact: true, free: FREE, hours: hours(until13), stay: 90, travel: 30, now: at('10:00'), ...more});
const show = w => w.state === 'none' ? w.reason : [w.state, hm(w.start), w.end ? hm(w.end) : '', w.leave ? hm(w.leave) : '', hm(w.until)].join(' ');

test('C01: dry until 13:00, open 11:00–16:00, half an hour away, 90 minutes: 11:00–12:30', () => assert.equal(show(plan({})), 'window 11:00 12:30 10:30 13:00'));
test('C02: two hours away only one dry hour is left: no advice to hurry', () => assert.equal(show(plan({travel: 120})), 'rain'));
test('C03: without the way a time there, no time to leave; without a length no visit is proposed', () => {
  assert.equal(show(plan({travel: null})), 'window 11:00 12:30  13:00'); assert.equal(plan({travel: null}).leave, null);
  assert.equal(show(plan({travel: null, stay: null})), 'hours 11:00   13:00');
});
test('C05: a gap, a storm, ice, fog, an old forecast or only the town\'s forecast give no advice, each with its reason', () => {
  const all = c => hours(h => h >= '12:00' ? c : {});
  assert.equal(show(plan({hours: hours(h => h === '12:00' ? {gone: true} : h > '12:00' ? WET : {})})), 'rain'); assert.equal(show(plan({hours: hours(h => h >= '12:00' ? {gone: true} : {})})), 'gap');
  assert.equal(show(plan({hours: all({prob: null})})), 'gap'); assert.equal(show(plan({hours: all({mm: null})})), 'gap'); assert.equal(show(plan({hours: all({kind: ''})})), 'gap'); assert.equal(show(plan({hours: all({temp: null})})), 'gap');
  assert.equal(show(plan({hours: all({kind: 'storm', prob: 5})})), 'storm'); assert.equal(show(plan({hours: all({icy: true})})), 'storm'); assert.equal(show(plan({hours: all({kind: 'fog'})})), 'fog'); assert.equal(show(plan({hours: all({temp: -12})})), 'temperature'); assert.equal(show(plan({hours: all({prob: 20})})), 'rain');
  assert.equal(show(plan({hours: hours(() => ({}), 'old')})), 'old'); assert.equal(show(plan({exact: false})), 'centre'); assert.equal(show(plan({hours: null})), 'forecast'); assert.equal(show(plan({free: []})), 'access');
  const snow = all({kind: 'snow', prob: 80, mm: 0.8}); assert.equal(show(plan({hours: snow})), 'rain'); assert.match(show(plan({hours: snow, snowOk: true})), /^window 11:00/, 'snow is fine only where the place says so'); assert.equal(show(plan({hours: all({icy: true, kind: 'snow'}), snowOk: true})), 'storm');
});
test('a later window counts when the first is wet; the earliest one that fits is taken; whole zero and freezing temperatures are temperatures', () => {
  assert.equal(show(plan({hours: hours(h => h < '13:00' ? WET : {temp: 0})})), 'window 13:00 14:30 12:30 16:00');
  assert.equal(show(plan({now: at('10:50')})), 'window 11:30 13:00 11:00 13:00', 'rounded up to a quarter of an hour'); assert.equal(show(plan({now: at('15:00')})), 'late');
});
test('C07: nothing that is over; midnight, the last hours of the forecast and the two nights the clocks change', () => {
  assert.equal(show(plan({now: at('23:50')})), 'late'); assert.equal(show(plan({free: [{start: at('20:00'), end: at('24:00')}], now: at('21:15'), travel: null, hours: hours()})), 'gap', 'beyond the last hour nothing is made up');
  for (const [date, last] of [['2026-03-29', 2 * HOUR], ['2026-10-25', 4 * HOUR]]) {
    const start = at('01:00', date), list = Array.from({length: 6}, (_, i) => ({at: start + i * HOUR, temp: 5, kind: 'clear', icy: false, prob: 0, mm: 0}));
    const w = O.plan({exact: true, free: [{start, end: start + 5 * HOUR}], hours: {age: 'fresh', hours: list}, stay: 120, travel: null, now: start}); assert.equal(w.end - w.start, 2 * HOUR); assert.equal(at('04:00', date) - start, last);
    assert.equal(O.hoursOn([...list], date).length, 6, 'each hour once');
  }
});

test('snow allowed lifts no other limit: cold, heavy snow, ice and gaps still count; sun for the day is no sun for the visit', () => {
  const snow = {temp: -2, kind: 'snow', prob: 90, mm: 0.5, icy: false};
  assert.equal(O.unfit(snow, true), ''); assert.equal(O.unfit(snow, false), 'rain');
  assert.equal(O.unfit({...snow, temp: -24}, true), 'temperature'); assert.equal(O.unfit({temp: -24, kind: 'snow', prob: 98, mm: 3}, true), 'rain'); assert.equal(O.unfit({...snow, mm: 3}, true), 'rain'); assert.equal(O.unfit({...snow, icy: true}, true), 'storm'); assert.equal(O.unfit({...snow, mm: null}, true), 'gap'); assert.equal(O.unfit({...snow, kind: 'rain'}, true), 'rain');
  const g = {age: 'fresh', kind: 'clear', wet: 'none', mode: 'visit'};
  assert.equal(O.sunny(g), true); assert.equal(O.sunny({...g, mode: 'next', kind: 'partly'}), true);
  for (const change of [{mode: 'day', wet: ''}, {mode: 'day'}, {wet: ''}, {wet: 'possible'}, {kind: 'cloudy'}, {kind: ''}, {age: 'old'}]) assert.equal(O.sunny({...g, ...change}), false, JSON.stringify(change));
  const gap = hours(h => h === '13:00' ? {gone: true} : h > '13:00' ? WET : {}); assert.equal(hm(O.suitableUntil(gap.hours, at('11:00'), at('22:00'))), '13:00');
});

// The page.
const FACT = {value: 'hours', hours: {start: '11:00', end: '16:00'}, text: 'Invented.', source: 'https://example.org/x', checked: '2026-12-01'}, EXACT = {geo: {lat: 46.9279, lon: 7.1171}, address: 'Weg 1, 3280 Murten', addressPrecision: 'address'};
function stack(cards, {advice = true, nowHm = '10:00', lang = 'en'} = {}) {
  const st = loadStack({today: TODAY, nowHm, lang}), model = st.records.find(a => a.id === 'beaches');
  const made = cards.map(({access, indoor = false, booking, ...rest}, i) => ({...structuredClone(JSON.parse(JSON.stringify(model))), id: 'c' + i, name: 'Card ' + i, town: 'Murten', region: 'see', address: '', geo: null, format: 'self', status: 'active', days: [], events: [], schedule: '', notes: [], checked: '2026-12-01', ...rest, practical: {indoor: {value: indoor, text: 'x'}, ...(booking === undefined ? {} : {booking: {value: booking, text: 'x'}}), ...(access ? {openAccess: {...FACT, ...access}} : {})}}));
  const W = st.window, C = st.K.create({activities: made, venues: [], regions: W.CATALOG_REGIONS, towns: TOWNS, coverage: {}, planning: st.P, clock: {today: () => TODAY, nowHm: () => nowHm}, t: st.t, holidays: W.MINITANDEM_HOLIDAYS});
  const V = W.MinitandemViews.create({t: st.t, C, P: st.P, X: st.X, F: st.F, store: st.store, state: () => st.state, shown: a => a, inEnglish: () => '', lang: () => lang, origin: 'https://minitandem.ch', syncConnected: () => false, advice: () => advice});
  return {...st, C, V, made};
}
const NOW = () => at('10:00'), ids = html => [...html.matchAll(/data-pick="(\w+):\d+"/g)].map((m, i) => [...html.matchAll(/data-id="(c\d+)"/g)][i][1]);
const town = (p, name) => Math.abs(p.lat - TOWNS[name].lat) < 0.002, output = (st, card, weather) => st.V.detail(card, {weather}).match(/data-wx="plan">([^]*?)<\/div><\/details>/)?.[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') || '';

test('C01–C04 on the page: the time, when to leave and why; limits come before the weather; a session is never moved', async () => {
  const st = stack([{...EXACT, access: {}}, {access: {}}, {...EXACT, access: {}, booking: true}, {...EXACT, access: {}, min: 5, max: 6}, {...EXACT}, {...EXACT, format: 'dropin', events: [{date: TODAY, start: '15:00', end: '16:00', title: ''}]}, {...EXACT, access: {closed: [{from: TODAY, to: TODAY}]}}]);
  const weather = await forecastFor(st, {cards: st.made, now: NOW, sky: (p, t) => t > at('13:00') ? rain : dry}), say = i => output(st, st.made[i], weather);
  assert.match(say(0), /No rain or snow expected from 11:00 to 13:00.*Choose how long/); assert.ok(!/Suggestion|Set off/.test(say(0)));
  st.state.stay = 90; assert.match(say(0), /A good time there: 11:00–12:30/); assert.ok(!say(0).includes('Set off')); st.state.travel = 30; assert.match(say(0), /Suggestion: 11:00–12:30 Set off by 10:30\. No rain or snow is expected there until 13:00\..*not a time set by the organiser/);
  st.state.travel = 120; assert.match(say(0), /Rain or snow is possible.*Places indoors that day/);
  assert.match(say(1), /only have the forecast for the town centre/); assert.match(say(2), /need to book/); assert.match(say(4), /don’t know for certain/); assert.equal(say(5), ''); assert.match(say(6), /Closed/);
  const young = st.store.personal.age; st.store.personal.age = 3; assert.match(say(3), /not for the age/); st.store.personal.age = young;
  assert.match(st.V.detail(st.made[5], {weather}), /At 15:00–16:00: <b>4°<\/b> rain likely/);
});

test('C06: where it is sunny: by the forecast of the place and the chosen distance; dry clouds are not sun; going back gives the same list', async () => {
  const light = {access: {value: 'daylight', hours: undefined}}, st = stack([{...light}, {...light, town: 'Bulle', region: 'gruyere'}, {...light, town: 'Kerzers'}]);
  for (const c of st.made) delete c.practical.openAccess.hours;
  const weather = await forecastFor(st, {cards: st.made, now: NOW, sky: p => town(p, 'Murten') || town(p, 'Bulle') ? {code: 0} : town(p, 'Kerzers') ? {code: 3} : rain}), day = advice => st.V.today({date: TODAY, weather, advice});
  st.state.near = {...TOWNS.Fribourg, kind: 'town', name: 'Fribourg'}; const before = day('');
  assert.deepEqual(ids(day('sunny')).sort(), ['c0', 'c1']); st.state.f.radius = 15; assert.deepEqual(ids(day('sunny')), ['c0']); st.state.f.radius = 0;
  assert.equal(day(''), before); assert.match(before, /data-advice="sunny" aria-pressed="false"/);
  const none = stack([{access: {}, town: 'Murten'}]), wet = await forecastFor(none, {cards: none.made, now: NOW, sky: () => rain}), html = none.V.today({date: TODAY, weather: wet, advice: 'sunny'}); assert.match(html, /Nothing suitable that we can be sure of/); assert.match(html, /Back to all/); assert.ok(!html.includes('Places indoors'), 'no empty heading');
});

test('before the rain: only exact places that stay dry for a while and then do not; a session only when the whole of it is dry', async () => {
  const session = (start, end) => ({...EXACT, format: 'dropin', schedule: 'On dates', events: [{date: TODAY, start, end, title: ''}]});
  const st = stack([{...EXACT, access: {}}, {access: {}}, session('11:00', '12:00'), session('12:30', '14:00')]), weather = await forecastFor(st, {cards: st.made, now: NOW, sky: (p, t) => t > at('13:00') ? rain : dry}), html = st.V.today({date: TODAY, weather, advice: 'dry'});
  assert.deepEqual(ids(html).sort(), ['c0', 'c2']); assert.equal((html.match(/no rain expected until 13:00/g) || []).length, 2);
  const always = await forecastFor(st, {cards: st.made, now: NOW, sky: () => dry}); assert.deepEqual(ids(st.V.today({date: TODAY, weather: always, advice: 'dry'})), []);
  assert.ok(!st.V.today({date: '2026-12-29', weather, advice: 'dry'}).includes('adviceTitle'), 'no hours that far ahead');
});

test('where snow is allowed and possible, the text says so in each language and never promises none', async () => {
  const words = {en: [/Light snow possible, no rain/, /Light snow is possible there/, /[Nn]o rain or snow/], de: [/leichter Schneefall möglich, kein Regen/, /Leichter Schneefall ist dort möglich/, /kein Regen oder Schnee/], fr: [/Faibles chutes de neige possibles, pas de pluie/, /De faibles chutes de neige sont possibles/, /[Nn]i pluie ni neige/]};
  for (const [lang, [hoursSay, whySay, never]] of Object.entries(words)) for (const snowy of [true, false]) {
    const st = stack([{...EXACT, access: {snow: true}}], {lang}), weather = await forecastFor(st, {cards: st.made, now: NOW, sky: () => snowy ? {code: 71, temp: -1, prob: 80, mm: 0.4} : dry});
    const first = output(st, st.made[0], weather); st.state.stay = 90; const second = output(st, st.made[0], weather);
    if (snowy) { assert.match(first, hoursSay, lang); assert.match(second, whySay, lang); assert.doesNotMatch(first + second, never, lang); assert.deepEqual(ids(st.V.today({date: TODAY, weather, advice: 'dry'})), []); }
    else { assert.match(first, never, lang); assert.match(second, never, lang); }
  }
});

test('a session: no end is made up for a suggestion, a gap is not dry, and a sunny day with rain or a gap at its time is not sunny', async () => {
  const session = (start, end) => ({...EXACT, format: 'dropin', schedule: 'On dates', events: [{date: TODAY, start, end, title: ''}]}), build = async (list, sky) => { const st = stack(list); return {st, weather: await forecastFor(st, {cards: st.made, now: NOW, sky})}; };
  const dryUntil = change => (p, t) => t > at('15:00') ? rain : change?.(hm(t)) || dry, picksOf = ({st, weather}, advice, date = TODAY) => ids(st.V.today({date, weather, advice}));
  assert.deepEqual(picksOf(await build([session('11:00', '12:00'), session('11:00', '')], dryUntil()), 'dry'), ['c0']); assert.deepEqual(picksOf(await build([session('11:00', '12:00'), session('11:00', '')], () => dry), 'sunny'), ['c0']);
  assert.deepEqual(picksOf(await build([session('11:00', '12:00')], dryUntil(c => c === '14:00' ? {prob: null} : null)), 'dry'), [], 'a gap between the session and the rain');
  // The stamp of 12:00 holds the rain of 11:00–12:00.
  for (const [name, bad] of [['rain', {prob: 90, mm: 1}], ['gap', {prob: null}]]) assert.deepEqual(picksOf(await build([session('11:00', '12:00')], (p, t) => hm(t) === '12:00' ? {...dry, ...bad} : dry), 'sunny'), [], name);
  const open = await build([session('11:00', '')], () => dry), html = open.st.V.today({date: TODAY, weather: open.weather}) + open.st.V.detail(open.st.made[0], {weather: open.weather});
  assert.match(html, /· 11:00<\/span>/); assert.match(html, /At 11:00: <b>/); assert.ok(!html.includes('11:00–12:00'), 'no end is made up');
  assert.ok(!/data-advice=|adviceTitle/.test(open.st.V.today({date: '2026-12-29', weather: open.weather, advice: 'sunny'})), 'no suggestion for days without hours');
});

test('C08: the switch is separate and off by default; off, the screen and the card are those of the forecast alone; without the weather neither is there', async () => {
  assert.equal(adviceEnabled({}), false); assert.equal(adviceEnabled({MINITANDEM_WEATHER: '1'}), false); assert.equal(adviceEnabled({MINITANDEM_ADVICE: '1'}), false); assert.equal(adviceEnabled({MINITANDEM_WEATHER: '1', MINITANDEM_ADVICE: '1'}), true); assert.equal(weatherEnabled({MINITANDEM_ADVICE: '1'}), false);
  const st = stack([{...EXACT, access: {}}], {advice: false}), weather = await forecastFor(st, {cards: st.made, now: NOW}), html = st.V.today({date: TODAY, weather, advice: 'sunny'}) + st.V.detail(st.made[0], {weather});
  assert.ok(!/data-advice|wx-plan|data-wx="(?:chips|advice|plan)"/.test(html)); assert.match(html, /d-wx/); assert.match(html, /data-pick="main:0"/);
  const nature = async (advice, sky) => { const s = stack([{...EXACT, access: {}, category: 'nature'}], {advice}); return s.V.detail(s.made[0], {weather: await forecastFor(s, {cards: s.made, now: NOW, load: sky !== null, sky: sky || undefined})}).includes('wx-scene'); };
  assert.equal(await nature(false), false, 'the drawing has the same switch'); assert.equal(await nature(true), true); assert.equal(await nature(true, null), false, 'no forecast, no drawing');
  const on = stack([{...EXACT, access: {}}]); assert.ok(!/data-advice|wx-plan|d-wx/.test(on.V.today({date: TODAY, advice: 'sunny'}) + on.V.detail(on.made[0])), 'no forecast, no suggestion');
});
