// WebKit under the site's Content-Security-Policy (docker/site.caddy): no way of putting a select on the page may be refused a style.
// Run after `npm run build`: node scripts/csp-select-check.mjs
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadPlaywright} from '../playwright-loader.mjs';
import {root, serveSite, contextOptions, targets, prepareContext} from './browser-support.mjs';

const caddy = fs.readFileSync(path.join(root, 'docker/site.caddy'), 'utf8');
const policies = [...caddy.matchAll(/header Content-Security-Policy "([^"]+)"/g)].map(match => match[1]);
assert.ok(policies.length && new Set(policies).size === 1);
const policy = policies[0];
assert.match(policy, /style-src 'self';/);

const site = await serveSite(pathToFileURL(path.join(root, '.publish/index.html')).href);
const url = site.url;

let browser;
try {
  browser = await loadPlaywright().webkit.launch({headless: true});
  const context = await browser.newContext(contextOptions(targets.find(target => target.name === 'desktop')));
  const errors = await prepareContext(context, url, {date: '2026-12-30T08:00:00Z'});
  await context.route(url + '**', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({response, headers: {...response.headers(), 'content-security-policy': policy}});
  });
  await context.addInitScript(() => {
    window.__refused = [];
    document.addEventListener('securitypolicyviolation', e => window.__refused.push(`${e.violatedDirective} ${e.sourceFile || ''}:${e.lineNumber}`));
  });
  const page = await context.newPage();

  const clean = async step => {
    await page.waitForTimeout(150);
    assert.deepEqual(await page.evaluate(() => window.__refused), [], step + ': refused by the policy');
    assert.deepEqual(errors, [], step + ': errors on the page');
  };
  const shows = selector => page.locator(selector).first().waitFor({state: 'visible'});
  // By script, so that it also works behind an open dialog: what is open is then written again (app.js refreshCards).
  const language = async lang => {
    await page.evaluate(lang => document.querySelector(`#langSeg [data-lang="${lang}"]`).click(), lang);
    await page.waitForFunction(lang => document.documentElement.lang === lang, lang);
  };
  const choose = async (selector, index = 1) => { await page.selectOption(selector, {index}); return page.inputValue(selector); };
  const kept = async (selector, value, step) => assert.equal(await page.inputValue(selector), value, step + ': the choice was lost');

  const response = await page.goto(url + '?lang=fr#view=catalog');
  assert.equal(response.headers()['content-security-policy'], policy);
  await shows('#list a.row'); await shows('#panel #place');
  await page.waitForFunction(() => window.MINITANDEM_CARDS?.fr);
  await clean('list and filter panel in French');

  await language('de'); await page.waitForFunction(() => window.MINITANDEM_CARDS?.de);
  await shows('#panel #sort'); await clean('filter panel after a language switch');

  await page.locator('#list a.row').first().click(); await shows('#detail[open] #personal-status');
  const status = await choose('#personal-status');
  await clean('card');
  await language('fr'); await kept('#personal-status', status, 'card after a language switch'); await clean('card after a language switch');

  await page.locator('#detail .visit-plans [data-plan]').click(); await shows('#utility[open] #visit-booking');
  await clean('visit form');
  await page.locator('#visit-form button[type="submit"]').click(); await page.locator('#utility').waitFor({state: 'hidden'});
  await clean('saved visit');
  await page.locator('#detail [data-close]').click(); await page.locator('#detail').waitFor({state: 'hidden'});

  await page.locator('#tabSaved').click(); await shows('#plan-status');
  await clean('saved view');
  const planStatus = await choose('#plan-status');
  await kept('#plan-status', planStatus, 'saved view'); await clean('saved view filtered');

  await page.locator('.tab[data-view="childcare"]').click(); await shows('#panel #ccOpens'); await shows('#childcareBox [data-place]:visible');
  await page.waitForFunction(() => window.MINITANDEM_CHILDCARE_TEXTS?.fr);
  await clean('daycare list and filter panel');
  await language('de'); await page.waitForFunction(() => window.MINITANDEM_CHILDCARE_TEXTS?.de); await clean('daycare after a language switch');

  await page.locator('#childcareBox [data-place]:visible').first().click(); await shows('#detail[open] #cc-status'); await shows('#cc-commune');
  await clean('place page');
  const application = await choose('#cc-status'), commune = await choose('#cc-commune');
  await clean('application and commune chosen');
  await language('fr'); await kept('#cc-status', application, 'place page'); await kept('#cc-commune', commune, 'place page'); await clean('place page after a language switch');

  // The application changed in another tab: its box alone is replaced.
  await page.evaluate(() => {
    document.activeElement?.blur();
    document.querySelector('#cc-mine').dataset.old = '1';
    window.dispatchEvent(new StorageEvent('storage', {key: 'minitandem-childcare-v1'}));
  });
  await shows('#cc-mine:not([data-old]) #cc-status');
  await kept('#cc-status', application, 'application box'); await clean('application box from another tab');

  await page.locator('#detail [data-close]').click(); await page.locator('#detail').waitFor({state: 'hidden'});
  await page.locator('[data-cview="mine"]').click(); await shows('#cc-commune-mine');
  await kept('#cc-commune-mine', commune, 'my applications'); await clean('my applications');

  // Control, after everything else: the policy is in force and a refusal is noticed.
  await page.evaluate(() => document.body.setAttribute('style', 'color: red'));
  await page.waitForFunction(() => window.__refused.some(entry => entry.startsWith('style-src')));
  console.log('csp-select-check: ok');
} finally {
  await browser?.close();
  await site.close();
}
