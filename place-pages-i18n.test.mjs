// The plain pages of the places in German, French and English: one page per published card in each language, the three versions
// pointing at each other, the words of the app (dictionaries, formatting functions, checked card translations), the app's note
// when a translation is out of date, and French typography.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, {after} from 'node:test';
import {loadCatalog} from './editorial/quality.mjs';
import {generatePublicPages, placePage, PLACE_TYPES, zurichOffset, zurichDateTime, postalAddress, addressOf, ageRange, scriptJSON, catalogueData} from './public-pages.mjs';
import {PAGE_LANGS, PAGE_TEXT, languageLayer, placeURL, directoryURL, sentences} from './place-languages.mjs';
import {LEGAL_LABELS, LANGUAGE_NAMES, legalURL} from './legal-pages.mjs';
import {GUIDE_URLS} from './daycare-guides.mjs';
import {SITE_ORIGIN} from './site.mjs';
import {loadStack} from './test-support.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
const NBSP = String.fromCharCode(160);
const DATE = '2026-10-20';
// The catalogue comes from another realm; arrays of this realm compare equal with arrays made here.
const catalog = loadCatalog(), regions = catalog.CATALOG_REGIONS, records = [...catalog.ACTIVITIES];
const published = records.filter(a => !['closed', 'excluded'].includes(a.status));
const folders = [];
const build = (cards, date = DATE) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minitandem-places-i18n-'));
  folders.push(dir);
  generatePublicPages(cards, regions, dir, date);
  return dir;
};
after(() => { for (const dir of folders) fs.rmSync(dir, {recursive: true, force: true}); });
const output = build(records);
const read = (dir, url) => fs.readFileSync(path.join(dir, url, 'index.html'), 'utf8');
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const allPages = () => [
  ...PAGE_LANGS.map(lang => ({lang, url: directoryURL(lang), id: null})),
  ...published.flatMap(a => PAGE_LANGS.map(lang => ({lang, url: placeURL(a.id, lang), id: a.id})))
].map(page => ({...page, html: read(output, page.url)}));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
// Card text that is English on a page of another language: the language switch names English too, and the page has lang="en" on its own element.
const marksEnglish = html => html.slice(html.indexOf('<body')).replace(/<nav class="langnav"[\s\S]*?<\/nav>/, '').includes(' lang="en"');

test('English keeps the address these pages have always had; German and French sit beside it, in the scheme the app links with', () => {
  assert.equal(placeURL('mpe', 'en'), '/places/mpe/');
  assert.equal(placeURL('mpe', 'de'), '/places/mpe/de/');
  assert.equal(placeURL('mpe', 'fr'), '/places/mpe/fr/');
  assert.deepEqual(PAGE_LANGS.map(directoryURL), ['/places/de/', '/places/fr/', '/places/']);
  // The app's card page and footer link to the page of the interface language, from the same table.
  for (const lang of PAGE_LANGS) {
    const S = loadStack({lang});
    assert.ok(S.V.detail(S.byId.get('mpe')).includes(`href="${placeURL('mpe', lang).slice(1)}"`), lang + ': the card page links to its plain page');
    assert.equal('/' + S.I.plainPage(lang), directoryURL(lang));
  }
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<a class="linkbtn" href="places\/" data-places /);
  assert.match(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), /\[data-places\]'\)\) node\.href = I\.plainPage\(I\.lang\(\)\)/);
});

test('one page per published card in each language, a directory in each, and no page for a closed or archived card', () => {
  assert.ok(published.length > 100 && published.length < records.length, 'the catalogue has archived cards');
  for (const lang of PAGE_LANGS) {
    const found = published.filter(a => fs.existsSync(path.join(output, placeURL(a.id, lang), 'index.html')));
    assert.equal(found.length, published.length, lang);
    assert.ok(fs.existsSync(path.join(output, directoryURL(lang), 'index.html')), lang + ' directory');
    for (const a of records.filter(a => !published.includes(a))) assert.equal(fs.existsSync(path.join(output, placeURL(a.id, lang))), false, a.id);
    const listed = [...read(output, directoryURL(lang)).matchAll(/<li><a href="(\/places\/[^"]+\/)"/g)].map(m => m[1]).sort();
    assert.deepEqual(listed, published.map(a => placeURL(a.id, lang)).sort(), lang + ': the directory lists every published card, once, with the address of its own language');
  }
  const files = [];
  const walk = dir => { for (const entry of fs.readdirSync(dir, {withFileTypes: true})) entry.isDirectory() ? walk(path.join(dir, entry.name)) : files.push(path.join(dir, entry.name)); };
  walk(path.join(output, 'places'));
  assert.equal(files.length, 3 * published.length + 3);
  assert.ok(files.every(file => file.endsWith('index.html')));
  // A card named like a language would take over that language's directory.
  assert.throws(() => build(records.map(a => a === published[0] ? {...a, id: 'de'} : a)), /Invalid public page ID/);
});

