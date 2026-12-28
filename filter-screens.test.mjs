// The filters of the List open on a short first screen; every button there sets a filter of the groups below, and every group is on one screen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const screens = (() => {
  const body = app.slice(app.indexOf('const SCREENS = {'), app.indexOf('};', app.indexOf('const SCREENS = {')));
  return Object.fromEntries([...body.matchAll(/(\w+): \[([^\]]*)\]/g)].map(([, name, list]) => [name, [...list.matchAll(/'([\w-]+)'/g)].map(m => m[1])]));
})();
const groupsOf = html => [...html.matchAll(/<(?:div|fieldset) class="group[^"]*" id="(g-[\w-]+)"/g)].map(m => m[1]);

test('the first screen sets only filters the groups below set too, and holds no chip of its own', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const {V, t} = loadStack({lang}), panel = V.panel();
    assert.match(panel, /^<div class="group" id="g-near"/, 'the distances stay the first group');
    for (const id of ['fBack', 'fhome', 'fEmptyRow', 'fEmpty', 'fDayNote']) assert.ok(panel.includes(`id="${id}"`), id);
    const home = panel.slice(panel.indexOf('<div class="fhome"'), panel.indexOf('id="g-age"'));
    assert.ok(home.length > 200 && !home.includes('id="g-'), 'the first screen sits between the distances and the age');
    assert.ok(!/class="chip[ "]/.test(home), 'the 64 choices are counted in the groups only');
    const picks = [...home.matchAll(/data-fkind="(\w+)" data-fval="([\w-]+)"/g)].map(m => [m[1], m[2]]);
    assert.deepEqual(picks.map(p => p.join(':')), ['when:today', 'when:weekend', 'when:week', 'fmt:meet', 'preset:walkin', 'price:free', 'indoor:1']);
    for (const [kind, val] of picks) assert.ok(panel.includes(`class="chip" data-kind="${kind}" data-val="${val}"`), `${kind}:${val} in the groups`);
    assert.deepEqual([...home.matchAll(/data-fscreen="(\w+)"/g)].map(m => m[1]), ['age', 'place', 'things', 'language', 'extra']);
    for (const key of ['fhome.age', 'fhome.place', 'fhome.when', 'fhome.prefs', 'fscreen.things', 'fscreen.extra', 'fscreen.extraHint']) assert.ok(home.includes(V.esc(t(key))), lang + ' ' + key);
    assert.ok(panel.includes(`aria-label="${V.esc(t('fscreen.back'))}"`));
    assert.ok(!/\b(?:fhome|fscreen)\.\w+/.test(panel), lang + ': no key is shown as it is');
  }
});

test('every group of the panel is on exactly one screen, and each screen has a way in from the first one', () => {
  const {V} = loadStack(), groups = groupsOf(V.panel()), listed = Object.values(screens).flat();
  assert.ok(groups.length >= 15 && groups.includes('g-near') && groups.includes('g-sort'), groups.join());
  assert.deepEqual(Object.keys(screens), ['age', 'place', 'things', 'language', 'extra']);
  assert.equal(new Set(listed).size, listed.length, 'no group on two screens');
  for (const id of groups) assert.ok(listed.includes(id), id + ' is on no screen');
  for (const name of Object.keys(screens)) assert.ok(V.panel().includes(`data-fscreen="${name}"`), name);
});

test('a row whose dates are over and the offer to take off the day are worded in every language', () => {
  for (const lang of ['en', 'de', 'fr']) {
    const {t} = loadStack({lang});
    const one = t('filters.dropDay', {when: t('when.today'), n: 1}), more = t('filters.dropDay', {when: t('when.today'), n: 4});
    assert.ok(one.includes(t('when.today')) && more.includes('4'), lang);
    assert.notEqual(one, more);
    assert.ok(t('filters.dayNone').length > 10 && t('filters.dayNone') !== 'filters.dayNone', lang);
    assert.match(t('fscreen.emptyShow', {n: 3}), /3/);
  }
});

test('the sheet offers to take off the day only in the List and only when the day alone empties it', () => {
  assert.match(app, /view === 'catalog' && !n \? C\.withoutDay\(state\.f, filterContext\(\)\) : 0/);
  assert.match(app, /dataset\.undo === 'when' && state\.view === 'catalog'\) removeFilter\('when'\)/);
});
