// The pictures of the site that have to be pixels: the link preview (og:image) of the home page and the case study, 1200 x 630, and the icons a
// phone puts on its home screen. All are drawn from the logo in site.mjs and from assets/favicon.svg, without small text.
// Run on the Mac that builds releases: node scripts/og-image.mjs. It writes the three files below, which are committed.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPlaywright} from '../playwright-loader.mjs';
import {LOGO, THEME_COLOR} from '../site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asset = name => path.join(root, 'assets', name);
const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 1200px; height: 630px; background: ${THEME_COLOR}; color: #0d0d0d; }
  body { font-family: ui-rounded, "SF Pro Rounded", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
         box-sizing: border-box; padding: 96px 104px; display: flex; flex-direction: column; justify-content: space-between; }
  .logo { display: block; width: 860px; height: auto; margin-left: -8px; }
  .line { font-size: 56px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; margin: 0; color: #005234; }
  .name { font-size: 40px; font-weight: 500; color: #4d5a53; margin: 0; }
</style></head><body>
  ${LOGO}
  <p class="line">gebaut und betrieben mit KI-Agenten</p>
  <p class="name">Alex Shamrai</p>
</body></html>`;
// The home-screen icons fill their square to the edge, since the phone cuts its own shape out of them ("maskable": the birds stay inside the
// middle circle of 80 %), so the rounded corners of the favicon are left out.
const birds = fs.readFileSync(asset('favicon.svg'), 'utf8').replace(/ rx="14"/, '');
const icon = size => `<!doctype html><html><head><style>html, body { margin: 0; background: ${THEME_COLOR}; } svg { display: block; width: ${size}px; height: ${size}px; }</style></head><body>${birds}</body></html>`;

// WebKit, the engine of the local browser checks (scripts/browser-support.mjs).
const browser = await loadPlaywright().webkit.launch({headless: true});
try {
  for (const [name, width, height, content] of [['og-minitandem.png', 1200, 630, html], ['icon-512.png', 512, 512, icon(512)], ['apple-touch-icon.png', 180, 180, icon(180)]]) {
    const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1});
    await page.setContent(content);
    await page.screenshot({path: asset(name), type: 'png'});
    await page.close();
    console.log(asset(name));
  }
} finally {
  await browser.close();
}
