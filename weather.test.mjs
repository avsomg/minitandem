// The weather cache: GET /api/v1/weather (server.mjs, weather.mjs). The page asks only this service; the service asks Open-Meteo at most once
// an hour, the same fixed request whoever asks, and answers from memory. Every test gives its own fetch and clock: nothing here leaves the process.
// weather-fixture.json is a real Open-Meteo answer to UPSTREAM_URL, fetched on 3 December 2026 (only generationtime_ms removed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {weatherCache, weatherKind, parseForecast, UPSTREAM_URL, WEATHER_POINTS, WEATHER_PATH, WEATHER_USER_AGENT,
  REFRESH_MS, RETRY_MS, STALE_MS, MAX_UPSTREAM_PER_DAY} from './weather.mjs';

delete process.env.MINITANDEM_FAMILY_SYNC;
const FIXTURE = fs.readFileSync(new URL('weather-fixture.json', import.meta.url), 'utf8');
const fixture = () => JSON.parse(FIXTURE);
const START = Date.parse('2026-12-03T14:00:00Z');
const MIN = 60_000;

// A clock the test moves by hand.
function clock(start = START) { let time = start; const now = () => time; now.advance = ms => { time += ms; }; now.set = value => { time = value; }; return now; }
// A fetch that records each call and answers what the test says: a value (sent as JSON), a Response, an Error to throw, or a function of the call.
function upstream(answer = fixture) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({url: String(url), options});
    const value = typeof fetch.answer === 'function' ? await fetch.answer(url, options) : fetch.answer;
    if (value instanceof Error) throw value;
    if (value instanceof Response) return value;
    return new Response(typeof value === 'string' ? value : JSON.stringify(value), {status: 200, headers: {'Content-Type': 'application/json'}});
  };
  fetch.answer = answer; fetch.calls = calls;
  return fetch;
}
const quiet = () => { const lines = []; const log = (...line) => lines.push(line.join(' ')); log.lines = lines; return log; };
const cacheWith = (fetch, now = clock(), log = quiet(), timeoutMs = 200) => ({cache: weatherCache({fetch, now, log, timeoutMs}), now, log, fetch});

test('the points: one main town per district, coordinates from data-towns.js, and an upstream address made of nothing else', () => {
  const context = {window: {}};
  vm.runInNewContext(fs.readFileSync(new URL('data-towns.js', import.meta.url), 'utf8'), context);
  const towns = context.window.CATALOG_TOWNS;
  assert.deepEqual(WEATHER_POINTS.map(p => p.id), ['fribourg', 'tafers', 'murten', 'bulle', 'romont', 'estavayer', 'chatel-st-denis']);
  assert.deepEqual(WEATHER_POINTS.map(p => p.name), ['Fribourg', 'Tafers', 'Murten', 'Bulle', 'Romont', 'Estavayer-le-Lac', 'Châtel-St-Denis']);
  for (const p of WEATHER_POINTS) {
    assert.ok(Math.abs(p.lat - towns[p.name].lat) <= 0.0005 && Math.abs(p.lon - towns[p.name].lon) <= 0.0005, p.name);
  }
  const url = new URL(UPSTREAM_URL);
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['daily', 'forecast_days', 'latitude', 'longitude', 'timezone']);
  assert.equal(url.searchParams.get('latitude'), WEATHER_POINTS.map(p => p.lat).join(','));
  assert.equal(url.searchParams.get('longitude'), WEATHER_POINTS.map(p => p.lon).join(','));
  assert.equal(url.searchParams.get('daily'), 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max');
  assert.equal(url.searchParams.get('timezone'), 'Europe/Zurich');
  assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(MAX_UPSTREAM_PER_DAY, 48);
});

