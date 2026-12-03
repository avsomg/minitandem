// The calendar subscription in the page: the button of the Saved view and when it shows, its dialog and links, the note that the saved list
// has changed since the last subscription, and the link on a card page. The feed itself is tested in calendar-feed.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const TODAY = '2026-12-03';
// A stack whose views know the page origin and language, as app.js gives them; feed says whether the build offers the subscription.
function stack({lang = 'en', feed = true, local = {}} = {}) {
  const S = loadStack({lang, today: TODAY, local});
  if (feed) S.window.MINITANDEM_FEATURES = Object.freeze({familySync: false, calendarFeed: true});
  const V = S.window.MinitandemViews.create({t: S.t, C: S.C, P: S.P, X: S.X, F: S.F, store: S.store, state: () => S.state, lang: S.I.lang, origin: 'https://minitandem.ch', syncConnected: () => false});
  return {...S, V};
}
const datedCard = C => C.activities.find(a => !C.isArchive(a) && C.upcoming(a).length);
const undatedCard = C => C.activities.find(a => !C.isArchive(a) && !a.events.length);
const save = (S, ...ids) => { S.store.personal.favorites = ids; };
const BUTTON = 'data-action="calendar-subscribe"';

test('the Saved view offers the subscription only with a saved card that has a dated session ahead, and only where the feed exists', () => {
  const S = stack();
  assert.ok(!S.V.viewTools('saved', false, 0).includes(BUTTON), 'nothing saved');
  save(S, undatedCard(S.C).id);
  assert.ok(!S.V.viewTools('saved', true, 1).includes(BUTTON), 'only a card without dates');
  save(S, undatedCard(S.C).id, datedCard(S.C).id);
  const html = S.V.viewTools('saved', true, 2);
  assert.ok(html.includes(`<button type="button" class="ghost" ${BUTTON}>`));
  assert.ok(html.includes(S.V.esc(S.t('feed.button'))));
  assert.ok(!S.V.viewTools('catalog', true, 2).includes(BUTTON), 'not in another view');
  // A card whose sessions are all over does not count.
  const past = S.C.activities.find(a => !S.C.isArchive(a) && a.events.length && !S.C.upcoming(a).length);
  save(S, past.id);
  assert.ok(!S.V.viewTools('saved', true, 1).includes(BUTTON), 'only past sessions');
  // A build without the feed (static host, browser checks) shows neither the button nor the card link.
  const off = stack({feed: false});
  save(off, datedCard(off.C).id);
  assert.ok(!off.V.viewTools('saved', true, 1).includes(BUTTON));
  assert.ok(!off.V.detail(datedCard(off.C)).includes('calendar-card'));
});

test('the dialog: a webcal link, a Google Calendar link, Copy link with the https address, and the plain sentences', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const S = stack({lang}), a = datedCard(S.C), b = undatedCard(S.C);
    save(S, a.id, b.id);
    const ids = S.V.calendarIds();
    assert.deepEqual([...ids], [a.id, b.id].sort(), 'every saved open card, sorted');
    const https = `https://minitandem.ch/api/v1/calendar.ics?ids=${ids.join(',')}&lang=${lang}`, webcal = https.replace('https:', 'webcal:');
    const {title, body} = S.V.calendarDialog(ids);
    assert.equal(title, S.t('feed.title'));
    assert.ok(body.includes(`<a class="go" href="${S.V.esc(webcal)}" data-action="calendar-opened">`), lang);
    assert.ok(body.includes(`href="${S.V.esc('https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal))}" target="_blank" rel="noopener noreferrer" data-action="calendar-opened"`), lang);
    assert.ok(body.includes(`data-action="calendar-copy" data-feed="${S.V.esc(https)}"`), lang);
    for (const key of ['feed.text', 'feed.notBooking', 'feed.again', 'share.copy']) assert.ok(body.includes(S.V.esc(S.t(key))), lang + ' ' + key);
    // The dialog of one card does not ask to subscribe again after saving more.
    assert.ok(!S.V.calendarDialog([a.id], false).body.includes(S.V.esc(S.t('feed.again'))));
  }
});

test('a link names at most 60 cards, those with dates ahead first; closed and excluded cards stay out', () => {
  const S = stack();
  const open = S.C.activities.filter(a => !S.C.isArchive(a)), archived = S.C.activities.find(a => S.C.isArchive(a));
  const dated = open.filter(a => S.C.upcoming(a).length);
  save(S, archived.id, ...open.filter(a => !S.C.upcoming(a).length).slice(0, 70).map(a => a.id), ...dated.map(a => a.id));
  const ids = S.V.calendarIds();
  assert.equal(ids.length, 60);
  assert.ok(!ids.includes(archived.id));
  assert.ok(dated.every(a => ids.includes(a.id)), 'every card with dates ahead is in');
});

test('the note "your saved list has changed" shows when the saved list differs from the last subscription, and only then', () => {
  const S = stack(), a = datedCard(S.C), b = undatedCard(S.C);
  const note = html => html.includes('feed-changed') && html.includes(S.V.esc(S.t('feed.changed')));
  save(S, a.id);
  assert.ok(!note(S.V.viewTools('saved', true, 1)), 'never subscribed');
  S.store.saveCalendar(S.V.calendarIds());
  assert.deepEqual([...S.localStorage.read('minitandem-calendar-v1')], [a.id]);
  assert.ok(!note(S.V.viewTools('saved', true, 1)), 'the same list');
  save(S, b.id, a.id);
  assert.ok(note(S.V.viewTools('saved', true, 2)), 'a card added');
  S.store.saveCalendar(S.V.calendarIds());
  assert.ok(!note(S.V.viewTools('saved', true, 2)), 'subscribed again');
  save(S, a.id);
  assert.ok(note(S.V.viewTools('saved', true, 1)), 'a card removed');
  // What is stored is only a list of card ids; anything else is ignored.
  for (const stored of ['{"x":1}', '["Bad Id"]', 'not json', JSON.stringify(Array(61).fill('a'))]) {
    const T = stack({local: {'minitandem-calendar-v1': stored}});
    assert.equal(T.store.loadCalendar(), null, stored);
  }
  assert.deepEqual([...stack({local: {'minitandem-calendar-v1': [a.id]}}).store.loadCalendar()], [a.id]);
});

test('a card page with dates ahead has "Subscribe to these dates" under its dates; one without has none', () => {
  const S = stack();
  const a = datedCard(S.C), html = S.V.detail(a);
  assert.ok(html.includes(`<p class="dfeed"><button type="button" class="linkbtn" data-action="calendar-card">`));
  assert.ok(html.includes(S.V.esc(S.t('feed.card'))));
  const past = S.C.activities.find(c => !S.C.isArchive(c) && c.events.length && !S.C.upcoming(c).length);
  assert.ok(!S.V.detail(past).includes('calendar-card'));
});

test('the new words exist in the three languages; German without ß', () => {
  const keys = ['feed.button', 'feed.card', 'feed.title', 'feed.text', 'feed.open', 'feed.google', 'feed.notBooking', 'feed.again', 'feed.changed'];
  for (const lang of ['en', 'de', 'fr']) {
    const S = loadStack({lang});
    for (const key of keys) assert.notEqual(S.t(key), key, lang + ' ' + key);
    if (lang === 'de') for (const key of keys) assert.doesNotMatch(S.t(key), /ß/);
  }
});
