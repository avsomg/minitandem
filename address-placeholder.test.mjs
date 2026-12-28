// A card whose address is only a placeholder of the editorial contract ("Visit address not published") has no address: nothing looks the
// placeholder up on a map, routes to it or prints it as a place. The card stays in the list, says so and names the organiser's page.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {FULL_REVIEW_UNKNOWN_TEXT} from './editorial/field-contract.mjs';
import {languageLayer} from './place-languages.mjs';
import {placePage} from './public-pages.mjs';

const TODAY = '2026-12-27', LANGS = ['en', 'de', 'fr'];
const PLACEHOLDERS = FULL_REVIEW_UNKNOWN_TEXT.address;
const isPlaceholder = card => PLACEHOLDERS.includes(String(card.address || '').trim());
const SERVICE_WORDS = /not published|to be confirmed|check the start point/i;
// The links the site makes itself; a source of a card may be a map page too and stays a source.
const googleLinks = html => [...html.matchAll(/href="(https:\/\/www\.google\.com\/maps\/(?:search|dir)\/\?api=1[^"]+)"/g)].map(m => new URL(m[1].replaceAll('&amp;', '&').replaceAll('&#39;', "'")));
const target = url => url.searchParams.get('query') ?? url.searchParams.get('destination');

function stack(lang) {
  const S = loadStack({today: TODAY, lang, summaries: true});
  const english = S.list(), translate = languageLayer(lang).cards(S.records).shown;
  return {...S, english, shown: english.map(translate)};
}
const made = (S, fields) => ({...structuredClone(JSON.parse(JSON.stringify(S.byId.get('saint-martin-besencens-atelier')))), id: 'made', ...fields});

test('every published card in every language: a placeholder never reaches a map, a route or a page', () => {
  for (const lang of LANGS) {
    const S = stack(lang); let without = 0;
    const text = languageLayer(lang).cards(S.records);
    for (const [i, card] of S.shown.entries()) {
      const english = S.english[i], html = S.V.detail(card), page = placePage(english, S.regions, TODAY, lang, text), label = `${lang} ${card.id}`;
      for (const url of [...googleLinks(html), ...googleLinks(page)]) {
        assert.ok(!SERVICE_WORDS.test(target(url)), `${label}: ${target(url)}`);
        assert.notEqual(target(url), `${english.town}, Switzerland`, label + ': the town centre is not the place');
      }
      if (!isPlaceholder(english)) continue;
      without++;
      assert.equal(S.P.hasAddress(card), false, label); assert.equal(S.P.address(card), '', label);
      // The card itself leads nowhere; only a coming date that names its own place has a link, to that place.
      const dated = S.P.variedAddress(card) ? [...english.events].filter(e => e.date >= TODAY && e.address && !SERVICE_WORDS.test(e.address)).map(e => e.address).sort() : [];
      if (!(english.areas || []).length) for (const out of [html, page]) assert.deepEqual(googleLinks(out).map(target).sort(), dated, label);
      for (const out of [html, page]) {
        assert.ok(!out.includes(`>${card.address}<`), label + ': the placeholder is shown as an address');
        if (!S.P.variedAddress(card)) assert.ok(out.includes(S.t('common.addressTbc').replaceAll("'", '&#39;')), label + ': says that there is no confirmed address');
      }
      // The organiser's page beside it, as long as one of the card's sources is still there.
      const live = card.sources.some(s => /^https:/.test(s.url) && (link => !link?.gone || link.instead)((S.window.MINITANDEM_LINKS || {})[s.url]));
      if (!S.P.variedAddress(card)) for (const out of [html, page]) assert.equal(out.includes(S.t('fact.addressSource')), live, label + ': names the organiser’s page');
    }
    assert.equal(without, S.english.filter(isPlaceholder).length); assert.ok(without > 0, 'the catalogue has such cards');
  }
});

test('they stay in the list and among the cards without a point on the map', () => {
  const S = stack('fr'), box = S.V.mapBox(S.shown);
  for (const card of S.shown.filter((_, i) => isPlaceholder(S.english[i]))) {
    assert.ok(box.includes(`data-open="${card.id}"`), card.id); assert.ok(!box.includes(`<p>${card.address}</p>`), card.id); assert.equal(S.K.onMap(card), false, card.id);
  }
});