test('WMO code to kind: the documented table, and an unknown code is cloudy', () => {
  const table = {clear: [0, 1], cloudy: [2, 3], fog: [45, 48], rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], snow: [71, 73, 75, 77, 85, 86], storm: [95, 96, 97, 99]};
  for (const [kind, codes] of Object.entries(table)) for (const code of codes) assert.equal(weatherKind(code), kind, String(code));
  for (const code of [4, 10, 44, 50, 70, 90, 98, 100, -1, null, undefined, '0']) assert.equal(weatherKind(code), 'cloudy', String(code));
});

test('a good upstream answer gives the contract exactly: 7 points of 7 days, keys, types and rounding', async () => {
  const {cache} = cacheWith(upstream());
  const body = JSON.parse(await cache.current());
  assert.deepEqual(Object.keys(body), ['updated', 'source', 'points']);
  assert.equal(body.updated, '2026-12-03T14:00:00Z');
  assert.equal(body.source, 'Open-Meteo');
  assert.equal(body.points.length, 7);
  const raw = fixture();
  for (const [index, point] of body.points.entries()) {
    assert.deepEqual(Object.keys(point), ['id', 'name', 'lat', 'lon', 'days']);
    assert.deepEqual({id: point.id, name: point.name, lat: point.lat, lon: point.lon}, {...WEATHER_POINTS[index]});
    assert.equal(point.days.length, 7);
    for (const [d, day] of point.days.entries()) {
      assert.deepEqual(Object.keys(day), ['date', 'kind', 'code', 'tmin', 'tmax', 'precipMm', 'precipProb']);
      assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm'].includes(day.kind));
      assert.ok(Number.isInteger(day.code) && Number.isInteger(day.tmin) && Number.isInteger(day.tmax));
      assert.equal(day.precipMm, Math.round(day.precipMm * 10) / 10);
      assert.ok(day.precipProb === null || Number.isInteger(day.precipProb));
      const daily = raw[index].daily;
      assert.equal(day.date, daily.time[d]);
      assert.equal(day.code, daily.weather_code[d]); assert.equal(day.kind, weatherKind(daily.weather_code[d]));
      assert.equal(day.tmax, Math.round(daily.temperature_2m_max[d]) + 0); assert.equal(day.tmin, Math.round(daily.temperature_2m_min[d]) + 0);
    }
  }
  assert.equal(body.points[0].days[0].date, '2026-12-03', 'local date in Zurich');
  // Rounding and a missing probability, on a copy of the real answer.
  const edited = fixture();
  Object.assign(edited[0].daily, {temperature_2m_min: [-2.6, -0.4, -2.5, 0.49, -0.2, 1.5, 0], precipitation_sum: [3.24, 0.05, 0, 12.96, 0, 0, 1.1], precipitation_probability_max: [80.4, null, 0, 100, 3, 3, 35]});
  const day = parseForecast(edited)[0].days;
  assert.deepEqual(day.map(d => d.tmin), [-3, 0, -2, 0, 0, 2, 0]);
  assert.ok(day.every(d => !Object.is(d.tmin, -0)), 'no -0');
  assert.deepEqual(day.map(d => d.precipMm), [3.2, 0.1, 0, 13, 0, 0, 1.1]);
  assert.deepEqual(day.map(d => d.precipProb), [80, null, 0, 100, 3, 3, 35]);
});

