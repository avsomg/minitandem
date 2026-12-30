// A newer course flyer replaces the old one wherever a parent follows a link, and a stated lesson length gives the lesson its end.
// The card here is made up: the rules read its evidence, never an id or a date of the catalogue.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStack} from './test-support.mjs';
import {placePage, catalogueData} from './public-pages.mjs';

const OLD = 'https://pool.example.org/flyer-autumn.pdf', NEW = 'https://pool.example.org/flyer-winter.pdf';
const DATES = ['01-09', '01-16', '01-23', '01-30', '02-06', '02-13', '02-20', '02-27', '03-06', '03-13'].map(d => '2027-' + d);
const fact = (value, text, source = NEW) => ({value, text, source, checked: '2026-12-30'});

function winterCourse(S) {
  const card = structuredClone(S.byId.get('firstflow-meyriez-2026'));
  delete card.summary;
  return {...card, id: 'test-winter-swim', format: 'group', priceKind: 'course', price: 'CHF 200 for 10 lessons', checked: '2026-12-30',
    schedule: 'Saturdays at 14:00, ten lessons.', scheduleValidThrough: '2027-03-17', days: [6], notes: [],
    events: DATES.map(date => ({date, start: '14:00', title: 'Winter course'})),
    sources: [{label: 'Course flyer', url: OLD}],
    practical: {booking: fact(true, 'Booking is required.'), commitment: fact(true, 'The course is paid as a whole.'),
      duration: fact(30, 'Each lesson lasts 30 minutes.'), leader: {...fact('A. Example', 'Led by A. Example.', OLD), checked: '2026-09-01'}},
    research: {date: '2026-12-30', findings: [{field: 'Dates', text: 'Ten winter lessons.', url: NEW, kind: 'official'}], remaining: []}};
}
const stack = (more = {}) => loadStack({today: '2027-01-04', nowHm: '08:00', ...more});
const catalogueOf = (S, card, today = '2027-01-04', nowHm = '08:00') =>
  S.K.create({activities: [card], regions: S.regions, planning: S.P, clock: {today: () => today, nowHm: () => nowHm}, t: S.t});

test('the newer flyer and the lesson end reach the card, its files and its pages in every language', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const S = stack({lang}), raw = winterCourse(S), before = JSON.stringify(raw), C = catalogueOf(S, raw), card = C.byId.get(raw.id);
    const EX = S.window.MinitandemExports.create({t: S.t, lang: S.I.lang, P: S.P, byId: C.byId, regions: S.regions, today: C.today, format: S.F});
    assert.equal(S.V.organiserURL(card), NEW);
    const detail = S.V.detail(card);
    assert.ok(detail.includes(NEW) && !detail.includes(OLD), lang);
    assert.match(detail, /14:00–14:30/);
    for (const file of [EX.eventFile(raw.id, 0), EX.feedFile([raw.id], '2027-01-04'), EX.csvFile([card], () => 'active'), EX.addressesFile([card])]) {
      const text = file.text.replace(/\r\n /g, '');
      assert.ok(text.includes(NEW) && !text.includes(OLD), lang + ' ' + file.name);
    }
    assert.match(EX.eventFile(raw.id, 0).text, /DTEND;TZID=Europe\/Zurich:20270109T143000/);
    const visits = {'v-test': {...S.P.sessionPlan(card, card.events[0]), booking: 'unconfirmed'}};
    assert.match(EX.planFile({visits}).text, /DTEND;TZID=Europe\/Zurich:20270109T143000/);
    const page = placePage(raw, S.regions, '2027-01-04', lang, undefined, {});
    assert.ok(page.includes(NEW) && !page.includes(OLD), lang);
    assert.match(page, /14:00–14:30/);
    assert.doesNotMatch(page, /"endDate"/);
    assert.equal(JSON.stringify(raw), before, 'the record and its evidence are untouched');
  }
  const S = stack(), published = catalogueData([winterCourse(S)], S.regions, {date: '2027-01-04', revision: 'test'}).cards[0];
  assert.deepEqual(published.sources.map(s => s.url), [NEW]);
  assert.equal(published.sessions[0].end, undefined);
});

