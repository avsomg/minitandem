// The forecast service (weather.mjs, server.mjs): the page asks only this service; the service asks Open-Meteo at most once an hour, the same
// fixed requests whoever asks, and answers from memory. Every test gives its own fetch and clock (weather-fixture.mjs): nothing leaves the process.
import assert from 'node:assert/strict';
import test from 'node:test';
import {weatherCache, weatherKind, weatherPoints, blocksOf, upstreamUrl, parseForecast, WEATHER_PATH, WEATHER_DAYS_PATH, WEATHER_HOURS_PATH, WEATHER_USER_AGENT,
  REFRESH_MS, RETRY_MS, STALE_MS, BLOCK_POINTS, MAX_LOCATIONS_PER_DAY, MAX_ANSWER_BYTES} from './weather.mjs';
import {answerFor, upstreamFetch, rain, dry} from './weather-fixture.mjs';
import {loadStack} from './test-support.mjs';

delete process.env.MINITANDEM_FAMILY_SYNC;
const START = Date.parse('2026-12-25T08:20:00Z'), MIN = 60_000, HOUR = 60 * MIN;
const {window: W, records} = loadStack(), O = W.MinitandemOutdoor, TOWNS = W.CATALOG_TOWNS;
const POINTS = weatherPoints(records), FEW = POINTS.slice(0, 9);
function clock(start = START) { let time = start; const now = () => time; now.advance = ms => { time += ms; }; now.set = value => { time = value; }; return now; }
const quiet = () => { const lines = []; const log = (...line) => lines.push(line.join(' ')); log.lines = lines; return log; };
const cacheWith = ({points = FEW, now = clock(), log = quiet(), timeoutMs = 300, sky} = {}) => { const fetch = upstreamFetch({now, sky}); return {cache: weatherCache({points, fetch, now, log, timeoutMs}), now, log, fetch}; };
const settle = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
const kindAt = (body, id) => O.readDays(body).points.get(id);

test('the points: every town of the catalogue once, the address points of outdoor cards, one point per place, stable ids', () => {
  const ids = Array.from(POINTS, p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, Array.from(weatherPoints(records), p => p.id), 'the same list every time');
  assert.deepEqual([...ids.slice(0, 7)], ['t-fribourg', 't-tafers', 't-murten', 't-bulle', 't-romont', 't-estavayer-le-lac', 't-chatel-st-denis']);
  assert.ok(ids.every(id => /^[a-z0-9.-]+$/.test(id)));
  for (const p of POINTS.filter(p => !p.exact)) { const c = TOWNS[p.name]; assert.ok(Math.abs(p.lat - c.lat) <= 0.0005 && Math.abs(p.lon - c.lon) <= 0.0005, p.name); }
  // Whatever the page looks up is fetched: the points of all cards and sessions, and of every town a visitor can choose.
  const known = new Set(ids);
  for (const card of records) for (const event of [null, ...card.events]) { const p = O.pointFor(card, TOWNS, event); if (p && !['closed', 'excluded'].includes(card.status)) assert.ok(known.has(p.id), card.id); }
  assert.notEqual(ids.indexOf('t-schwarzsee'), -1); assert.notEqual(ids.indexOf('t-plaffeien'), -1);
});

test('the quota: a refresh every hour of the day, and the worst day, stay under the free tier; the address stays short', () => {
  const blocks = blocksOf(POINTS);
  assert.ok(blocks.every(b => b.length <= BLOCK_POINTS));
  assert.ok(24 * POINTS.length <= MAX_LOCATIONS_PER_DAY, 'the hourly refresh fits: ' + 24 * POINTS.length);
  assert.ok(MAX_LOCATIONS_PER_DAY < 10_000);
  assert.ok(60 / (RETRY_MS / MIN) * POINTS.length < 5_000, 'retries stay under the hourly limit');
  assert.ok(POINTS.length < 600, 'one refresh stays under the limit per minute');
  for (const block of blocks) {
    const url = new URL(upstreamUrl(block));
    assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
    assert.ok(url.href.length < 2_000, 'length ' + url.href.length);
    assert.deepEqual([...url.searchParams.keys()].sort(), ['daily', 'forecast_days', 'forecast_hours', 'hourly', 'latitude', 'longitude', 'timeformat', 'timezone']);
    assert.ok((url.searchParams.get('daily') + ',' + url.searchParams.get('hourly')).split(',').length <= 10, 'more than ten variables would count as more than one call');
    assert.ok(Buffer.byteLength(JSON.stringify(answerFor(url.href, START))) < MAX_ANSWER_BYTES);
  }
});