test('every page names its three versions: hreflang pairs, x-default, canonical, and a language switch that marks the page\'s own language', () => {
  const pages = allPages();
  const alternatesOf = html => Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([\w-]+)" href="([^"]+)">/g)].map(m => [m[1], m[2]]));
  for (const {lang, url, id, html} of pages) {
    const where = url;
    const urls = Object.fromEntries(PAGE_LANGS.map(code => [code, id === null ? directoryURL(code) : placeURL(id, code)]));
    const alternates = alternatesOf(html);
    assert.deepEqual(Object.keys(alternates).sort(), ['de', 'en', 'fr', 'x-default'], where);
    for (const code of PAGE_LANGS) assert.equal(alternates[code], SITE_ORIGIN + urls[code], where + ' ' + code);
    assert.equal(alternates['x-default'], SITE_ORIGIN + urls.en, where + ': x-default is the English address, the fallback of the app');
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}${url}">`), where + ': canonical is the page itself');
    assert.ok(html.includes(`<meta property="og:url" content="${SITE_ORIGIN}${url}">`), where);
    assert.ok(html.startsWith(`<!doctype html><html lang="${lang}">`), where);
    // The switch: one nav in the page's language, every language in the same order, only the page's own is current.
    const nav = html.match(/<nav class="langnav" aria-label="([^"]+)">(.*?)<\/nav>/);
    assert.equal(nav[1], LEGAL_LABELS[lang].language, where);
    const links = [...nav[2].matchAll(/<a href="([^"]+)" hreflang="(\w+)" lang="\w+"( aria-current="page")?>([^<]+)<\/a>/g)];
    assert.deepEqual(links.map(m => m[2]), ['de', 'fr', 'en'], where);
    assert.deepEqual(links.filter(m => m[3]).map(m => m[2]), [lang], where);
    for (const m of links) { assert.equal(m[1], urls[m[2]], where); assert.equal(m[4], LANGUAGE_NAMES[m[2]], where); assert.ok(fs.existsSync(path.join(output, m[1], 'index.html')), where + ' -> ' + m[1]); }
    // The pairs are complete: each version lists exactly the same three addresses.
    for (const code of PAGE_LANGS) assert.deepEqual(alternatesOf(read(output, urls[code])), alternates, where + ' and ' + urls[code]);
  }
  assert.equal(pages.length, 3 * published.length + 3);
});

