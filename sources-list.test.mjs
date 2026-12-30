// The list of sources on a card and on its place page (planning.js listedSources). Invented addresses and link results only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {placePage} from './public-pages.mjs';
import {loadStack} from './test-support.mjs';

const TODAY = '2026-12-30', SINCE = '2026-12-25';
const OLD = 'https://old.example.org/course/1', OLD2 = 'https://old.example.org/course/2', MOVED = 'https://calendar.example.org/detail/1', MOVED2 = 'https://calendar.example.org/detail/2';
const AGENDA = 'https://calendar.example.org/agenda', LIVE = 'https://organiser.example.org/courses';
const LINKS = {[OLD]: {gone: SINCE}, [OLD2]: {gone: SINCE}, [MOVED]: {gone: SINCE, instead: AGENDA}, [MOVED2]: {instead: AGENDA}};

const source = (url, label) => ({url, label});
function setup(lang, sources, practical = {}) {
  const S = loadStack({today: TODAY, lang});
  S.window.MINITANDEM_LINKS = LINKS;
  const card = {...structuredClone(S.byId.get('alice-marly')), id: 'synthetic-sources', intro: '', notes: [], contacts: [], events: [], research: undefined, sources, practical};
  // The card shown in English for want of a translation, so that the language of the note is seen.
  const V = S.window.MinitandemViews.create({t: S.t, C: S.C, P: S.P, X: S.X, F: S.F, store: S.store, state: () => S.state, lang: S.I.lang, inEnglish: () => lang !== 'en'});
  const detail = V.detail(card), page = placePage(card, S.regions, TODAY, lang, undefined, LINKS);
  const list = (html, start) => html.match(start)?.[1] ?? assert.fail(lang + ': no list of sources');
  return {...S, V, card, detail, page,
    inCard: list(detail, /<ul class="srcs"[^>]*>(.*?)<\/ul>/s),
    onPage: list(page, new RegExp(`<h2>${S.V.esc(S.t('card.sources'))}</h2><ul>(.*?)</ul>`, 's')),
    note: S.V.esc(S.t('link.gone', {date: S.F.dateLabel(SINCE)}))};
}
const items = html => html.split('<li>').length - 1;
const count = (html, part) => html.split(part).length - 1;

for (const lang of ['fr', 'de', 'en']) {
  test(`${lang}: beside a source that is there, the gone ones are not listed, and one page is listed once`, () => {
    const sources = [source(OLD, 'Old course'), source(MOVED, 'Old session'), source(AGENDA, 'Agenda'), source(MOVED2, 'Old feed'), source(LIVE, 'Courses'), source(LIVE, 'Courses again')];
    const {V, card, detail, page, inCard, onPage, note} = setup(lang, sources, {indoor: {value: true, text: 'In the hall.', source: OLD2, checked: SINCE}});
    for (const list of [inCard, onPage]) {
      assert.equal(items(list), 2);
      for (const url of [AGENDA, LIVE]) assert.equal(count(list, `href="${url}"`), 1, url);
      for (const label of ['Agenda', 'Courses']) assert.ok(list.includes(label), label);
      for (const label of ['Old course', 'Old session', 'Old feed', 'Courses again']) assert.ok(!list.includes(label), label);
      assert.ok(!list.includes(note) && !list.includes('class="gone"'));
    }
    for (const html of [detail, page]) for (const url of [OLD, OLD2, MOVED, MOVED2]) assert.ok(!html.includes(`href="${url}"`), url);
    assert.equal(V.organiserURL(card), AGENDA);
    assert.deepEqual(card.sources.map(s => s.url), [OLD, MOVED, AGENDA, MOVED2, LIVE, LIVE], 'the card keeps its history');
  });

  test(`${lang}: with every source gone each is named once, with the note and without a link`, () => {
    const {V, t, card, detail, page, inCard, onPage, note} = setup(lang, [source(OLD, 'Old course'), source(OLD2, 'Older course'), source(OLD, 'Old course')]);
    for (const list of [inCard, onPage]) {
      assert.equal(items(list), 2);
      assert.equal(count(list, note), 2);
      assert.ok(list.includes('Old course') && list.includes('Older course'));
      assert.ok(!list.includes('<a '));
    }
    // In a list of English labels the note keeps the language of the interface.
    assert.equal(count(inCard, `<span class="np" lang="${lang}">`), lang === 'en' ? 0 : 2);
    for (const html of [detail, page]) for (const url of [OLD, OLD2]) assert.ok(!html.includes(`href="${url}"`), url);
    assert.equal(V.organiserURL(card), '');
    assert.ok(detail.includes(V.esc(t('card.allGone'))));
    assert.equal(card.sources.length, 3, 'the card keeps its history');
  });
}

test('pages that only stand in for gone ones are listed once, under the first name', () => {
  const {inCard, onPage} = setup('en', [source(MOVED, 'First session'), source(MOVED2, 'Second session')]);
  for (const list of [inCard, onPage]) {
    assert.equal(items(list), 1);
    assert.ok(list.includes(`href="${AGENDA}"`) && list.includes('First session') && !list.includes('Second session'));
  }
});