test('a second request within the hour makes no upstream call; after the hour one refresh, which concurrent requests share', async () => {
  const fetch = upstream(), {cache, now} = cacheWith(fetch);
  const first = await cache.current();
  assert.equal(fetch.calls.length, 1);
  now.advance(59 * MIN);
  assert.equal(await cache.current(), first);
  assert.equal(fetch.calls.length, 1, 'no call inside the hour');
  now.advance(MIN);
  // The refresh is slow: the requests meanwhile get the old copy at once and do not start another.
  let release; const gate = new Promise(resolve => { release = resolve; });
  fetch.answer = async () => { await gate; const next = fixture(); next[0].daily.temperature_2m_max[0] = 9.4; return next; };
  const answers = await Promise.all(Array.from({length: 10}, () => cache.current()));
  assert.ok(answers.every(text => text === first), 'stale copy while the refresh runs');
  assert.equal(fetch.calls.length, 2, 'one refresh for ten requests');
  release(); await new Promise(resolve => setTimeout(resolve, 5));
  const fresh = JSON.parse(await cache.current());
  assert.equal(fresh.points[0].days[0].tmax, 9);
  assert.equal(fresh.updated, new Date(START + 60 * MIN).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  assert.equal(fetch.calls.length, 2);
});

test('the very first requests wait for one shared refresh', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const fetch = upstream(async () => { await gate; return fixture(); }), {cache} = cacheWith(fetch, clock(), quiet(), 1000);
  const pending = Promise.all(Array.from({length: 5}, () => cache.current()));
  release();
  const texts = await pending;
  assert.equal(fetch.calls.length, 1);
  assert.ok(texts.every(text => text && text === texts[0]));
});

test('a failed refresh: the stale copy is served, no retry inside 5 minutes, then one retry; the log line carries no body', async () => {
  const fetch = upstream(), {cache, now, log} = cacheWith(fetch);
  const good = await cache.current();
  now.advance(REFRESH_MS);
  fetch.answer = new Response('{"error":true,"reason":"SECRET-BODY-TEXT"}', {status: 429});
  assert.equal(await cache.current(), good, 'stale copy at once');
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(fetch.calls.length, 2);
  assert.deepEqual(log.lines, ['Weather refresh failed HTTP 429']);
  for (const step of [1, 2, 2]) { now.advance(step * MIN - (step === 2 ? 1 : 0)); assert.equal(await cache.current(), good); }
  assert.equal(fetch.calls.length, 2, 'no retry inside 5 minutes');
  now.advance(2);
  fetch.answer = new TypeError('fetch failed');
  assert.equal(await cache.current(), good);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(fetch.calls.length, 3, 'one retry after 5 minutes');
  assert.equal(log.lines[1], 'Weather refresh failed network error');
  assert.ok(log.lines.every(line => !line.includes('SECRET')));
});

test('a copy older than 6 hours is not served (null, which the route answers with 503), even while upstream keeps failing', async () => {
  const fetch = upstream(), {cache, now} = cacheWith(fetch);
  const good = await cache.current();
  fetch.answer = new Response('down', {status: 500});
  now.advance(STALE_MS);
  assert.equal(await cache.current(), good, 'exactly 6 hours is still served');
  now.advance(RETRY_MS);
  assert.equal(await cache.current(), null, 'older than 6 hours');
  // And once upstream answers again, the next request after the pause gets a fresh copy.
  fetch.answer = fixture;
  now.advance(RETRY_MS);
  assert.ok(await cache.current());
});

