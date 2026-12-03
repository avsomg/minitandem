// The calendar subscription feed: GET /api/v1/calendar.ics (server.mjs, calendar-feed.mjs). It must answer with family sync off, write each
// session exactly as a single downloaded entry (exports.js eventFile, same UID), skip what is unknown, closed or past, and be valid iCalendar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {calendarFeeds, feedQuery, MAX_FEED_IDS, zurichToday} from './calendar-feed.mjs';
import {languageLayer} from './place-languages.mjs';

// This file runs the service with family sync off, as production does.
delete process.env.MINITANDEM_FAMILY_SYNC;
const TODAY = '2026-12-03', YESTERDAY = '2026-12-02';

// An independent reading of an iCalendar text (RFC 5545): CRLF line ends, no line over 75 octets, folded lines joined, BEGIN/END balanced,
// every VEVENT with exactly one UID, DTSTAMP and DTSTART, and no UID twice.
function parseIcs(text) {
  assert.ok(text.endsWith('\r\n'), 'ends with CRLF');
  assert.ok(!/[^\r]\n/.test(text) && !/\r(?!\n)/.test(text), 'only CRLF line ends');
  const physical = text.slice(0, -2).split('\r\n');
  for (const line of physical) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, 'line over 75 octets: ' + line);
  const lines = [];
  for (const line of physical) { if (line.startsWith(' ')) lines[lines.length - 1] += line.slice(1); else lines.push(line); }
  const stack = [], events = [];
  let event = null;
  for (const line of lines) {
    const [, name, value] = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/) || [];
    assert.ok(name, 'content line has a name and a value: ' + line);
    if (name === 'BEGIN') { stack.push(value); if (value === 'VEVENT') event = {}; continue; }
    if (name === 'END') { assert.equal(stack.pop(), value, 'END matches BEGIN'); if (value === 'VEVENT') { events.push(event); event = null; } continue; }
    if (event) (event[name] ||= []).push(line);
  }
  assert.equal(stack.length, 0, 'every BEGIN is closed');
  assert.match(lines[0], /^BEGIN:VCALENDAR$/); assert.match(lines.at(-1), /^END:VCALENDAR$/);
  for (const e of events) for (const key of ['UID', 'DTSTAMP', 'DTSTART']) assert.equal(e[key]?.length, 1, key + ' once in every event');
  const uids = events.map(e => e.UID[0].slice(4));
  assert.equal(new Set(uids).size, uids.length, 'no UID twice');
  return {lines, events, uids, header: lines.slice(0, lines.indexOf('BEGIN:VTIMEZONE'))};
}
const blocks = text => text.split('\r\n').join('\n').replace(/\n /g, '').match(/BEGIN:VEVENT\n[\s\S]*?END:VEVENT/g) || [];
const withoutStamp = block => block.replace(/^DTSTAMP:.*$/m, '');

const S = loadStack({today: TODAY});
const dated = S.records.filter(a => !['closed', 'excluded'].includes(a.status) && a.events.some(e => e.date >= TODAY));

test('the query: ids of the shared-link form, at most 60, once each; a language outside the three is English', () => {
  const q = value => feedQuery(new URLSearchParams(value));
  assert.deepEqual(q('ids=a,b,a&lang=de'), {ids: ['a', 'b'], lang: 'de'});
  assert.deepEqual(q(''), {ids: [], lang: 'en'});
  assert.deepEqual(q('ids=&lang=xx'), {ids: [], lang: 'en'});
  assert.deepEqual(q('ids=a,,b,'), {ids: ['a', 'b'], lang: 'en'});
  const many = Array.from({length: MAX_FEED_IDS + 1}, (_, i) => 'card-' + i);
  assert.equal(q('ids=' + many.slice(0, MAX_FEED_IDS).join(',')).ids.length, 60);
  for (const bad of ['ids=' + many.join(','), 'ids=Card', 'ids=a b', 'ids=../x', 'ids=a&ids=b', 'lang=de&lang=fr', 'ids=' + 'x'.repeat(81)])
    assert.throws(() => q(bad), /^Error: Invalid calendar query/, bad);
});

