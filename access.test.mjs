// What a family must settle before it goes (planning.js access) is one rule, shown in the lists, the card, the plan, the calendar file and
// the public page, in every language. Real cards, so a fact that stops reaching the family fails here.
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadStack} from './test-support.mjs';
import {languageLayer} from './place-languages.mjs';
import {placePage} from './public-pages.mjs';

const TODAY = '2026-12-28', LANGS = ['en', 'de', 'fr'];
const esc = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const stacks = Object.fromEntries(LANGS.map(lang => { const S = loadStack({today: TODAY, lang, summaries: true}); return [lang, {...S, text: languageLayer(lang).cards(S.records)}]; }));
const {P, list} = stacks.en, active = list({});
const plain = html => html.replace(/<[^>]+>/g, ' ');
// The kind is given, not read from today's data: a correction of one card must not turn the rule red.
const like = (id, booking, more = {}) => { const a = stacks.en.byId.get(id); return {...a, ...more, practical: {...a.practical, booking: {...a.practical?.booking, value: booking}}}; };

test('one rule: a price is no booking rule, silence is said where it matters and only there', () => {
  assert.equal(P.access(like('swim-marly', false)), 'course', 'a course is never "no booking"');
  assert.equal(P.access(like('murten-family-pool', null)), 'ask', 'a pool that sells an entry and is silent on booking');
  assert.equal(P.access(like('murten-family-pool', false)), 'free');
  // A group that is explicitly no course: invented from a real card, so that a later check of that card cannot turn it into one.
  const group = booking => { const a = like('danse-turin', booking, {priceKind: 'year'}); return {...a, practical: {...a.practical, commitment: {value: false}}}; };
  assert.equal(P.access(group(null)), 'ask'); assert.equal(P.access(group(true)), 'book');
  // A course stays a course, whether its booking rule is unknown or says to book: the list and the card say to ask for a place.
  for (const booking of [null, true]) {
    const course = like('danse-turin', booking, {priceKind: 'course'});
    assert.equal(P.access(course), 'course', `a course, booking ${booking}`);
    const mark = stacks.en.t(course.practical.commitment?.value === true ? 'row.term' : 'row.course');
    assert.ok(plain(stacks.en.V.row(course)).includes(esc(mark)), `booking ${booking}: the course mark in the list`);
    assert.ok(plain(stacks.en.V.detail(course).split('<dl class="kv kv-more">')[0]).includes(esc(stacks.en.t('first.course'))) || plain(stacks.en.V.detail(course).split('<dl class="kv kv-more">')[0]).includes(esc(stacks.en.t('row.course'))), `booking ${booking}: the course advice on the first screen`);
  }
  for (const id of ['gumefens-beach', 'biblio-marly', 'sentier-botanique-vully', 'kinderfeier', 'neyruz-les-simon']) assert.equal(P.access(like(id, null)), '', id + ': no false warning');
  const full = {notes: ['The group is currently full for the 2026-2027 season and registrations are closed.']};
  assert.equal(P.access(like('fsg-domdidier-parent', null, full)), 'full'); assert.equal(P.access(like('fsg-domdidier-parent', false, full)), 'full');
  assert.notEqual(P.access(like('firstflow-meyriez-2026', null, {notes: ['At the time of checking, MINIS 2 was full; the other two groups still had places.']})), 'full', 'one full group of three');
});

test('a pool stays uncertain without a price, and a beach stays quiet with one', () => {
  for (const id of ['murten-family-pool', 'piscine-chatel', 'epicentre-pataugeoire-romont', 'charmey-family-pool', 'broc-outdoor-pool', 'hostellerie'])
    for (const price of [{price: 'Price not published', priceKind: 'unknown'}, {price: 'Adults CHF 8', priceKind: 'visit'}, {price: 'Free', priceKind: 'free'}]) {
      assert.equal(P.access(like(id, null, price)), 'ask', `${id}: ${price.price}`); assert.equal(P.access(like(id, false, price)), 'free'); assert.equal(P.access(like(id, true, price)), 'book');
    }
  for (const id of ['gumefens-beach', 'plage-cheyres', 'nant-beach'])
    for (const price of ['Price not published', 'Free', 'CHF 5 for the car park']) assert.equal(P.access(like(id, null, {price})), '', `${id}: ${price}`);
});