test('the files a visitor takes along and the calendar: no placeholder as an address', () => {
  for (const lang of LANGS) {
    const S = stack(lang), cards = S.shown.filter((_, i) => isPlaceholder(S.english[i])), words = new Set(cards.map(c => c.address));
    const byId = new Map(S.shown.map(c => [c.id, c]));
    const EX = S.window.MinitandemExports.create({t: S.t, lang: S.I.lang, P: S.P, byId, regions: S.regions, today: () => TODAY, format: S.F});
    const lines = EX.addressesFile(cards).text.split('\n'), cells = EX.csvFile(cards, c => c.status).text.split(/[;\r\n]+/);
    const noAddress = S.t('common.addressTbc');
    for (const word of words) if (word !== noAddress) { assert.ok(!lines.includes(word), `${lang} list: ${word}`); assert.ok(!cells.includes(`"${word}"`), `${lang} csv: ${word}`); }
    // LOCATION is where a calendar leads to: for each of these cards the field is not there, the text says that the address is open.
    for (const base of cards) {
      if (S.P.variedAddress(base)) continue;
      const card = {...base, events: [{date: '2027-01-10', start: '10:00', end: '11:00', title: 'T'}]};
      if (base.english) Object.defineProperty(card, 'english', {value: base.english});
      byId.set(card.id, card);
      const plan = {visits: {v1: {activity: card.id, date: '2027-01-12', time: '10:00', booking: 'planned'}, v2: {activity: card.id, date: '2027-01-10', time: '', booking: 'planned'}}};
      for (const file of [EX.eventFile(card.id, 0), EX.feedFile([card.id], TODAY), EX.planFile(plan)]) {
        const text = file.text.replace(/\r\n /g, '');
        assert.doesNotMatch(text, /^LOCATION/m, `${lang} ${card.id}`);
        assert.ok(text.includes(S.window.MinitandemExports.icsEscape(S.t('ics.addressTbc', {town: card.town}))), `${lang} ${card.id}: the text says so`);
      }
    }
  }
});

test('LOCATION of every other card: a place, without the remark of what is still open', () => {
  for (const lang of LANGS) {
    const S = stack(lang), byId = new Map(S.shown.map(c => [c.id, c]));
    const EX = S.window.MinitandemExports.create({t: S.t, lang: S.I.lang, P: S.P, byId, regions: S.regions, today: () => TODAY, format: S.F});
    let found = 0;
    for (const [i, card] of S.shown.entries()) {
      if (isPlaceholder(S.english[i]) || !card.address) continue;
      const text = EX.planFile({visits: {v1: {activity: card.id, date: '2027-12-12', time: '10:00', booking: 'planned'}}}).text.replace(/\r\n /g, '');
      const location = text.match(/^LOCATION:(.*)$/m)?.[1];
      if (S.P.variedAddress(card)) { assert.equal(location, undefined, card.id); continue; }
      found++; assert.ok(location, card.id); assert.doesNotMatch(location, /to be confirmed|not published|noch nicht bestätigt|nicht veröffentlicht|à confirmer|non publi/i, `${lang} ${card.id}`);
    }
    assert.ok(found > 200, String(found));
  }
});

test('a planned visit: the screen and its calendar file name the place of that day', () => {
  for (const lang of LANGS) {
    const S = stack(lang), {P} = S, card = S.shown.find(a => a.id === 'kinderfeier'), EX = S.EX;
    const plan = (a, date) => {
      S.byId.set(a.id, a); S.store.personal.visits = {v1: {activity: a.id, date, time: '10:00', booking: 'unconfirmed', bring: ''}}; S.state.outingDate = date;
      const html = S.V.saved().html.split('saved-visits')[0], text = EX.planFile({visits: S.store.personal.visits}).text.replace(/\r\n /g, '');
      const shown = html.match(/<\/button><\/div><p>([^<]*)/)[1].replaceAll('&#39;', "'"), location = text.match(/^LOCATION:(.*)$/m)?.[1].replace(/\\([,;])/g, '$1');
      return {html, shown, location, text, links: googleLinks(html).map(target)};
    };
    for (const e of card.events) {
      const day = plan(card, e.date);
      assert.deepEqual([day.shown, day.location], [e.address, e.address], `${lang} ${e.date}`);
      assert.equal(day.links.length, 1); assert.equal(day.links[0], S.english.find(a => a.id === card.id).events[card.events.indexOf(e)].address, 'the map is asked for the place of the day');
    }
    const open = {shown: S.t('ics.addressByDate', {town: card.town}), location: undefined, links: []};
    const check = (day, label) => { assert.deepEqual({shown: day.shown, location: day.location, links: day.links}, open, `${lang} ${label}`); assert.ok(day.text.includes('DESCRIPTION:' + S.window.MinitandemExports.icsEscape(open.shown))); };
    check(plan(card, '2027-03-07'), 'a day without a session');
    // Synthetic: a card with an exact address of its own, sessions elsewhere, and a day with two places.
    const a = made(S, {id: 'made-places', town: card.town, address: 'Seeliweg 21, 1716 Plaffeien', addressPrecision: 'exact', events: [
      {date: '2027-03-01', start: '10:00', address: 'Hall A, Tafers'}, {date: '2027-03-01', start: '14:00', address: 'Hall B, Tafers'},
      {date: '2027-03-02', start: '10:00', address: 'Hall A, Tafers'}, {date: '2027-03-02', start: '14:00', address: 'Hall A, Tafers'}, {date: '2027-03-03', start: '10:00'}, {date: '2027-03-04', start: '10:00', address: PLACEHOLDERS[0]}]});
    check(plan(a, '2027-03-01'), 'two places on the day'); check(plan(a, '2027-03-05'), 'no session on the day');
    assert.deepEqual([plan(a, '2027-03-02').shown, plan(a, '2027-03-02').location, plan(a, '2027-03-02').links[0]], ['Hall A, Tafers', 'Hall A, Tafers', 'Hall A, Tafers']);
    assert.deepEqual([plan(a, '2027-03-03').shown, plan(a, '2027-03-03').links[0]], [a.address, a.address]);
    const unknown = plan(a, '2027-03-04'); assert.deepEqual([unknown.shown, unknown.location, unknown.links], [S.t('visit.addressTbc', {town: a.town}), undefined, []]);
    assert.equal(P.visitPlace(made(S, {address: a.address, events: []}), '2027-03-05').address, a.address, 'one address: every day');
  }
});

