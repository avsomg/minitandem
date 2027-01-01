import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';

const today = '2027-01-01', date = '2027-01-06', id = 'cafe-marly';
const stack = options => loadStack({today, ...options});

function planned(s, activity = id, day = date) {
  const card = s.byId.get(activity), event = card.events.find(e => e.date === day);
  assert.ok(event, activity + ' on ' + day);
  const session = s.P.sessionPlan(card, event);
  s.store.personal.visits = s.P.validateVisits({'v-test': session}, s.byId);
  s.state.outingDate = day;
  return s.store.personal.visits['v-test'];
}

test('a published session on Today becomes one unconfirmed visit, independently of favourites', () => {
  const s = stack(), card = s.byId.get(id), index = card.events.findIndex(e => e.date === date);
  s.store.personal.age = 2.5;
  s.state.dayOpen = {events: date};
  const button = s.V.planEventButton(card, index);
  assert.ok(button.includes(s.t('visit.saveDate')));
  assert.ok(s.V.today({date}).includes('</a>' + button), 'the plan control is outside the card link');
  const v = planned(s);
  assert.equal(v.date, date);
  assert.equal(v.time, '09:00');
  assert.equal(v.eventEnd, '11:00');
  assert.equal(v.eventVenue, 'Marly pour tous, Rte des Ecoles 32, 1723 Marly, Switzerland');
  assert.equal(v.booking, 'unconfirmed');
  assert.equal(s.store.persist(), true);
  const local = {[s.store.KEYS.family]: s.localStorage.read(s.store.KEYS.family)};
  for (const lang of ['en', 'de', 'fr']) {
    const r = stack({lang, local}), a = r.byId.get(id), session = r.P.sessionPlan(a, a.events[index]);
    r.state.outingDate = date;
    assert.equal(r.store.personal.favorites.length, 0);
    assert.equal(r.P.plannedVisitId(r.store.personal.visits, session), 'v-test');
    assert.equal(r.P.plannedVisitId(r.store.personal.visits, {...session, time: '10:00'}), null);
    assert.ok(r.V.planEventButton(a, index).includes(r.t('visit.edit')));
    const html = r.V.saved().html;
    for (const key of ['ask.age', 'ask.language', 'booking.unconfirmed']) assert.ok(html.includes(r.V.esc(r.t(key))), lang + ' ' + key);
    assert.ok(!html.includes(r.t('visit.changed')));
    assert.ok(r.V.visitForm(a, v, true).body.includes('data-cancel-visit'));
    r.store.personal.visits['v-test'].booking = 'cancelled';
    assert.equal(r.P.plannedVisitId(r.store.personal.visits, session), null);
    assert.doesNotMatch(r.V.outing(), /outing-item/);
  }
});

test('a moved, removed or shortened session keeps the original plan and cannot silently route or export to another place', () => {
  const s = stack(), v = planned(s), a = s.byId.get(id), before = JSON.stringify(v);
  for (const update of [{start: '10:00'}, {end: '10:00'}, {address: 'New street 42'}, {date: '2027-01-07'}, null]) {
    const events = a.events.flatMap(e => e.date !== date ? [e] : update ? [{...e, ...update}] : []);
    s.byId.set(id, {...a, events});
    const html = s.V.outing();
    assert.ok(html.includes(s.t('visit.changed')), JSON.stringify(update));
    assert.ok(html.includes(v.eventVenue));
    assert.doesNotMatch(html, /google\.com\/maps|New street/);
    assert.match(s.V.planExchange().body, /value="v-test" disabled/);
    assert.equal(JSON.stringify(v), before);
  }
  assert.equal(s.P.sessionChanged(a, {activity: id, date, time: '09:00'}), false, 'no baseline on older visits');
  assert.equal(s.P.sessionChanged({...a, events: a.events.slice().reverse()}, v), false);
});

test('other dates are published sessions of this MiniMove venue, even with gaps', () => {
  const s = stack(), activity = 'minimove-schonberg', day = '2027-01-10';
  planned(s, activity, day);
  const a = s.byId.get(activity), dates = html => Array.from(html.matchAll(/data-plan="minimove-schonberg" data-plan-event="(\d+)"/g),
    m => s.byId.get(activity).events[Number(m[1])].date);
  assert.deepEqual(dates(s.V.outing()), ['2027-01-17', '2027-01-24', '2027-01-31']);
  s.byId.set(activity, {...a, events: a.events.filter(e => e.date !== '2027-01-24')});
  assert.deepEqual(dates(s.V.outing()).slice(0, 2), ['2027-01-17', '2027-01-31']);
});