test('WMO code to kind: the documented table; an unknown code is cloudy in the first version and nothing in the second', () => {
  const table = {clear: [0, 1], cloudy: [2, 3], fog: [45, 48], rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], snow: [71, 73, 75, 77, 85, 86], storm: [95, 96, 97, 99]};
  for (const [kind, codes] of Object.entries(table)) for (const code of codes) { assert.equal(weatherKind(code), kind, String(code)); assert.equal(O.kindOf(code), code === 2 ? 'partly' : kind, String(code)); }
  for (const code of [4, 10, 44, 50, 70, 90, 98, 100, -1, null, undefined, '0']) { assert.equal(weatherKind(code), 'cloudy', String(code)); assert.equal(O.kindOf(code), '', String(code)); }
});

test('the answers: days and hours carry the version, the source, when each block was fetched, and are read back by the page', async () => {
  const {cache} = cacheWith({sky: point => point.lat > 46.8 ? rain : {temp: -0.4}});
  const days = JSON.parse(await cache.days()), hours = JSON.parse(await cache.hours());
  assert.equal(days.version, 2); assert.equal(days.source, 'Open-Meteo'); assert.equal(days.blocks[0].updated, '2026-12-25T08:20:00Z');
  assert.deepEqual(days.blocks[0].dates, ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
  assert.deepEqual(Object.keys(days.blocks[0].points[0]), ['id', 'name', 'exact', 'code', 'min', 'max']);
  assert.equal(hours.blocks[0].hours.length, 48); assert.equal(hours.blocks[0].hours[0] * 1000, Date.parse('2026-12-25T08:00:00Z'));
  assert.equal(kindAt(days, 't-fribourg').days.get('2026-12-25').kind, 'rain');
  const bulle = kindAt(days, 't-bulle').days.get('2026-12-26');
  assert.equal(bulle.kind, 'clear'); assert.ok(Object.is(bulle.min, 0), 'zero is a temperature, and not -0');
  assert.equal(O.readHours(hours).points.get('t-bulle').hours.length, 47, 'the last hour has no precipitation to go with it');
});

test('the first version is still answered for pages loaded before: seven towns, seven days, the same fields', async () => {
  const {cache, fetch} = cacheWith({points: POINTS, sky: () => ({temp: 2.6, prob: null})}), body = JSON.parse(await cache.first());
  assert.deepEqual(Object.keys(body), ['updated', 'source', 'points']);
  assert.deepEqual(body.points.map(p => p.name), ['Fribourg', 'Tafers', 'Murten', 'Bulle', 'Romont', 'Estavayer-le-Lac', 'Châtel-St-Denis']);
  assert.deepEqual(body.points.map(p => p.id), ['fribourg', 'tafers', 'murten', 'bulle', 'romont', 'estavayer', 'chatel-st-denis']);
  for (const p of body.points) { assert.deepEqual(Object.keys(p), ['id', 'name', 'lat', 'lon', 'days']); assert.equal(p.days.length, 7); for (const d of p.days) assert.deepEqual(Object.keys(d), ['date', 'kind', 'code', 'tmin', 'tmax', 'precipMm', 'precipProb']); }
  assert.equal(fetch.calls.length, 1, 'its towns are in the first block');
  assert.equal(W.MinitandemOutdoor.readDays(body), null, 'the new page does not read it as its own');
});

test('within the hour no upstream request; after it one per block, which concurrent visitors share', async () => {
  const {cache, now, fetch} = cacheWith({points: POINTS}), blocks = blocksOf(POINTS).length;
  const first = await Promise.all([cache.days(), cache.days(), cache.hours(), cache.hours()]);
  assert.equal(fetch.calls.length, blocks, 'all of the first requests wait for one refresh');
  assert.equal(first[0], first[1]);
  now.advance(59 * MIN); assert.equal(await cache.days(), first[0]); assert.equal(fetch.calls.length, blocks);
  now.advance(MIN);
  let release; const gate = new Promise(resolve => { release = resolve; });
  fetch.answer = async url => { await gate; return answerFor(url, now(), () => rain); };
  const answers = await Promise.all(Array.from({length: 20}, (_, i) => i % 2 ? cache.days() : cache.hours()));
  assert.ok(answers.every((text, i) => text === first[i % 2 ? 0 : 2]), 'the old copy at once while the refresh runs');
  assert.equal(fetch.calls.length, 2 * blocks);
  release(); await settle();
  assert.equal(kindAt(JSON.parse(await cache.days()), 't-bulle').days.get('2026-12-25').kind, 'rain');
  assert.equal(fetch.calls.length, 2 * blocks);
});

test('a block that fails keeps its old copy and its old time; no point ever gets the forecast of another', async () => {
  const cold = p => ({temp: Math.round(p.lat * 1000) % 50 - 20});
  const {cache, now, fetch, log} = cacheWith({points: POINTS, sky: cold}), urls = blocksOf(POINTS).map(upstreamUrl);
  await cache.days(); now.advance(REFRESH_MS);
  fetch.answer = url => url === urls[1] ? new Response('SECRET', {status: 429}) : answerFor(url, now(), p => ({temp: cold(p).temp + 1}));
  await cache.days(); await settle();
  const body = JSON.parse(await cache.days());
  assert.deepEqual(body.blocks.map(b => b.updated.slice(11, 16)), urls.map((_, i) => i === 1 ? '08:20' : '09:20'));
  const read = O.readDays(body);
  for (const [i, block] of blocksOf(POINTS).entries()) for (const p of block) assert.equal(read.points.get(p.id).days.get('2026-12-26').max, cold(p).temp + (i === 1 ? 0 : 1), p.id);
  assert.deepEqual(log.lines, ['Weather refresh failed HTTP 429'], 'and the log says so without the body');
  // Six hours later the failed block is gone from the answer, the others are not.
  now.advance(STALE_MS - REFRESH_MS + MIN); await cache.days(); await settle();
  const later = O.readDays(JSON.parse(await cache.days()));
  assert.ok(later.points.has(blocksOf(POINTS)[0][0].id)); assert.ok(!later.points.has(blocksOf(POINTS)[1][0].id));
});

test('a failed refresh waits five minutes; a copy older than six hours is not served; then a good answer is', async () => {
  const {cache, now, fetch, log} = cacheWith(), good = await cache.days();
  now.advance(REFRESH_MS); fetch.answer = () => new TypeError('fetch failed');
  assert.equal(await cache.days(), good); await settle(); assert.equal(fetch.calls.length, 2);
  now.advance(RETRY_MS - 1); await cache.days(); assert.equal(fetch.calls.length, 2, 'no retry yet');
  now.advance(1); await cache.days(); await settle(); assert.equal(fetch.calls.length, 3);
  assert.deepEqual(log.lines, Array(2).fill('Weather refresh failed network error'));
  now.set(START + STALE_MS); assert.equal(await cache.days(), good, 'exactly six hours');
  now.advance(RETRY_MS); assert.equal(await cache.days(), null, 'older'); assert.equal(await cache.first(), null);
  fetch.answer = null; now.advance(RETRY_MS); assert.ok(await cache.days());
});

test('a malformed answer counts as a failure and keeps the good copy', async () => {
  const change = edit => url => { const a = answerFor(url, START + REFRESH_MS); return edit(a) ?? a; };
  const broken = {
    'one point short': change(a => a.slice(0, -1)), 'one point too many': change(a => [...a, a[0]]),
    'locations swapped, with their numbers': change(a => { [a[1], a[2]] = [a[2], a[1]]; }),
    'locations swapped, numbers and all': change(a => { [a[3], a[5]] = [{...a[5], location_id: 3}, {...a[3], location_id: 5}]; }),
    'the first location again in place of its neighbour, without a number': change(a => { a[1] = structuredClone(a[0]); }),
    'a numbered location twice': change(a => { a[2] = structuredClone(a[1]); }), 'a number missing': change(a => { delete a[4].location_id; }), 'a wrong number on the first': change(a => { a[0].location_id = 1; }),
    'null day temperature': change(a => { a[2].daily.temperature_2m_min[3] = null; }), 'string temperature': change(a => { a[2].hourly.temperature_2m[3] = '3'; }),
    'minimum above maximum': change(a => { a[2].daily.temperature_2m_min[3] = 30; }),
    'missing series': change(a => { delete a[4].hourly.precipitation; }), 'short series': change(a => { a[1].hourly.weather_code.pop(); }), 'six days': change(a => { a[1].daily.weather_code.pop(); }),
    'days out of order': change(a => { a[0].daily.time.reverse(); }), 'an hour missing': change(a => { a[0].hourly.time[3] += 3600; }), 'clock times': change(a => { a[0].hourly.time[0] = '2026-12-25T09:00'; }),
    'wrong time zone': change(a => { a[3].timezone = 'GMT'; }), 'probability over 100': change(a => { a[6].hourly.precipitation_probability[2] = 140; }),
    'negative precipitation': change(a => { a[6].hourly.precipitation[2] = -1; }), 'fractional code': change(a => { a[0].hourly.weather_code[0] = 1.5; }),
    'an object, not a list': change(a => a[0]), 'an error object': () => ({error: true, reason: 'x'}), 'not JSON': () => '<html>', 'empty body': () => '', 'null': () => 'null',
    'far too large': change(a => { a[0].padding = 'x'.repeat(MAX_ANSWER_BYTES); }),
  };
  await Promise.all(Object.entries(broken).map(async ([name, answer]) => {
    const {cache, now, fetch, log} = cacheWith(), good = await cache.days();
    now.advance(REFRESH_MS); fetch.answer = answer;
    await cache.days(); await settle();
    assert.equal(await cache.days(), good, name); assert.equal(fetch.calls.length, 2, name);
    assert.match(log.lines.at(-1) || '', /^Weather refresh failed malformed answer: /, name);
  }));
  // An hour may lack a value: it stays unknown, the rest is used.
  const url = upstreamUrl(FEW), gap = answerFor(url, START); gap[1].hourly.precipitation[5] = null;
  assert.equal(parseForecast(gap, FEW).points[1].hour.mm[5], null);
  assert.throws(() => parseForecast(answerFor(url, START).slice(0, 1), FEW), /wrong number/);
});

test('an upstream that never answers is cut off, also when it ignores the signal; an old copy is not held back', async () => {
  const one = cacheWith({timeoutMs: 40}); one.fetch.answer = () => new Promise(() => {});
  assert.equal(await one.cache.days(), null); assert.deepEqual(one.log.lines, ['Weather refresh failed timeout']);
  const two = cacheWith({timeoutMs: 40}), good = await two.cache.days();
  two.now.advance(REFRESH_MS); two.fetch.answer = () => new Promise(() => {});
  assert.equal(await two.cache.days(), good); await settle(80); assert.deepEqual(two.log.lines, ['Weather refresh failed timeout']);
});

test('at most MAX_LOCATIONS_PER_DAY locations a UTC day, whatever fails; the count starts again the next day', async () => {
  const now = clock(Date.parse('2026-12-03T00:00:00Z')), {cache, fetch} = cacheWith({points: POINTS, now}), blocks = blocksOf(POINTS);
  fetch.answer = () => new Response('busy', {status: 503});
  while (now() < Date.parse('2026-12-04T00:00:00Z')) { await cache.days(); await new Promise(setImmediate); now.advance(RETRY_MS); }
  const asked = fetch.calls.reduce((n, c) => n + new URL(c.url).searchParams.get('latitude').split(',').length, 0);
  assert.ok(asked <= MAX_LOCATIONS_PER_DAY && asked > MAX_LOCATIONS_PER_DAY - BLOCK_POINTS, String(asked));
  now.set(Date.parse('2026-12-04T00:00:30Z')); fetch.answer = null;
  const before = fetch.calls.length; assert.ok(await cache.days()); assert.equal(fetch.calls.length, before + blocks.length);
});

test('the limits per minute and per hour hold with a visitor every second: a normal hour, an hour of failures, and restarts', async () => {
  const count = url => new URL(url).searchParams.get('latitude').split(',').length;
  // restartEvery: a new process (an empty cache, a new count) every so many minutes.
  const worst = async ({fail, restartEvery = Infinity, hours = 2}) => {
    const now = clock(Date.parse('2026-12-03T00:00:00Z')), start = now(), spent = [], fetch = upstreamFetch({now});
    fetch.answer = url => { spent.push([now(), count(url)]); return fail ? new Response('busy', {status: 429}) : answerFor(url, now()); };
    let cache = null, born = -Infinity;
    for (; now() < start + hours * HOUR; now.advance(1000)) {
      if (!cache || now() - born >= restartEvery * MIN) { cache = weatherCache({points: POINTS, fetch, now, log: () => {}}); born = now(); }
      const asked = spent.length, answer = cache.days(); if (spent.length > asked) { await answer; await settle(0); }
    }
    const inAny = span => Math.max(...spent.map(([t]) => spent.reduce((n, [u, c]) => n + (u >= t && u < t + span ? c : 0), 0)));
    return {minute: inAny(MIN), hour: inAny(HOUR)};
  };
  const all = POINTS.length;
  assert.deepEqual(await worst({fail: false}), {minute: all, hour: all});
  assert.deepEqual(await worst({fail: true}), {minute: all, hour: 12 * all});
  // Failures and a restart every ten minutes; then one every two minutes, far more than any deployment.
  for (const [restartEvery, hours] of [[10, 2], [2, 1]]) { const {minute, hour} = await worst({fail: true, restartEvery, hours}); assert.ok(minute < 600, 'minute ' + minute); assert.ok(hour < 5_000, 'hour ' + hour); }
});

test('the nights the clocks change: days stay whole, hours stay moments', () => {
  for (const [now, dates] of [['2026-03-28T10:00:00Z', ['2026-03-28', '2026-03-29', '2026-03-30']], ['2026-10-24T10:00:00Z', ['2026-10-24', '2026-10-25', '2026-10-26']]]) {
    const read = parseForecast(answerFor(upstreamUrl(FEW), Date.parse(now)), FEW);
    assert.deepEqual(read.dates.slice(0, 3), dates);
    const local = read.hours.map(h => O.local(h * 1000)).filter(h => h.date === dates[1]).map(h => h.hm);
    assert.equal(local.length, dates[1] === '2026-03-29' ? 23 : 25);
    assert.equal(local.includes('02:00'), dates[1] !== '2026-03-29'); assert.equal(new Set(read.hours).size, 48);
  }
});

// The service, with the cache's fetch and clock given through createServer.
async function serve(t, weather) {
  const {createServer} = await import('./server.mjs?weather=' + Date.now() + Math.random());
  const server = createServer({weather});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('the routes: JSON, short caching, the security headers, HEAD without a body, 405 with Allow, family sync off', async t => {
  const now = clock(), upstream = upstreamFetch({now}), origin = await serve(t, {fetch: upstream, now, log: quiet()});
  for (const [route, age] of [[WEATHER_PATH, 1800], [WEATHER_DAYS_PATH, 600], [WEATHER_HOURS_PATH, 600]]) {
    const response = await fetch(origin + route), text = await response.text();
    assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=' + age);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff'); assert.equal(response.headers.get('referrer-policy'), 'no-referrer'); assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(text));
    const head = await fetch(origin + route, {method: 'HEAD'});
    assert.equal(head.status, 200); assert.equal(await head.text(), ''); assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(text)));
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) { const refused = await fetch(origin + route, {method}); assert.equal(refused.status, 405, method); assert.equal(refused.headers.get('allow'), 'GET, HEAD'); }
    assert.equal((await fetch(origin + route, {headers: {Origin: 'https://evil.example'}})).status, 403);
  }
  assert.equal(upstream.calls.length, blocksOf(POINTS).length, 'one refresh for all of it');
  assert.equal((await fetch(origin + WEATHER_PATH + '/points')).status, 404, 'no other address below it');
});

