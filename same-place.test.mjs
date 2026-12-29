// Whether the sessions of a card are held where the card is, is decided once, in English (planning.js samePlace), for the map button, the
// address, the lists, the plans and the map. A translation may word one address in two ways; it must not take the button away.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {languageLayer} from './place-languages.mjs';
import {placePage} from './public-pages.mjs';

const TODAY = '2026-12-28', LANGS = ['en', 'de', 'fr'];
const SIX = {
  'aef-passerelles': 'Rue de Locarno 3, 1700 Fribourg', 'aef-schonberg': 'Rte Mon-Repos 9, 1700 Fribourg', 'aef-attalens': "Rue de l'Eglise 26, 1616 Attalens",
  'aef-attalens-alimentation': "Rue de l'Eglise 26, 1616 Attalens", 'aef-farvagny': 'Rte de Fribourg 5, 1726 Farvagny', 'minimove-villars-sur-glane': 'Route de Villars-Vert 50, 1752 Villars-sur-Glâne'
};
const esc = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const maps = html => [...html.matchAll(/href="(https:\/\/www\.google\.com\/maps\/(?:search|dir)\/\?api=1[^"]+)"/g)].map(m => new URL(m[1].replaceAll('&amp;', '&').replaceAll('&#39;', "'")));
const target = url => url.searchParams.get('query') ?? url.searchParams.get('destination');
const count = (text, part) => text.split(part).length - 1;
function stack(lang) {
  const S = loadStack({today: TODAY, lang, summaries: true}), text = languageLayer(lang).cards(S.records);
  const english = S.list({}), shown = english.map(text.shown);
  return {...S, english, shown, page: a => placePage(a, S.regions, TODAY, lang, text)};
}
const stacks = Object.fromEntries(LANGS.map(lang => [lang, stack(lang)]));
const streetOf = address => address.split(',').slice(-2)[0].trim();

