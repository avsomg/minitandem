// The page with made-up weather and made-up outings, to look at and to check what no real card shows yet (outdoor.js). Nothing leaves this
// computer: the service runs in this process with invented Open-Meteo answers (weather-fixture.mjs), only on 127.0.0.1.
//   npm run build && node scripts/outdoor-demo.mjs [port] [--advice]
// --advice also turns on the suggestions (features.mjs adviceEnabled), which are off by default.
// The demo cards and the switches (features.js) are added on the way to the browser, never to a file; the cards' names say they are a demo.
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {upstreamFetch} from '../weather-fixture.mjs';

const HOUR = 3600000;
// The first day: rain in Plaffeien, sun on Schwarzsee, dry in Murten until 15:00 (or dryUntil), cloudy elsewhere; later days vary by the hour of the day.
export function demoSky(start, dryUntil = 15) {
  return (p, t) => {
    const near = (lat, lon) => Math.abs(p.lat - lat) < 0.012 && Math.abs(p.lon - lon) < 0.012, hour = new Date(t + HOUR).getUTCHours(), day = Math.floor((t + HOUR) / 86400000) - Math.floor((start + HOUR) / 86400000);
    if (near(46.742, 7.287)) return {code: 61, temp: 3 + Math.round(hour / 6), prob: 85, mm: 0.8};
    if (near(46.669, 7.281)) return {code: hour < 9 ? 45 : hour > 13 ? 2 : 0, temp: -4 + Math.round(Math.min(hour, 26 - hour) / 3), prob: 5, mm: 0};
    if (near(46.928, 7.117)) return hour > dryUntil || day === 2 ? {code: 63, temp: 5, prob: 75, mm: 1.4} : {code: 1, temp: 2 + Math.round(hour / 4), prob: 10, mm: 0};
    return [{code: 3, temp: 4, prob: 15, mm: 0}, {code: 71, temp: -1, prob: 65, mm: 0.6}, {code: 2, temp: 3, prob: 10, mm: 0}, {code: 45, temp: 1, prob: 10, mm: 0}, {code: 80, temp: 6, prob: 45, mm: 0.3}, {code: 0, temp: 5, prob: 0, mm: 0}, {code: 95, temp: 8, prob: 55, mm: 3}][Math.min(6, Math.max(0, day))];
  };
}
// Runs in the page, after data.js.
function addCards(today) {
  const model = window.ACTIVITIES.find(a => a.id === 'beaches'), checked = today;
  const card = (id, name, town, region, more) => ({...structuredClone(model), id, name, town, region, address: '', geo: null, format: 'self', status: 'active', days: [], events: [], schedule: 'See the demo note', notes: ['Invented for a demo.'], checked, intro: '', ...more});
  const fact = more => ({value: {mode: 'daylight', hours: null, days: null, season: null, closed: null, snow: null, ...more}, text: 'Invented for a demo.', source: 'https://example.org/demo', checked}), outdoors = openAccess => ({indoor: {value: false, text: 'Outdoors'}, booking: {value: false, text: 'No booking'}, ...(openAccess ? {openAccess} : {})});
  window.ACTIVITIES.push(
    card('demo-lake', 'Demo: lakeside path', 'Schwarzsee', 'sense', {practical: outdoors(fact({snow: true})), priceKind: 'free', category: 'nature'}),
    card('demo-forest', 'Demo: forest trail', 'Plaffeien', 'sense', {practical: outdoors(fact({})), priceKind: 'free', category: 'play'}),
    card('demo-ramparts', 'Demo: town walk', 'Murten', 'see', {practical: outdoors(fact({mode: 'hours', hours: {start: '11:00', end: '16:00'}})), geo: {lat: 46.9279, lon: 7.1171}, address: 'Demo 1, 3280 Murten', addressPrecision: 'address', category: 'movement', priceKind: 'free'}),
    card('demo-story', 'Demo: stories in the garden', 'Murten', 'see', {practical: outdoors(null), format: 'dropin', category: 'events', schedule: 'On the dates listed', events: [{date: today, start: '15:00', end: '16:00', title: ''}]}),
    card('demo-unknown', 'Demo: place without confirmed access', 'Bulle', 'gruyere', {practical: outdoors(null)}));
}
// {url, close, upstream}: the demo on a free port. now: the moment the weather starts from (milliseconds, a function).
export async function serveDemo({port = 0, now = Date.now, sky = demoSky(now()), features = {weather: true}} = {}) {
  const {createServer} = await import('../server.mjs'), {weatherPoints} = await import('../weather.mjs'), {loadCatalog} = await import('../editorial/quality.mjs'), upstream = upstreamFetch({now, sky});
  // The points of the real catalogue and the one address of a demo card.
  const points = [...weatherPoints(loadCatalog().ACTIVITIES), {id: 'p-46.928-7.117', name: 'Murten', exact: true, lat: 46.928, lon: 7.117}];
  const service = createServer({weather: {points, fetch: upstream, now}});
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Zurich'}).format(now());
  const front = http.createServer((req, res) => {
    const headers = {...req.headers, host: '127.0.0.1:' + service.address().port}; delete headers.origin; delete headers['accept-encoding'];
    const added = {'/data.js': `\n;(${addCards})(${JSON.stringify(today)});`, '/features.js': `\n;window.MINITANDEM_FEATURES = Object.freeze({...window.MINITANDEM_FEATURES, ...${JSON.stringify(features)}});`}[req.url.split('?')[0]];
    http.request({host: '127.0.0.1', port: service.address().port, method: req.method, path: req.url, headers}, answer => {
      if (!added || answer.statusCode !== 200) { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); return; }
      const parts = []; answer.on('data', part => parts.push(part)); answer.on('end', () => { const body = Buffer.concat([...parts, Buffer.from(added)]); const out = {...answer.headers, 'content-length': body.length, 'cache-control': 'no-store'}; delete out.etag; res.writeHead(answer.statusCode, out); res.end(body); });
    }).on('error', () => { res.writeHead(502); res.end(); }).end();
  });
  await new Promise(resolve => front.listen(port, '127.0.0.1', resolve));
  const stop = server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
  return {url: `http://127.0.0.1:${front.address().port}/`, upstream, close: () => Promise.all([stop(front), stop(service)])};
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const demo = await serveDemo({port: Number(process.argv.slice(2).find(x => /^\d+$/.test(x))) || 4180, features: {weather: true, advice: process.argv.includes('--advice')}});
  console.log('Demo with invented weather and outings: ' + demo.url + '\nStop with Ctrl+C.');
}