test('a full group is not offered for today; a course with one full group is not called full', () => {
  const MONDAY = '2027-01-11', full = {notes: ['The group is currently full for the 2026-2027 season and registrations are closed.']};
  const offered = record => { const S = loadStack({today: MONDAY, nowHm: '08:00'}), i = S.records.findIndex(a => a.id === record.id);
    const C = S.K.create({activities: S.records.map((a, n) => n === i ? record : a), venues: [], regions: S.regions, towns: S.window.CATALOG_TOWNS, coverage: S.window.CATALOG_COVERAGE, planning: S.P, clock: {today: () => MONDAY, nowHm: () => '08:00'}, t: S.t, holidays: S.window.MINITANDEM_HOLIDAYS, traits: S.window.MINITANDEM_TRAITS});
    return [...C.dayPicks(MONDAY, {limit: 400, only: () => true}).picks].some(p => p.card.id === record.id); };
  const base = {...stacks.en.byId.get('fsg-domdidier-parent'), status: 'active', days: [1], schedule: 'Mondays, 17:00 to 18:00.', scheduleValidThrough: '2027-06-30', price: 'CHF 10 per visit', priceKind: 'visit', amount: 10, notes: [], practical: {booking: {value: true}}};
  assert.equal(P.access({...base, practical: {booking: {value: true}, warnings: ['No places available for the current season']}}), 'full', 'said in the warnings only');
  assert.equal(offered(base), true, 'the same group with places is offered'); assert.equal(offered({...base, ...full}), false, 'full: not today');
  for (const text of ['At the time of checking, MINIS 2 was full; the other two groups still had places.', 'The MINIS 2 group is full.', 'If the group is full, ask for a waiting list.'])
    assert.equal(P.access(like('firstflow-meyriez-2026', null, {notes: [text]})), 'course', text);
  assert.equal(P.access(stacks.en.byId.get('firstflow-meyriez-2026')), 'course', 'the card as it is');
});

test('early swimming in Murten on Tuesday: the hours that are not open to everyone are told apart by day', () => {
  const a = like('murten-family-pool', null, {schedule: 'Indoor pool: Monday 14:00-21:00; Tuesday 06:00-21:00 (entry between 06:00 and 08:00 only with a subscription or 12-entry card); Wednesday to Friday 09:30-21:00.'});
  assert.equal(P.entryRules(a).length, 1); assert.equal(P.entryRules(a)[0], 'Tuesday: entry between 06:00 and 08:00 only with a subscription or 12-entry card', 'the day and the rule, not the whole day');
  assert.equal(P.entryRules(a, '2027-01-05').length, 1, 'a Tuesday'); assert.equal(P.entryRules(a, '2027-01-06').length, 0, 'a Wednesday');
  assert.deepEqual([...P.entryRules({...a, english: a, schedule: 'Dienstag nur mit Abo'})], ['Dienstag nur mit Abo'], 'a translation with other parts is shown whole');
});