test('the sitemap lists every page of every language once, and the other pages as before', () => {
  const sitemap = fs.readFileSync(path.join(output, 'sitemap.xml'), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
  assert.equal(new Set(locs).size, locs.length, 'no address twice');
  for (const page of allPages()) assert.ok(locs.includes(SITE_ORIGIN + page.url), page.url);
  for (const url of ['/', '/projekt/', '/projekt/en/', legalURL('impressum', 'de'), legalURL('datenschutz', 'fr')]) assert.ok(locs.includes(SITE_ORIGIN + url), url);
  assert.equal(locs.length, 3 * published.length + 3 + 2 + 6 + GUIDE_URLS.length + 1);
});

test('the pages carry the app\'s own words, dates and ages in each language, from the dictionaries and the formatting functions', () => {
  for (const lang of PAGE_LANGS) {
    const S = loadStack({lang}), {t, F} = S, layer = languageLayer(lang);
    // The layer in Node is the same interface as the one the app loads.
    for (const key of ['fact.age', 'fact.parent', 'fact.price', 'card.practical', 'card.contacts', 'card.sources', 'dates.title', 'card.toConfirm', 'saved.openCard', 'card.map', 'foot.places', 'foot.catalogue', 'count.label', 'cards.english'])
      assert.equal(layer.t(key, {n: 5}), t(key, {n: 5}), lang + ' ' + key);
    const shown = layer.cards(records);
    for (const id of ['museum', 'suniai-family-yoga', 'beaches']) {
      const card = records.find(a => a.id === id), page = read(output, placeURL(id, lang)), a = shown.shown(card);
      assert.ok(page.includes(`<dt>${esc(t('fact.age'))}</dt>`) && page.includes(`<h2>${esc(t('card.practical'))}</h2>`), lang + ' ' + id);
      assert.ok(page.includes(`<h2>${esc(t('card.contacts'))}</h2>`) && page.includes(`<h2>${esc(t('card.sources'))}</h2>`), lang + ' ' + id);
      assert.ok(page.includes(esc(t('saved.openCard'))), lang + ' ' + id);
      assert.ok(page.includes(`<time datetime="${a.checked}">${esc(F.dateLabel(a.checked))}</time>`), lang + ' ' + id + ': the check date is written as the app writes it');
      assert.ok(page.includes(esc(a.name)), lang + ' ' + id + ': the card\'s name in the page language');
      for (const [key, fact] of Object.entries(a.practical || {})) if (fact?.text && layer.practicalOrder.includes(key)) assert.ok(page.includes(`<dt>${esc(t('practical.' + key))}</dt>`) && page.includes(esc(fact.text)), `${lang} ${id} ${key}`);
    }
    // Dates: the day, month and year of the app, the time of the app, the interface's own phrase for an unknown time.
    const museum = read(output, placeURL('museum', lang)), future = records.find(a => a.id === 'museum').events.filter(e => e.date >= DATE);
    assert.ok(future.length > 2);
    for (const e of future) assert.ok(museum.includes(`<time datetime="${e.date}">${esc(F.dateLabel(e.date))}</time> · ${esc(F.clockLabel(e))}`), lang + ' ' + e.date);
    // The directory: the age of a row is the app's short age, or its phrase for no published age.
    const directory = read(output, directoryURL(lang)), shownMpe = shown.shown(records.find(a => a.id === 'mpe'));
    assert.ok(directory.includes(esc(`${shownMpe.town} · ${F.bounds(shownMpe) ? F.ageShort(shownMpe) : t('age.notPublished')}`)), lang);
    assert.ok(directory.includes(`<h1>${esc(PAGE_TEXT[lang].places)}</h1>`) && directory.includes(`${published.length} ${esc(t('count.label', {n: published.length}))}`), lang);
    // The footer note and the directory text are sentences of the app's own notes, nothing new.
    assert.equal(sentences(t('foot.note')).length, 3, lang + ': the last of three sentences (about the browser) is left out');
    assert.ok(directory.includes(esc(sentences(t('foot.note')).slice(0, 2).join(' '))) && !directory.includes(esc(sentences(t('foot.note'))[2])), lang);
    assert.ok(directory.includes(esc(sentences(t('about.intro')).slice(0, 2).join(' '))), lang);
    assert.ok(read(output, placeURL('mpe', lang)).includes(`<a href="${directoryURL(lang)}">${esc(t('foot.places'))}</a>`), lang);
  }
});

test('footer links to the notices are in the page language, and the button into the app opens the card in it', () => {
  for (const {lang, url, id, html} of allPages()) {
    const footer = html.match(/<footer class="public-footer">(.*?)<\/footer>/)[1];
    for (const kind of ['impressum', 'datenschutz']) assert.ok(footer.includes(`<a href="${legalURL(kind, lang)}">${LEGAL_LABELS[lang][kind]}</a>`), url + ' ' + kind);
    assert.ok(footer.includes(`<a href="/">${LEGAL_LABELS[lang].app}</a>`), url);
    assert.match(html, /<a class="skip" href="#content">/);
    assert.ok(html.includes(`>${esc(LEGAL_LABELS[lang].skip)}</a>`), url);
    if (id) assert.ok(html.includes(`<a class="go" href="/?lang=${lang}#view=catalog&amp;activity=${id}">${esc(languageLayer(lang).t('saved.openCard'))}</a>`), url + ': the .go button');
  }
});

// The one script element a page may hold: the JSON-LD data block of a place page, in the head. Browsers do not run it, so the policy
// (script-src 'self') does not concern it; anything else that starts with <script still fails below.
const DATA_BLOCK = /<script type="application\/ld\+json">[^<]*<\/script>/g;
test('the pages stay script-free and inside the Content-Security-Policy: one local stylesheet, no inline style, no handler', () => {
  for (const {url, id, html} of allPages()) {
    const blocks = html.match(DATA_BLOCK) || [];
    assert.equal(blocks.length, id ? 1 : 0, url + ': one JSON-LD block on a place page, none on the directory');
    if (id) assert.ok(html.indexOf(blocks[0]) < html.indexOf('</head>'), url + ': the block is in the head');
    assert.doesNotMatch(html.replace(DATA_BLOCK, ''), /<script|<style|\sstyle=|\son[a-z]+=|<iframe|<object|<embed|<form|@import/i, url);
    assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]), ['/styles.css'], url);
    assert.doesNotMatch(html, /\s(?:src|srcset)=/i, url);
  }
});

test('no page holds Cyrillic, in any language', () => {
  // Written as code points: the repository scan (npm run scan:public) must not find Cyrillic in this file either.
  const cyrillic = value => [...value].filter(ch => ch.codePointAt(0) >= 0x400 && ch.codePointAt(0) <= 0x52f);
  for (const {url, html} of allPages()) assert.deepEqual(cyrillic(html), [], url);
  for (const lang of PAGE_LANGS) for (const [key, value] of Object.entries(PAGE_TEXT[lang])) assert.deepEqual(cyrillic(value), [], key);
});