test('a malformed answer counts as a failure and keeps the good copy', async () => {
  const broken = {
    'one point short': () => fixture().slice(0, 6),
    'one point too many': () => [...fixture(), fixture()[0]],
    'NaN temperature (as text)': () => FIXTURE.replace('"temperature_2m_max":[2.6', '"temperature_2m_max":[NaN'),
    'null temperature': () => { const a = fixture(); a[2].daily.temperature_2m_min[3] = null; return a; },
    'string temperature': () => { const a = fixture(); a[2].daily.temperature_2m_min[3] = '3'; return a; },
    'missing array': () => { const a = fixture(); delete a[4].daily.precipitation_sum; return a; },
    'missing probability array': () => { const a = fixture(); delete a[4].daily.precipitation_probability_max; return a; },
    'six days': () => { const a = fixture(); a[1].daily.weather_code.pop(); return a; },
    'dates out of order': () => { const a = fixture(); a[0].daily.time.reverse(); return a; },
    'a day missing between dates': () => { const a = fixture(); a[0].daily.time[3] = '2026-12-07'; return a; },
    'locations swapped': () => { const a = fixture(); [a[1], a[2]] = [a[2], a[1]]; return a; },
    'wrong time zone': () => { const a = fixture(); a[3].timezone = 'GMT'; return a; },
    'probability over 100': () => { const a = fixture(); a[6].daily.precipitation_probability_max[2] = 140; return a; },
    'negative precipitation': () => { const a = fixture(); a[6].daily.precipitation_sum[2] = -1; return a; },
    'fractional code': () => { const a = fixture(); a[0].daily.weather_code[0] = 1.5; return a; },
    'an object, not a list': () => fixture()[0],
    'an error object': () => ({error: true, reason: 'x'}),
    'not JSON': () => '<html>',
    'empty body': () => '',
    'null': () => 'null',
  };
  for (const [name, make] of Object.entries(broken)) {
    const fetch = upstream(), {cache, now, log} = cacheWith(fetch);
    const good = await cache.current();
    now.advance(REFRESH_MS);
    fetch.answer = make();
    assert.equal(await cache.current(), good, name);
    await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(fetch.calls.length, 2, name);
    assert.equal(await cache.current(), good, name + ': good copy kept');
    assert.match(log.lines.at(-1) || '', /^Weather refresh failed malformed answer: /, name);
    // The failure counts: no new call inside five minutes.
    now.advance(MIN); await cache.current(); assert.equal(fetch.calls.length, 2, name + ': no retry');
  }
  // Without any copy, a malformed first answer is "no weather".
  const fresh = cacheWith(upstream(() => fixture().slice(0, 3)));
  assert.equal(await fresh.cache.current(), null);
});

test('an upstream that never answers is cut off by the timeout; the first request gets null, a later one the stale copy', async () => {
  const hang = (url, options) => new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal.reason)));
  // A fetch that honours the abort signal.
  const fetch = upstream(hang), {cache, log} = cacheWith(fetch, clock(), quiet(), 50);
  const started = Date.now();
  assert.equal(await cache.current(), null);
  assert.ok(Date.now() - started < 2000);
  assert.deepEqual(log.lines, ['Weather refresh failed timeout']);
  // A fetch that ignores the signal is cut off by the timer all the same.
  const deaf = upstream(() => new Promise(() => {})), second = cacheWith(deaf, clock(), quiet(), 50);
  assert.equal(await second.cache.current(), null);
  assert.deepEqual(second.log.lines, ['Weather refresh failed timeout']);
  // With a copy: the slow refresh does not hold the answer back.
  const slow = upstream(), third = cacheWith(slow, clock(), quiet(), 50);
  const good = await third.cache.current();
  third.now.advance(REFRESH_MS); slow.answer = hang;
  assert.equal(await third.cache.current(), good);
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.deepEqual(third.log.lines, ['Weather refresh failed timeout']);
  assert.equal(await third.cache.current(), good);
});

test('at most 48 upstream calls per UTC day, whatever fails; the count starts again the next day', async () => {
  const fetch = upstream(new Response('busy', {status: 503})), now = clock(Date.parse('2026-12-03T00:00:00Z'));
  const {cache} = cacheWith(fetch, now);
  fetch.answer = () => new Response('busy', {status: 503});
  // Every five minutes for the whole day (288 chances), each failing.
  while (now() < Date.parse('2026-12-04T00:00:00Z')) { await cache.current(); await new Promise(resolve => setTimeout(resolve, 1)); now.advance(RETRY_MS); }
  // 24 hours of a retry every 5 minutes would be 288 calls; the cap stops at 48.
  assert.equal(fetch.calls.length, MAX_UPSTREAM_PER_DAY);
  now.set(Date.parse('2026-12-04T00:00:30Z'));
  fetch.answer = fixture;
  assert.ok(await cache.current(), 'a new UTC day allows calls again');
  assert.equal(fetch.calls.length, MAX_UPSTREAM_PER_DAY + 1);
});