test('every active card says the same in the list, the card, the calendar file and the page, in three languages', () => {
  for (const lang of LANGS) {
    const {V, F, t, text, regions} = stacks[lang];
    for (const english of active) {
      const a = text.shown(english), access = P.access(english), label = `${lang} ${english.id}`;
      assert.equal(P.access(a), access, label + ': a translation does not change the rule');
      if (!access || stacks[lang].C.isOver(english)) continue;
      const row = plain(V.row(english)), detail = plain(V.detail(a)), page = placePage(english, regions, TODAY, lang, text);
      const mark = {book: 'row.book', trial: 'row.trial', course: a.practical?.commitment?.value === true ? 'row.term' : 'row.course', full: 'row.full', free: 'row.noBooking', ask: 'ask.booking'}[access];
      // A stated deadline says that one has to book: its mark stands in the place of "Book ahead", beside any other mark.
      const {C} = stacks[lang], due = P.bookingDeadline(english), day = C.upcoming(english)[0]?.date;
      if (due) {
        const said = C.deadlinePassed(english) ? t('row.deadlinePassed') : C.dayTooLate(english, day) ? t('row.lateFor', {date: F.shortDate(day)})
          : due.date ? t('row.registerBy', {date: F.dateLabel(due.date)}) : t('row.registerAhead', {n: due.hours});
        assert.ok(row.includes(esc(said)), `${label}: the deadline in the list`);
      }
      if (due && access === 'book') assert.ok(!row.includes(esc(t(mark))), label + ': the deadline replaces the general mark');
      else assert.ok(row.includes(esc(t(mark))), `${label}: ${access} in the list`);
      assert.ok(page.includes(esc(F.accessText(a))), label + ': the page');
      // Once on the first screen: as the notice's title or as the row "Booking"; the whole sentence stands with the dates and the practical facts.
      const first = plain(V.detail(a).split('<dl class="kv kv-more">')[0]), groupsFull = Boolean(P.groupFull(a)), byTrial = P.trialCount(a);
      const says = {free: ['row.noBooking'], trial: [byTrial ? 'first.trials' : 'first.trialsSome'], book: ['first.book', 'row.book'], course: ['first.course', 'row.course'], full: ['first.full', 'row.full'], ask: ['first.ask', 'first.open']}[access];
      // A group held back for its enrolment or membership names that instead of the general title.
      const gate = ['book', 'ask'].includes(access) ? P.enrolmentGate(english) : '';
      if (gate) says[0] = 'first.' + gate;
      if (!(access === 'course' && groupsFull)) assert.ok(says.some(key => first.includes(esc(t(key, {n: byTrial})))), `${label}: ${access} on the first screen`);
      else if (stacks[lang].C.closedToday(english)) {
        assert.ok(first.includes(esc(t('card.todayClosed'))), label + ': closure takes precedence');
        assert.ok(first.includes(esc(t('row.course'))), label + ': still says to ask for a course place');
      } else assert.ok(first.includes(esc(t('first.places'))), label + ': which places to check');
      if (access !== 'free') assert.ok(!first.includes(esc(t('row.noBooking'))), label + ': no invented "no booking"');
      for (const rule of P.entryRules(a)) assert.ok(detail.includes(esc(F.ruleText(rule))), label + ': the special hours in the card');
    }
  }
});

test('Murten says each condition once above the details, and the first line is what to do', () => {
  const rule = 'Tuesday early swimming (06:00-08:00) is open only with a subscription or 12-entry card.';
  const a = like('murten-family-pool', null, {notes: [rule, 'The water must be left 20 minutes before closing.'], schedule: 'Monday 14:00-21:00; Tuesday 06:00-21:00 (entry between 06:00 and 08:00 only with a subscription or 12-entry card)'});
  a.practical.warnings = ['The depth of the play pool and the ticket for a child under six are not stated.'];
  const {V, F, t} = stacks.en, html = plain(V.detail(a)), top = html.slice(0, html.indexOf(t('fact.age'))), rows = html.slice(top.length, html.indexOf(t('fact.address')));
  assert.ok(top.indexOf(t('first.ask')) > 0 && top.indexOf(t('first.ask')) < top.indexOf('Tuesday'), 'what to do comes first');
  assert.equal(top.split('only with a subscription').length, 2, 'the Tuesday rule once at the top'); assert.ok(!html.includes(rule), 'and not again as a note');
  assert.ok(html.includes('The water must be left'), 'another note stays'); assert.ok(!top.includes(t('warning.priceUnclear')), 'the price is spoken of in its own row'); assert.ok(rows.split(t('warning.priceUnclear')).length <= 2, 'once');
});

test('an age rule that is known is not called unknown: the rule itself stands in the row of the age', () => {
  // Châtel-St-Denis: no minimum age is published, but children under 7 come only with someone aged 16 or over.
  for (const [lang, rule] of [['en', /under 7/], ['de', /unter 7/], ['fr', /moins de 7/]]) {
    const {V, text, byId} = stacks[lang], row = plain(V.detail(text.shown(byId.get('piscine-chatel'))).match(/<div class="kv-r">.*?<\/div>/s)[0]);
    assert.ok(row.includes(stacks[lang].t('fact.age')), lang + ': the first row is the age'); assert.match(row, rule, lang + ': the known rule in it'); assert.ok(!row.includes(stacks[lang].t('tile.unknown')), lang + ': not called unpublished');
  }
});