test('French typography: no space before : ; ? ! or ») and none after «, in the text, the title and the description', () => {
  const french = allPages().filter(page => page.lang === 'fr');
  assert.equal(french.length, published.length + 1);
  for (const {url, html} of french) {
    const parts = [text(html), html.match(/<title>(.*?)<\/title>/)[1], html.match(/<meta name="description" content="([^"]*)">/)[1]];
    for (const part of parts) assert.doesNotMatch(part.replace(/&#39;/g, "'"), / [:;?!»]|« /, url);
  }
  // The colon the pages add themselves (a label before a value) is set with the no-break space.
  // The Kinderfeier is held at several places, so each date names its own; a card whose sessions are all at one place never does (same-place.test.mjs).
  const S = loadStack({lang: 'fr'}), several = read(output, placeURL('kinderfeier', 'fr'));
  assert.ok(several.includes(`${S.F.dateLabel(S.byId.get('kinderfeier').events[0].date)}${NBSP}: `), 'the address by date');
  const beaches = read(output, placeURL('beaches', 'fr'));
  assert.ok(beaches.includes(`${S.t('card.map')}${NBSP}: Gypsera`), 'the map link of an area');
  // The same labels in German and English have a plain colon.
  assert.ok(read(output, placeURL('beaches', 'de')).includes(`${loadStack({lang: 'de'}).t('card.map')}: Gypsera`));
  assert.ok(read(output, placeURL('beaches', 'en')).includes('Show on map: Gypsera'));
});

test('a card whose English changed since it was translated is shown in English with the app\'s note, and only that card', () => {
  const target = published.find(a => a.intro);
  const other = published.find(a => a.id !== target.id && a.intro);
  const changed = ' The programme was changed after the translation.';
  const stale = build([...records.map(a => a.id === target.id ? {...a, intro: a.intro + changed} : a), {...other, id: 'untranslated-test-card', name: 'Untranslated test card'}]);
  for (const lang of ['de', 'fr']) {
    const {t} = languageLayer(lang), note = `<p class="field-note">${esc(t('card.inEnglish'))}</p>`;
    for (const id of [target.id, 'untranslated-test-card']) {
      const html = read(stale, placeURL(id, lang)), card = id === target.id ? {...target, intro: target.intro + changed} : {...other, id, name: 'Untranslated test card'};
      assert.ok(html.includes(note), `${lang} ${id}: the note, in the page language`);
      assert.ok(html.includes(`<h1 itemprop="headline" lang="en">${esc(card.name)}</h1>`), `${lang} ${id}: English text is marked`);
      assert.ok(html.includes(`<p class="public-intro" itemprop="description" lang="en">${esc(card.intro)}</p>`), `${lang} ${id}: the English intro`);
      assert.ok(html.includes(`<dt>${esc(t('fact.schedule'))}</dt><dd><span lang="en">${esc(card.schedule)}</span></dd>`), `${lang} ${id}: facts in English, labels in ${lang}`);
      assert.ok(html.startsWith(`<!doctype html><html lang="${lang}">`) && html.includes(`<dt>${esc(t('fact.age'))}</dt>`), `${lang} ${id}: the page itself stays ${lang}`);
    }
    // The card with a current translation is untouched, and so is the English page of the changed card.
    assert.ok(!read(stale, placeURL(other.id, lang)).includes(note) && !marksEnglish(read(stale, placeURL(other.id, lang))), `${lang}: other cards stay translated`);
    const directory = read(stale, directoryURL(lang));
    assert.ok(directory.includes(`<p class="field-note">${esc(t('cards.english', {n: 2}))}</p>`), `${lang}: the directory counts the two cards in English`);
    assert.ok(directory.includes('lang="en">Untranslated test card</a>'), lang);
  }
  const english = read(stale, placeURL(target.id, 'en'));
  assert.ok(english.includes(esc(target.intro + changed)) && !marksEnglish(english) && !english.includes('no current translation'), 'the English page has no note');
  // The note is shown exactly for the cards that have no current translation, in the real catalogue as well.
  for (const lang of ['de', 'fr']) {
    const cards = languageLayer(lang).cards(records), note = esc(languageLayer(lang).t('card.inEnglish'));
    for (const a of published) assert.equal(read(output, placeURL(a.id, lang)).includes(note), cards.fallback(a), `${lang} ${a.id}`);
  }
});

test('notices that are over are hidden on German and French pages as in the app, by the date the page is built on', () => {
  // L’île aux trésors: closed on Saturday 12 December 2026, since its approved update of 9 December 2026.
  const ile = records.find(a => a.id === 'ile');
  for (const lang of ['de', 'fr']) {
    const cards = languageLayer(lang).cards(records), warning = cards.shown(ile).practical.warnings[0];
    assert.ok(warning && warning !== ile.practical.warnings[0], lang + ': the closure notice is translated');
    assert.ok(placePage(ile, regions, '2026-12-12', lang, cards).includes(esc(warning)), lang + ': on the day of the closure');
    const later = placePage(ile, regions, '2026-12-13', lang, cards);
    assert.ok(!later.includes(esc(warning)), lang + ': gone afterwards');
  }
  // Since 9 December 2026 L’île aux trésors has a second warning without a year (24 December to 3 January), which stays, and no
  // other real card has a warning that ends. The list going once its last warning is over is shown on a copy of the card that keeps
  // only its dated warning, in English and in its real translation, given to the same page builder as the cards of the language.
  const dated = ile.practical.warnings.findIndex(w => w.includes('12 December 2026'));
  assert.ok(dated >= 0, 'the real card has the dated closure');
  const onlyDated = structuredClone(ile);
  onlyDated.practical.warnings = [ile.practical.warnings[dated]];
  for (const lang of ['de', 'fr']) {
    const cards = languageLayer(lang).cards(records), translated = structuredClone(cards.shown(ile));
    assert.ok(cards.fallback(ile) === false, lang + ': the real card is translated');
    translated.practical.warnings = [cards.shown(ile).practical.warnings[dated]];
    Object.defineProperty(translated, 'english', {value: onlyDated});
    const text = {shown: card => card === onlyDated ? translated : cards.shown(card), fallback: card => card === onlyDated ? false : cards.fallback(card)};
    assert.ok(placePage(onlyDated, regions, '2026-12-12', lang, text).includes('visit-warnings'), lang + ': the copy has the list on the day of the closure');
    assert.ok(!placePage(onlyDated, regions, '2026-12-13', lang, text).includes('visit-warnings'), lang + ': and with it the empty list');
  }
});

test('a page built from one card alone matches it against its own translation; unknown languages are refused', () => {
  const mpe = records.find(a => a.id === 'mpe');
  assert.equal(placePage(mpe, regions, DATE, 'de'), read(output, placeURL('mpe', 'de')));
  assert.equal(placePage(mpe, regions, DATE), read(output, placeURL('mpe', 'en')));
  assert.throws(() => placePage(mpe, regions, DATE, 'it'), /No such page language/);
});

test('a call link drops the trunk zero that "+41 (0)26" and "(+41) 026" keep in print, in the app and on the place pages', () => {
  // Placeholder numbers only: the public scan allows no real number outside the catalogue files.
  const {V} = loadStack(), dialled = V.phoneHref('026 123 45 67');
  assert.match(dialled, /^tel:\+4126\d{7}$/);
  for (const phone of ['+41 (0)26 123 45 67', '(+41) 026 123 45 67', '+41 26 123 45 67'])
    assert.equal(V.phoneHref(phone), dialled, phone);
  const riggli = records.find(a => a.id === 'riggli'), own = V.phoneHref(riggli.contacts[0].phone);
  assert.match(riggli.contacts[0].phone, /\(0\)/);
  assert.match(own, /^tel:\+41[1-9]\d{8}$/);
  const page = placePage(riggli, regions, DATE);
  assert.ok(page.includes(`href="${own}"`) && !page.includes('tel:+410'), 'place page call link');
});

// schema.org JSON-LD on the place pages, /catalogue.json and /llms.txt (public-pages.mjs). Every property is there only when the card states it.
const ldOf = html => JSON.parse(html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/)[1]);
const itemsOf = html => ldOf(html)['@graph'].slice(1);
const base = records.find(a => a.id === 'sellenhof-wednesday');
// A card made from a real one with the fields under test replaced. Contacts and texts use placeholder values (the public scan allows no others here).
// sellenhof-wednesday itself is 'future' since its approved update of December 2026; the test card is an active one.
const card = (fields = {}) => ({...structuredClone(base), id: 'ld-test', status: 'active', events: [], intro: 'An intro.', contacts: [{name: 'Organiser', phone: '026 000 00 00', email: 'info@example.org'}], ...fields});
const single = (fields, lang = 'en', date = DATE) => itemsOf(placePage(card(fields), regions, date, lang));
const session = (date, start, end) => ({date, ...(start && {start}), ...(end && {end})});

test('JSON-LD: one block in the head of every place page, with the page language, the check date and the canonical address', () => {
  for (const {lang, url, id, html} of allPages().filter(page => page.id)) {
    const graph = ldOf(html)['@graph'], [page, ...items] = graph;
    assert.equal(ldOf(html)['@context'], 'https://schema.org');
    assert.equal(page['@type'], 'WebPage', url);
    assert.equal(page.inLanguage, lang, url);
    assert.equal(page.url, SITE_ORIGIN + url, url);
    assert.ok(items.length >= 1 && items.length <= 10, url);
    assert.deepEqual(page.about.map(ref => ref['@id']), items.map(item => item['@id']), url);
    for (const item of items) assert.equal(item.url, SITE_ORIGIN + url, url);
    const a = records.find(r => r.id === id);
    if (/^20\d{2}-\d{2}-\d{2}$/.test(a.checked)) assert.equal(page.lastReviewed, a.checked, url);
  }
});

test('JSON-LD: a card with sessions from today is its next ten Events; past sessions do not count; any other card is one place', () => {
  const many = Array.from({length: 14}, (_, i) => session(`2026-11-${String(i + 1).padStart(2, '0')}`, '09:00', '10:00'));
  const events = single({events: [session('2026-10-01', '09:00'), ...many.reverse()]});
  assert.equal(events.length, 10);
  assert.ok(events.every(e => e['@type'] === 'Event'));
  assert.deepEqual(events.map(e => e.startDate.slice(0, 10)), many.reverse().slice(0, 10).map(e => e.date), 'in order, from the next one');
  for (const e of events) {
    assert.equal(e.eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
    assert.equal(e.eventStatus, 'https://schema.org/EventScheduled');
    assert.equal(e.location['@type'], 'Place');
    assert.ok(e.name && e.startDate && e.location.address, 'Google\'s required Event properties');
  }
  assert.equal('eventStatus' in single({status: 'check', events: [session('2026-11-20', '09:00')]})[0], false, 'a card that needs confirmation does not call its session scheduled');
  const past = single({events: [session('2026-10-01', '09:00')]});
  assert.equal(past.length, 1);
  assert.equal(past[0]['@type'], 'Place');
  assert.equal(single({category: 'dining'})[0]['@type'], 'FoodEstablishment');
  for (const category of ['books', 'water', 'play', 'nature', 'horses']) assert.equal(single({category})[0]['@type'], 'Place', category);
  assert.deepEqual(PLACE_TYPES, {dining: 'FoodEstablishment'});
});

test('JSON-LD: start and end in Swiss time with the offset of that day; a session without a time has its date only, and no end', () => {
  const [winter, summer, dateOnly] = single({events: [session('2026-12-10', '14:00', '16:30'), session('2027-06-10', '09:15', '10:00'), session('2027-07-01', '', '12:00')]});
  assert.equal(winter.startDate, '2026-12-10T14:00:00+01:00');
  assert.equal(winter.endDate, '2026-12-10T16:30:00+01:00');
  assert.equal(summer.startDate, '2027-06-10T09:15:00+02:00');
  assert.equal(dateOnly.startDate, '2027-07-01');
  assert.equal('endDate' in dateOnly, false);
  assert.equal('endDate' in single({events: [session('2026-12-10', '14:00')]})[0], false, 'no end on the card, none here');
  // The days the clocks change: 29 March 2026 (02:00 becomes 03:00) and 25 October 2026 (03:00 becomes 02:00).
  assert.equal(zurichOffset('2026-03-29', '01:30'), '+01:00');
  assert.equal(zurichOffset('2026-03-29', '03:30'), '+02:00');
  assert.equal(zurichOffset('2026-10-25', '01:00'), '+02:00');
  assert.equal(zurichOffset('2026-10-25', '04:00'), '+01:00');
  assert.equal(zurichDateTime('2026-10-25', undefined), '2026-10-25');
});

test('JSON-LD: free only when priceKind says so; an offer only for a numeric amount, never for a donation', () => {
  const dated = {events: [session('2026-12-10', '14:00')]};
  assert.equal(single({...dated, priceKind: 'free', amount: 0})[0].isAccessibleForFree, true);
  assert.equal(single({priceKind: 'free', amount: null})[0].isAccessibleForFree, true, 'a place too');
  for (const priceKind of ['visit', 'unknown', 'donation']) assert.equal('isAccessibleForFree' in single({...dated, priceKind})[0], false, priceKind);
  const offer = single({...dated, priceKind: 'visit', amount: 2, price: 'CHF 2 / family / morning'})[0].offers;
  assert.deepEqual({...offer, url: undefined}, {'@type': 'Offer', price: 2, priceCurrency: 'CHF', description: 'CHF 2 / family / morning', url: undefined});
  for (const priceKind of ['course', 'year']) assert.equal('offers' in single({...dated, priceKind, amount: 250, price: 'CHF 250 / 10 sessions'})[0], false, priceKind + ': not the price of one session');
  assert.equal('offers' in single({...dated, priceKind: 'unknown', amount: null, price: 'Price to be confirmed'})[0], false);
  assert.equal('offers' in single({...dated, priceKind: 'donation', amount: 0})[0], false);
  assert.equal('offers' in single({priceKind: 'visit', amount: 45})[0], false, 'a Place has no offers in schema.org');
});

test('JSON-LD: an age range only from numeric bounds, and only a real one', () => {
  const dated = {events: [session('2026-12-10', '14:00')]};
  assert.equal(single({...dated, min: 2, max: 4})[0].typicalAgeRange, '2-4');
  assert.equal(single({...dated, min: 2.5, max: null})[0].typicalAgeRange, '2.5-');
  for (const [min, max] of [[null, null], [0, null], [null, 3]]) assert.equal('typicalAgeRange' in single({...dated, min, max})[0], false, `${min}–${max}`);
  assert.equal(ageRange({min: 0, max: 3}), '0-3');
});

test('JSON-LD: a point only where data-geo.js has the exact address of the card', () => {
  const geo = {lat: 46.7, lon: 7.3, precision: 'address', label: 'x', source: 'https://example.org', checked: '2026-09-27'};
  assert.deepEqual(single({geo, addressPrecision: 'exact'})[0].geo, {'@type': 'GeoCoordinates', latitude: 46.7, longitude: 7.3});
  assert.equal('geo' in single({geo, addressPrecision: 'area'})[0], false, 'a descriptive area');
  assert.equal('geo' in single({geo: {...geo, precision: 'town'}})[0], false, 'not an address point');
  assert.equal('geo' in single({geo: undefined})[0], false, 'no point');
  const [atCard, elsewhere] = single({geo, addressPrecision: 'exact', events: [session('2026-12-10', '14:00'), {...session('2026-12-11', '14:00'), address: 'Schulweg 2, 1700 Fribourg'}]});
  assert.ok(atCard.location.geo);
  assert.equal('geo' in elsewhere.location, false, 'a session at another address');
  assert.deepEqual(elsewhere.location.address, {'@type': 'PostalAddress', streetAddress: 'Schulweg 2', postalCode: '1700', addressLocality: 'Fribourg'});
});

test('JSON-LD: a structured address only for "street, NNNN town"; otherwise the text; a placeholder states the town only', () => {
  assert.deepEqual(postalAddress('Seeliweg 21, 1716 Plaffeien'), {'@type': 'PostalAddress', streetAddress: 'Seeliweg 21', postalCode: '1716', addressLocality: 'Plaffeien'});
  assert.deepEqual(postalAddress('Route des Arsenaux 23A, 1700 Fribourg')?.streetAddress, 'Route des Arsenaux 23A');
  for (const text of ['Sellenhof, Seeliweg 21, 1716 Plaffeien', 'Rue de l’Hôpital 2, Fribourg', 'Rte principale 69, 1786 Sugiez (Nant)', 'Av. du Midi 3-7, 1700 Fribourg',
    'Route du Port, 1568 Delley-Portalban', 'Salle polyvalente, 1786 Nant', '1678 Siviriez', 'Dorfplatz Plaffeien'])
    assert.equal(postalAddress(text), null, text);
  assert.equal(single({address: 'Sellenhof, Seeliweg 21, 1716 Plaffeien'})[0].address, 'Sellenhof, Seeliweg 21, 1716 Plaffeien');
  assert.equal(single({address: 'Seeliweg 21, 1716 Plaffeien'})[0].address.postalCode, '1716');
  for (const address of ['Address to be confirmed', 'Visit address not published'])
    assert.deepEqual(single({address, town: 'Plaffeien'})[0].address, {'@type': 'PostalAddress', addressLocality: 'Plaffeien'}, address);
  assert.deepEqual(addressOf('Adresse à confirmer', 'Address to be confirmed', 'Marly'), {'@type': 'PostalAddress', addressLocality: 'Marly'}, 'recognised by the English card');
});

test('JSON-LD: organiser, description and session language only when the card has them; no phone number or e-mail address', () => {
  const dated = {events: [session('2026-12-10', '14:00')]};
  const [e] = single({...dated, languages: ['DE']});
  assert.deepEqual(e.organizer, {'@type': 'Organization', name: 'Organiser'});
  assert.equal(e.description, 'An intro.');
  assert.equal(e.inLanguage, 'de');
  assert.deepEqual(single({...dated, languages: ['DE/FR']})[0].inLanguage, ['de', 'fr']);
  for (const languages of [[], ['none']]) assert.equal('inLanguage' in single({...dated, languages})[0], false, String(languages));
  const bare = single({...dated, contacts: [{phone: '026 000 00 00'}], intro: undefined})[0];
  assert.equal('organizer' in bare, false);
  assert.equal('description' in bare, false);
  assert.equal('organizer' in single({...dated, contacts: []})[0], false);
  const text = JSON.stringify(ldOf(placePage(card(dated), regions, DATE)));
  assert.doesNotMatch(text, /026 000 00 00|info@example\.org/);
});

test('JSON-LD: the texts are those of the page, translated where the page shows the translation', () => {
  let checked = 0;
  for (const {lang, url, id, html} of allPages().filter(page => page.id && page.lang !== 'en')) {
    const intro = html.match(/<p class="public-intro" itemprop="description"(?: lang="en")?>([^<]*)<\/p>/);
    const name = html.match(/<h1 itemprop="headline"(?: lang="en")?>([^<]*)<\/h1>/)[1];
    const [item] = itemsOf(html), unesc = value => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    if (item['@type'] !== 'Event') assert.equal(item.name, unesc(name), url);
    if (intro) { assert.equal(item.description, unesc(intro[1]), url); checked++; }
    else assert.equal('description' in item, false, url);
  }
  assert.ok(checked > 200);
  const fr = languageLayer('fr').cards(records), translated = published.find(a => a.intro && !fr.fallback(a) && fr.shown(a).intro !== a.intro);
  assert.equal(itemsOf(read(output, placeURL(translated.id, 'fr')))[0].description, fr.shown(translated).intro);
});

test('JSON-LD: the block cannot end the script element or open a comment, whatever a card says', () => {
  const hostile = 'Café </script><script>alert(1)</script> <!-- & "quoted" ' + String.fromCharCode(0x2028);
  const html = placePage(card({name: hostile, intro: hostile}), regions, DATE);
  const block = html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/);
  assert.ok(block, 'the block ends at its own closing tag');
  assert.doesNotMatch(block[1], /[<>&]|\u2028/);
  assert.equal(ldOf(html)['@graph'][1].name, hostile, 'and reads back as the card has it');
  assert.equal(scriptJSON('</script>'), '"\\u003c/script\\u003e"');
});

test('catalogue.json: every published card in English with its public fields, and no phone number or e-mail address', () => {
  const data = JSON.parse(fs.readFileSync(path.join(output, 'catalogue.json'), 'utf8'));
  assert.deepEqual(data.cards.map(c => c.id).sort(), published.map(a => a.id).sort(), 'published cards only');
  assert.equal(data.about.cards, published.length);
  assert.equal(data.about.generated, DATE);
  assert.equal(data.about.site, SITE_ORIGIN + '/');
  assert.match(data.about.note, /checked/);
  const text = JSON.stringify(data);
  assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, 'no e-mail address');
  assert.doesNotMatch(text, /(?:\+41|\b0)[ ]?[0-9]{2}[ ]?[0-9]{3}[ ]?[0-9]{2}[ ]?[0-9]{2}\b/, 'no phone number');
  for (const c of data.cards) {
    const a = records.find(r => r.id === c.id);
    assert.equal(c.url, SITE_ORIGIN + placeURL(c.id, 'en'));
    assert.deepEqual(Object.keys(c.pages).sort(), [...PAGE_LANGS].sort());
    assert.equal(c.checked, a.checked);
    assert.equal(c.name, a.name, 'English');
    assert.equal('contacts' in c, false);
    assert.ok(c.sessions.every(e => e.date >= DATE), c.id + ': upcoming sessions only');
  }
  // A card whose texts hold contact data: the contact block is not copied, and a text with a number or an address is left out.
  const [one] = catalogueData([card({price: 'CHF 5; call 026 000 00 00', schedule: 'Wed 14:00–17:00', status: 'active'}), card({id: 'gone', status: 'closed'}), card({id: 'out', status: 'excluded'})], regions, {date: DATE, revision: 'r'}).cards;
  assert.equal(one.organiser, 'Organiser');
  assert.equal('price' in one, false);
  assert.equal(one.schedule, 'Wed 14:00–17:00');
  assert.doesNotMatch(JSON.stringify(one), /026 000|example\.org/);
  // The short fields go with the card until their date, as in the app.
  const summary = {kind: 'Open afternoon', when: 'Wed', price: null, priceNote: null, age: null, verdict: 'Go.', action: 'go', good: ['Point'], ask: [], until: '2026-10-25'};
  assert.equal(catalogueData([card()], regions, {date: DATE, summaries: {'ld-test': summary}}).cards[0].summary.kind, 'Open afternoon');
  // A file cannot take its advice back after the day: of a summary that expires only the timeless fields are given.
  for (const date of [DATE, '2026-10-26']) assert.deepEqual(Object.keys(catalogueData([card()], regions, {date, summaries: {'ld-test': summary}}).cards[0].summary), ['kind', 'when', 'good', 'ask'], date);
  assert.equal(catalogueData([card()], regions, {date: DATE, summaries: {'ld-test': {...summary, until: null}}}).cards[0].summary.action, 'go');
});

test('llms.txt: what the site is, its three languages, the address of a place page, the pointer to catalogue.json and how freshness is given', () => {
  const text = fs.readFileSync(path.join(output, 'llms.txt'), 'utf8');
  assert.match(text, /^# Minitandem\n\n> /);
  assert.ok(text.includes(`${SITE_ORIGIN}/catalogue.json`));
  for (const lang of PAGE_LANGS) assert.ok(text.includes(SITE_ORIGIN + placeURL('<id>', lang)), lang);
  assert.match(text, /German, French, English/);
  assert.match(text, /"checked"/);
  assert.ok(text.includes(`${published.length} cards`));
});