test('each session in the feed is the entry the page downloads for it, with the same UID, and nothing before yesterday', () => {
  const feed = calendarFeeds(S.records);
  const ids = dated.map(a => a.id);
  const text = feed({ids, lang: 'en', today: TODAY});
  const {events, uids, header} = parseIcs(text);
  const expected = [];
  for (const a of dated) for (const [index, e] of a.events.entries()) if (e.date >= YESTERDAY) {
    const single = S.EX.eventFile(a.id, index).text;
    expected.push(...blocks(single).map(withoutStamp));
    parseIcs(single);
  }
  assert.ok(expected.length > 20, 'the catalogue has upcoming sessions to compare');
  assert.deepEqual(blocks(text).map(withoutStamp).sort(), expected.sort());
  assert.equal(events.length, expected.length);
  assert.ok(uids.every(uid => uid.endsWith('@minitandem.local')));
  for (const e of events) assert.ok(e.DTSTART[0].replace(/^[^:]*:/, '').slice(0, 8) >= YESTERDAY.replace(/-/g, ''), 'no session before yesterday');
  // A card with sessions before and after: only the later ones travel.
  const mixed = dated.find(a => a.events.some(e => e.date < YESTERDAY));
  assert.ok(mixed, 'a card with past and future sessions');
  assert.equal(parseIcs(feed({ids: [mixed.id], lang: 'en', today: TODAY})).events.length, mixed.events.filter(e => e.date >= YESTERDAY).length);
  for (const line of ['X-WR-CALNAME:Minitandem', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', 'PRODID:-//Minitandem//Calendar Feed//EN']) assert.ok(header.includes(line), line);
  assert.ok(text.includes('BEGIN:VTIMEZONE\r\nTZID:Europe/Zurich\r\n'));
});

test('German and French: the interface words and the checked card texts of the place pages; the UIDs stay those of the English entry', () => {
  const feed = calendarFeeds(S.records), ids = dated.map(a => a.id);
  const english = parseIcs(feed({ids, lang: 'en', today: TODAY})).uids;
  for (const lang of ['de', 'fr']) {
    const text = feed({ids, lang, today: TODAY}), {uids, header} = parseIcs(text);
    assert.deepEqual(uids, english, lang);
    assert.ok(header.includes('PRODID:-//Minitandem//Calendar Feed//' + lang.toUpperCase()));
    const L = languageLayer(lang), unfolded = text.replace(/\r\n /g, '');
    assert.ok(unfolded.includes(L.t('ics.notBooking').replace(/,/g, '\\,').replace(/;/g, '\\;')), lang + ': the interface sentence');
    const {shown, fallback} = L.cards(S.records);
    const translated = dated.find(a => !fallback(a) && shown(a).name !== a.name);
    assert.ok(translated, lang + ': a card with its own name in this language');
    assert.match(unfolded, new RegExp('SUMMARY:[^\\r]*' + shown(translated).name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/,/g, '\\\\,')), lang);
  }
});

test('unknown, closed and excluded cards give nothing; no usable id is an empty calendar', () => {
  const feed = calendarFeeds(S.records);
  // The archived cards have no sessions ahead in the catalogue; here they get one, to prove that it is skipped all the same.
  const closed = S.records.find(a => a.status === 'closed'), excluded = S.records.find(a => a.status === 'excluded');
  const forced = S.records.map(a => [closed.id, excluded.id].includes(a.id) ? {...a, events: [{date: '2027-01-20', start: '09:00', end: '10:00'}]} : a);
  const withArchive = calendarFeeds(forced)({ids: [dated[0].id, closed.id, excluded.id, 'no-such-card'], lang: 'en', today: TODAY});
  const alone = feed({ids: [dated[0].id], lang: 'en', today: TODAY});
  assert.deepEqual(parseIcs(withArchive).uids, parseIcs(alone).uids);
  for (const ids of [[], ['no-such-card'], [closed.id]]) {
    const empty = parseIcs(feed({ids, lang: 'en', today: TODAY}));
    assert.equal(empty.events.length, 0);
    assert.ok(empty.header.includes('X-WR-CALNAME:Minitandem'));
  }
});

test('a schedule given only as text is not turned into repeating events', () => {
  const weekly = S.records.find(a => !['closed', 'excluded'].includes(a.status) && !a.events.length && a.schedule);
  const text = calendarFeeds(S.records)({ids: [weekly.id], lang: 'en', today: TODAY});
  assert.equal(parseIcs(text).events.length, 0);
  assert.doesNotMatch(text.replace(/BEGIN:VTIMEZONE[\s\S]*END:VTIMEZONE/, ''), /RRULE/);
});

test('the date counts in Zurich', () => {
  assert.equal(zurichToday(new Date('2026-12-03T23:30:00Z')), '2026-12-04');
  assert.equal(zurichToday(new Date('2026-07-01T21:59:00Z')), '2026-07-01');
});

async function serve(t, query = '') {
  const {createServer} = await import('./server.mjs?calendar=' + Date.now() + query);
  const server = createServer({today: () => TODAY});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('the route answers with family sync off: calendar type, an hour of caching, the security headers, HEAD, 400 and 405', async t => {
  const base = await serve(t), route = base + '/api/v1/calendar.ics';
  assert.equal((await fetch(base + '/api/v1/family')).status, 503, 'family sync is off');
  const ids = dated.slice(0, 3).map(a => a.id).join(',');
  for (const lang of ['en', 'de', 'fr']) {
    const response = await fetch(`${route}?ids=${ids}&lang=${lang}`);
    assert.equal(response.status, 200, lang);
    assert.equal(response.headers.get('content-type'), 'text/calendar; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('set-cookie'), null);
    const text = await response.text(), parsed = parseIcs(text);
    assert.ok(parsed.events.length > 0, lang);
    assert.ok(parsed.header.includes('PRODID:-//Minitandem//Calendar Feed//' + lang.toUpperCase()));
    assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(text));
  }
  const get = await fetch(`${route}?ids=${ids}`), head = await fetch(`${route}?ids=${ids}`, {method: 'HEAD'});
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(await get.text())));
  // Without ids, or with only unknown ones, the answer is still a calendar.
  for (const query of ['', '?ids=', '?ids=no-such-card&lang=xx']) {
    const response = await fetch(route + query);
    assert.equal(response.status, 200, query);
    const parsed = parseIcs(await response.text());
    assert.equal(parsed.events.length, 0); assert.ok(parsed.header.includes('PRODID:-//Minitandem//Calendar Feed//EN'));
  }
  const many = Array.from({length: 61}, (_, i) => 'card-' + i).join(',');
  for (const query of ['?ids=' + many, '?ids=Bad_Id', '?ids=a&ids=b']) {
    const response = await fetch(route + query);
    assert.equal(response.status, 400, query);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.match((await response.json()).error, /^Invalid calendar query/);
  }
  assert.equal((await fetch(route + '?ids=' + many.split(',').slice(0, 60).join(','))).status, 200, '60 ids are allowed');
  const post = await fetch(route, {method: 'POST'});
  assert.equal(post.status, 405); assert.equal(post.headers.get('allow'), 'GET, HEAD');
  // A request from another origin is refused as everywhere; a calendar application sends none.
  assert.equal((await fetch(route, {headers: {Origin: 'https://evil.example'}})).status, 403);
});

test('with MINITANDEM_API_ONLY the route still answers, and Caddy hands /api/* to the service unchanged', async t => {
  process.env.MINITANDEM_API_ONLY = '1';
  let base;
  try { base = await serve(t, '&api-only'); } finally { delete process.env.MINITANDEM_API_ONLY; }
  assert.equal((await fetch(base + '/index.html')).status, 404, 'API-only mode');
  assert.equal((await fetch(base + '/api/v1/calendar.ics?ids=' + dated[0].id)).status, 200);
  const caddy = fs.readFileSync(new URL('docker/site.caddy', import.meta.url), 'utf8');
  assert.match(caddy, /@backend path \/api\/\* \/healthz\n\s*handle @backend \{\n\s*reverse_proxy app:8787/);
  const editor = caddy.match(/@editor path ([^\n]+)/)[1].split(' ');
  const route = '/api/v1/calendar.ics';
  assert.ok(editor.every(pattern => pattern.endsWith('*') ? !route.startsWith(pattern.slice(0, -1)) : pattern !== route), 'the editor block does not take the feed');
});