test('the six cards that lost the button: one button, the right destination and no repeated address, on the page and in the app', () => {
  for (const lang of LANGS) for (const [id, place] of Object.entries(SIX)) {
    const S = stacks[lang], english = S.byId.get(id), a = languageLayer(lang).cards(S.records).shown(english), label = `${lang} ${id}`;
    assert.equal(S.P.variedAddress(a), false, label); assert.equal(S.P.addressByDate(a), false, label);
    const page = S.page(english), html = S.V.detail(a);
    for (const [where, out, path] of [['page', page, '/maps/search/'], ['app', html, '/maps/dir/']]) {
      const links = maps(out);
      assert.equal(links.length, 1, `${label} ${where}: one button`); assert.equal(links[0].pathname, path, `${label} ${where}`);
      assert.ok(target(links[0]).includes(place), `${label} ${where}: ${target(links[0])}`);
      assert.ok(out.includes(esc(a.address)) || out.includes(a.address), `${label} ${where}: the address is shown`);
      assert.ok(!out.includes(S.t('fact.addressByDate')), `${label} ${where}`);
    }
    const dates = page.match(/<li><time [\s\S]*?<\/li>/g) || [], rows = html.match(/<li class="drow[\s\S]*?<\/li>/g) || [];
    assert.ok(rows.length > 0, label);
    for (const row of [...dates, ...rows]) assert.ok(!row.includes(esc(streetOf(a.address))) && !row.includes(streetOf(a.address)), `${label}: address repeated in ${row}`);
    assert.equal(S.K.onMap(a), S.K.onMap(english), label);
  }
});

test('the whole catalogue: the language changes neither the place, nor the button, nor how the address is given', () => {
  const [en, ...others] = LANGS.map(lang => stacks[lang]);
  for (const S of others) for (const [i, a] of S.shown.entries()) {
    const e = en.english[i], label = `${S.I.lang()} ${a.id}`;
    assert.equal(a.id, e.id);
    for (const key of ['variedAddress', 'addressByDate', 'hasAddress']) assert.equal(S.P[key](a), en.P[key](e), `${label} ${key}`);
    assert.deepEqual(JSON.stringify(S.P.placeTarget(a)), JSON.stringify(en.P.placeTarget(e)), label);
    assert.equal(S.K.onMap(a), en.K.onMap(e), label + ' map');
    const links = (T, card, shown) => [maps(T.page(card)).map(String), maps(T.V.detail(shown)).map(String)];
    assert.deepEqual(links(S, S.english[i], a), links(en, e, e), label + ' buttons');
    a.events.forEach((event, n) => {
      assert.equal(S.P.samePlace(a, event), en.P.samePlace(e, e.events[n]), `${label} ${event.date}`);
      assert.equal(JSON.stringify(S.P.placeTarget(a, event)), JSON.stringify(en.P.placeTarget(e, e.events[n])), `${label} ${event.date}`);
      assert.equal(S.P.visitPlace(a, event.date).open, en.P.visitPlace(e, event.date).open, `${label} ${event.date}`);
    });
  }
});

test('lists and plans: the six cards name one place and lead to it', () => {
  for (const lang of LANGS) for (const [id, place] of Object.entries(SIX)) {
    const S = stacks[lang], english = S.byId.get(id), a = languageLayer(lang).cards(S.records).shown(english), date = a.events.at(-1).date;
    const where = S.P.visitPlace(a, date), label = `${lang} ${id}`;
    assert.equal(where.open, '', label); assert.ok(where.target.query.includes(place), label); assert.equal(where.target.exact, true, label);
    assert.ok(S.P.visitPlace(a, '2028-01-01').target.query.includes(place), label + ': a day without a session');
    S.byId.set(id, a);
    try {
      S.store.personal.visits = {v1: {activity: id, date, time: '10:00', booking: 'planned', bring: ''}}; S.state.outingDate = date;
      const html = S.V.saved().html.split('saved-visits')[0], links = maps(html);
      assert.equal(links.length, 1, label + ' plan'); assert.ok(target(links[0]).includes(place), label + ' plan');
    } finally { S.store.personal.visits = {}; S.byId.set(id, english); }
  }
});

test('real differences stay: another street, another town, two rooms of one house', () => {
  for (const lang of LANGS) {
    const S = stacks[lang], {P, K} = S, base = S.byId.get('aef-passerelles');
    const made = (addresses, translated = x => x) => {
      const card = {...structuredClone(JSON.parse(JSON.stringify(base))), id: 'made'};
      card.events = addresses.map((address, i) => ({date: `2027-03-0${i + 1}`, start: '09:00', end: '11:00', address}));
      const copy = structuredClone(card); copy.address = translated(card.address); copy.events.forEach(e => { e.address = translated(e.address); });
      return Object.defineProperty(copy, 'english', {value: card});
    };
    const elsewhere = 'Kirchgemeindehaus, Kirchgässli 2, 3210 Kerzers';
    const moved = made([base.address, elsewhere]);
    assert.equal(P.variedAddress(moved), true); assert.equal(K.onMap(moved), false); assert.deepEqual(maps(S.V.detail(moved)).map(u => u.pathname.split('/')[2] + ' ' + target(u)), ['search ' + base.address, 'search ' + elsewhere], 'no button for the whole card, one link for each date');
    assert.equal(P.visitPlace(moved, '2027-03-02').target.query, elsewhere); assert.equal(P.visitPlace(moved, '2027-03-01').target.query, base.address); assert.equal(P.visitPlace(moved, '2027-03-09').open, 'byDate');
    assert.ok(count(S.V.detail(moved), elsewhere) > 0, 'the other place is shown');
    // A translation that words both places alike does not hide that they differ.
    const alike = made([base.address, elsewhere], () => 'Treffpunkt'); assert.equal(P.variedAddress(alike), true); assert.equal(P.visitPlace(alike, '2027-03-02').target.query, elsewhere);
    // Two doors of one street, by date: the page and the app lead to the door of the date, and never offer one of them for all dates.
    const doors = [66, 60, 66].map(n => `Route de Chantemerle ${n}, 1763 Granges-Paccot`), neighbours = made(doors); neighbours.address = neighbours.english.address = doors[0];
    neighbours.geo = neighbours.english.geo = {precision: 'address', label: 'route de chantemerle 66 1763 granges-paccot', lat: 46.82, lon: 7.13};
    assert.equal(P.variedAddress(neighbours), true); assert.equal(K.onMap(neighbours), false);
    assert.deepEqual(doors.map((_, i) => P.visitPlace(neighbours, `2027-03-0${i + 1}`).target.query), doors);
    for (const html of [S.V.detail(neighbours), S.page(neighbours.english)]) assert.deepEqual(maps(html).map(target), doors, lang);
    // One house, two rooms: the button stays, every date names its room.
    const rooms = ['Salle bleue', 'Salle rouge'].map(room => `Association Passerelles, ${room}, Rue de Locarno 3, 1700 Fribourg`), house = made(rooms), html = S.V.detail(house);
    assert.equal(P.variedAddress(house), false); assert.equal(P.addressByDate(house), true); assert.equal(K.onMap(house), true); assert.equal(maps(html).length, 1);
    for (const room of rooms) assert.ok(html.includes(room), room);
    assert.equal(P.visitPlace(house, '2027-03-02').address, rooms[1]);
  }
});

test('an address written without a comma is the same place, another number or room is not', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const S = loadStack({lang, today: '2026-12-29', nowHm: '09:00', summaries: true}), english = S.records.find(a => a.id === 'verslimorgen-duedingen'), a = S.text ? S.text.shown(english) : english;
    assert.equal(a.events.length, 10, lang); assert.equal(S.P.variedAddress(a), false, lang); assert.equal(S.P.addressByDate(a), false, lang);
    assert.ok(!S.V.detail(a).includes(S.t('fact.addressByDate')), lang);
    for (const other of ['Brunnenweg 18, 3186 Düdingen', 'Saal, Brunnenweg 16, 3186 Düdingen']) {
      const moved = {...english, english: undefined, events: english.events.map((e, i) => i ? e : {...e, address: other})};
      assert.equal(S.P.variedAddress(moved), true, other); assert.equal(S.P.addressByDate(moved), true, other);
    }
  }
});