test('only the local record has a session baseline, the shared file has the existing fields and Zurich time', () => {
  const s = stack(), v = planned(s);
  v.reply = 'PRIVATE_REPLY';
  const plan = s.X.plan({type: 'vmeste-plan', version: 1, visits: s.store.personal.visits}, s.byId);
  assert.deepEqual(Object.keys(plan.visits['v-test']).sort(), ['activity', 'booking', 'date', 'time']);
  const ics = s.EX.planFile(plan).text.replace(/\r\n /g, '');
  assert.match(ics, /DTSTART;TZID=Europe\/Zurich:20270106T090000/);
  assert.match(ics, /LOCATION:Marly pour tous/);
  assert.match(ics, /STATUS:TENTATIVE/);
  assert.doesNotMatch(ics + s.EX.planJson(plan).text, /PRIVATE_REPLY|eventVenue|eventEnd/);
  const raw = {'v-test': {...v, eventVenue: '<img src=x>' + 'a'.repeat(600), eventEnd: '45:00'}};
  s.store.personal.visits = s.P.validateVisits(raw, s.byId);
  const clean = s.store.personal.visits['v-test'];
  assert.equal(clean.eventVenue.length, 500);
  assert.equal(clean.eventEnd, '');
  assert.doesNotMatch(s.V.saved().html + s.V.visitForm(s.byId.get(id), clean, true).body, /<img src=x>/);
});

test('the visit form names the place once, and none where it depends on the date', () => {
  for (const lang of ['fr', 'de', 'en']) {
    const s = stack({lang});
    const form = (card, plan) => s.V.visitForm(card, s.P.validateVisits({'v-test': {activity: card.id, ...plan}}, s.byId)['v-test'], false).body;
    const line = text => `>${s.V.esc(text)}</p>`, count = (html, text) => html.split(line(text)).length - 1;

    const fixed = s.byId.get(id), address = s.P.address(s.V.shown(fixed));
    assert.ok(address && !s.P.addressByDate(fixed));
    for (const plan of [{}, {date}, {date: '2028-01-01', time: '10:00'}]) assert.equal(count(form(fixed, plan), address), 1, lang);
    const session = s.P.sessionPlan(fixed, fixed.events.find(e => e.date === date));
    assert.equal(count(form(fixed, session), session.eventVenue), 1, lang + ': the session place is not repeated');

    const varied = s.byId.get('ne-pour-lire-granges-paccot'), event = s.C.upcoming(varied)[0];
    assert.ok(s.P.addressByDate(varied));
    for (const plan of [{}, {date: event.date}]) {
      const html = form(varied, plan);
      assert.equal(count(html, s.t('visit.placeByDate')), 1, lang);
      for (const e of varied.events) assert.ok(!e.address || !html.includes(s.V.esc(e.address)), lang + ': no address is assumed');
    }
    // A planned session names its own place, and keeps the warning ready for another date.
    const planned = s.P.sessionPlan(varied, event), html = form(varied, planned);
    assert.equal(count(html, planned.eventVenue), 1, lang);
    assert.ok(html.includes(`data-any="${s.V.esc(s.t('visit.placeByDate'))}"`));
    assert.equal(count(form(fixed, {date, eventVenue: ''}), s.t('common.addressTbc')), 1, lang + ': an unknown place stays open');
  }
});

test('the detail opened from a visit leads with the chosen date, even if earlier dates are available', () => {
  for (const lang of ['fr','de','en']) {
    const s = stack({lang}), card=s.byId.get('minimove-schonberg');
    const day='2027-01-24', html=s.V.detail(card,{date:day});
    assert.ok(html.includes('<strong>'+s.V.esc(s.F.capital(s.F.dayLong(day)))+'</strong>'));
    assert.ok(s.C.upcoming(card)[0].date < day);
  }
});

test('a selected date uses its own address, a link to the series does not pick one', () => {
  const s = stack(), card = s.byId.get('ne-pour-lire-granges-paccot');
  const facts = date => s.V.detail(card, {date}).split('</dl>').slice(0,2).join('');
  assert.ok(facts('').includes(s.t('fact.addressByDate')));
  for (const event of s.C.upcoming(card)) {
    assert.ok(facts(event.date).includes(s.V.esc(event.address)));
  }
});
