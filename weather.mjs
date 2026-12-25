// The weather for the public points of the catalogue: GET /api/v1/weather/days and /api/v1/weather/hours (server.mjs), and the earlier
// /api/v1/weather for pages loaded before them. The page never asks a third party (connect-src 'self'), so this service fetches the forecast
// from Open-Meteo, keeps it in memory and answers the page from that copy.
// The requests to Open-Meteo are the same whoever asks: fixed addresses with the coordinates of the towns and of the outdoor places in the
// catalogue (outdoor.js points). Nothing of a visitor's request (address, headers, query) goes into them, the page's own request does not say
// which town or card is on the screen, and nothing about the visitor is logged or kept.
// Open-Meteo's free tier (https://open-meteo.com/en/terms and /en/pricing, read 25 December 2026): non-commercial use, fewer than 10,000 calls
// a day, 5,000 an hour and 600 a minute; attribution under CC BY 4.0, which the page shows next to the weather. A call is counted here as one
// location with at most ten variables and two weeks, so one HTTP request for 50 places counts as 50.
import fs from 'node:fs';
import vm from 'node:vm';

export const WEATHER_PATH = '/api/v1/weather';
export const WEATHER_DAYS_PATH = '/api/v1/weather/days';
export const WEATHER_HOURS_PATH = '/api/v1/weather/hours';
export const WEATHER_VERSION = 2;
export const WEATHER_SOURCE = 'Open-Meteo';
export const WEATHER_USER_AGENT = 'minitandem.ch weather cache';
export const FORECAST_DAYS = 7;
export const FORECAST_HOURS = 48;

// The copy is refreshed at most once an hour, and only when a request finds it older than that: no timer fetches while nobody asks.
export const REFRESH_MS = 60 * 60_000;
// After a failed refresh the next try waits five minutes, whatever arrives meanwhile.
export const RETRY_MS = 5 * 60_000;
// A copy is served for up to six hours after it was fetched, always with the time it is from; the page gives no advice from an old one.
export const STALE_MS = 6 * 60 * 60_000;
// How long one upstream request may take, answer included; the very first request of a visitor waits for it at most this long.
export const UPSTREAM_TIMEOUT_MS = 5_000;
// The points are asked for in blocks: an answer that fails or is malformed costs its own block only, and each stays under MAX_ANSWER_BYTES.
export const BLOCK_POINTS = 50;
// At most this many locations per calendar day (UTC), counted when a request starts, whatever happens. A refresh every hour of the day needs
// 24 times the number of points (about 3,400 with 142); the rest is for retries. A restart begins a new count: with 142 points it takes more
// than 28 restarts, each followed by a visitor, on a day that had already used up all of this to reach the free tier's 10,000.
export const MAX_LOCATIONS_PER_DAY = 6_000;
// 50 locations with 7 days and 48 hours are about 120 KB; anything far larger is not an answer.
export const MAX_ANSWER_BYTES = 256 * 1024;

function context() {
  const box = {window: {}, Intl, Date, URL};
  for (const file of ['data-towns.js', 'outdoor.js']) vm.runInNewContext(fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8'), box, {filename: file});
  return box.window;
}
const {CATALOG_TOWNS: TOWNS, MinitandemOutdoor: OUTDOOR} = context();

// The towns of the first version, one per district; they come first, so its answer needs the first block only.
const DISTRICT_TOWNS = [
  ['fribourg', 'Fribourg'], // Sarine
  ['tafers', 'Tafers'], // Sense
  ['murten', 'Murten'], // See/Lac
  ['bulle', 'Bulle'], // Gruyère
  ['romont', 'Romont'], // Glâne
  ['estavayer', 'Estavayer-le-Lac'], // Broye
  ['chatel-st-denis', 'Châtel-St-Denis'], // Veveyse
];
const DISTRICT_IDS = DISTRICT_TOWNS.map(([, name]) => {
  const point = OUTDOOR.townPoint(TOWNS, name);
  if (!point) throw Error('data-towns.js has no centre point for ' + name);
  return point.id;
});
// Every point a forecast is fetched for: the towns of the catalogue and the address points of its outdoor cards, rounded to three decimals
// (about 100 m; Open-Meteo answers for its own grid cell, adjusted to the height of the point). records: the catalogue (quality.mjs loadCatalog).
export function weatherPoints(records = []) {
  const all = OUTDOOR.points(records, TOWNS).map(({id, name, exact, lat, lon}) => Object.freeze({id, name, exact, lat, lon})), first = id => { const n = DISTRICT_IDS.indexOf(id); return n < 0 ? DISTRICT_IDS.length : n; };
  return all.sort((a, b) => first(a.id) - first(b.id));
}
export const blocksOf = points => Array.from({length: Math.ceil(points.length / BLOCK_POINTS)}, (_, i) => points.slice(i * BLOCK_POINTS, (i + 1) * BLOCK_POINTS));

const DAILY = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'precipitation_probability_max'];
const HOURLY = ['temperature_2m', 'weather_code', 'precipitation', 'precipitation_probability'];
// The upstream address of a block, built from its points alone, never from a request. Times come as seconds since 1970: a clock time would be
// ambiguous in the night the clocks go back.
export const upstreamUrl = points => 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: points.map(point => point.lat).join(','),
  longitude: points.map(point => point.lon).join(','),
  daily: DAILY.join(','),
  hourly: HOURLY.join(','),
  timezone: 'Europe/Zurich',
  timeformat: 'unixtime',
  forecast_days: String(FORECAST_DAYS),
  forecast_hours: String(FORECAST_HOURS),
});

