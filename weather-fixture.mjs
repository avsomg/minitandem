// Made-up Open-Meteo answers in the shape its documentation describes, for the tests, the browser checks and a local look at the page
// (scripts/outdoor-demo.mjs). Nothing here is a measurement. sky(point, hour) says what an hour is like: {code, temp, prob, mm}; hour is the moment
// in milliseconds. As in the real answer, the precipitation, its probability and a code of rain, snow or storm at 14:00 are those of 13:00–14:00.
const HOUR = 3600;
const zurich = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'}).formatToParts(ms).map(x => [x.type, x.value])); return {date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour)}; };
const offsetAt = ms => { const {date, hour} = zurich(ms); return Math.round((Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00Z`) - Math.floor(ms / 3600000) * 3600000) / 1000); };
export const dry = {code: 1, temp: 6, prob: 5, mm: 0};
export const rain = {code: 61, temp: 4, prob: 90, mm: 1.2};
export function answerFor(url, now, sky = () => dry) {
  const params = new URL(url).searchParams, list = name => params.get(name).split(',').map(Number), lats = list('latitude'), lons = list('longitude');
  const offset = offsetAt(now), first = Math.floor(now / 1000 / HOUR) * HOUR, midnight = Math.floor((now / 1000 + offset) / 86400) * 86400 - offset;
  const nDays = Number(params.get('forecast_days')), nHours = Number(params.get('forecast_hours'));
  return lats.map((latitude, index) => {
    const point = {lat: latitude, lon: lons[index]}, at = time => ({...dry, ...sky(point, time * 1000)}), hours = Array.from({length: nHours}, (_, i) => first + i * HOUR), days = Array.from({length: nDays}, (_, i) => midnight + i * 86400);
    const all = days.map(day => Array.from({length: 24}, (_, i) => at(day + i * HOUR))), worst = list => list.reduce((a, b) => b.code > a.code ? b : a).code, known = (list, key) => list.map(h => h[key]).filter(v => v !== null);
    return {...(index ? {location_id: index} : {}), latitude: latitude + 0.004, longitude: lons[index] - 0.004, generationtime_ms: 0.1, utc_offset_seconds: offset, timezone: 'Europe/Zurich', timezone_abbreviation: 'GMT+1', elevation: 700,
      hourly_units: {time: 'unixtime', temperature_2m: '°C', weather_code: 'wmo code', precipitation: 'mm', precipitation_probability: '%'},
      hourly: {time: hours, temperature_2m: hours.map(t => at(t).temp), weather_code: hours.map(t => at(t).code), precipitation: hours.map(t => at(t).mm), precipitation_probability: hours.map(t => at(t).prob)},
      daily_units: {time: 'unixtime', weather_code: 'wmo code', temperature_2m_max: '°C', temperature_2m_min: '°C', precipitation_sum: 'mm', precipitation_probability_max: '%'},
      daily: {time: days, weather_code: all.map(worst), temperature_2m_max: all.map(l => Math.max(...known(l, 'temp'))), temperature_2m_min: all.map(l => Math.min(...known(l, 'temp'))),
        precipitation_sum: all.map(l => Math.round(known(l, 'mm').reduce((a, b) => a + b, 0) * 10) / 10), precipitation_probability_max: all.map(l => Math.max(...known(l, 'prob')))}};
  });
}
// A fetch for weatherCache that answers so and records its calls. `answer` may be replaced by a function of (url, call number).
export function upstreamFetch({now, sky} = {}) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({url: String(url), options});
    const value = fetch.answer ? await fetch.answer(String(url), calls.length) : answerFor(url, now(), fetch.sky);
    if (value instanceof Error) throw value;
    if (value instanceof Response) return value;
    return new Response(typeof value === 'string' ? value : JSON.stringify(value), {status: 200, headers: {'Content-Type': 'application/json'}});
  };
  fetch.answer = null; fetch.sky = sky; fetch.calls = calls;
  return fetch;
}
// The page's own forecast (outdoor.js), filled by the real service from such answers: what the browser would hold. stack: test-support loadStack; cards: those
// whose points are fetched.
export async function forecastFor(stack, {now, sky, load = true, cards = stack.records} = {}) {
  const {weatherCache, weatherPoints} = await import('./weather.mjs');
  const cache = weatherCache({points: weatherPoints(cards), now, fetch: upstreamFetch({now, sky}), log: () => {}}), O = stack.window.MinitandemOutdoor;
  const forecast = O.forecast({enabled: () => true, now, fetch: async url => new Response(await (url === O.HOURS_URL ? cache.hours() : cache.days()), {status: 200, headers: {'Content-Type': 'application/json'}})});
  if (load) { await forecast.loadDays(); await forecast.loadHours(); }
  return forecast;
}
// A made-up practical.openAccess fact in its published form. The parts of its value may be given beside text, source and checked; a part that is
// not named is null, that is, no such limit.
export function accessFact({text = 'Invented.', source = 'https://example.org/x', checked = '2026-12-01', ...parts} = {}) {
  return {value: {mode: 'free', hours: null, days: null, season: null, closed: null, snow: null, ...parts}, text, source, checked};
}