test('a fee for the year or the season stays in the card, the plan and the page whatever the booking rule becomes', () => {
  for (const id of ['danse-turin', 'elki-giffers', 'fsg-domdidier-parent', 'bewegungsinsel']) for (const booking of [null, true, false]) {
    const a = like(id, booking, {priceKind: 'year'});
    for (const lang of LANGS) assert.ok(stacks[lang].F.accessText(a).includes(stacks[lang].t('admission.year')), `${lang} ${id} ${booking}`);
    // On the card the row of the price says it, once; a short text that says it itself takes the place of the row's own words.
    const own = /year|season/i.test(JSON.stringify(stacks.en.window.MINITANDEM_SUMMARIES[id] ?? '')), html = plain(stacks.en.V.detail(a));
    assert.ok(html.split(stacks.en.t('price.year')).length === 2 || own && /year|season/i.test(html), `${id} ${booking}: once in the card`);
    assert.ok(html.split(stacks.en.t('admission.year')).length <= 2, `${id} ${booking}: the advice no more than once`);
  }
  assert.ok(!stacks.en.F.accessText(like('piscine-chatel', null)).includes(stacks.en.t('admission.year')), 'an optional pass is not a season to buy');
});

test('"No booking" finds only places whose page says so, never a course, a silent card or a full group', () => {
  const {state} = stacks.en; state.f.preset = 'walkin'; const found = list(); state.f.preset = '';
  assert.ok(found.length > 10);
  for (const a of found) { assert.equal(a.practical.booking.value, false, a.id); assert.ok(['free', 'trial'].includes(P.access(a)), a.id); }
});

test('a card that says registration is needed carries the fact, not only the sentence', () => {
  // A sentence in a note reaches neither the list nor the filter. These wait for a check of their source (corrections of 28 December 2026).
  const WAITING = new Set(['danse-turin', 'fsg-domdidier-parent', 'jolimont', 'krabbel-kerzers', 'elki-schmitten-treff', 'maison-petits-villarlod']);
  const SAYS = /\b(?:registration|enrolment|booking) (?:is |are )?(?:required|needed|compulsory|binding|confirmed by|becomes effective)\b|\b(?:must|has to|have to) (?:register|be registered|be booked)\b|\bby registration only\b/i;
  const missing = active.filter(a => a.format !== 'self' && typeof a.practical?.booking?.value !== 'boolean')
    .filter(a => [a.schedule, a.price, a.intro, a.practical?.booking?.text, ...a.notes, ...(a.practical?.warnings || [])].some(text => String(text ?? '').split(/(?<=[.;]) /).some(part => SAYS.test(part) && !/\bwhether\b|\bnot (?:stated|published)\b/i.test(part)))).map(a => a.id).filter(id => !WAITING.has(id));
  assert.deepEqual([...missing], []);
});

test('trial lessons without booking are said as that: in the row, the card, the plan and the page, never as "No booking"', () => {
  const SAYS = {en: [/Trial without booking, then sign up/, /Only the trial lessons need no booking/], de: [/Schnuppern ohne Anmeldung, dann anmelden/, /Nur die Schnupperstunden gehen ohne Anmeldung/], fr: [/Essai sans inscription, puis inscription/, /Seuls les cours d’essai sont sans inscription/]};
  const booking = {value: false, text: 'No advance registration is described for the first three trial lessons; families just turn up with gym clothes. Registration through the online form follows after the three trial lessons.'};
  const fsg = like('fsg-chatel-parent-remaufens', false); fsg.practical = {...fsg.practical, booking: {...fsg.practical.booking, ...booking}, trial: {value: true, text: 'Three trial sessions before final registration'}};
  assert.equal(P.access(fsg), 'trial'); assert.deepEqual([...P.terms(fsg)], [booking.text]);
  // A trial that is only free of charge is another matter: these groups need no registration at all.
  for (const id of ['krabbel-wuennewil', 'krabbel-flamatt']) assert.equal(P.access(stacks.en.byId.get(id)), 'free', id);
  for (const lang of LANGS) {
    const S = stacks[lang], a = S.byId.get('fsg-chatel-parent-remaufens');
    if (P.access(a) !== 'trial') assert.fail('the card no longer says that only the trial lessons need no booking');
    const [row, rule] = SAYS[lang], shown = S.text.shown(a), card = plain(S.V.detail(shown));
    assert.match(plain(S.V.row(a)), row, lang); assert.match(S.F.accessText(a), rule, lang);
    assert.ok(card.includes(esc(S.t('first.trials', {n: 3}))) && card.includes(esc(S.t('first.trialsThen'))), lang + ': three trial lessons, then sign up'); assert.ok(!card.includes(esc(S.t('row.noBooking'))), lang);
    assert.equal(card.split(esc(shown.practical.booking.text)).length, 2, lang + ': the condition stands once'); const html = S.V.detail(shown); assert.ok(html.indexOf(esc(shown.practical.booking.text)) < html.indexOf(esc(S.t('card.reportError'))), lang + ': before the details');
  }
});

