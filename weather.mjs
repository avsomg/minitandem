// The weather of the next seven days for one main town per district: GET /api/v1/weather (server.mjs). The page never asks a third party
// (connect-src 'self'), so this service fetches the forecast from Open-Meteo, keeps it in memory and answers the page from that copy.
// The request to Open-Meteo is the same whoever asks: a fixed address with the seven fixed coordinates below. Nothing of a visitor's
// request (address, headers, query) goes into it, and nothing about the visitor is logged or kept.
// Open-Meteo's free tier (https://open-meteo.com/en/terms, read 3 December 2026): non-commercial use, under 10,000 calls a day,
// attribution under CC BY 4.0, which the page shows next to the weather.
import fs from 'node:fs';
import vm from 'node:vm';

export const WEATHER_PATH = '/api/v1/weather';
export const WEATHER_SOURCE = 'Open-Meteo';
export const WEATHER_USER_AGENT = 'minitandem.ch weather cache';
export const FORECAST_DAYS = 7;

// The cache is refreshed at most once an hour, and only when a request finds it older than that: no timer fetches while nobody asks.
export const REFRESH_MS = 60 * 60_000;
// After a failed refresh the next try waits five minutes, whatever arrives meanwhile.
export const RETRY_MS = 5 * 60_000;
// A copy is served for up to six hours after it was fetched; after that the answer is 503 until a refresh succeeds.
export const STALE_MS = 6 * 60 * 60_000;
// How long one upstream call may take, answer included; the very first request waits for it at most this long.
export const UPSTREAM_TIMEOUT_MS = 5_000;
// At most this many upstream calls per calendar day (UTC), whatever happens. The hourly refresh needs 24; the other 24 leave room for
// retries after failures (one every five minutes at most). The cap keeps a bug in this file, or a loop of restarts that each begin with
// a call, far under the free tier's 10,000 a day, so a mistake here can never get the site's address blocked.
export const MAX_UPSTREAM_PER_DAY = 48;
// An answer for seven towns and seven days is about 5 KB; anything far larger is not one.
const MAX_ANSWER_BYTES = 256 * 1024;

// The towns, one per district, with the centre points of data-towns.js (window.CATALOG_TOWNS, from the federal geoportal), rounded to
// three decimals (about 100 m; Open-Meteo answers for its own grid cell anyway). name is the town's name in data-towns.js.
const DISTRICT_TOWNS = [
  ['fribourg', 'Fribourg'], // Sarine
  ['tafers', 'Tafers'], // Sense
  ['murten', 'Murten'], // See/Lac
  ['bulle', 'Bulle'], // Gruyère
  ['romont', 'Romont'], // Glâne
  ['estavayer', 'Estavayer-le-Lac'], // Broye
  ['chatel-st-denis', 'Châtel-St-Denis'], // Veveyse
];
function loadTowns() {
  const context = {window: {}};
  vm.runInNewContext(fs.readFileSync(new URL('./data-towns.js', import.meta.url), 'utf8'), context, {filename: 'data-towns.js'});
  return context.window.CATALOG_TOWNS;
}
const round3 = value => Math.round(value * 1000) / 1000;
export const WEATHER_POINTS = Object.freeze((() => {
  const towns = loadTowns();
  return DISTRICT_TOWNS.map(([id, name]) => {
    const town = towns[name];
    if (!town || !Number.isFinite(town.lat) || !Number.isFinite(town.lon)) throw Error('data-towns.js has no centre point for ' + name);
    return Object.freeze({id, name, lat: round3(town.lat), lon: round3(town.lon)});
  });
})());

// The one upstream address: built once from the fixed points, never from a request.
export const UPSTREAM_URL = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: WEATHER_POINTS.map(point => point.lat).join(','),
  longitude: WEATHER_POINTS.map(point => point.lon).join(','),
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
  timezone: 'Europe/Zurich',
  forecast_days: String(FORECAST_DAYS),
});

// The kind of day the page draws, from the WMO weather interpretation code (table on https://open-meteo.com/en/docs):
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

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const nextDay = date => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const malformed = what => Error('malformed answer: ' + what);
const finiteIn = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;

