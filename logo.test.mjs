// The name is drawn as thick strokes. At phone width the "e" once closed up: its bar left a slit above and touched its tail below.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {LOGO} from './site.mjs';

test('the letter e of the logo stays open at phone width, and the app and the plain pages draw one logo', () => {
  assert.ok(fs.readFileSync('index.html', 'utf8').includes(LOGO.match(/<path[\s\S]*<\/g>/)[0]), 'one logo');
  const [bowl, bar] = [...LOGO.match(/<g class="logo-e"[\s\S]*?<\/g>/)[0].matchAll(/stroke-width="([\d.]+)" d="([^"]+)"/g)].map(m => ({half: m[1] / 2, d: m[2], y: [...m[2].matchAll(/[ ]?(-?[\d.]+) (-?[\d.]+)/g)].map(p => Number(p[2]))}));
  const line = Number(bar.d.match(/^M[\d.]+ ([\d.]+)H/)[1]), top = Math.min(...bowl.y), tail = bowl.y.at(-1);
  // At 320 px the logo is 140 px wide for 464 units, the name is scaled by .4024: a gap of 9 units is one CSS pixel.
  const px = units => units * .4024 * 140 / 464;
  assert.ok(px((line - bar.half) - (top + bowl.half)) >= 1, 'light above the bar');
  assert.ok(px((tail - bowl.half) - (line + bar.half)) >= 1, 'the tail does not touch the bar');
});