test('the title of the replaced flyer is not shown, and the card stays translated', () => {
  const titles = {en: 'Autumn 2026 cycle', de: 'Zyklus Herbst 2026', fr: 'Cycle d’automne 2026'};
  for (const lang of ['en', 'de', 'fr']) {
    const S = stack({lang}), raw = {...winterCourse(S), sources: [{label: titles.en, url: OLD}]};
    const C = catalogueOf(S, raw), CI = S.window.MinitandemCatalogueI18n, order = S.window.MinitandemViews.PRACTICAL_ORDER;
    // As app.js does it: the translation recorded for the raw card is laid over the catalogue's cards.
    const data = lang === 'en' ? {} : {[raw.id]: {rev: CI.revision(raw, order), strings: {'sources[0].label': titles[lang]}}};
    const overlay = CI.overlay(C.activities, data, order);
    assert.equal(overlay.translated(raw), lang !== 'en', lang);
    const V = S.window.MinitandemViews.create({t: S.t, C, P: S.P, X: S.X, F: S.F, store: S.store, state: () => S.state, lang: S.I.lang, shown: overlay.card});
    const detail = V.detail(C.byId.get(raw.id));
    const page = placePage(raw, S.regions, '2027-01-04', lang, {shown: overlay.card, fallback: () => false}, {});
    for (const html of [detail, page]) {
      assert.ok(html.includes(NEW), lang);
      for (const title of Object.values(titles)) assert.ok(!html.includes(title), lang + ' ' + title);
    }
    assert.ok(detail.includes(`<span>${S.t('card.source')}</span>`), lang);
  }
  const S = stack(), raw = {...winterCourse(S), sources: [{label: titles.en, url: OLD}]};
  const published = catalogueData([raw], S.regions, {date: '2027-01-04', revision: 'test'}).cards[0];
  assert.deepEqual(published.sources.map(s => s.label), ['Source']);
  assert.equal(raw.sources[0].label, titles.en);
});

// The sources as an approved check leaves them: the flyer it read is appended after the card's own (editorial/workflow.mjs).
const ADDED = 'Additional check: Winter 2027 calendar, price and registration';
const appended = S => ({...winterCourse(S), checked: '2026-09-27', sources: [{label: 'Autumn 2026 cycle', url: OLD}, {label: ADDED, url: NEW}]});

test('a flyer appended by an approved check replaces the old one and is listed once, under its translated label', () => {
  const first = {en: 'Autumn 2026 cycle', de: 'Zyklus Herbst 2026', fr: 'Cycle d’automne 2026'};
  const second = {en: ADDED, de: 'Zusätzliche Prüfung: Kalender, Preis und Anmeldung Winter 2027', fr: 'Vérification complémentaire : calendrier, prix et inscription hiver 2027'};
  const count = (text, part) => text.split(part).length - 1;
  const clean = (text, name) => { for (const gone of [OLD, ...Object.values(first)]) assert.ok(!text.includes(gone), name + ' ' + gone); };
  for (const lang of ['en', 'de', 'fr']) {
    const S = stack({lang}), raw = appended(S), before = JSON.stringify(raw), C = catalogueOf(S, raw), card = C.byId.get(raw.id);
    const CI = S.window.MinitandemCatalogueI18n, order = S.window.MinitandemViews.PRACTICAL_ORDER;
    const data = lang === 'en' ? {} : {[raw.id]: {rev: CI.revision(raw, order), strings: {'sources[0].label': first[lang], 'sources[1].label': second[lang]}}};
    const overlay = CI.overlay(C.activities, data, order);
    assert.equal(overlay.translated(raw), lang !== 'en', lang);
    assert.deepEqual([...overlay.stale], [], lang);
    const V = S.window.MinitandemViews.create({t: S.t, C, P: S.P, X: S.X, F: S.F, store: S.store, state: () => S.state, lang: S.I.lang, shown: overlay.card});
    assert.equal(V.organiserURL(card), NEW);
    const detail = V.detail(card), list = detail.match(/<ul class="srcs"[^>]*>.*?<\/ul>/s)[0];
    clean(detail, lang);
    assert.equal(count(list, `href="${NEW}"`), 1, lang);
    assert.ok(list.includes(second[lang]), lang);
    assert.match(detail, /14:00–14:30/);

    // The plain page lays the translation over the raw card, then applies the flyer.
    const page = placePage(raw, S.regions, '2027-01-04', lang, {shown: CI.overlay([raw], data, order).card, fallback: () => false}, {});
    const sources = page.slice(page.lastIndexOf(`<h2>${S.t('card.sources')}</h2>`));
    clean(page, lang);
    assert.equal(count(sources, `href="${NEW}"`), 1, lang);
    assert.ok(sources.includes(second[lang]), lang);
    assert.match(page, /14:00–14:30/);

    const EX = S.window.MinitandemExports.create({t: S.t, lang: S.I.lang, P: S.P, byId: C.byId, regions: S.regions, today: C.today, format: S.F});
    for (const file of [EX.eventFile(raw.id, 0), EX.csvFile([card], () => 'active'), EX.addressesFile([card])]) {
      const text = file.text.replace(/\r\n /g, '');
      clean(text, lang + ' ' + file.name);
      const part = file.name.endsWith('.ics') ? text.match(/^DESCRIPTION:.*$/m)[0] : text;
      assert.equal(count(part, NEW), 1, lang + ' ' + file.name);
    }
    assert.equal(JSON.stringify(raw), before, 'the record and its evidence are untouched');
  }
  const S = stack(), published = catalogueData([appended(S)], S.regions, {date: '2027-01-04', revision: 'test'}).cards[0];
  assert.deepEqual(published.sources, [{url: NEW, label: ADDED}]);
});