// The kind of day the first version names, from the WMO weather interpretation code (table on https://open-meteo.com/en/docs):
//   0 clear sky, 1 mainly clear                                        -> clear
//   2 partly cloudy, 3 overcast                                        -> cloudy
//   45 fog, 48 depositing rime fog                                     -> fog
//   51/53/55 drizzle, 56/57 freezing drizzle, 61/63/65 rain,
//   66/67 freezing rain, 80/81/82 rain showers                         -> rain
//   71/73/75 snowfall, 77 snow grains, 85/86 snow showers              -> snow
//   95 thunderstorm, 96/99 thunderstorm with hail, 97 heavy thunderstorm -> storm
// Any other code is drawn as cloudy, never an error.
const KINDS = new Map([
  ...[0, 1].map(code => [code, 'clear']),
  ...[2, 3].map(code => [code, 'cloudy']),
  ...[45, 48].map(code => [code, 'fog']),
  ...[51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].map(code => [code, 'rain']),
  ...[71, 73, 75, 77, 85, 86].map(code => [code, 'snow']),
  ...[95, 96, 97, 99].map(code => [code, 'storm']),
]);
export const weatherKind = code => KINDS.get(code) || 'cloudy';

const nextDay = date => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const malformed = what => Error('malformed answer: ' + what);
const finiteIn = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const orNull = (value, ok) => value === null || ok(value);
// + 0 turns a rounded -0 into 0.
const round = value => value === null ? null : Math.round(value) + 0, tenth = value => value === null ? null : Math.round(value * 10) / 10 + 0;