test('landmarks, exact addresses and confirmed points are kept', () => {
  const S = stack('en');
  const mixed = S.english.filter(a => !isPlaceholder(a) && /not published|to be confirmed/i.test(a.address));
  assert.equal(mixed.length, 7);
  for (const card of mixed) {
    const html = S.V.detail(card), [url] = googleLinks(html);
    assert.ok(S.P.hasAddress(card), card.id); assert.ok(html.includes(S.F.esc ? S.F.esc(card.address) : card.address.replaceAll('&', '&amp;').replaceAll("'", '&#39;')), card.id + ': the whole description is shown');
    assert.equal(url.pathname, '/maps/search/', card.id + ': a landmark is looked up, it is not an exact destination'); assert.ok(card.address.startsWith(target(url)), card.id);
    assert.ok(target(url).length >= 10, card.id);
  }
  const exact = S.english.filter(a => a.addressPrecision === 'exact' && a.address && !a.events.some(e => e.address && e.address !== a.address));
  assert.ok(exact.length > 50);
  for (const card of exact) { const [url] = googleLinks(S.V.detail(card)); assert.equal(url.pathname, '/maps/dir/', card.id); assert.equal(target(url), card.address, card.id); }
});

test('synthetic cards: spelling of the placeholder, a confirmed point without an address, no address at all, a session elsewhere', () => {
  const S = stack('en'), {P, V, K} = S;
  for (const address of [...PLACEHOLDERS, ' visit address not published. ', 'ADDRESS TO BE CONFIRMED', '', null, undefined]) {
    const card = made(S, {address, addressPrecision: undefined, geo: undefined});
    assert.equal(P.hasAddress(card), false, String(address)); assert.equal(googleLinks(V.detail(card)).length, 0, String(address));
  }
  assert.equal(P.hasAddress(made(S, {address: 'By the chapel, 1614 Granges; entrance to be confirmed'})), true);
  const point = made(S, {address: PLACEHOLDERS[1], addressPrecision: undefined, geo: {lat: 46.8, lon: 7.15, precision: 'address', label: 'x'}});
  assert.equal(K.onMap(point), true, 'a confirmed point is kept'); assert.equal(target(googleLinks(V.detail(point))[0]), '46.8,7.15');
  const translated = {...made(S, {address: 'Adresse de visite non publiée'})};
  Object.defineProperty(translated, 'english', {value: made(S, {address: PLACEHOLDERS[1]})});
  assert.equal(P.hasAddress(translated), false, 'decided on the English card');
  const session = made(S, {address: 'Seeliweg 21, 1716 Plaffeien', addressPrecision: 'exact', events: [{date: '2027-02-01', start: '10:00', address: PLACEHOLDERS[0]}, {date: '2027-02-08', start: '10:00'}]});
  assert.equal(P.eventAddress(session, session.events[0]), '', 'an unknown session place is not the card’s own'); assert.equal(P.eventAddress(session, session.events[1]), 'Seeliweg 21, 1716 Plaffeien');
  assert.equal(P.variedAddress(session), true);
});

test('a card saved before: replacing one placeholder by another or by nothing is no change, losing a street is', () => {
  const S = stack('en'), {P} = S, card = made(S, {address: PLACEHOLDERS[1]});
  const old = {...P.snapshot(card, TODAY)}, fields = JSON.parse(JSON.stringify(old.fields));
  assert.deepEqual(P.changes(card, {...old, fields: {...fields, address: PLACEHOLDERS[0]}}).length, 0);
  assert.deepEqual(P.changes(card, {...old, fields: {...fields, address: ''}}).length, 0);
  const lost = P.changes(card, {...old, fields: {...fields, address: 'Seeliweg 21, 1716 Plaffeien'}});
  assert.deepEqual([lost.length, lost[0].key, lost[0].after], [1, 'address', '']);
});

test('the placeholders of the page are those of the editorial contract', () => {
  const S = stack('en');
  for (const text of PLACEHOLDERS) assert.equal(S.P.addressPlaceholder(text), true, text);
});