// Open-Meteo's answer for several locations (a JSON array, one entry per coordinate pair, in the order asked) turned into the points of
// the contract, or an error. Everything is checked before anything is used: a wrong number of points or days, a value that is not a finite
// number in a plausible range, a missing array or dates out of order make the whole answer unusable. The error message is this file's own
// words, never a value from the answer.
export function parseForecast(answer, points = WEATHER_POINTS) {
  if (!Array.isArray(answer)) throw malformed('not a list of locations');
  if (answer.length !== points.length) throw malformed('wrong number of locations');
  return points.map((point, index) => {
    const entry = answer[index];
    if (!entry || typeof entry !== 'object') throw malformed('location is not an object');
    // Open-Meteo numbers the locations from 0 and leaves the field out on the first one.
    if ('location_id' in entry && entry.location_id !== index) throw malformed('locations out of order');
    if (entry.timezone !== 'Europe/Zurich') throw malformed('wrong time zone');
    const daily = entry.daily;
    if (!daily || typeof daily !== 'object') throw malformed('no daily block');
    const series = ['time', 'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'precipitation_probability_max'];
    for (const name of series) if (!Array.isArray(daily[name]) || daily[name].length !== FORECAST_DAYS) throw malformed('missing or short series');
    const days = daily.time.map((date, day) => {
      if (typeof date !== 'string' || !DATE.test(date) || Number.isNaN(Date.parse(date + 'T12:00:00Z'))) throw malformed('bad date');
      if (day > 0 && date !== nextDay(daily.time[day - 1])) throw malformed('dates not consecutive');
      const code = daily.weather_code[day], tmax = daily.temperature_2m_max[day], tmin = daily.temperature_2m_min[day];
      const precip = daily.precipitation_sum[day], prob = daily.precipitation_probability_max[day];
      if (!Number.isInteger(code) || code < 0 || code > 99) throw malformed('bad weather code');
      if (!finiteIn(tmax, -60, 60) || !finiteIn(tmin, -60, 60)) throw malformed('bad temperature');
      if (!finiteIn(precip, 0, 1000)) throw malformed('bad precipitation');
      if (prob !== null && !finiteIn(prob, 0, 100)) throw malformed('bad probability');
      // + 0 turns a rounded -0 into 0.
      return {date, kind: weatherKind(code), code, tmin: Math.round(tmin) + 0, tmax: Math.round(tmax) + 0,
        precipMm: Math.round(precip * 10) / 10 + 0, precipProb: prob === null ? null : Math.round(prob)};
    });
    return {id: point.id, name: point.name, lat: point.lat, lon: point.lon, days};
  });
}

// Why a refresh failed, in one short line: a fixed word or an HTTP status, never the body of the answer.
const reasonOf = error => {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.code === 'weather.timeout') return 'timeout';
  if (typeof error?.status === 'number') return 'HTTP ' + error.status;
  if (/^malformed answer: /.test(error?.message || '')) return error.message;
  return 'network error';
};

// The cache of one service process. fetch, now (milliseconds) and log are given by tests; the defaults are what runs.
// current() resolves to the JSON text of the last good answer, or null when there is no copy younger than six hours.
export function weatherCache({fetch = globalThis.fetch, now = Date.now, log = (...line) => console.error(...line), timeoutMs = UPSTREAM_TIMEOUT_MS} = {}) {
  let copy = null; // {fetchedAt, text}
  let failedAt = null, inflight = null, day = null, calls = 0;
  const allowance = time => {
    const today = new Date(time).toISOString().slice(0, 10);
    if (today !== day) { day = today; calls = 0; }
    return calls < MAX_UPSTREAM_PER_DAY;
  };
  async function call() {
    // The signal aborts the request itself; the timer below also ends the wait if a fetch does not honour the signal.
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(Error('timeout'), {code: 'weather.timeout'})), timeoutMs); timer.unref?.(); });
    const work = (async () => {
      const response = await fetch(UPSTREAM_URL, {headers: {'User-Agent': WEATHER_USER_AGENT, Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(timeoutMs)});
      if (!response.ok) { response.body?.cancel?.().catch(() => {}); throw Object.assign(Error('upstream status'), {status: response.status}); }
      const text = await response.text();
      if (Buffer.byteLength(text) > MAX_ANSWER_BYTES) throw malformed('too large');
      let answer;
      try { answer = JSON.parse(text); } catch { throw malformed('not JSON'); }
      return parseForecast(answer);
    })();
    try { return await Promise.race([work, late]); } finally { clearTimeout(timer); work.catch(() => {}); }
  }
  function refresh() {
    calls++;
    inflight = call().then(points => {
      const time = now();
      const updated = new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');
      copy = {fetchedAt: time, text: JSON.stringify({updated, source: WEATHER_SOURCE, points})};
      failedAt = null;
    }, error => {
      // A failed or malformed answer never replaces the copy there is.
      failedAt = now();
      log('Weather refresh failed', reasonOf(error));
    }).finally(() => { inflight = null; });
    return inflight;
  }
  const usable = time => copy && time - copy.fetchedAt <= STALE_MS ? copy.text : null;
  return {
    async current() {
      const time = now();
      const due = !copy || time - copy.fetchedAt >= REFRESH_MS;
      const waiting = failedAt !== null && time - failedAt < RETRY_MS;
      if (due && !inflight && !waiting && allowance(time)) refresh();
      const text = usable(time);
      // A copy, even an old one, answers at once while a refresh runs. Without one the request waits for the refresh in flight (bounded by timeoutMs).
      if (text || !inflight) return text;
      await inflight;
      return usable(now());
    },
    // For tests and the docs: how many upstream calls today.
    stats: () => ({callsToday: calls, day, fetchedAt: copy?.fetchedAt ?? null, failedAt}),
  };
}