// Open-Meteo's answer for a block (a JSON array, one entry per coordinate pair, in the order asked; a single location comes without the
// array) turned into {dates, hours, points}, or an error. Everything is checked before anything is used: a wrong number of locations, one
// that lies elsewhere than asked, a missing series, a value outside a plausible range or times out of order make the whole block unusable, so
// a point can never get its neighbour's forecast. The error message is this file's own words, never a value from the answer.
// Days need their temperatures and code; an hour may lack a value (null), and the page then says nothing about that hour.
export function parseForecast(answer, points) {
  const list = Array.isArray(answer) ? answer : points.length === 1 ? [answer] : null;
  if (!list) throw malformed('not a list of locations');
  if (list.length !== points.length) throw malformed('wrong number of locations');
  let dates = null, hours = null;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const read = points.map((point, index) => {
    const entry = list[index];
    if (!entry || typeof entry !== 'object') throw malformed('location is not an object');
    // Which location an entry is: Open-Meteo numbers them and leaves the number out on the first one only (checked against a real answer on
    // 25 December 2026). Every other entry must carry its own number: neighbours lie close together, so the coordinates alone (the centre of a
    // grid cell) cannot tell them apart, and an entry without a number may be a copy of the first.
    if (index === 0 ? (entry.location_id ?? 0) !== 0 : entry.location_id !== index) throw malformed('location without its own number');
    if (!finiteIn(entry.latitude, point.lat - 0.15, point.lat + 0.15) || !finiteIn(entry.longitude, point.lon - 0.15, point.lon + 0.15)) throw malformed('location is not the one asked for');
    if (entry.timezone !== 'Europe/Zurich') throw malformed('wrong time zone');
    const {daily, hourly} = entry;
    if (!daily || typeof daily !== 'object' || !hourly || typeof hourly !== 'object') throw malformed('no daily or hourly block');
    for (const name of ['time', ...DAILY]) if (!Array.isArray(daily[name]) || daily[name].length !== FORECAST_DAYS) throw malformed('missing or short series');
    for (const name of ['time', ...HOURLY]) if (!Array.isArray(hourly[name]) || hourly[name].length !== FORECAST_HOURS) throw malformed('missing or short series');
    for (const time of [...daily.time, ...hourly.time]) if (!Number.isInteger(time) || time < 1.6e9 || time > 5e9) throw malformed('bad time');
    // A day is given by its midnight, which may be an hour off in the week the clocks change: its noon is always on the day itself.
    const days = daily.time.map(time => OUTDOOR.local(time * 1000 + 12 * 3600_000).date);
    if (days.some((date, i) => i > 0 && date !== nextDay(days[i - 1]))) throw malformed('dates not consecutive');
    if (hourly.time.some((time, i) => time % 3600 !== 0 || i > 0 && time !== hourly.time[i - 1] + 3600)) throw malformed('hours not consecutive');
    if (dates && !same(dates, days) || hours && !same(hours, hourly.time)) throw malformed('locations with different times');
    dates ||= days; hours ||= hourly.time;
    const code = value => Number.isInteger(value) && value >= 0 && value <= 99, temp = value => finiteIn(value, -60, 60), prob = value => orNull(value, v => finiteIn(v, 0, 100));
    if (!daily.weather_code.every(code)) throw malformed('bad weather code');
    if (!daily.temperature_2m_max.every(temp) || !daily.temperature_2m_min.every(temp) || daily.temperature_2m_max.some((max, i) => max < daily.temperature_2m_min[i])) throw malformed('bad temperature');
    if (!daily.precipitation_sum.every(v => finiteIn(v, 0, 1000)) || !hourly.precipitation.every(v => orNull(v, x => finiteIn(x, 0, 500)))) throw malformed('bad precipitation');
    if (!daily.precipitation_probability_max.every(prob) || !hourly.precipitation_probability.every(prob)) throw malformed('bad probability');
    if (!hourly.weather_code.every(v => orNull(v, code)) || !hourly.temperature_2m.every(v => orNull(v, temp))) throw malformed('bad hour');
    return {point,
      day: {code: daily.weather_code, min: daily.temperature_2m_min.map(round), max: daily.temperature_2m_max.map(round), mm: daily.precipitation_sum.map(tenth), prob: daily.precipitation_probability_max.map(round)},
      hour: {code: hourly.weather_code, temp: hourly.temperature_2m.map(round), mm: hourly.precipitation.map(tenth), prob: hourly.precipitation_probability.map(round)}};
  });
  return {dates, hours, points: read};
}

// Why a refresh failed, in one short line: a fixed word or an HTTP status, never the body of the answer.
const reasonOf = error => {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.code === 'weather.timeout') return 'timeout';
  if (typeof error?.status === 'number') return 'HTTP ' + error.status;
  if (/^malformed answer: /.test(error?.message || '')) return error.message;
  return 'network error';
};
const iso = time => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');