test('what a family agrees to by signing up stands on the first screen: certificate, payment ahead, no refund, renewal', () => {
  for (const lang of LANGS) {
    const S = stacks[lang], a = S.byId.get('billens-kids-natation'), shown = S.text.shown(a), card = plain(S.V.detail(shown)), terms = P.terms(shown);
    assert.equal(terms.length, 2, lang); assert.match(terms.join(' '), {en: /certificate.*in advance.*renews/, de: /Zeugnis|Attest/, fr: /certificat/}[lang]);
    const first = plain(S.V.detail(shown).split('<details')[0]); for (const key of ['certificate', 'advance', 'refund', 'renew']) assert.ok(first.toLowerCase().includes(esc(S.t('terms.' + key)).toLowerCase()), `${lang}: ${key}`);
    for (const text of terms) { assert.ok(card.includes(esc(text)) && card.indexOf(esc(text)) < card.indexOf(esc(S.t('card.reportError'))), `${lang}: ${text}`); assert.equal(card.split(esc(text)).length, 2, lang + ': said once'); }
    assert.ok(plain(S.V.row(a)).includes(S.t('row.term')), lang); assert.ok(first.includes(esc(S.t('price.lessonBound'))) && card.includes(esc(S.t('fact.price.lessonBound'))), lang + ': one lesson, in the row and under the costs'); assert.ok(first.includes(esc(S.t('price.sessions', {price: S.F.francs(50), n: 3}))), lang + ': the trial and its price');
    assert.ok(![S.t('fact.price.course'), S.t('fact.price.period'), S.t('cost.askTrial')].some(text => card.includes(esc(text))), lang + ': never the sum of a course, and the published trial is not asked for');
    assert.match(shown.price, /CHF 23.*15.*3 .*CHF 50/, lang); assert.ok(card.includes(esc(shown.price)) && card.includes(esc(shown.practical.trial.text)), lang + ': the trial block');
  }
});

test('one full age group does not make the course full, and the button leads to the page where a group is chosen', () => {
  const baby = notes => like('baby-bade-murten', null, {min: null, max: 5, priceKind: 'course', notes: [notes]});
  assert.equal(P.access(baby('When checked, the group was full.')), 'course'); assert.equal(P.access(baby('The group is full for 4–12 months; other ages had places when checked.')), 'course');
  assert.equal(P.access(baby('The course is fully booked.')), 'full');
  assert.equal(stacks.en.V.organiserURL(stacks.en.byId.get('baby-bade-murten')), 'https://www.schwimmbad-murten.ch/de/baby-badeplausch-mit-eltern');
});

test('the unit of a course price and the duty to buy more than one lesson are two facts', () => {
  const UNITS = {
    lesson: ['CHF 23 per 15-minute Motricité lesson, billed per mid-semester period and payable in advance; pool entry included. Trial: 3 lessons for CHF 50, payable in advance.', 'CHF 23 per Motricité session (15 minutes), entry for the adult and child included; 3 trial sessions CHF 50.', 'CHF 50 / 50 minutes', 'CHF 20 per lesson'],
    course: ['CHF 560 / 14 lessons', 'CHF 375 / 15 sessions of 30 minutes', "CHF 30 per course (includes a small z'Vieri)", 'CHF 324.00 for a 12-lesson course (Flottabilité & motricité); free trial lesson', 'CHF 90.- for the one-day course (2 lessons in a row, 100 min)', 'CHF 198.00 per course (11 sessions) on the current listing.', 'CHF 273 for 7 sessions; pool entry included'],
    period: ['CHF 220 / semester', 'CHF 280 per person per semester for 12 lessons of 45 minutes', 'CHF 120 per month for one 3h30 morning workshop a week', 'CHF 147 per billing cycle (billed every two months) for the 45-minute weekly parent–child class', "CHF 245.00 per child per quarter, including z'Nüni and one lunch a month (CHF 980.00 per year)"],
    '': ['Price not published', 'CHF 100'],
  };
  for (const [unit, prices] of Object.entries(UNITS)) for (const price of prices) assert.equal(P.priceUnit({price}), unit, price);
  const {F, t} = stacks.en, lesson = value => F.courseText({price: 'CHF 23 per session', practical: {commitment: {value}}});
  assert.deepEqual([true, false, null].map(lesson), ['lessonBound', 'lessonSingle', 'lesson'].map(k => t('fact.price.' + k)));
  assert.equal(F.courseText({price: 'CHF 100', practical: {}}), t('fact.price.unclear'));
  // No course card of the catalogue is left without a unit, and each one says the same unit in every language.
  for (const a of active.filter(a => a.priceKind === 'course')) {
    assert.notEqual(P.priceUnit(a), '', a.id + ': ' + a.price);
    for (const lang of LANGS) { const S = stacks[lang], shown = S.text.shown(a); assert.equal(P.priceUnit(shown), P.priceUnit(a), `${lang} ${a.id}`); if (!S.window.MINITANDEM_SUMMARIES[a.id]) assert.ok(plain(S.V.detail(shown)).includes(esc(S.F.courseText(shown))), `${lang} ${a.id}`); }
  }
  assert.match(F.yearText(stacks.en.byId.get('bruenisried-forest-playgroup')), /billing period/);
});