test('an appended flyer beside anything ambiguous leaves the card as it is', () => {
  const S = stack(), spring = 'https://pool.example.org/flyer-spring.pdf';
  const unchanged = (name, edit) => { const card = appended(S); edit(card); assert.equal(S.P.forParents(card, {}), card, name); };
  unchanged('a third PDF', c => c.sources.push({label: 'Additional check: Spring', url: spring}));
  unchanged('the flyer listed twice', c => c.sources.push({...c.sources[1]}));
  unchanged('another PDF appended', c => { c.sources[1].url = spring; });
  unchanged('not appended by a check', c => { c.sources[1].label = 'Winter 2027 flyer'; });
  unchanged('the flyer first, another PDF after it', c => c.sources.reverse());
  unchanged('a finding from a third PDF', c => c.research.findings.push({...c.research.findings[0], url: spring}));
});

test('a lesson is over at its derived end', () => {
  const S = stack(), raw = winterCourse(S);
  for (const [time, n] of [['14:29', 1], ['14:30', 0]]) {
    const C = catalogueOf(S, raw, DATES[0], time);
    assert.equal(C.sessionsOn(C.byId.get(raw.id), DATES[0]).length, n, time);
  }
  const C = catalogueOf(S, raw, DATES.at(-1), '14:30');
  assert.equal(C.isOver(C.byId.get(raw.id)), true);
});

test('a plan and a saved card made before the end was derived do not read as changed', () => {
  const S = stack(), raw = winterCourse(S), card = S.P.forParents(raw, {});
  assert.equal(S.P.sessionChanged(card, S.P.sessionPlan(raw, raw.events[0])), false);
  assert.equal(S.P.snapshot(card, '2027-01-04').fields.events, S.P.snapshot(raw, '2027-01-04').fields.events);
});

test('without clear evidence the old flyer stays and no end is derived', () => {
  const S = stack();
  const unchanged = (name, edit, links = {}) => { const card = winterCourse(S); edit(card); assert.equal(S.P.forParents(card, links), card, name); };
  unchanged('broken', () => {}, {[NEW]: {gone: '2026-12-30'}});
  unchanged('redirected', () => {}, {[NEW]: {instead: 'https://pool.example.org/'}});
  unchanged('another host', c => { c.sources[0].url = 'https://other.example.org/flyer.pdf'; });
  unchanged('plain http', c => { c.sources[0].url = OLD.replace('https:', 'http:'); });
  unchanged('two PDF sources', c => c.sources.push({label: 'Second', url: NEW}));
  unchanged('no official finding', c => { c.research.findings[0].kind = 'historical'; });
  unchanged('two official flyers', c => c.research.findings.push({...c.research.findings[0], url: 'https://pool.example.org/flyer-spring.pdf'}));
  unchanged('commitment from elsewhere', c => { c.practical.commitment.source = OLD; });
  unchanged('commitment false', c => { c.practical.commitment.value = false; });
  unchanged('old check', c => { c.checked = '2027-06-01'; });
  unchanged('dates of a past edition', c => { c.scheduleValidThrough = '2026-12-01'; c.events = []; });
  unchanged('not a course price', c => { c.priceKind = 'visit'; });
});

test('an end is derived only from the exact length of one lesson', () => {
  const S = stack();
  const noEnd = (name, edit) => { const card = winterCourse(S); edit(card); assert.ok(S.P.forParents(card, {}).events.every((e, i) => e === card.events[i]), name); };
  noEnd('approximate', c => { c.practical.duration.text = 'Lessons last about 30 minutes.'; });
  noEnd('range', c => { c.practical.duration.text = 'Each lesson lasts 30–45 minutes.'; });
  noEnd('other source', c => { c.practical.duration.source = OLD; });
  noEnd('other check date', c => { c.practical.duration.checked = '2026-12-29'; });
  noEnd('another length in the notes', c => { c.notes = ['The 45-minute lessons are for older children.']; });
  noEnd('an end is printed', c => { c.events[0].end = '14:45'; });
  noEnd('a start is missing', c => { delete c.events[0].start; });
  noEnd('two lessons a day', c => c.events.push({...c.events[0], start: '15:00'}));
  noEnd('mixed events', c => { c.events[0].title = 'Open day'; });
  noEnd('over midnight', c => { c.events[0].start = '23:45'; });
});