// The cache of one service process. points: weatherPoints(records). fetch, now (milliseconds) and log are given by tests; the defaults are what
// runs. days(), hours() and first() resolve to the JSON text of an answer made of the blocks younger than six hours, or null when there is none.
export function weatherCache({points = weatherPoints(), fetch = globalThis.fetch, now = Date.now, log = (...line) => console.error(...line), timeoutMs = UPSTREAM_TIMEOUT_MS} = {}) {
  const blocks = blocksOf(points).map(list => ({points: list, url: upstreamUrl(list), copy: null, failedAt: null, inflight: null}));
  let day = null, locations = 0, requests = 0;
  const allowance = (time, count) => {
    const today = new Date(time).toISOString().slice(0, 10);
    if (today !== day) { day = today; locations = 0; requests = 0; }
    return locations + count <= MAX_LOCATIONS_PER_DAY;
  };
  async function call(block) {
    // The signal aborts the request itself; the timer below also ends the wait if a fetch does not honour the signal.
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(Error('timeout'), {code: 'weather.timeout'})), timeoutMs); timer.unref?.(); });
    const work = (async () => {
      const response = await fetch(block.url, {headers: {'User-Agent': WEATHER_USER_AGENT, Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(timeoutMs)});
      if (!response.ok) { response.body?.cancel?.().catch(() => {}); throw Object.assign(Error('upstream status'), {status: response.status}); }
      const text = await response.text();
      if (Buffer.byteLength(text) > MAX_ANSWER_BYTES) throw malformed('too large');
      let answer;
      try { answer = JSON.parse(text); } catch { throw malformed('not JSON'); }
      return parseForecast(answer, block.points);
    })();
    try { return await Promise.race([work, late]); } finally { clearTimeout(timer); work.catch(() => {}); }
  }
  function refresh(block) {
    locations += block.points.length; requests++;
    block.inflight = call(block).then(found => {
      block.copy = {...found, fetchedAt: now()}; block.failedAt = null; texts.clear();
    }, error => {
      // A failed or malformed answer never replaces the copy there is.
      block.failedAt = now();
      log('Weather refresh failed', reasonOf(error));
    }).finally(() => { block.inflight = null; });
  }
  const usable = time => blocks.filter(block => block.copy && time - block.copy.fetchedAt <= STALE_MS);
  // The answers, written once per set of copies.
  const texts = new Map();
  const answer = (kind, list, write) => {
    const key = kind + list.map(block => blocks.indexOf(block) + ':' + block.copy.fetchedAt).join();
    if (!texts.has(key)) { if (texts.size > 12) texts.clear(); texts.set(key, JSON.stringify(write(list))); }
    return texts.get(key);
  };
  const versioned = write => list => ({version: WEATHER_VERSION, source: WEATHER_SOURCE, blocks: list.map(({copy}) => ({updated: iso(copy.fetchedAt), ...write(copy)}))});
  const WRITE = {
    days: versioned(copy => ({dates: copy.dates, points: copy.points.map(({point, day}) => ({id: point.id, name: point.name, exact: point.exact, code: day.code, min: day.min, max: day.max}))})),
    hours: versioned(copy => ({hours: copy.hours, points: copy.points.map(({point, hour}) => ({id: point.id, ...hour}))})),
    // The first version, for pages loaded before the second: seven towns, seven days.
    first: ([{copy}]) => ({updated: iso(copy.fetchedAt), source: WEATHER_SOURCE, points: DISTRICT_TOWNS.map(([id, name], index) => {
      const {point, day} = copy.points[index];
      return {id, name, lat: point.lat, lon: point.lon, days: copy.dates.map((date, i) => ({date, kind: weatherKind(day.code[i]), code: day.code[i], tmin: day.min[i], tmax: day.max[i], precipMm: day.mm[i], precipProb: day.prob[i]}))};
    })}),
  };
  async function current(kind) {
    const time = now(), pick = kind === 'first' ? blocks.slice(0, 1) : blocks, have = at => usable(at).filter(block => pick.includes(block));
    for (const block of pick) {
      const due = !block.copy || time - block.copy.fetchedAt >= REFRESH_MS, waiting = block.failedAt !== null && time - block.failedAt < RETRY_MS;
      if (due && !block.inflight && !waiting && allowance(time, block.points.length)) refresh(block);
    }
    // A copy, even an old one, answers at once while a refresh runs. A block without any is waited for (bounded by timeoutMs).
    const ready = have(time);
    await Promise.all(pick.filter(block => !ready.includes(block)).map(block => block.inflight).filter(Boolean));
    const list = have(now());
    return list.length ? answer(kind, list, WRITE[kind]) : null;
  }
  return {days: () => current('days'), hours: () => current('hours'), first: () => current('first'),
    // For tests and the docs.
    stats: () => ({day, locationsToday: locations, requestsToday: requests, blocks: blocks.map(({points: list, copy, failedAt}) => ({points: list.length, fetchedAt: copy?.fetchedAt ?? null, failedAt}))})};
}