// The service, with the cache's fetch and clock given through createServer.
async function serve(t, weather) {
  const {createServer} = await import('./server.mjs?weather=' + Date.now() + Math.random());
  const server = createServer({weather});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return 'http://127.0.0.1:' + server.address().port + WEATHER_PATH;
}

test('the route: JSON, half an hour of caching, the security headers, HEAD without a body, 405 with Allow, family sync off', async t => {
  const fetch = upstream(), route = await serve(t, {fetch, now: clock(), log: quiet()});
  const response = await globalThis.fetch(route);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=1800');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('set-cookie'), null);
  const text = await response.text();
  assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(text));
  assert.equal(JSON.parse(text).points.length, 7);
  const head = await globalThis.fetch(route, {method: 'HEAD'});
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(text)));
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const refused = await globalThis.fetch(route, {method});
    assert.equal(refused.status, 405, method); assert.equal(refused.headers.get('allow'), 'GET, HEAD');
  }
  assert.equal(fetch.calls.length, 1, 'GET, HEAD and the refused methods share one upstream call');
  assert.equal((await globalThis.fetch(route, {headers: {Origin: 'https://evil.example'}})).status, 403);
});

test('no weather to give: 503 with a small JSON body and no-store', async t => {
  const route = await serve(t, {fetch: upstream(new Response('x', {status: 500})), now: clock(), log: quiet(), timeoutMs: 50});
  const response = await fetch(route);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const body = await response.json();
  assert.deepEqual(body, {error: 'Weather is not available', code: 'weather.unavailable'});
  const head = await fetch(route, {method: 'HEAD'});
  assert.equal(head.status, 503);
  // A copy older than six hours is answered the same way.
  const now = clock(), good = upstream();
  const route2 = await serve(t, {fetch: good, now, log: quiet()});
  assert.equal((await fetch(route2)).status, 200);
  good.answer = new Response('x', {status: 500});
  now.advance(STALE_MS + 1);
  const old = await fetch(route2);
  assert.equal(old.status, 503); assert.equal(old.headers.get('cache-control'), 'no-store');
});

test('nothing of the visitor reaches upstream: not the query, not the headers, not the address; the answer does not vary on the query', async t => {
  const fetch = upstream(), route = await serve(t, {fetch, now: clock(), log: quiet()});
  const marks = {'X-Forwarded-For': '203.0.113.77', 'User-Agent': 'VisitorBrowser/1.0 marker-ua', 'Accept-Language': 'xx-MARKER', Cookie: 'session=marker-cookie', Referer: 'https://referer.example/marker-ref'};
  const a = await (await globalThis.fetch(route + '?lat=1&lon=2&ip=marker-query&latitude=0', {headers: marks})).text();
  const b = await (await globalThis.fetch(route + '?other=marker-two')).text();
  const c = await (await globalThis.fetch(route)).text();
  assert.equal(a, b); assert.equal(b, c);
  assert.equal(fetch.calls.length, 1);
  const [{url, options}] = fetch.calls;
  assert.equal(url, UPSTREAM_URL, 'the fixed address, nothing added');
  const seen = JSON.stringify({url, headers: options.headers, method: options.method, body: options.body});
  for (const mark of ['203.0.113.77', '127.0.0.1', 'marker', 'MARKER', 'session', 'referer.example', 'lat=1', 'ip=']) assert.ok(!seen.includes(mark), mark);
  assert.deepEqual(options.headers, {'User-Agent': WEATHER_USER_AGENT, Accept: 'application/json'});
  assert.equal(options.body, undefined);
  assert.doesNotMatch(WEATHER_USER_AGENT, /@|mailto/);
  // The coordinates in the upstream address are the fixed points and nothing else.
  const params = new URL(url).searchParams;
  assert.deepEqual(params.get('latitude').split(',').map(Number), WEATHER_POINTS.map(p => p.lat));
  assert.deepEqual(params.get('longitude').split(',').map(Number), WEATHER_POINTS.map(p => p.lon));
});
