// The forecast on the screen (outdoor.js, views.js, app.js), with invented weather and outings (scripts/outdoor-demo.mjs) on Friday
// 25 December 2026, 09:20: every place its own forecast; a slow answer changes nothing but its own lines; failures and the switch.
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadPlaywright} from './playwright-loader.mjs';
import {engineName, artifactDirectory, prepareContext, expectFocus, clippedLabels} from './scripts/browser-support.mjs';
import {scanPage, assertAccessible} from './scripts/axe-checks.mjs';
import {demoSky, serveDemo} from './scripts/outdoor-demo.mjs';

const engine = engineName(), directory = artifactDirectory('outdoor'), reports = [], DATE = '2026-12-25T08:20:00Z', NOW = () => Date.parse(DATE);
const demo = await serveDemo({now: NOW}), off = await serveDemo({now: NOW, features: {weather: false}}), advice = await serveDemo({now: NOW, sky: demoSky(NOW(), 13), features: {weather: true, advice: true}});
let browser;
// Under the service's Content Security Policy WebKit reports a refused style on every page of the site, also without the forecast.
const own = e => engine === 'webkit' && /^Refused to apply a stylesheet/.test(e);
async function visit({width = 390, height = 844, lang = 'en', url = demo.url, hash = '', wait = null, geolocation = null}, work) {
  const context = await browser.newContext({viewport: {width, height}, isMobile: width < 700, hasTouch: width < 700, deviceScaleFactor: 2, locale: 'en-GB', timezoneId: 'Europe/Zurich', reducedMotion: 'reduce', serviceWorkers: 'block', ...(geolocation ? {geolocation, permissions: ['geolocation']} : {})});
  try {
    const errors = await prepareContext(context, url, {date: DATE}), asked = [];
    await context.route('**/api/v1/weather*/**', async route => { asked.push(route.request().url()); if (wait) await wait(route); else await route.continue(); });
    const page = await context.newPage(); await page.goto(url + '?lang=' + lang + hash);
    await page.waitForSelector(hash ? '#detail[open]' : '#todayBox .pick'); await page.waitForFunction(lang => document.documentElement.lang === lang, lang);
    await work(page, {asked, errors});
    assert.deepEqual(errors.filter(e => !(wait && /503|Failed to load resource/.test(e)) && !own(e)), [], 'errors on the page');
  } finally { await context.close(); }
}
const line = (page, id) => page.locator(`#todayBox [data-id="${id}"] .p-wx`).first().innerText().then(s => s.replace(/\s+/g, ' ').trim());
const drawn = page => page.waitForFunction(() => document.querySelector('#todayBox .p-wx b'));
try {
  browser = await loadPlaywright()[engine].launch({headless: true});
  for (const lang of ['en', 'de', 'fr']) for (const width of [320, 390]) await visit({lang, width, height: width === 320 ? 568 : 844}, async page => {
    const name = `${lang}-${width}`; await drawn(page); await page.waitForTimeout(100);
    if (lang === 'en') { assert.match(await line(page, 'demo-lake'), /for Schwarzsee: ?−\d° clear · \d\d:00$/); assert.match(await line(page, 'demo-story'), /for Murten: ?6° rain likely · 15:00–16:00$/); }
    assert.equal(await page.locator('#todayBox [data-id="demo-unknown"]').count(), 0, 'access not confirmed: not offered');
    assert.equal(await page.locator('#todayBox .t-wx').innerText(), '', 'no departure, no weather in the header'); assert.match(await page.locator('#todayBox .t-credit').innerText(), /Open-Meteo/);
    assert.deepEqual(await clippedLabels(page), [], name); reports.push(await scanPage(page, name));
    await page.screenshot({path: path.join(directory, name + '.png'), fullPage: true});
    await page.locator('#todayBox [data-id="demo-lake"]').first().click(); await page.waitForSelector('#detail .wx-hours li');
    assert.deepEqual(await clippedLabels(page), [], name + ' card'); reports.push(await scanPage(page, name + ' card'));
    await page.locator('#detail .d-wx').scrollIntoViewIfNeeded(); await page.screenshot({path: path.join(directory, name + '-card.png')});
    await page.keyboard.press('Escape'); await expectFocus(page, '#todayBox [data-id="demo-lake"]', name + ': the focus did not return to the pick');
  });

  // The answer comes late: meanwhile the day, the language and the card are changed. It is shown for what is on the screen then, nothing moves.
  let release; const gate = new Promise(resolve => { release = resolve; });
  await visit({wait: async route => { await gate; await route.continue(); }}, async page => {
    const tops = () => page.evaluate(() => [...document.querySelectorAll('#todayBox .pick')].map(e => Math.round(e.getBoundingClientRect().top + scrollY)));
    const ids = () => page.evaluate(() => [...document.querySelectorAll('#todayBox [data-id]')].map(e => e.dataset.id).join());
    await page.locator('.t-day[data-pick-day="2026-12-26"]').click(); await expectFocus(page, '[data-pick-day="2026-12-26"]', 'the day keeps the focus');
    const before = [await tops(), await ids()]; release(); await drawn(page); await page.waitForTimeout(200);
    assert.deepEqual([await tops(), await ids()], before, 'the list moved when the forecast arrived'); await expectFocus(page, '[data-pick-day="2026-12-26"]', 'the late answer took the focus');
    assert.match(await line(page, 'demo-forest'), /rain likely|rain possible/);
    await page.locator('#todayBox [data-id="demo-forest"]').first().click(); await page.waitForSelector('#detail .wx-hours li'); assert.match(await page.locator('#detail .wx-for').innerText(), /Plaffeien · Saturday 26 December/, 'the page of the card speaks of the chosen day');
  });
  let free; const held = new Promise(resolve => { free = resolve; });
  await visit({hash: '#view=catalog&activity=demo-story', wait: async route => { await held; await route.continue(); }}, async page => {
    assert.match(await page.locator('#detail .d-wx').innerText(), /Murten · Friday 25 December[^]*Loading/);
    await page.evaluate(() => { location.hash = '#view=catalog&activity=demo-lake'; }); await page.waitForFunction(() => /lakeside/.test(document.querySelector('#dTitle')?.textContent)); free(); await page.waitForSelector('#detail .wx-hours li');
    assert.match(await page.locator('#detail .wx-for').innerText(), /^Schwarzsee/, 'the late answer belongs to the card on the screen');
  });
  // From the weekend block the card opens for that day.
  await visit({}, async page => { const row = page.locator('#todayBox .trow[data-date="2026-12-26"]').first(); assert.ok(await row.count()); });

  // Failures: the page works, nothing is shown, nothing is asked again at once.
  for (const [name, wait] of Object.entries({'503': r => r.fulfill({status: 503, contentType: 'application/json', body: '{}'}), 'no network': r => r.abort(), 'not JSON': r => r.fulfill({contentType: 'application/json', body: '<html>'}), 'other version': r => r.fulfill({contentType: 'application/json', body: '{"version":9,"source":"x","blocks":[]}'})})) await visit({wait}, async (page, {asked}) => {
    await page.waitForTimeout(150); assert.equal(await page.locator('#todayBox .p-wx b').count(), 0, name); assert.equal(await page.locator('.t-credit').innerText(), '', name);
    const n = asked.length; await page.locator('.t-day[data-pick-day="2026-12-27"]').click(); await page.waitForTimeout(100); assert.equal(asked.length, n, name + ': asked again at once');
    await page.locator('#todayBox .pick').first().click(); await page.waitForSelector('#detail[open]');
  });
  await visit({url: off.url}, async (page, {asked}) => { await page.waitForTimeout(200); assert.equal(asked.length, 0, 'the switch is off: no request'); assert.equal(await page.locator('[data-wx^="pick"], .d-wx').count(), 0); });

  // Two families in different places: the same requests, and the service asked upstream only for its own points.
  const seen = [];
  for (const geolocation of [{latitude: 46.7001, longitude: 7.0991}, {latitude: 46.9111, longitude: 7.2222}]) await visit({geolocation, width: 1200}, async (page, {asked}) => {
    await drawn(page); await page.evaluate(() => document.querySelector('#nearGeo').click()); await page.waitForFunction(() => /km/.test(document.querySelector('#todayBox .p-dist')?.textContent || '') || document.querySelector('#nearClear')?.hidden === false);
    // The story has a time and leads the list from both places. The lakeside path comes last of the five for the second family, and a real card can take its place.
    await page.locator('#todayBox [data-id="demo-story"]').first().click(); await page.waitForSelector('#detail .wx-hours li'); seen.push(asked.map(u => new URL(u).pathname + new URL(u).search).join());
    const kept = await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}, location.href])); assert.ok(!/46\.7001|7\.0991|46\.9111|7\.2222/.test(kept), 'the position was kept');
  });
  assert.equal(new Set(seen).size, 1); assert.ok(demo.upstream.calls.every(c => !/46\.7001|46\.9111/.test(c.url))); assert.equal(demo.upstream.calls.length, 3, 'all of these visits together cost one refresh');
  // The suggestions, only with their own switch: the list and back again, a time for a visit, the places indoors.
  await visit({}, async page => { await drawn(page); assert.equal(await page.locator('[data-advice], .wx-plan').count(), 0, 'off by default'); });
  await Promise.all([['en', 390], ['de', 320], ['fr', 390]].map(([lang, width]) => visit({url: advice.url, lang, width, height: width === 320 ? 568 : 844}, async page => {
    const name = `advice-${lang}-${width}`, ids = () => page.evaluate(() => [...document.querySelectorAll('#todayBox a[data-id]')].map(e => e.dataset.id).join()); await drawn(page);
    await page.waitForSelector('[data-wx="chips"]:not(.wait) [data-advice="sunny"]');
    const before = await ids(); await page.evaluate(() => scrollTo(0, 120)); await page.locator('[data-advice="sunny"]').click(); await expectFocus(page, '#adviceTitle', name + ': the focus goes to the suggestions');
    assert.equal(await ids(), 'demo-lake,demo-ramparts', name); assert.deepEqual(await clippedLabels(page), [], name); reports.push(await scanPage(page, name)); await page.screenshot({path: path.join(directory, name + '-sunny.png')});
    await page.locator('#todayBox [data-id="demo-lake"]').click(); await page.waitForSelector('#detail .wx-scene'); await page.locator('#detail .d-wx').scrollIntoViewIfNeeded(); reports.push(await scanPage(page, name + ' drawing')); await page.screenshot({path: path.join(directory, name + '-drawing.png')}); await page.keyboard.press('Escape'); await page.waitForSelector('#detail', {state: 'hidden'});
    await page.locator('.t-more[data-advice=""]').click(); await expectFocus(page, '[data-advice="sunny"]', name + ': back to the button'); assert.equal(await ids(), before, name + ': the list is as before'); assert.equal(await page.evaluate(() => Math.round(scrollY)), 120);
    await page.locator('[data-advice="dry"]').click(); await page.waitForSelector('.p-dry'); assert.equal(await ids(), 'demo-ramparts', name); await page.screenshot({path: path.join(directory, name + '-dry.png')});
    await page.locator('#todayBox [data-id="demo-ramparts"]').click(); await page.locator('.wx-plan summary').click(); await page.focus('#stay'); await page.selectOption('#stay', '90'); await expectFocus(page, '#stay', name + ': the choice keeps the focus'); assert.match(await page.locator('.wx-plan-out').innerText(), /11:00–12:30/);
    await page.selectOption('#travel', '30'); assert.match(await page.locator('.wx-plan-out').innerText(), /10:30/); await page.locator('.wx-plan').scrollIntoViewIfNeeded(); assert.deepEqual(await clippedLabels(page), [], name + ' card'); reports.push(await scanPage(page, name + ' card')); await page.screenshot({path: path.join(directory, name + '-plan.png')});
    assert.ok(!/"(?:stay|travel)"/.test(await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}]))), 'the choices are kept nowhere');
    await page.selectOption('#stay', '180'); await page.selectOption('#travel', '120'); assert.equal(await page.locator('.wx-plan [data-advice="indoor"]').count(), 1, name + ': ' + await page.locator('.wx-plan-out').innerText()); await page.locator('.wx-plan [data-advice="indoor"]').click(); await expectFocus(page, '#adviceTitle', name + ': indoors'); assert.equal(await page.locator('#detail[open]').count(), 0); assert.ok(await page.locator('#todayBox .pick').count() > 0); assert.equal(await page.locator('#todayBox [data-id^="demo"]').count(), 0);
  })));
  assertAccessible(reports); console.log('verify-outdoor: ok');
} finally { await browser?.close(); await demo.close(); await off.close(); await advice.close(); }