test('terms said once: a warning or a note that repeats them is not shown again, one that adds something stays', () => {
  const a = like('billens-kids-natation', true, {notes: ['Cancellation must be made at least 4 lessons before the next billing.', 'This is a separate provider from Aquaçasert at the same pool. The rates are not interchangeable.']});
  a.practical = {...a.practical, booking: {value: true, text: "Enrolment is required: a medical certificate from the child's paediatrician must be shown when registering. Enrolment renews automatically from period to period unless stated otherwise."},
    commitment: {value: true, text: 'Courses are billed per period, payable in advance and non-refundable. Enrolment renews automatically from period to period unless the operator is told otherwise; cancellation at least 4 lessons before the next billing.'}};
  assert.deepEqual([...P.terms(a)], ["Enrolment is required: a medical certificate from the child's paediatrician must be shown when registering.", a.practical.commitment.text]);
  assert.ok(P.repeatsTerms(a, "A medical certificate from the child's paediatrician must be presented at registration.")); assert.ok(P.repeatsTerms(a, a.notes[0])); assert.ok(!P.repeatsTerms(a, a.notes[1]));
  // Another number or a "not" is another condition.
  assert.ok(!P.repeatsTerms(a, 'Cancellation must be made at least 6 lessons before the next billing.')); assert.ok(!P.repeatsTerms(a, 'Enrolment does not renew automatically from period to period.'));
  for (const lang of LANGS) for (const english of active.filter(a => P.terms(a).length > 1)) { const shown = stacks[lang].text.shown(english); assert.equal(P.terms(shown).length, P.terms(english).length, `${lang} ${english.id}`); }
});

test('First Flow in Meyriez distinguishes the course dates, commitment and a waitlist for one group', () => {
  const id = 'firstflow-meyriez-2026';
  for (const lang of LANGS) {
    const S = loadStack({today:'2027-01-04', nowHm:'08:00', lang, summaries:true});
    const course = S.byId.get(id), shown = languageLayer(lang).cards(S.records).shown(course);
    const first = plain(S.V.detail(shown).split('<dl class="kv kv-more">')[0]);
    assert.equal(course.contacts[0].name, 'First Flow');
    assert.equal(course.practical.booking.value, true);
    assert.equal(course.practical.commitment.value, true);
    assert.equal(S.P.access(course), 'course');
    assert.ok(first.includes(esc(S.t('first.places'))), lang);
    assert.match(first, /312/);
    assert.match(plain(S.V.detail(shown)), /waitlist|waiting list|Warteliste|liste d.attente/i);
    assert.equal(S.C.repeatsOn(course, '2026-12-28'), false);
    for (let i=0; i<8; i++) {
      const day = new Date(Date.UTC(2027, 0, 4 + 7*i)).toISOString().slice(0,10);
      assert.equal(S.C.repeatsOn(course, day), true, day);
    }
    assert.equal(S.C.repeatsOn(course, '2027-01-05'), false);
    assert.equal(S.C.repeatsOn(course, '2027-03-01'), false);
  }
});