test('no weather to give: 503 with a small JSON body and no-store', async t => {
  const now = clock(), upstream = upstreamFetch({now}); upstream.answer = () => new Response('x', {status: 500});
  const origin = await serve(t, {fetch: upstream, now, log: quiet(), timeoutMs: 50});
  for (const route of [WEATHER_PATH, WEATHER_DAYS_PATH, WEATHER_HOURS_PATH]) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 503); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {error: 'Weather is not available', code: 'weather.unavailable'});
  }
});

test('nothing of the visitor reaches upstream: not the query, not the headers, not the address; the answer does not vary on the query', async t => {
  const now = clock(), upstream = upstreamFetch({now}), origin = await serve(t, {fetch: upstream, now, log: quiet()});
  const marks = {'X-Forwarded-For': '203.0.113.77', 'User-Agent': 'VisitorBrowser/1.0 marker-ua', 'Accept-Language': 'xx-MARKER', Cookie: 'session=marker-cookie', Referer: 'https://referer.example/marker-ref'};
  const a = await (await fetch(origin + WEATHER_DAYS_PATH + '?lat=1&lon=2&ip=marker-query&latitude=0', {headers: marks})).text();
  const b = await (await fetch(origin + WEATHER_DAYS_PATH + '?other=marker-two')).text();
  assert.equal(a, b);
  assert.deepEqual(upstream.calls.map(c => c.url), blocksOf(POINTS).map(upstreamUrl), 'the fixed addresses, nothing added');
  for (const {url, options} of upstream.calls) {
    const seen = JSON.stringify({url, headers: options.headers, method: options.method, body: options.body});
    for (const mark of ['203.0.113.77', '127.0.0.1', 'marker', 'MARKER', 'session', 'referer.example', 'lat=1', 'ip=']) assert.ok(!seen.includes(mark), mark);
    assert.deepEqual(options.headers, {'User-Agent': WEATHER_USER_AGENT, Accept: 'application/json'}); assert.equal(options.body, undefined);
  }
  assert.doesNotMatch(WEATHER_USER_AGENT, /@|mailto/);
});
