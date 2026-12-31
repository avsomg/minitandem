// A source added by an approved check can be labelled after a card field ("Additional check: practical.booking"). Parents see the
// generic "Source" instead; every other label stays. The card here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStack} from './test-support.mjs';
import {placePage, catalogueData} from './public-pages.mjs';

const TECHNICAL = ['practical.booking', 'practical.playArea', 'practical.trial', 'parentDetails'].map(field => 'Additional check: ' + field);
const PLAIN = ['Course page', 'Additional check: Winter 2027 calendar', 'Additional check: Price'];
const url = i => `https://club.example.org/page-${i}`;
const stack = (more = {}) => loadStack({today: '2027-01-04', nowHm: '08:00', ...more});
const made = S => {
  const card = structuredClone(S.byId.get('firstflow-meyriez-2026'));
  delete card.summary;
  return {...card, id: 'test-source-labels', sources: [...TECHNICAL, ...PLAIN].map((label, i) => ({label, url: url(i)}))};
};
const anchor = (html, address) => html.slice(html.lastIndexOf(`href="${address}"`)).split('</a>')[0];

test('technical source labels read as "Source" on the card, the place page and in catalogue.json', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const S = stack({lang}), raw = made(S), before = JSON.stringify(raw);
    // A translation may word the technical label: the English one decides.
    const translate = card => lang === 'en' ? card : Object.defineProperty({...card, sources: card.sources.map(s => ({...s, label: `${lang} ${s.label}`}))}, 'english', {value: card});
    const V = S.window.MinitandemViews.create({t: S.t, C: S.C, P: S.P, X: S.X, F: S.F, store: S.store, state: () => S.state, lang: S.I.lang, shown: translate});
    const detail = V.detail(raw), list = detail.match(/<ul class="srcs"[^>]*>.*?<\/ul>/s)[0];
    const page = placePage(raw, S.regions, '2027-01-04', lang, {shown: translate, fallback: () => false}, {});
    const sources = page.slice(page.lastIndexOf(`<h2>${S.t('card.sources')}</h2>`));
    for (const html of [list, sources]) {
      assert.doesNotMatch(html, /practical\.|parentDetails/, lang);
      TECHNICAL.forEach((_, i) => assert.ok(anchor(html, url(i)).includes(S.t('card.source')), `${lang} ${i}`));
      PLAIN.forEach((label, i) => assert.ok(anchor(html, url(TECHNICAL.length + i)).includes(label), `${lang} ${label}`));
    }
    assert.equal(JSON.stringify(raw), before, 'the record keeps its labels');
  }
  const S = stack(), published = catalogueData([made(S)], S.regions, {date: '2027-01-04', revision: 'test'}).cards[0];
  assert.deepEqual(published.sources.map(s => s.label), [...TECHNICAL.map(() => 'Source'), ...PLAIN]);
});
