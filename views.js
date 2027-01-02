/* Markup of the interface: list rows, the filter panel, the week view, the card page, the saved view and the dialogs. Every function returns an
   HTML string built from card content (escaped) and words from the dictionaries (through t). No DOM access, no events:
   app.js puts the markup into the page and wires it. ctx = {t, C, P, X, F, store, state, shown, inEnglish, lang} (see app.js): shown(card) is the
   card as the visitor reads it (its German or French translation where one is current), inEnglish(card) says that a card falls back to English.
   Logic, links to maps and the comparison of saved cards keep the English card. */
(() => {
  'use strict';
  const NBSP = String.fromCharCode(160);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const svg = (size, body, extra = '') => `<svg ${extra} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICON = {
    search: size => svg(size, '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', 'class="si"'),
    x: size => svg(size, '<path d="M6 6l12 12M18 6L6 18"/>'),
    sliders: size => svg(size, '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
    chev: size => svg(size, '<path d="M9 6l6 6-6 6"/>', 'class="chev"'),
    tick: size => svg(size, '<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'class="tick"'),
    back: size => svg(size, '<path d="M15 6l-6 6 6 6"/>'),
    out: size => svg(size, '<path d="M7 17L17 7M8.5 7H17v8.5"/>'),
    up: size => svg(size, '<path d="M12 19V6M6.5 11.5L12 6l5.5 5.5"/>'),
    bookmark: size => svg(size, '<path d="M7 4h10v16l-5-3.5L7 20z"/>'),
    bookmarkOn: size => svg(size, '<path d="M7 4h10v16l-5-3.5L7 20z" fill="currentColor"/>'),
    link: size => svg(size, '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    plus: size => svg(size, '<path d="M12 5v14M5 12h14"/>'),
    calPlus: size => svg(size, '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M12 13v5M9.5 15.5h5"/>'),
    download: size => svg(size, '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
    upload: size => svg(size, '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>'),
    copy: size => svg(size, '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>'),
    pencil: size => svg(size, '<path d="M4 20l4-1 11-11-3-3L5 16z"/>'),
    flag: size => svg(size, '<path d="M6 21V4M6 5h11l-2 4 2 4H6"/>'),
    share: size => svg(size, '<circle cx="6" cy="12" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8 11l8-4M8 13l8 4"/>'),
    pin: size => svg(size, '<path d="M12 21s6-5.5 6-11a6 6 0 0 0-12 0c0 5.5 6 11 6 11z"/><circle cx="12" cy="10" r="2.2"/>'),
    route: size => svg(size, '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6"/>'),
    phone: size => svg(size, '<path d="M6 4h3l2 5-2 1.5a11 11 0 0 0 5 5L15.500 13.500 20 15v3a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z"/>'),
    mail: size => svg(size, '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
    check: size => svg(size, '<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    refresh: size => svg(size, '<path d="M20 11a8 8 0 0 0-14-4M4 5v4h4M4 13a8 8 0 0 0 14 4M20 19v-4h-4"/>'),
    info: size => svg(size, '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V13M12 16.5v.1"/>'),
    umbrella: size => svg(size, '<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v6a2 2 0 0 0 4 0"/>'),
    face: size => svg(size, '<circle cx="12" cy="12" r="8.5"/><path d="M9 10.5h.01M15 10.5h.01M9 14.5q3 3 6 0"/>'),
    grid: size => svg(size, '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>'),
    people: size => svg(size, '<circle cx="8.5" cy="8" r="3"/><path d="M2.5 19v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1"/><circle cx="17" cy="8.5" r="2.3"/><path d="M17 13.2a4.5 4.5 0 0 1 4.5 4.5V19"/>'),
    ticket: size => svg(size, '<path d="M5 6.5h14a2 2 0 0 1 2 2v1.3a2.3 2.3 0 0 0 0 4.400v1.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.3a2.3 2.3 0 0 0 0-4.400V8.5a2 2 0 0 1 2-2z"/>'),
    calendar: size => svg(size, '<rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M8 13.7h.01M12 13.7h.01M16 13.7h.01M8 17.2h.01M12 17.2h.01M16 17.2h.01"/>'),
    booked: size => svg(size, '<rect x="4" y="4" width="16" height="17" rx="3"/><path d="M9 3v3M15 3v3M8.5 13.5l2.5 2.5 4.5-5"/>'),
    tryout: size => svg(size, '<path d="M12 3.5l2.5 5.3 5.800.7-4.3 4 1.2 5.7-5.2-2.900-5.2 2.900 1.2-5.7-4.3-4 5.800-.7z"/>'),
    paper: size => svg(size, '<path d="M6 3h8l4.5 4.5V21H6z"/><path d="M14 3v5h4.5M9 13h6M9 17h6"/>'),
    paw: size => svg(size, '<path d="M12 12.5c-2.7 0-5 2.600-5 4.800 0 1.5 1 2.400 2.400 2.400 1 0 1.7-.5 2.600-.5s1.600.5 2.600.5c1.400 0 2.400-.9 2.400-2.400 0-2.2-2.3-4.800-5-4.800z"/><circle cx="9" cy="6.5" r="1.7"/><circle cx="15" cy="6.5" r="1.7"/><circle cx="5" cy="11" r="1.600"/><circle cx="19" cy="11" r="1.600"/>'),
    notice: size => svg(size, '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5M12 7.6v.1"/>'),
    pushchair: size => svg(size, '<path d="M12 4v7h8.5a8.5 8.5 0 0 0-8.5-7z"/><path d="M12 11H6.5L5 6.5H2.5M6.5 11c.4 3.2 2.6 5 5.5 5h3c3 0 5.1-1.8 5.5-5"/><circle cx="9.5" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>'),
    bubble: size => svg(size, '<path d="M12 4c5 0 9 3.3 9 7.5S17 19 12 19c-1 0-2-.1-2.9-.4L4.5 20.5l1-3.7C3.9 15.4 3 13.5 3 11.5 3 7.3 7 4 12 4z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>'),
    speech: size => svg(size, '<path d="M4 5h16v11H11l-5 4v-4H4z"/><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01"/>'),
    lines: size => svg(size, '<path d="M5 7h14M5 12h10M5 17h6"/>')
  };
  // The category icon of a row (category-icons.js, in the chosen variant). aria-hidden: the word is written next to it.
  const categoryIcon = (category, size) => `<span class="cat-icon" aria-hidden="true">${window.MinitandemCategoryIcons ? window.MinitandemCategoryIcons.svg(category, undefined, size) : ''}</span>`;
  const skyIcon = (kind, size) => window.MinitandemCategoryIcons?.sky?.(kind, size) || '';

  // The practical facts in the order the card shows them. The translation of the cards (catalogue-i18n.js, and the translation pipeline,
  // which reads this line) uses the same order.
  const PRACTICAL_ORDER = ['indoor', 'playArea', 'changing', 'toilet', 'feeding', 'access', 'parking', 'booking', 'deadline', 'singleVisit', 'checkPlaces', 'observe','duration', 'commitment', 'groupSize', 'leader', 'trial', 'leave', 'standardGerman', 'costNote'];
  // A finding of the research has a short heading ("Team", "Payment terms"). A few are headed by the name of a card field instead
  // ("parentDetails", "practical.playArea"), which is code, not a word for parents: fieldLabel gives the key of the interface's own label
  // for that field ('' for any other heading). The card page and research.md (build.mjs) use it.
  const FIELD_LABELS = {intro: 'card.about', parentDetails: 'fact.parent', age: 'fact.age', schedule: 'fact.schedule', price: 'fact.price', address: 'fact.address',
    languages: 'fact.languages', format: 'fact.format', events: 'dates.title', notes: 'card.goodToKnow',
    ...Object.fromEntries([...PRACTICAL_ORDER, 'warnings'].map(key => ['practical.' + key, 'practical.' + key]))};
  const fieldLabel = field => typeof field === 'string' && Object.hasOwn(FIELD_LABELS, field) ? FIELD_LABELS[field] : '';

  function create(ctx) {
    const {t, C, P, X, F, store} = ctx;
    // The card as the visitor reads it today: in the chosen language, without the notices that are over (planning.js current).
    // One result per card and day, so that a card keeps its identity between calls.
    const fresh = new WeakMap();
    const shown = a => {
      const card = ctx.shown && a ? ctx.shown(a) : a;
      if (!card) return card;
      const day = C.today(), hit = fresh.get(card);
      if (hit?.day === day) return hit.card;
      const out = P.current(card, day);
      fresh.set(card, {day, card: out});
      return out;
    }, en = a => a.english || a;
    const age = () => store.personal.age;
    const state = () => ctx.state();
    const nm = s => esc(s).replace(/ · /g, NBSP + '· ');
    const personal = () => store.personal;
    const tick = size => ICON.tick(size);
    const keyed = (prefix, value) => t(prefix + '.' + (value === '' || value === undefined ? 'none' : value));
    // Where a link of a card leads now (data-links.js): the page itself, the page of the same publisher that took its place, or '' when the
    // page is gone. A dead page is named without a link, never hidden: the fact came from there.
    const goneSince = url => (window.MINITANDEM_LINKS || {})[url]?.gone || '';
    const liveURL = url => { const known = (window.MINITANDEM_LINKS || {})[url]; return known?.instead || (known?.gone ? '' : url); };
    // noteLang: the language of the "page is gone" note where it stands inside text of another language.
    const link = (address, label, cls = '', noteLang = '') => {
      if (!/^https:\/\//i.test(address)) return '';
      const url = liveURL(address);
      return url ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `<span class="gone">${label.replace(/<svg[\s\S]*?<\/svg>/g, '')} <span class="np"${noteLang ? ` lang="${esc(noteLang)}"` : ''}>(${esc(t('link.gone', {date: F.dateLabel(goneSince(address))}))})</span></span>`;
    };
    // '+41 (0)26 …' and '(+41) 026 …' keep the trunk zero in print; the dialled number drops it.
    const phoneHref = phone => 'tel:' + phone.replace(/[^+\d]/g, '').replace(/^0(?=\d{9}$)/, '+41').replace(/^\+410(?=\d{9}$)/, '+41');
    /* The calendar subscription: the service writes the dated sessions of the cards named in the address (calendar-feed.mjs). Offered only
       in a build whose service answers it (features.mjs calendarFeed); a static copy of the site has no API. */
    const feedOn = () => window.MINITANDEM_FEATURES?.calendarFeed === true;
    const MAX_FEED_IDS = 60;
    const datedAhead = a => Boolean(a) && !C.isArchive(a) && C.upcoming(a).length > 0;
    // The saved cards a subscription link names: all open ones, so that dates published later arrive by themselves; cards with dates
    // ahead go first when there are more than the feed takes. Sorted, so that the same list always gives the same address.
    function calendarIds() {
      const cards = personal().favorites.map(id => C.byId.get(id)).filter(a => a && !C.isArchive(a));
      return [...cards.filter(datedAhead), ...cards.filter(a => !datedAhead(a))].slice(0, MAX_FEED_IDS).map(a => a.id).sort();
    }
    function feedLinks(ids) {
      const https = (ctx.origin || '') + '/api/v1/calendar.ics?ids=' + ids.join(',') + '&lang=' + (ctx.lang ? ctx.lang() : 'en');
      const webcal = https.replace(/^https?:/, 'webcal:');
      return {https, webcal, google: 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal)};
    }
    // Whether the saved list differs from the one of the last subscription link the visitor opened or copied (store.js loadCalendar).
    const calendarChanged = () => { const last = store.loadCalendar?.(); return Boolean(last) && last.slice().sort().join(',') !== calendarIds().join(','); };
    const statusClass = {active: 'good', check: 'check', future: 'later', closed: 'gone', excluded: 'gone'};
    const hashFor = (id, view = state().view) => {
      const p = new URLSearchParams({view});
      if (view === 'shared') p.set('list', state().sharedIds.join(','));
      if (view === 'venue') p.set('venue', state().venueId);
      // The Daycare tab: its map or the family's applications, and a place instead of an activity.
      if (view === 'childcare' && state().cview && state().cview !== 'list') p.set('show', state().cview);
      if (id) p.set(view === 'childcare' ? 'place' : 'activity', id);
      return '#' + p.toString();
    };
    const warningText = w => w.code ? t('warning.' + w.code, w.date ? {date: F.dateLabel(w.date)} : {}) : w.text;
    // Hours without session dates that are confirmed only up to a day: what comes after is open, not over. How one gets in still counts then.
    const hoursRanOut = a => C.isOver(a) && !C.isArchive(a) && !a.events.length && Boolean(a.scheduleValidThrough), gone = a => C.isOver(a) && !hoursRanOut(a);
    // A row has room for the first part of a schedule only. When the text goes on with more days or times, the line says so, so that
    // "Mon 14:00–21:00" never reads as the whole opening hours. The English schedule decides (a translated card keeps it in a.english);
    // a translation without a ";" is shown whole.
    const moreHours = a => String(a.schedule).includes(';') && window.MinitandemCatalogue.moreTimes(en(a).schedule);
    // The hours that hold now, when the schedule has others for another time of the year ("Sat–Sun 13:30–17:00"), with the days whose hours
    // the text leaves open ("Tue–Fri 10:00–17:00 · Sat–Mon: hours to check"); '' when the text stands.
    const dayList = days => days.reduce((runs, day) => { const last = runs[runs.length - 1]; if (last && last[1] % 7 === day - 1) last[1] = day; else runs.push([day, day]); return runs; }, [])
      .map(([from, to]) => from === to ? t('weekday.' + from) : t('weekday.' + from) + (to === from % 7 + 1 ? ', ' : '–') + t('weekday.' + to)).join(', ');
    const seasonLine = a => (C.seasonHours(a) || []).map(({days, slot}) => slot ? `${dayList(days)} ${slot}` : t('time.unsure', {days: dayList(days)})).join(' · ');
    const hoursLine = a => seasonLine(a) || F.first(a.schedule) + (moreHours(a) ? ' ' + t('time.more') : '');
    const placeLine = a => `${a.town} · ${ctx.C.regions[a.region]}`;
    // The plain page of a place in the interface language (places/<id>/, places/<id>/de/, places/<id>/fr/); the address scheme is i18n.js's.
    const plainPage = id => window.MinitandemI18n.plainPage(ctx.lang ? ctx.lang() : 'en', id);

    /* ---------- list ---------- */
    function fitMark(a) {
      const a0 = age();
      if (!Number.isFinite(a0) || !C.ageSure(a, a0)) return '';
      return ICON.tick(14) + `<span class="sr">${esc(t('fit.sr', {age: F.ageBare(a0)}))}</span>`;
    }
    // Straight-line distance from the point the visitor set ('' while none is set). To a checked address point when the card has
    // one, otherwise to its town centre, which the wording says.
    function distanceText(a) {
      const from = state().near;
      if (!from) return '';
      const d = C.distanceOf(a, from);
      if (!d) return t('near.unknown');
      if (d.exact) return t('near.km', {km: window.MinitandemCatalogue.roundKm(d.km)});
      return d.km < 1 ? t('near.townUnder1') : t('near.kmTown', {km: Math.round(d.km)});
    }
    // The date of the card's last check, and after P.STALE_CHECK_DAYS a hint to confirm with the organiser. No date on the card: nothing is shown.
    function checkedLine(a) {
      if (P.checkAge(a, C.today()) === null) return '';
      return `<p class="d-checked">${esc(t('card.checked', {date: F.dateLabel(a.checked)}))}</p>` + (P.checkStale(a, C.today()) ? `<p class="d-stale">${esc(t('card.checkedOld'))}</p>` : '');
    }
    // The marks of a phone row (and of the start screen): booking said as an action, and what is not published named once ("Ask: …").
    // The stated booking deadline or lead time in a few words, '' without one; once passed it says only that.
    function deadlineText(a) {
      const due = P.bookingDeadline(a);
      if (!due || C.isArchive(a) || C.isOver(a)) return '';
      // Rules by session have no one wording for the card (sessionText says them); only that all have passed.
      return C.deadlinePassed(a) ? t('row.deadlinePassed') : due.sessions ? '' : due.date? t('row.registerBy', {date: F.dateLabel(due.date)}) : t('row.registerAhead', {n: due.hours});
    }
    // date: the day the mark stands beside. When that day alone is past its lead time, it is named instead of the general rule.
    // What a rule by session says of one session (C.sessionRules), always with its day and start.
    const sessionText = r => {
      const at = {date: F.shortDate(r.date), start: r.start};
      if (r.late) return t('row.sessionLate', at);
      if (!r.stated) return t('row.sessionBook', at);
      if (r.hours) return t('row.sessionAhead', {...at, n: r.hours});
      return r.time ? t('row.sessionByTime', {...at, by: F.shortDate(r.by), time: r.time}) : t('row.sessionBy', {...at, by: F.shortDate(r.by)});
    };
    const sessionRules = (a, date, start) => C.isArchive(a) || C.isOver(a) ? [] : C.sessionRules(a, date, start);
    // The first-visit statements that stand against just turning up, as dictionary keys: {single, places}, '' without.
    const cautions = a => {
      const {singleVisit, trial, checkPlaces} = P.visitConditions(a), access = P.access(a), open = !C.isArchive(a) && !gone(a);
      return {single: open && singleVisit === false && !['course', 'full'].includes(access) ? (trial === true ? 'row.noSingleTrial' : 'row.noSingle') : '',
        places: open && checkPlaces === true && access !== 'full' ? 'row.checkPlaces' : ''};
    };
    const askSpan = text => `<span class="r-mark ask">${esc(text)}</span>`;
    // That one session can be had on its own, beside the booking mark and never in its place. Not for a course or a full group; where it
    // was only read from older wording, not against a year's fee either.
    const singleOffered = a => P.visitConditions(a).singleVisit === true && !C.isArchive(a) && !gone(a) && !['course', 'full'].includes(P.access(a))
      && !(P.byYear(a) && P.derivedConditions(a).includes('singleVisit'));
    const singleMark = a => singleOffered(a) ? `<span class="r-mark plain">${esc(t('row.singleVisit'))}</span>` : '';
    // start (week view): the one session of the row.
    function bookingMark(a, date = C.upcoming(a)[0]?.date, start = '') {
      const access = P.access(a), over = C.isOver(a), rules = sessionRules(a, date, start), rule = rules.length ? '' : deadlineText(a);
      const due = rule && !C.deadlinePassed(a) && C.dayTooLate(a, date) ? t('row.lateFor', {date: F.shortDate(date)}) : rule;
      const {single, places} = cautions(a);
      // The deadline says that one has to book: "Book ahead" beside it would repeat or contradict it. Where single visits are ruled out,
      // neither "No booking" nor "Book ahead" may stand for them; with a trial, the trial's own booking mark stays.
      const replaced = single === 'row.noSingle' || single && access === 'free' || (due || rules.length) && access === 'book';
      return (single ? askSpan(t(single)) : '') +
        (replaced ? '' : ['book', 'trial'].includes(access) || ['course', 'full'].includes(access) && !gone(a) ? askSpan(t('row.' + (access === 'course' && a.practical?.commitment?.value === true ? 'term' : access))) : access === 'free' && !over ? `<span class="r-mark ok">${esc(t('row.noBooking'))}</span>` : '') +
        (due ? askSpan(due) : '') + rules.map(r => askSpan(sessionText(r))).join('') +
        // A course mark already says to ask for a place; a second warning about places would only repeat it.
        (places && access !== 'course' ? askSpan(t(places)) : '') +
        (P.entryRules(a).length && !gone(a) ? askSpan(t('row.entryRule')) : '');
    }
    // table: a list row, which in the table layout has columns for age, price and times. There only the booking question is left to ask.
    function askMark(a, {noTimes = false, language = false, table = false} = {}) {
      const a0 = age(), fits = Number.isFinite(a0) && C.ageFit(a, a0) === true;
      const keys = [P.access(a) === 'ask' && !gone(a) ? 'booking' : '', F.bounds(a) || fits || P.ageRecommended(a) ? '' : 'age', F.noPrice(a) ? 'price' : '', noTimes ? 'times' : '', language && !a.languages.length ? 'language' : ''].filter(Boolean);
      const mark = (list, cls = '') => `<span class="r-mark ask${cls}">${esc(t('row.ask', {what: list.map(k => t('ask.' + k)).join(', ')}))}</span>`;
      if (!keys.length) return '';
      if (!table || keys.join() === 'booking') return mark(keys);
      return mark(keys, ' r-narrow') + (keys[0] === 'booking' ? mark(['booking'], ' r-desk') : '');
    }
    // A meet-up still listed as running whose details are due for a check: nobody should set out on the old hours alone.
    const scheduleMark = (a, status, when) => when === null && (C.requiresSessionDate(a) || status === 'check' && C.meets(a)) && !C.isOver(a) ? `<span class="r-mark ask">${esc(t('row.checkSchedule'))}</span>` : '';
    // A list row says each thing once. A price that is nothing but "free" and "no registration" drops the second half where the row's own
    // "no booking" mark says it; any other word in the price keeps the whole text, and "free" alone never adds the mark.
    const FREE_WALK_IN = /^((?:free(?: admission| entry| of charge)?|gratuit|entrée (?:libre|gratuite)|gratis|kostenlos|eintritt frei|freier eintritt|kostenloser eintritt)(?: \((?:gratuit|gratis)\))?)(?:,| and| et| und)? (?:no (?:registration|booking)(?: required| needed)?|without (?:registration|booking)|sans (?:inscription|réservation)(?: préalable)?|ohne (?:voranmeldung|anmeldung|reservation)|keine (?:anmeldung|reservation) (?:nötig|erforderlich))\.?$/i;
    const priceBeside = (text, marks) => marks.includes(`<span class="r-mark ok">${esc(t('row.noBooking'))}</span>`) ? String(text).replace(FREE_WALK_IN, '$1') : text;
    // The town is already in a name that ends in " · <town>".
    const townInName = a => { const parts = String(a.name).split(' · '); return parts.length > 1 && parts.at(-1).trim() === a.town; };
    // A row of the list. opts (week view): time is a session's time, shown first; lead is a bold first part of the date line
    // ("Regular, confirm holidays", "Hours"), when replaces the rest of it; holiday ('school' or 'public', C.holidayMark) ends that line
    // with a mark that the day may differ. Card text that falls back to English carries lang="en".
    function row(card, {time = '', lead = '', when = null, holiday = '', date, start, wrap = false} = {}) {
      const a = shown(card), status = C.statusOf(a, age()), upcoming = C.upcoming(a), next = F.nextText(a, upcoming, C.past(a));
      const saved = personal().favorites.includes(a.id), dist = distanceText(a), en = ctx.inEnglish?.(a) ? ' lang="en"' : '';
      // The age slot holds an age: without a published bound it says so (or that the chosen age fits, "from birth" for example); the card
      // page keeps the organiser's wording.
      const a0 = age(), fits = Number.isFinite(a0) && C.ageFit(a, a0) === true;
      const rec = P.ageRecommended(a), ageText = F.bounds(a) ? F.ageShort(a) : rec ? t('age.recommended', rec) : fits && C.ageSure(a, a0) ? t('fit.yes', {age: F.ageBare(a0)}) : t('age.notPublished');
      const ageMark = F.bounds(a) || rec ? fitMark(a) : fits && C.ageSure(a, a0) ? ICON.tick(14) : '';
      // The table's "Next date" column needs no "Next:" before each date; the phone line keeps it.
      const season = when === null && !next && seasonLine(a), more = when === null && !next && !season && moreHours(a);
      // The phone row prints what is known. What is not published is named once, in the "Ask" mark; booking is said as an action.
      const noSchedule = when === null && !upcoming.length && !next && /not published|to be confirmed/i.test(F.first((a.english || a).schedule));
      // Closed today is said in the same place: as a mark on a phone, before the hours in the table.
      // A dated closure after the confirmed hours ran out is said first, and the hours stay marked as unconfirmed.
      const ended = [when === null && C.closedToday?.(card) ? esc(t('row.closedToday')) : '', C.isOver(a) && !C.isArchive(a) && !C.past(a).length ? esc(t('row.ended', {date: F.shortDate(a.scheduleValidThrough)})) : ''].filter(Boolean).join('. ');
      const marks = scheduleMark(a, status, when) + (ended ? `<span class="r-narrow"><span class="r-mark ask">${ended}</span></span>` : '') + weightMark(a) + bookingMark(a, date, start) + singleMark(a) + askMark(a, {noTimes: noSchedule, table: true});
      const whenHtml = when !== null ? (lead ? `<b>${esc(lead)}</b>${when ? ' · ' : ''}` : '') + `<span${en}>${esc(when)}</span>` + (holiday ? holidayMark(holiday) : '')
        : upcoming.length ? `<span class="w-full">${esc(next)}</span><span class="w-short">${esc(F.nextShort(upcoming))}</span>`
        // Only the date is left to say; the card's page has the whole sentence, whose end, the date, a phone row would cut off.
        // In its own colour (r-old), so that a row whose dates are over is not read as one that is on today.
        : next ? `<span class="r-old">${esc(t('row.lastDate', {date: F.shortDate(C.past(a).at(-1).date)}))}</span>` : season ? esc(season) : `<span${en}>${esc(F.first(a.schedule))}</span>` + (more ? ' ' + esc(t('time.more')) : '');
      // With short fields, the row says what the activity is, then the place, then the known facts; the week view keeps its time line.
      const S = when === null && summaryFor(a);
      if (S) {
        const place = String(a.name).split(' · ')[0], ok = C.ageSure(a, age());
        // The checked fact decides; the short text's own word is used only where the card has nothing to settle.
        const act = P.access(a) || cautions(a).single || cautions(a).places ? bookingMark(a) :S.action === 'book' ? `<span class="r-mark ask">${esc(t('row.book'))}</span>` : S.action === 'go' ? `<span class="r-mark ok">${esc(t('row.noBooking'))}</span>` : '';
        const unknown = [P.access(a) === 'ask' && !gone(a) ? 'booking' : '', S.age ? '' : 'age', S.price ? '' : 'price', S.when ? '' : 'times'].filter(Boolean).map(k => t('ask.' + k));
        // Every published date is over: said before the short fields, whose times would otherwise read as current.
        const over = !upcoming.length && C.isOver(a) && C.past(a).length ? `<span class="r-mark r-old">${esc(t('row.lastDate', {date: F.shortDate(C.past(a).at(-1).date)}))}</span>` : '';
        const chips = [S.age ? `<span class="r-mark ${ok ? 'ok' : 'plain'}">${ok ? ICON.tick(14) + ' ' : ''}${esc(S.age)}</span>` : '', weightMark(a), scheduleMark(a, status, when), S.when ? `<span class="r-mark plain">${esc(S.when)}</span>` : '',
          S.price ? `<span class="r-mark plain">${esc(priceBeside(S.price, over ? '' : act))}</span>` : ''].join('');
        return `<li><a class="row has-summary c-${esc(a.category)}" href="${esc(hashFor(a.id))}" data-id="${esc(a.id)}">` + categoryIcon(a.category) +
          `<span class="r-main"><span class="r-name"><span>${esc(S.kind)}</span>${saved ? `<span class="r-saved" title="${esc(t('row.saved'))}">${ICON.bookmarkOn(14)}<span class="sr">${esc(t('row.saved'))}</span></span>` : ''}</span>` +
          `<span class="r-cat"><span class="r-catname">${esc(place)}${place === a.town ? '' : ' · ' + esc(a.town)}</span>${dist ? `<span class="r-dist">${esc(dist)}</span>` : ''}</span></span>` +
          `<span class="r-l3"><span class="r-marks">${over}${ended ? `<span class="r-mark ask">${ended}</span>` : ''}${chips}${over ? '' : act + singleMark(a)}${unknown.length ? `<span class="r-mark ask">${esc(t('row.ask', {what: unknown.join(', ')}))}</span>` : ''}</span></span></a></li>`;
      }
      return `<li><a class="row c-${esc(a.category)}${time ? ' has-time' : ''}" href="${esc(hashFor(a.id))}" data-id="${esc(a.id)}">` + categoryIcon(a.category) +
        `<span class="r-main"><span class="r-cat">${time ? `<b class="r-time">${esc(time)}</b>` : ''}<span class="r-catname">${esc(t('category.' + a.category))}</span>${dist ? `<span class="r-dist">${esc(dist)}</span>` : ''}</span>` +
        `<span class="r-name"><span${en}>${nm(a.name)}</span>${saved ? `<span class="r-saved" title="${esc(t('row.saved'))}">${ICON.bookmarkOn(14)}<span class="sr">${esc(t('row.saved'))}</span></span>` : ''}</span><span class="r-town-d">${esc(townInName(a) ? C.regions[a.region] : placeLine(a))}</span></span>` +
        `<span class="r-facts">${townInName(a) ? '' : `<span class="r-town-m">${esc(a.town)}</span>`}<span class="r-age${F.bounds(a) || rec || fits && C.ageSure(a, a0) ? ' known' : ''}">${ageMark}${esc(ageText)}</span><span class="r-price${a.priceKind !== 'unknown' ? ' known' : ''}${F.noPrice(a) ? '' : ' own'}"${F.noPrice(a) ? '' : en}>${esc(priceBeside(F.priceShort(a), marks))}</span></span>` +
        `<span class="r-l3"><span class="r-when${lead || time || more || wrap ? ' is-wrap' : ''}${noSchedule ? ' is-unknown' : ''}">${ended ? `<span class="r-ended">${ended}. </span>` : ''}${whenHtml}</span><span class="r-status st${status === 'active' ? ' is-current' : ''}${status === 'future' ? '' : ' is-plain'}">${status === 'active' ? '' : `<i class="dot ${statusClass[status]}" aria-hidden="true"></i>`}${esc(t('status.' + status + '.short'))}</span>${marks ? `<span class="r-marks">${marks}</span>` : ''}</span></a></li>`;
    }
    // Under "today", "this weekend" or "next 7 days" a card that counts through its weekly hours is marked as in the week view, with the
    // time its schedule gives for the matching weekday when the text says it plainly (scheduleSlot), else its whole schedule, and with the
    // holiday mark of that day (holidayMark) as in the week view.
    // Without a day filter, weekdays chosen in the filter panel do the same: a card that repeats on each of them shows the time of each (for
    // its next such day, so that "until" and "from" in the text are checked) when the text gives it plainly; otherwise the row is as usual.
    // Under a time of day (List and Map): the row options that name the very day and time that matched, never an earlier session that
    // does not. null while the filter is off or does not apply to the view.
    // grouped: the date stands in the heading above the row and is not said again.
    function timeLine(a, grouped = false) {
      const {f, view} = state(), K = window.MinitandemCatalogue, m = K.TIME_VIEWS.includes(view) ? C.timeMatch(a, f) : null;
      if (m?.state !== 'match') return null;
      const day = grouped ? '' : F.dayDate(m.date);
      if (m.kind === 'session') {
        const s = shown(a), e = s.events[m.eventIndex];
        return {when: [day, F.clockLabel(e), e.title, P.samePlace(s, e) && !P.addressByDate(s) ? '' : P.eventAddress(s, e)].filter(Boolean).join(' · '), date: m.date, start: e.start, wrap: true};
      }
      // Hours that are only the usual ones (a notice, dates outside the holiday data) are marked to be checked.
      return {lead: t(m.kind === 'place' ? 'week.hoursMark' : 'week.regularMark'), when: [day, m.ranges.map(r => `${r.start}–${r.end}`).join(', ')].filter(Boolean).join(' · '),
        holiday: dayMark(a, m.date) || (C.hoursOn(a, m.date).state === 'usual' ? 'unsure' : ''), date: m.date};
    }
    // The same in one line, for the map's popups and address lists.
    const timeText = a => { const line = timeLine(a); return line ? [line.lead, line.when, line.holiday ? t('row.holiday.' + line.holiday) : ''].filter(Boolean).join(' · ') : ''; };
    const mapItem = a => { const matchText = timeText(a); return matchText ? {...shown(a), matchText} : shown(a); };
    function dayRow(a) {
      const timed = timeLine(a);
      if (timed) return row(a, timed);
      const f = {...state().f, time: ''}, K = window.MinitandemCatalogue, info = C.whenInfo(a, f);
      if (!info && f.days.size) {
        const slots = [...f.days].sort((x, y) => x - y).map(day => {
          const date = [0, 1, 2, 3, 4, 5, 6].map(n => K.addDays(C.today(), n)).find(d => K.weekdayOf(d) === day), slot = C.repeatsOn(a, date) && C.hoursOn(a, date).slot;
          return slot ? `${t('weekday.' + day)} ${slot}` : '';
        });
        if (slots.every(Boolean)) return row(a, {when: slots.join(' · ')});
      }
      if (!info || info.kind === 'session') return row(a);
      const weekday = K.weekdayOf(info.date), {slot} = C.hoursOn(a, info.date);
      return row(a, {lead: t(info.kind === 'place' ? 'week.hoursMark' : 'week.regularMark'), when: slot ? `${t('weekday.' + weekday)} ${slot}` : shown(a).schedule, holiday: dayMark(a, info.date), date: info.date});
    }
    // What a day's line has to add: a holiday, or a text that does not say for certain which hours hold on that day.
    const dayMark = (a, date) => C.holidayMark?.(a, date) || (C.hoursOn(a, date).state === 'unsure' ? 'unsure' : '');
    const rows = items => items.map(dayRow).join('');
    /* The phone's List under a time of day: every match (sessions, regular meetings and places alike) by the date its match names, then by
       start; cards with the same start keep the chosen order. A row's own line still says whether its times are hours. Only matches come here. */
    function timedOrder(items) {
      return items.map(a => {
        const m = C.timeMatch(a, state().f);
        return {a, group: m.date, start: m.kind === 'session' ? a.events[m.eventIndex].start : m.ranges[0].start};
      }).sort((x, y) => x.group.localeCompare(y.group) || x.start.localeCompare(y.start));
    }
    const groupedRows = entries => entries.map(({a, group}, i) => {
      const heading = group === entries[i - 1]?.group ? '' : `<li class="dgroup"><h2>${esc(F.capital(F.dayLong(group)))}</h2></li>`;
      return heading + row(a, timeLine(a, true));
    }).join('');
    // Cards whose time cannot be told, apart from the results and from their count. The rows are built once the block is opened.
    const unconfirmedRows = cards => cards.map(a => row(a)).join('');
    const unconfirmed = (cards, open) => `<details class="unconfirmed"${open ? ' open' : ''}><summary><span>${esc(t('daytime.confirm', {n: cards.length}))}</span>${ICON.chev(18)}</summary>` +
      `<p class="hint">${esc(t('daytime.unknown', {n: cards.length}))}</p><ul class="list">${open ? unconfirmedRows(cards) : ''}</ul></details>`;
    // Holidays (catalogue.js holidaysOn, data-holidays.js). The mark at the end of a row's date line: plain words, no colour of its own.
    const holidayMark = kind => ` · <span class="r-hol">${esc(t('row.holiday.' + kind))}</span>`;
    // The lines under a day's heading: each public holiday, then the school holidays, with where in the canton they hold.
    const PUBLIC_WHERE = {canton: 'canton', catholic: 'most', reformed: 'some'};
    function holidayNotes(h) {
      if (!h) return '';
      const where = key => t('holiday.where.' + key);
      const lines = h.public.map(p => t('holiday.public', {where: where(PUBLIC_WHERE[p.scope] || 'some'), name: t('holiday.name.' + p.key)}));
      if (h.school) lines.push(h.school.single ? t('holiday.schoolDay', {where: where(h.school.where), name: t('holiday.name.' + h.school.key)})
        : t('holiday.school', {where: where(h.school.where), date: F.dayDate(h.school.to)}));
      return lines.map(line => `<p class="wholiday">${esc(line)}</p>`).join('');
    }
    // Whether the general lines may say that Fribourg's holidays are marked: only when every day they speak of lies inside the data.
    const holidaysKnown = dates => Boolean(C.holidaysKnown?.(dates));
    // The line under the count: each filter that is on as a chip that removes it, then the quick conditions (C.quickFilters).
    // active: [{key, label}] from app.js; key is what removing it needs ('cat:music', 'age', 'indoor').
    function filterChips(active, quick = active.some(f => f.key === 'indoor') ? [] : ['indoor']) {
      const words = {indoor: 'filter.indoor', 'fmt:meet': 'format.meet', 'preset:walkin': 'preset.walkin'};
      const umbrella = key => key === 'indoor' ? ICON.umbrella(16) : '';
      return active.map(f => `<button type="button" class="chip fchip" data-remove="${esc(f.key)}" aria-label="${esc(t('filters.remove', {name: f.label}))}">${umbrella(f.key)}${esc(f.label)}${ICON.x(14)}</button>`).join('') +
        quick.map(key => `<button type="button" class="chip fchip-quick" data-quick="${key}" aria-pressed="false">${umbrella(key)}${esc(t(words[key]))}</button>`).join('');
    }

    // Under the count while only meet-ups are listed. ask: how many more are left out by "no booking needed" because their pages do not say.
    const meetNote = ask => esc(t('note.meet')) + (ask ? ` ${esc(t('note.meetAsk', {n: ask}))} <button type="button" class="linkbtn" data-action="meet-ask">${esc(t('note.meetAskShow'))}</button>` : '');

    // Beside the results while a time of day is chosen. unknown: how many are left out because their time cannot be told.
    function timeNote(f, unknown) {
      const period = f.when === 'upcoming' ? t('daytime.periodDated') : f.when ? t('when.' + f.when) : t('daytime.periodDefault');
      const days = [...f.days].sort((x, y) => x - y).map(day => t('weekday.' + day)).join(', ');
      // One line above the results; the time itself is on its chip.
      return esc([period, days, unknown ? t('daytime.unknownShort', {n: unknown}) : ''].filter(Boolean).join(' · '));
    }
    // The longer explanation, inside "About these results".
    const timeDetail = unknown => esc(t('daytime.note')) + (unknown ? ` ${esc(t('daytime.unknown', {n: unknown}))}` : '') +
      ` <button type="button" class="linkbtn" data-action="clear-time">${esc(t('daytime.clear'))}</button>`;

    // Under the count when the search is the name of a kind of place or a topic (app.js themeOffer).
    const themeNote = theme => `${esc(t(theme.key === 'animal:contact' ? 'note.themeContact' : 'note.theme', {name: theme.label, n: theme.n}))} <button type="button" class="linkbtn" data-action="theme-only">${esc(theme.instead?.length ? t('note.themeInstead', {name: theme.instead.join(', ')}) : t('note.themeShow'))}</button>`;

    /* ---------- this week ---------- */
    // days from C.week(): a row to jump to a day, then per day what happens (dated sessions, open, time first), and folded into one line
    // each what repeats (regular groups and courses) and what is open (places to visit on your own). A folded list is built only when
    // its day is opened (weekGroup, called by app.js), so the page holds a few dozen rows, not hundreds.
    const dayHeading = d => d.offset === 0 ? t('week.today', {date: F.dayLong(d.date)}) : d.offset === 1 ? t('week.tomorrow', {date: F.dayLong(d.date)})
      // A heading that starts with the weekday starts with a capital, also in French ('Vendredi 16 octobre', but 'Demain · jeudi 15 octobre').
      : F.dayLong(d.date).replace(/^\p{Ll}/u, c => c.toUpperCase());
    function weekGroup(d, kind) {
      const mark = t(kind === 'regular' ? 'week.regularMark' : 'week.hoursMark');
      const note = holidaysKnown([d.date]) ? 'week.regularNoteKnown' : 'week.regularNote';
      return (kind === 'places' ? `<p class="hint">${esc(t(note))}</p>` : '') + `<ul class="list">${d[kind].map(a => row(a, {lead: mark, when: C.seasonHours(a, d.date) && C.hoursOn(a, d.date).slot ? `${t('weekday.' + d.weekday)} ${C.hoursOn(a, d.date).slot}` : shown(a).schedule, holiday: dayMark(a, d.date), date: d.date})).join('')}</ul>`;
    }
    function week(days) {
      const open = state().weekOpen || new Set();
      const folded = (d, kind) => {
        if (!d[kind].length) return '';
        const isOpen = open.has(d.date + '|' + kind);
        const summary = kind === 'regular' ? t('week.regular', {n: d.regular.length, day: t('weekly.' + d.weekday)}) : t('week.places', {n: d.places.length});
        return `<details class="more wfold" data-day="${esc(d.date)}" data-kind="${kind}"${isOpen ? ' open' : ''}><summary>${esc(summary)}</summary><div class="wfold-body">${isOpen ? weekGroup(d, kind) : ''}</div></details>`;
      };
      const jump = days.length > 1 ? `<nav class="wjump" aria-label="${esc(t('week.jump'))}">` + days.map(d => `<button type="button" class="wjump-day" data-jump="${esc(d.date)}" aria-label="${esc(dayHeading(d))}"${d.offset === 0 ? ' aria-current="date"' : ''}><small>${esc(t('weekday.' + d.weekday))}</small><b>${Number(d.date.slice(8))}</b></button>`).join('') + '</nav>' : '';
      const note = holidaysKnown(days.map(d => d.date)) ? 'week.noteKnown' : 'week.note';
      return jump + `<p class="hint week-note">${esc(t(note))}</p>` + days.map(d => {
        const sessions = d.sessions.length ? `<p class="wsub">${esc(t('week.sessions', {n: d.sessions.length}))}</p><ul class="list">` +
          d.sessions.map(({a, index}) => { const s = shown(a), e = s.events[index]; return row(a, {time: F.clockLabel(e), date: e.date, start: e.start, when: [e.title, P.samePlace(s, e) && !P.addressByDate(s) ? '' : P.eventAddress(s, e)].filter(Boolean).join(' · ')}); }).join('') + '</ul>' : '';
        const rest = folded(d, 'regular') + folded(d, 'places');
        return `<section class="wday" aria-labelledby="wd-${esc(d.date)}"><h3 id="wd-${esc(d.date)}" tabindex="-1">${esc(dayHeading(d))}</h3>` + holidayNotes(d.holidays) + sessions + rest +
          (sessions || rest ? '' : `<p class="hint">${esc(t('week.emptyDay'))}</p>`) + '</section>';
      }).join('');
    }

    /* ---------- today (the start screen) ---------- */
    // What a parent can simply come to on one of the seven days (catalogue.js dayPicks): the day with, for a chosen town, its forecast, a strip
    // of days, the family’s choices, holiday notes, activities, places and upcoming dates.
    // Catalogue filters play no part, and neither does the weather. weather: the service's forecast (catalogue.js weatherClient), or null.
    // What depends on it stands in elements with data-wx: when the forecast arrives, app.js replaces only their content.
    const capital = s => s.replace(/^\p{Ll}/u, c => c.toUpperCase());
    const todayHeading = (date, offset, format = F.dayMedium) => offset === 0 ? t('week.today', {date: format(date)}) : offset === 1 ? t('week.tomorrow', {date: format(date)}) : capital(format(date));
    // The time of a pick: a session's clock time, a slot of the weekly hours, or the mark of a regular offer whose schedule gives no time.
    const clock = time => time === '24:00' ? '00:00' : time;
    const hm = ms => window.MinitandemOutdoor.local(ms).hm;
    // Access without hours, as confirmed (catalogue.js accessOn): never "open now".
    const accessText = access => access.state === 'free' ? t('access.free') : access.start === null || access.end === null ? t('access.daylight') : (access.state === 'daylight' ? t('access.daylight') + ', ' : '') + `${hm(access.start)}–${hm(access.end)}`;
    const pickTime = p => p.kind === 'playground' ? t('day.noTime') : p.kind === 'open' ? accessText(p.access) : p.kind === 'session' ? F.clockLabel(p.event) : p.ranges.length ? p.ranges.map(r => `${r.start}–${clock(r.end)}`).join(', ') : t('week.regularMark');
    function relative(p) {
      const w = p.timing;
      // A holiday or a closure notice: the usual hours are shown as usual, not as a fact about the day (catalogue.js hoursOn).
      if (p.usual) return t('today.usual');
      if (w.state === 'open') return t('today.openUntil', {time: clock(w.until)});
      if (w.state === 'soon') return w.minutes < 60 ? t('today.startsIn', {n: w.minutes}) : t('today.startsAt', {time: w.at});
      return '';
    }
    // The facts a pick shows as marks, in the order of the row: age fit, booking, price, indoors, what to ask.
    function pickMarks(p, date) {
      const a = shown(p.card), a0 = age(), en = ctx.inEnglish?.(a) ? ' lang="en"' : '';
      const fits = Number.isFinite(a0) && C.ageFit(a, a0) === true, price = F.priceShort(a);
      const priceMark = a.priceKind === 'free' ? t('today.free') : a.priceKind === 'donation' ? t('today.donation') : '';
      const agePlain = fits && F.bounds(a) ? F.ageShort(a) : '';
      const venueHours = a.category === 'dining' && a.practical?.playArea?.value === true && p.kind === 'place' ? `<span class="r-mark ask">${esc(t('day.cafe'))}</span>` : '';
      return venueHours + (fits && C.ageSure(a, a0) ? `<span class="r-mark ok">${ICON.tick(14)} ${esc(t('today.fits', {age: F.ageLabel(a0)}))}</span>` : agePlain ? `<span class="r-mark plain">${esc(agePlain)}</span>` : '') + weightMark(a) + bookingMark(a, date) + (P.groupFull(a, C.today()) ? '' : singleMark(a)) +
        (priceMark ? `<span class="r-mark plain">${esc(priceMark)}</span>` : a.priceKind === 'visit' && !F.noPrice(a) && price.length <= 28 ? `<span class="r-mark plain"${en}>${esc(price)}</span>` : '') +
        (a.practical?.indoor?.value === true ? `<span class="r-mark plain">${esc(t('today.indoors'))}</span>` : '') + askMark(a, {language: C.meets(p.card), noTimes: !p.start && !['regular', 'open', 'playground'].includes(p.kind)});
    }
    // The one mark a short row of the tomorrow and weekend blocks has room for.
    function oneMark(p, date) {
      const a = p.card, booking = a.practical?.booking?.value, a0 = age(), {single, places} = cautions(a), rules = sessionRules(a, date);
      const main = single ? t(single) : rules.length ? rules.map(sessionText).join(' · ') : booking === true ? deadlineText(a) || t('row.book') :P.access(a) === 'trial' ? t('row.trial') : booking === false ? t('row.noBooking') : P.access(a) === 'ask' ? t('row.ask', {what: t('ask.booking')}) : Number.isFinite(a0) && C.ageSure(a, a0) ? t('today.fits', {age: F.ageLabel(a0)})
        : a.priceKind === 'free' ? t('today.free') : a.priceKind === 'donation' ? t('today.donation') : a.practical?.indoor?.value === true ? t('today.indoors') : '';
      return [main, places ? t(places) : ''].filter(Boolean).join(' · ');
    }
    const whereText = a => [C.venueFor(a)?.name, a.town].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(' · ');
    const savedMark = a => personal().favorites.includes(a.id) ? `<span class="r-saved" title="${esc(t('row.saved'))}">${ICON.bookmarkOn(14)}<span class="sr">${esc(t('row.saved'))}</span></span>` : '';
    /* ---------- the forecast ---------- */
    // Everything the forecast shows stands in elements with data-wx (its content is replaced when the forecast arrives, app.js paintWeather).
    // data-hours: the hourly forecast is wanted too. weather: outdoor.js forecast, or null.
    const degrees = n => (n < 0 ? '−' : '') + Math.abs(n) + '°';
    const tempRange = (min, max) => min === null ? t('today.max', {t: degrees(max)}) : min === max ? degrees(max) : min < 0 || max < 0 ? `${degrees(min)} / ${degrees(max)}` : `${min}–${degrees(max)}`;
    // The sky in words. Rain, snow and storms are only as certain as the forecast: 'possible' or 'likely', never a plain "rain from 15:00".
    const skyWords = g => ['possible', 'likely'].includes(g.wet) ? t(`wx.${g.wet}.${['snow', 'storm'].includes(g.kind) ? g.kind : 'rain'}`) : g.kind ? t('weather.' + g.kind) : '';
    // No sun is drawn after sunset: a clear or partly clear hour then has the moon. at: a moment, or null for a whole day.
    const byNight = (kind, at, point) => { const O = window.MinitandemOutdoor, sun = at && ['clear', 'partly'].includes(kind) && O.sun(O.local(at).date, point); return sun && (at + O.HOUR / 2 < sun.rise || at + O.HOUR / 2 > sun.set) ? 'night' : kind; };
    const asOf = f => f.age === 'old' ? ' · ' + t('wx.asOf', {time: hm(f.updated)}) : '';
    // When a pick or a card is visited on a date, in moments: fixed times (spans) or any time within (free).
    function visitTimes(card, date, event, ranges, access) {
      const O = window.MinitandemOutdoor, at = (d, time) => time ? O.moment(d, time) : null;
      if (event) { const start = at(date, event.start), end = at(date, event.end) || (start && start + O.HOUR); return {spans: start && end > start ? [{start, end, ...(event.end ? {} : {open: true})}] : [], free: []}; }
      // Open at any time is still a visit by daylight.
      const light = access?.state === 'free' ? O.sun(date, C.forecastPoint(card)) : null;
      const list = access ? (access.start === null || access.end === null ? [] : [{start: Math.max(access.start, light?.rise || 0), end: Math.min(access.end, light?.set || Infinity)}]) : ranges.map(r => ({start: at(date, r.start), end: at(date, r.end)})).filter(r => r.start && r.end > r.start);
      // At one's own time, but not at night: between 7 and 20 o'clock.
      return card.format === 'self' ? {spans: [], free: list.map(r => ({start: Math.max(r.start, at(date, '07:00')), end: Math.min(r.end, at(date, '20:00'))}))} : {spans: list, free: []};
    }
    const span = g => g.end === null ? hm(g.start) : `${hm(g.start)}–${hm(g.end)}`;
    const soon = date => date <= window.MinitandemCatalogue.addDays(C.today(), 1);
    // The line under the place of an outdoor pick; nothing at all for a place indoors or one nobody confirmed to be outdoors.
    function pickWeather(p, date, weather) {
      const point = weather?.enabled() ? C.forecastPoint(p.card, p.event) : null;
      if (!point) return '';
      const g = window.MinitandemOutdoor.glance({id: point.id, date, ...visitTimes(p.card, date, p.event, p.ranges, p.access), forecast: weather, now: C.nowMs()});
      const when = !g ? '' : g.mode === 'day' ? t('wx.day') : g.mode === 'next' ? hm(g.start) : span(g);
      return `<span class="p-wx${weather.pending() ? ' wait' : ''}" data-wx="pick:${esc(p.card.id)}"${soon(date) ? ' data-hours' : ''}>${!g ? '' :
        `${skyIcon(byNight(g.kind, g.start, point), 20)}<span><span class="sr">${esc(t('wx.for', {place: point.name}))}${F.colon()} </span><b>${esc(tempRange(g.min, g.max))}</b> ${esc(skyWords(g))} <span class="p-dist">· ${esc(when)}</span>${point.name === p.card.town ? '' : ' · ' + esc(point.name)}${esc(asOf(g))}</span>`}</span>`;
    }
    // The forecast on the page of an outdoor card, for the day it was opened from: the place, the time of the visit, the hours, how old the
    // oldest of what is shown is and whose it is; second, the town the visitor starts from. '' where there is no point to rely on or the date lies beyond the seven days.
    function detailWeather(card, date, weather) {
      const O = window.MinitandemOutdoor, K = window.MinitandemCatalogue;
      if (!weather?.enabled() || C.isArchive(card) || date < C.today() || date > K.addDays(C.today(), 6)) return '';
      const event = C.sessionsOn(card, date)[0] || null, point = C.forecastPoint(card, event);
      if (!point || (card.events.length && !event)) return '';
      const access = C.accessOn(card, date), offered = event || (access && !['closed', 'season'].includes(access.state)) || (!access && C.repeatsOn(card, date));
      const slot = !event && offered && C.repeatsOn(card, date) ? C.hoursOn(card, date) : {state: '', slot: ''}, times = visitTimes(card, date, event, slot.state === 'unsure' ? [] : K.slotRanges(slot.slot), slot.slot ? null : access);
      const now = C.nowMs(), day = weather.day(point.id, date), hourly = weather.hours(point.id), hours = O.hoursOn(hourly?.hours, date, now).filter(h => { const at = hm(h.at); return at >= '06:00' && at < '22:00' && h.temp !== null; });
      const g = O.glance({id: point.id, date, ...times, forecast: weather, now}), start = C.startPoint(state().near), from = start && start.id !== point.id ? weather.day(start.id, date) : null;
      const used = [day, hours.length ? hourly : null].filter(Boolean), oldest = used.reduce((a, b) => a && a.updated <= b.updated ? a : b, null), inVisit = h => times.spans.some(s => h.at < s.end && h.at + O.HOUR > s.start);
      const line = (label, x) => `<p class="wx-line">${skyIcon(x.kind, 24)}<span>${esc(label)}${F.colon()} <b>${esc(tempRange(x.min, x.max))}</b> ${esc(skyWords(x))}</span></p>`;
      const hour = h => { const wet = O.wetness(h), rain = ['possible', 'likely'].includes(wet);
        return `<li${inVisit(h) ? ' class="on"' : ''}><span>${hm(h.at)}</span>${skyIcon(byNight(h.kind, h.at, point), 24)}<b>${degrees(h.temp)}</b><small>${h.prob === null ? '–' : h.prob + ' %'}</small><span class="sr">${esc([rain ? skyWords({kind: h.kind, wet}) : h.kind ? t('weather.' + h.kind) : t('wx.unknown'), inVisit(h) ? t('wx.during') : ''].filter(Boolean).join(', '))}</span></li>`; };
      const body = !oldest ? `<p class="hint">${esc(t(weather.pending() ? 'wx.loading' : 'wx.none'))}</p>` :
        (g && g.mode !== 'day' ? line(g.mode === 'visit' ? t('wx.at', {time: span(g)}) : t('wx.nextDry', {time: hm(g.start)}), g) : '') +
        (day && day.max !== null ? line(t('wx.wholeDay'), {...day, wet: ['rain', 'snow', 'storm'].includes(day.kind) ? 'possible' : ''}) : '') +
        (hours.length ? `<ol class="wx-hours" aria-label="${esc(t('wx.hours'))}">${hours.map(hour).join('')}</ol><p class="hint">${esc(t('wx.percent'))}</p>` : '') +
        (from && from.max !== null ? `<p class="hint wx-from">${esc(t('wx.start', {place: start.name}))}${F.colon()} ${esc(tempRange(from.min, from.max))} ${esc((from.kind ? t('weather.' + from.kind) : '') + asOf(from))}</p>` : '');
      const notes = [!point.exact ? t('wx.centre', {place: point.name}) : '', oldest?.age === 'old' ? t('wx.old') : '', !offered ? t('wx.unconfirmed') : ''].filter(Boolean);
      // The drawing belongs to the suggestions and their switch.
      const scene = ctx.advice?.() && card.category === 'nature' && oldest ? window.MinitandemCategoryIcons?.scene?.((g || day)?.kind) || '' : '';
      return scene + `<p class="wx-for">${esc(point.name)} · ${esc(capital(F.dayLong(date)))}</p>` + body + notes.map(n => `<p class="hint">${esc(n)}</p>`).join('') +
        (oldest ? `<p class="hint t-credit">${esc(t('wx.updated', {time: `${F.dayDate(O.local(oldest.updated).date)}, ${hm(oldest.updated)}`}))} · ${weatherCredit()}</p>` : '');
    }
    // The day a card's page speaks of when it was opened without one: its next session within the week, else today.
    const visitDate = card => { const next = C.upcoming(card)[0]; return next ? next.date : C.today(); };
    /* ---------- suggestions from the forecast (features.js advice) ---------- */
    // What the page suggests for a day, beside its ordinary picks: mode 'sunny' (sun is forecast where and when one would be there), 'dry' (it stays
    // dry for a while, then rain comes; the exact place only) or 'indoor' (instead). The same rules as the ordinary picks, the chosen age and, with
    // a place to measure from, the chosen distance. The ordinary list itself is never changed.
    const MODES = ['sunny', 'dry', 'indoor'];
    function outings(date, mode, weather) {
      const O = window.MinitandemOutdoor, s = state(), near = s.near, radius = near && (s.view === 'today' ? s.dayRadius : s.f?.radius) || 0, now = C.nowMs();
      const inReach = a => { const d = radius ? C.distanceOf(a, near) : null; return !radius || Boolean(d) && d.km <= radius; };
      const outdoor = a => a.practical?.indoor?.value === false, all = only => C.dayPicks(date, {age: age(), near, limit: Infinity, only: a => inReach(a) && only(a)}).picks;
      if (mode === 'indoor') return all(a => a.practical?.indoor?.value === true).slice(0, 5).map(p => ({p}));
      // The hour from a moment on is known, and it is the rain: neither a gap nor the end of the forecast is one.
      const rainAt = (hours, ms) => { const next = hours.hours.find(h => h.at === ms); return Boolean(next) && O.unfit(next) === 'rain'; };
      const found = [];
      for (const p of all(outdoor)) {
        // Whether it is open that day has to be known: usual hours on a holiday are no basis for a trip.
        const point = p.usual ? null : C.forecastPoint(p.card, p.event);
        if (!point) continue;
        const times = visitTimes(p.card, date, p.event, p.ranges, p.access);
        // A session whose end is not published is not recommended: nobody can tell what the weather has to last for.
        if (p.event && !p.event.end) continue;
        if (mode === 'sunny') { const g = O.glance({id: point.id, date, ...times, forecast: weather, now}); if (O.sunny(g)) found.push({p}); continue; }
        if (p.event || p.card.format !== 'self') {
          // A fixed time is never moved: it counts when the whole of it is dry.
          const visit = times.spans.find(x => x.start >= now && !x.open), hours = weather.hours(point.id);
          if (!visit || !point.exact || hours?.age !== 'fresh' || !O.covering(hours.hours, visit.start, visit.end).length) continue;
          const until = O.suitableUntil(hours.hours, visit.start, O.moment(date, '24:00'));
          if (until >= visit.end && rainAt(hours, until)) found.push({p, until});
          continue;
        }
        const w = O.plan({exact: point.exact, free: times.free, hours: weather.hours(point.id), now});
        if (w.state === 'hours' && rainAt(weather.hours(point.id), w.until)) found.push({p, until: w.until});
      }
      return found.slice(0, 5);
    }
    // The row of suggestions: only today and tomorrow, for which there are hours, and only with something outdoors to go to.
    function outingChips(date, mode, weather) {
      if (!weather?.enabled() || !soon(date)) return '';
      const any = C.dayPicks(date, {age: age(), near: state().near, limit: Infinity, only: a => a.practical?.indoor?.value === false}).picks.filter(p => { const point = C.forecastPoint(p.card, p.event); return point && weather.day(point.id, date)?.age === 'fresh'; });
      if (!any.length && !mode) return '';
      return `<div class="t-advice" role="group" aria-label="${esc(t('advice.group'))}">${MODES.filter(m => m !== 'indoor' || mode === 'indoor').map(m => `<button type="button" class="chip" data-advice="${m}" aria-pressed="${m === mode}">${skyIcon({sunny: 'clear', dry: 'rain'}[m], 18)}${esc(t('advice.' + m))}</button>`).join('')}</div>`;
    }
    function outingList(date, mode, weather) {
      const found = outings(date, mode, weather), indoor = found.length || mode === 'indoor' ? [] : outings(date, 'indoor', weather).slice(0, 3);
      const list = (items, key) => `<ul class="list t-picks">${items.map(({p, until}, i) => pick(p, `${key}:${i}`, date, weather, until ? t('advice.dryUntil', {time: hm(until)}) : '')).join('')}</ul>`;
      return `<h3 class="t-ahead" id="adviceTitle" tabindex="-1">${esc(t('advice.' + mode))}</h3>` + (found.length ? (mode === 'indoor' ? '' : `<p class="hint">${esc(t('advice.note'))}</p>`) + list(found, mode) :
        `<p class="hint">${esc(t(mode === 'indoor' ? 'advice.noIndoor' : weather.pending() ? 'wx.loading' : 'advice.nothing'))}</p>` + (indoor.length ? `<h3 class="t-ahead">${esc(t('advice.indoor'))}</h3>` + list(indoor, 'indoor') : '')) +
        `<button type="button" class="ghost t-more" data-advice="">${esc(t('advice.back'))}</button>`;
    }
    // A time for a visit at one's own time, on the page of a card: two optional choices kept in memory only, and what follows from them.
    const STAYS = [45, 60, 90, 120, 180], WAYS = [10, 20, 30, 45, 60, 90, 120];
    function visitPlan(card, date, weather) {
      const O = window.MinitandemOutdoor, s = state(), point = C.forecastPoint(card), now = C.nowMs(), access = C.accessOn(card, date), hours = weather.hours(point.id);
      const slot = C.repeatsOn(card, date) ? C.hoursOn(card, date) : {state: '', slot: ''}, text = (key, values) => `<p><b>${esc(t('advice.' + key, values))}</b></p>`;
      if (Number.isFinite(age()) && C.ageFit(card, age()) === false) return text('no.age');
      if (card.practical?.booking?.value === true) return text('no.booking');
      if (access && ['closed', 'season'].includes(access.state)) return text('no.closed');
      const free = slot.slot && slot.state !== 'stated' ? [] : visitTimes(card, date, null, window.MinitandemCatalogue.slotRanges(slot.slot), slot.slot ? null : access).free;
      const w = O.plan({exact: point.exact, free, hours, stay: s.stay || null, travel: s.travel ?? null, now, snowOk: card.practical?.openAccess?.value?.snow === true});
      const out = w.state === 'window' ? text(w.leave === null ? 'windowThere' : 'window', {from: hm(w.start), to: hm(w.end)}) + (w.leave === null ? '' : `<p>${esc(t('advice.leave', {time: hm(w.leave)}))}</p>`) + `<p>${esc(t(w.snow ? 'advice.whySnow' : 'advice.why', {time: hm(w.until)}))}</p>`
        : w.state === 'hours' ? text(w.snow ? 'hoursSnow' : 'hours', {from: hm(w.start), to: hm(w.until)}) + `<p>${esc(t('advice.choose'))}</p>` : text('no.' + w.reason);
      return out + (w.state === 'none' && ['rain', 'storm', 'fog', 'temperature', 'late'].includes(w.reason) ? `<div class="rowbtns"><button type="button" class="ghost" data-advice="indoor" data-advice-date="${esc(date)}">${esc(t('advice.toIndoor'))}</button></div>` : '') + `<p class="hint">${esc(t('advice.ours'))}</p>`;
    }
    function planBox(card, date, weather) {
      if (!ctx.advice?.() || !weather?.enabled() || card.format !== 'self' || card.events.length || !C.forecastPoint(card) || !soon(date) || date < C.today() || C.isArchive(card)) return '';
      const s = state(), minutes = n => n < 60 || n % 30 ? t('advice.min', {n}) : t('advice.h', {n: String(n / 60).replace('.', ctx.lang?.() === 'en' ? '.' : ',')});
      const choice = (id, label, list, value) => `<label for="${id}">${esc(label)}</label><span class="select"><select class="field" id="${id}" data-plan-choice="${id}"><option value="">${esc(t('advice.open'))}</option>${list.map(n => `<option value="${n}"${n === value ? ' selected' : ''}>${esc(minutes(n))}</option>`).join('')}</select></span>`;
      return `<details class="more wx-plan"><summary>${esc(t('advice.title'))}</summary><div class="wx-fields"><div>${choice('stay', t('advice.stay'), STAYS, s.stay)}</div><div>${choice('travel', t('advice.travel'), WAYS, s.travel)}</div></div><div class="wx-plan-out" role="status" data-wx="plan">${visitPlan(card, date, weather)}</div></details>`;
    }
    function pick(p, key, date, weather, extra = '') {
      const a = shown(p.card), en = ctx.inEnglish?.(a) ? ' lang="en"' : '', rel = relative(p), dist = distanceText(a);
      const title = p.kind === 'session' && a.events[p.eventIndex]?.title && !a.name.includes(a.events[p.eventIndex].title) ? a.events[p.eventIndex].title : '';
      return `<li><a class="pick c-${esc(a.category)}" href="${esc(hashFor(a.id))}" data-id="${esc(a.id)}" data-pick="${esc(key)}" data-date="${esc(date)}">` +
        `<span class="p-time"><b>${key.startsWith('next:') ? esc(F.dayDate(date)) + ' · ' : ''}${esc(pickTime(p))}</b>${(key.startsWith('next:') || p.kind === 'regular' && date > C.today()) && !p.event && !p.usual ? `<span class="p-rel p-check">${esc(t('day.regular'))}</span>` : ''}${p.usual ? ` <span class="p-rel p-check" aria-hidden="true">${esc(rel)}</span><span class="sr">${esc(t('today.usualFull'))}</span>` : rel ? ` <span class="p-rel">${esc(rel)}</span>` : ''}${ICON.chev(16)}</span>` +
        // The icon stands beside the name and the place, whatever comes above or below them.
        categoryIcon(a.category, 88) + `<span class="r-main"><span class="p-name"><span${en}>${nm(a.name)}</span>${savedMark(a)}</span>${title ? `<span class="p-sub"${en}>${esc(title)}</span>` : ''}` +
        `<span class="p-where"><span>${esc(whereText(a))}</span>${dist ? ` <span class="p-dist">· ${esc(dist)}</span>` : ''}</span>${pickWeather(p, date, weather)}${extra ? `<span class="p-dry">${esc(extra)}</span>` : ''}</span>` +
        `<span class="r-marks">${pickMarks(p, date)}</span></a>${p.kind === 'session' ? planEventButton(p.card, p.eventIndex) : p.kind === 'regular' && date > C.today() ? weeklyPlanButton(p.card, date, p.start) : ''}</li>`;
    }
    function shortRow(p, key, date, prefix = '') {
      const a = shown(p.card), en = ctx.inEnglish?.(a) ? ' lang="en"' : '', time = p.kind === 'session' ? (p.event.start || t('time.tbc')) : p.kind === 'open' ? (p.access.start === null || p.access.state === 'free' ? '' : `${hm(p.access.start)}–${hm(p.access.end)}`) : p.ranges[0]?.start || '';
      const sub = [a.town, distanceText(a), p.kind === 'open' ? t(p.access.state === 'daylight' ? 'access.daylight' : 'access.free') : '', p.usual ? t('today.usualShort') : '', !p.usual || P.access(p.card) === 'ask' || P.bookingDeadline(p.card) || cautions(p.card).single || cautions(p.card).places ? oneMark(p, date) : ''].filter(Boolean).join(' · ');
      return `<li><a class="trow" href="${esc(hashFor(a.id))}" data-id="${esc(a.id)}" data-pick="${esc(key)}" data-date="${esc(date)}"><span class="t-t">${esc([prefix, time || (p.kind === 'open' ? '' : t('week.regularMark'))].filter(Boolean).join(' '))}</span>` +
        `<span class="t-n"><span class="t-name"><span${en}>${nm(a.name)}</span>${savedMark(a)}</span><span class="t-s">${esc(sub)}</span></span></a></li>`;
    }
    // One day of the strip: every state is its own class, and all of them are written out in the button's name.
    function dayButton(d, n, date, town) {
      const K = window.MinitandemCatalogue, m = C.dayMarks(d, town), h = C.holidaysOn(d), weekend = K.weekdayOf(d) >= 6;
      const where = scope => t('holiday.where.' + (PUBLIC_WHERE[scope] || 'some'));
      const said = [weekend ? t('today.dayWeekend') : '', m.publicDay ? `${t('holiday.name.' + m.publicDay.key)}, ${t('today.dayPublic')}${m.publicDay.here ? '' : ' ' + where(m.publicDay.scope)}` : '',
        m.school ? t('today.daySchool') + (m.school.here ? '' : ' ' + t('holiday.where.' + h.school.where)) : ''].filter(Boolean);
      const label = todayHeading(d, n, F.dayLong) + (said.length ? F.colon() + ' ' + said.join(F.semicolon() + ' ') : '');
      const line = !m.school ? '' : `<i class="t-break${m.school.here ? '' : ' part'}${m.school.starts ? ' starts' : ''}${m.school.ends ? ' ends' : ''}" aria-hidden="true"></i>`;
      // The name begins with what the button shows ('Tue 8', WCAG 2.5.3) and goes on with the whole day: 'Tue 8: Tuesday 8 December: …, public holiday'.
      return `<button type="button" class="t-day${weekend ? ' weekend' : ''}${m.publicDay ? ' public' : ''}${m.school ? ' school' : ''}" data-pick-day="${d}" aria-pressed="${d === date}"${n === 0 ? ' aria-current="date"' : ''}${said.length ? ` title="${esc(label)}"` : ''}>` +
        `<span class="t-cell"><small>${esc(t('weekday.' + K.weekdayOf(d)))}</small> <b>${Number(d.slice(8))}</b>${m.publicDay ? `<i class="t-dot${m.publicDay.here ? '' : ' part'}" aria-hidden="true"></i>` : ''}</span><span class="sr">${F.colon()} ${esc(label)}</span>${line}</button>`;
    }
    // One folded note for the day: what it is and what to do; inside, where in the canton it holds, until when and what it may change.
    function dayNotice(date, town, open) {
      const m = C.dayMarks(date, town);
      if (!m.known) return `<p class="hint t-unknown">${esc(t('today.holidaysUnknown'))}</p>`;
      if (!m.publicDay && !m.school) return '';
      const part = m.publicDay ? !m.publicDay.here : !m.school.here, some = part ? ` (${t('today.noticePart')})` : '';
      const name = m.publicDay ? t('holiday.name.' + m.publicDay.key) + some : '';
      const reason = m.publicDay ? t(m.school ? 'today.noticeBoth' : 'today.noticePublic', {name}) : (m.school.single ? t('today.noticeSchoolDay') : t('today.noticeSchool', {date: F.dayMonth(m.school.to)})) + some;
      return `<details class="t-notice${m.publicDay ? ' public' : ''}" data-notice="${esc(date)}"${open ? ' open' : ''}><summary>${ICON.info(19)}<span><strong>${esc(reason)}</strong> <span>${esc(t('today.noticeCheck'))}</span></span>${ICON.chev(17)}</summary>` +
        `<div>${holidayNotes(C.holidaysOn(date))}</div></details>`;
    }
    // Keep the two reasons for going out separate. A family drop-in can have
    // weekly venue hours even though the point of visiting is meeting others.
    function daySections(date, near, a0, weather) {
      const s = state(), K = window.MinitandemCatalogue, radius = near && s.dayRadius;
      const within = a => (!radius || C.distanceOf(a, near)?.km <= radius) &&
        (!s.dayStrict || !Number.isFinite(a0) || C.ageSure(a, a0));
      const allowed = a => within(a) && (!s.dayFree || P.access(a) === 'free' && !P.noSingleVisit(a));
      const event = p => p.kind === 'session' || p.card.format !== 'self' || C.meets(p.card);
      const meeting = p => C.meets(p.card);
      const rank = p => (p.usual ? 4 : 0) + (p.kind === 'regular' && !p.start ? 2 : 0) + (meeting(p) ? 0 : 1);
      const forDay = (d, later = false) => C.dayPicks(d, {age: a0, near, limit: Infinity, weekCounts: false,
        only: a => allowed(a) && (!later || (s.dayMeet ? C.meets(a) : a.format !== 'self' || a.events.length || C.meets(a)))}).picks;
      const all = forDay(date);
      const events = all.filter(s.dayMeet ? meeting : event).sort((a, b) => rank(a) - rank(b));
      const places = all.filter(p => !event(p));
      const seen = new Set(all.map(p => p.card.id));
      const walks = C.walkUpPlaces(date, {age: a0, near}).filter(a => !seen.has(a.id) && allowed(a)).map(card =>
        ({kind: 'playground', card, ranges: [], timing: {}, slot: ''}));
      // Give a nearby café and an outdoor playground room alongside museums,
      // keeping the distance and time order inside each category.
      const pool = places.concat(walks), first = [];
      const take = p => { if (p && !first.includes(p)) first.push(p); };
      take(places.find(p => p.timing.state === 'open'));
      for (const p of places) if (first.length < 3 && p.kind === 'open' && !first.some(x => x.card.category === p.card.category)) take(p);
      take(walks[0]);
      take(places.find(p => p.card.category === 'dining' && p.card.practical?.playArea?.value));
      if (first.length < 3) take(pool[0]);
      for (const p of places) if (first.length < 3 && !first.some(x => x.card.category === p.card.category)) take(p);
      const ordered = first.concat(pool.filter(p => !first.includes(p)));
      const later = [], ids = new Set();
      for (let i = 1; i <= 14 && later.length < 2; i++) {
        const d = K.addDays(date, i);
        for (const p of forDay(d, true).filter(s.dayMeet ? meeting : event).sort((a, b) => rank(a) - rank(b))) {
          if (ids.has(p.card.id)) continue;
          ids.add(p.card.id); later.push({p, d});
          if (later.length === 2) break;
        }
      }
      const shortcut = (key, text) => `<button type="button" class="day-link" data-jump="${key}">${esc(text)}${ICON.chev(15)}</button>`;
      const toggle = (key, label) => `<button type="button" class="day-filter" aria-pressed="${Boolean(s[key])}" data-day-filter="${key}">${esc(t(label))}${s[key] ? ICON.x(14) : ''}</button>`;
      const controls = `<div class="day-filters">${toggle('dayMeet', 'format.meet')}${toggle('dayFree', 'row.noBooking')}${s.dayStrict && Number.isFinite(a0) ? toggle('dayStrict', 'day.exact') : ''}</div>`;
      let index = 0;
      function group(list, key, max, more, jump = '') {
        const open = s.dayOpen?.[key] === date;
        const rows = list.slice(0, open ? list.length : max).map(p => pick(p, 'main:' + index++, date, weather)).join('');
        const button = list.length > max ? `<button type="button" class="day-more" data-day-more="${key}" aria-expanded="${open}" aria-controls="rows-${key}">${esc(t(open ? 'day.less' : more))} · ${list.length}${ICON.chev(16)}</button>` : '';
        return `<section class="day-section" aria-labelledby="day-${key}"><div class="day-title"><h3 id="day-${key}" tabindex="-1">${esc(t('day.' + key))}</h3>${jump}</div><ul class="list t-picks" id="rows-${key}">${rows}</ul>${button}</section>`;
      }
      const empty = `<div class="empty t-empty"><p class="tt">${esc(t('today.emptyTitle'))}</p><p class="hint">${esc(t('today.emptyText'))}</p><div class="rowbtns"><button type="button" class="ghost" data-view="week">${esc(t('today.week'))}</button><button type="button" class="ghost" data-view="catalog">${esc(t('today.all'))}</button></div></div>`;
      const next = later.length ? `<section class="day-section day-future" aria-labelledby="day-next"><div class="day-title"><h3 id="day-next" tabindex="-1">${esc(t(s.dayMeet ? 'day.nextMeet' : 'day.next'))}</h3></div><ul class="list">${later.map(({p,d},i) => pick(p, 'next:' + i, d, null)).join('')}</ul></section>` : (!events.length ? `<p class="hint">${esc(t('day.noNext'))}</p>` : '');
      const noEvents = `<p class="hint day-missing">${esc(t('day.noEvents'))}${later.length ? ' ' + shortcut('next', t(later[0].p.event ? 'day.nextOn' : 'day.nextUsual', {date: F.dayDate(later[0].d)})) : ''}</p>`;
      const has = events.length + ordered.length;
      const dayMap = ordered.length && ordered.some(p => K.onMap(p.card)) ?
        `<details class="day-map" data-place-map="${date}"${s.mapDate === date ? ' open' : ''}><summary>${ICON.pin(17)}${esc(t('day.map'))}</summary>${s.mapDate === date ? mapBox(ordered.map(p => p.card)) : ''}</details>` : '';
      // Only offer to relax a condition when doing so really brings places back.
      const alternatives = !ordered.length && s.dayFree && (C.walkUpPlaces(date, {age: a0, near}).some(within) ||
        C.dayPicks(date, {age: a0, near, limit: Infinity, weekCounts: false, only: within}).picks.some(p => !event(p)));
      const back = alternatives ? `<button type="button" class="day-link" data-day-restore>${esc(t('day.restore'))}${ICON.chev(16)}</button>` : '';
      const current = !has ? (later.length || back ? `<p class="hint day-missing">${esc(t('day.empty'))}</p>` : empty) : (events.length ? group(events, 'events', 2, 'day.allEvents', ordered.length ? shortcut('places', t('day.seePlaces')) : '') : noEvents) +
        (ordered.length ? group(ordered, 'places', 3, 'day.allPlaces') + dayMap : `<p class="hint">${esc(t('day.noPlaces'))}</p>`);
      return {has, places: ordered.map(p => p.card), html: controls + current + back + next + (!has && radius ? `<button type="button" class="ghost" data-today="near">${esc(t('day.radius'))}</button>` : '')};
    }
    function today({date, weather = null, noticeOpen = false, advice = '', onPlaces = null}) {
      const K = window.MinitandemCatalogue, s = state(), near = s.near, a0 = age(), start = C.today(), town = near?.kind === 'town' ? near.name : '';
      const days = [0, 1, 2, 3, 4, 5, 6].map(n => K.addDays(start, n)), offset = Math.max(0, days.indexOf(date));
      const from = C.startPoint(near), found = from && weather?.day(from.id, date), line = found && found.max !== null && found.kind ? {...found, name: from.name} : null;
      const opts = limit => ({age: a0, near, limit, weekCounts: false});
      const mode = ctx.advice?.() && weather?.enabled() && MODES.includes(advice) && soon(date) ? advice : '';
      const main = mode ? {has: false, html: ''} : daySections(date, near, a0, weather);
      if (!mode && onPlaces) onPlaces(main.places);
      const ageText = Number.isFinite(a0) ? F.ageLabel(a0) : t('today.anyAge');
      const placeText = near ? (town || t('today.location')) : t('today.setTown');
      const who = `<div class="t-who"><button type="button" class="t-pill${Number.isFinite(a0) ? ' on' : ''}" data-today="age" aria-haspopup="dialog">${esc(ageText)}<span class="sr">, ${esc(t('today.changeAge'))}</span>${ICON.chev(14)}</button>` +
        `<button type="button" class="t-pill${near ? ' on' : ''}" data-today="near" aria-haspopup="dialog">${ICON.pin(16)}${esc(placeText + (near && s.dayRadius ? ' · ' + s.dayRadius + '\u00a0km' : ''))}<span class="sr">, ${esc(t('today.changeNear'))}</span>${ICON.chev(14)}</button></div>`;
      const strip = `<div class="t-days" role="group" aria-label="${esc(t('today.days'))}">${days.map((d, n) => dayButton(d, n, date, town)).join('')}</div>`;
      const picks = main.html;
      let blocks = '';
      if (!mode && offset === 0 && !s.dayFree && !s.dayMeet && !s.dayStrict && !s.dayRadius) {
        const head = (id, title, day, extra) => `<div class="t-bhead"><h3 id="${id}"><button type="button" data-pick-day="${day}">${esc(title)}${ICON.chev(16)}</button></h3>${extra}</div>`;
        const next = C.dayPicks(days[1], opts(3));
        if (next.picks.length) blocks += `<section class="t-block" aria-labelledby="tb-tomorrow">` + head('tb-tomorrow', t('week.tomorrow', {date: F.dayDate(days[1])}), days[1],
          `<button type="button" class="linkbtn" data-pick-day="${days[1]}">${esc(t('today.options', {n: next.count}))}</button>`) + `<ul class="list t-short">${next.picks.map((p, i) => shortRow(p, 'tomorrow:' + i, days[1])).join('')}</ul></section>`;
        const weekend = K.weekendAhead(start).map(d => ({d, r: C.dayPicks(d, opts(3))})).filter(x => x.r.picks.length);
        if (weekend.length) {
          const mixed = [];
          for (let i = 0; mixed.length < 3 && weekend.some(x => x.r.picks[i]); i++) for (const x of weekend) if (x.r.picks[i] && mixed.length < 3) mixed.push({d: x.d, p: x.r.picks[i]});
          mixed.sort((x, y) => (x.d + (x.p.start || '99:99')).localeCompare(y.d + (y.p.start || '99:99')));
          const dayButtons = weekend.map(x => `<button type="button" class="linkbtn" data-pick-day="${x.d}">${esc(F.dayDate(x.d))} · ${esc(t('today.options', {n: x.r.count}))}</button>`).join('');
          blocks += `<section class="t-block" aria-labelledby="tb-weekend">` + head('tb-weekend', t('today.weekend'), weekend[0].d, `<span class="t-bdays">${dayButtons}</span>`) +
            `<ul class="list t-short">${mixed.map((x, i) => shortRow(x.p, 'weekend:' + i, x.d, t('weekday.' + K.weekdayOf(x.d)))).join('')}</ul></section>`;
        }
      }
      const heading = `<h2 class="t-head" id="todayTitle" tabindex="-1"><span>${esc(offset === 0 ? t('today.name') : offset === 1 ? t('today.nextName') : capital(F.weekdayLong(date)))}</span> <small>${esc(offset < 2 ? capital(F.dayLong(date)) : F.dayMonth(date))}</small></h2>`;
      const sky = !line ? '' : `<span class="t-sky">${skyIcon(line.kind, 28)}<b>${esc(tempRange(line.min, line.max))}</b></span><small>${esc(line.name)} · ${esc(t('weather.' + line.kind) + asOf(line))}</small>`;
      return `<div class="t-top">${heading}<div class="t-wx" data-wx="start">${sky}</div></div>` + strip + who + dayNotice(date, town, noticeOpen) + (ctx.advice?.() && weather?.enabled() ? `<div data-wx="chips"${weather.pending() && C.dayPicks(date, {age: a0, near, limit: 1, only: a => Boolean(C.forecastPoint(a))}).count ? ' class="wait"' : ''}>${outingChips(date, mode, weather)}</div>` : '') + (mode ? `<div data-wx="advice" data-hours>${outingList(date, mode, weather)}</div>` : picks + blocks) +
        `<div class="t-foot">${main.has ? `<button type="button" class="ghost" data-view="week">${esc(t('today.week'))}</button>` : ''}` +
        `<p class="hint t-credit" data-wx="credit">${line || /<span class="p-wx[^>]*><(?!\/)/.test(picks) ? weatherCredit() : ''}</p></div>`;
    }
    const weatherCredit = () => `${esc(t('today.weatherCredit'))} <a class="inline-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo.com</a>`;

    /* ---------- filter panel ---------- */
    function placeOptionsHtml() {
      const {districts, towns} = C.placeOptions();
      return `<option value="">${esc(t('place.anywhere'))}</option><optgroup label="${esc(t('place.districts'))}">${districts.map(o => `<option value="${esc(o.value)}">${esc(o.name)} (${o.count})</option>`).join('')}</optgroup>` +
        `<optgroup label="${esc(t('place.towns'))}">${towns.map(o => `<option value="${esc(o.value)}">${esc(o.name)} (${o.count})</option>`).join('')}</optgroup>`;
    }
    const chip = (kind, val, label, count) => `<button type="button" class="chip" data-kind="${kind}" data-val="${esc(val)}" aria-pressed="false">${esc(label)}${count !== undefined ? ` <span class="num">${count}</span>` : ''}</button>`;
    const group = (id, label, body, cls = 'group') => `<fieldset class="${cls}" id="${id}"><legend class="glabel">${esc(label)}</legend>${body}</fieldset>`;
    const switchRow = (id, label, hint) => `<div class="switchrow"><div><span class="sw-t" id="${id}L">${esc(label)}</span>${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</div><button type="button" class="switch" id="${id}" role="switch" aria-checked="false" aria-labelledby="${id}L"></button></div>`;
    // The child's age: the field, the buttons 0 to 6 and a hint; extra goes at the end of the group (the list's switch for unknown ages).
    // The Daycare panel (childcare-views.js) uses the same group, so the age is one choice for both lists.
    function ageGroup(hint = t('filter.ageHint'), extra = '') {
      const ageButtons = [0, 1, 2, 3, 4, 5, 6].map(n => `<button type="button" class="chip age" data-age="${n}" aria-pressed="false" aria-label="${esc(n === 0 ? `0 (${F.ageLabel(0)})` : F.ageLabel(n))}">${n}</button>`).join('');
      return `<fieldset class="group" id="g-age"><legend class="glabel">${esc(t('filter.age'))}</legend>` +
        `<div class="agebox"><input class="field" id="age" type="number" inputmode="numeric" min="0" max="6" step="1" placeholder="${esc(t('common.any'))}" aria-label="${esc(t('filter.ageInput'))}" aria-describedby="ageHint"><span class="unit">${esc(t('filter.ageUnit'))}</span></div>` +
        `<div class="chips ages" role="group" aria-label="${esc(t('filter.agePick'))}">${ageButtons}</div>` +
        `<div id="ageMonthsRow" class="agemonths" hidden><label for="ageMonths">${esc(t('filter.ageMonths'))}</label><span class="select"><select class="field" id="ageMonths" aria-describedby="ageHint"></select></span></div>` +
        `<p class="hint" id="ageHint" data-text="${esc(hint)}">${esc(hint)}</p>` + extra + '</fieldset>';
    }
    function panel() {
      const count = key => C.activities.filter(a => !['closed', 'excluded'].includes(a.status) && (key.field === 'trait' || key.value === 'meet' ? C.is(a, key.value) : a[key.field] === key.value)).length;
      // The four questions the filters answer, after the age and the place. A choice no published card bears out is not offered.
      const ask = key => `<h3 class="ask">${esc(t('ask4.' + key))}</h3>`;
      const traitGroup = (id, kind, keys) => { const offered = keys.map(k => [k, count({field: 'trait', value: k})]).filter(([, n]) => n);
        return offered.length ? group(id, t('filter.' + kind), `<div class="chips">${offered.map(([k, n]) => chip(kind, k, t(kind + '.' + k), n)).join('')}</div><p class="hint">${esc(t('filter.' + kind + 'Hint'))}</p>`) : ''; };
      // The distance controls stay the first group; the first screen of the List's filters (filterHome) follows, and app.js syncScreens puts
      // it and its way back at the top of the panel.
      return nearGroup() + filterHome() + ageGroup(t('filter.ageHint'), `<div id="unkRow" hidden>${switchRow('unk', t('filter.unknownAge'), t('filter.unknownAgeHint'))}</div>`) +
        `<div class="group" id="g-place"><label class="glabel" for="place">${esc(t('filter.place'))}</label><span class="select"><select class="field" id="place">${placeOptionsHtml()}</select></span></div>` +
        ask('where') +
        traitGroup('g-kind', 'kind', C_KEYS.kind) + traitGroup('g-animal', 'animal', C_KEYS.animal) +
        group('g-cat', t('filter.category'), `<div class="chips">${C_KEYS.category.map(k => chip('cat', k, t('category.' + k), count({field: 'category', value: k}))).join('')}</div>`) +
        ask('when') +
        group('g-when', t('filter.when'), `<div class="chips">${C_KEYS.when.map(k => chip('when', k, t('when.' + k))).join('')}</div><p class="hint">${esc(t(holidaysKnown(C.whenDates?.('week') || []) ? 'filter.whenHintKnown' : 'filter.whenHint'))}</p>` + timeControl()) +
        group('g-days', t('filter.days'), `<div class="chips">${C_KEYS.days.map(n => chip('day', String(n), t('weekday.' + n))).join('')}</div>`) +
        ask('format') +
        group('g-fmt', t('filter.format'), `<div class="chips">${C_KEYS.format.map(k => chip('fmt', k, t('format.' + k), count({field: 'format', value: k}))).join('')}</div>`) +
        ask('conditions') +
        group('g-book', t('filter.booking'), `<div class="chips">${['walkin', 'booked', 'bookask'].map(k => chip('preset', k, t('preset.' + k))).join('')}</div>`) +
        group('g-cond', t('filter.conditions'), `<div class="chips">${chip('indoor', '1', t('filter.indoor'))}${['short'].map(k => chip('preset', k, t('preset.' + k))).join('')}${P.needKeys.map(k => chip('need', k, t('needs.' + k))).join('')}</div><p class="hint">${esc(t('filter.conditionsHint'))}</p>`) +
        `<div class="group" id="g-adult">${switchRow('adult', t('filter.withAdult'), t('filter.withAdultHint'))}</div>` +
        group('g-lang', t('filter.language'), `<div class="chips">${C_KEYS.language.map(k => chip('lang', k, t('langFilter.' + k))).join('')}</div><p class="hint">${esc(t('filter.languageHint'))}</p>`) +
        group('g-price', t('filter.price'), `<div class="chips">${C_KEYS.price.map(k => chip('price', k, t('priceFilter.' + k))).join('')}</div>`) +
        group('g-status', t('filter.status'), `<div class="chips">${C_KEYS.status.map(k => chip('status', k, t('statusFilter.' + k))).join('')}</div>`) +
        `<div class="group" id="g-sort"><label class="glabel" for="sort">${esc(t('filter.sort'))}</label><span class="select"><select class="field" id="sort">${C_KEYS.sort.map(k => `<option value="${k}"${k === 'near' && !state().near ? ' disabled' : ''}>${esc(t('sort.' + k))}</option>`).join('')}</select></span></div>` +
        // On the screen of activities and places: the choices that list nothing with the other filters, folded behind one button (app.js).
        `<div class="fempty" id="fEmptyRow" hidden><button type="button" class="linkbtn" id="fEmpty" aria-expanded="false"></button><p class="hint">${esc(t('fscreen.emptyHint'))}</p></div>`;
    }
    // The time of day: one control for both widths. It stands in the "When" group; on the phone's first screen app.js (syncScreens) moves it
    // under the day buttons. The clock field shows only for a start time of the visitor's own.
    function timeControl() {
      const options = [['', 'any'], ['morning', 'morning'], ['afternoon', 'afternoon'], ['evening', 'evening'], ['from', 'custom']];
      return `<div class="ftime" id="timeRow"><label class="glabel" for="timeSel">${esc(t('daytime.label'))}</label><span class="select"><select class="field" id="timeSel" aria-describedby="timeHint">${options.map(([value, key]) => `<option value="${value}">${esc(t('daytime.' + key))}</option>`).join('')}</select></span>` +
        `<div class="ftime-from" id="timeFromRow" hidden><label for="timeFrom">${esc(t('daytime.fromLabel'))}</label><input class="field short" type="time" id="timeFrom"></div><p class="hint" id="timeHint">${esc(t('daytime.hint'))}</p></div>`;
    }
    // The words of a chosen time, for its chip and the note beside the results.
    const timeLabel = value => value.startsWith('from:') ? t('daytime.fromTime', {time: value.slice(5)}) : t('daytime.' + value);
    /* The first screen of the List's filters (app.js filterScreen): the age and the place, three days, four conditions chosen often, then the
       way to the other groups, each with what is chosen in it. Every button sets the same filters as the groups below; nothing here is kept
       apart. Shown in the List only; the other views show the groups as before. */
    const HOME_PREFS = [['fmt', 'meet', 'format.meet'], ['preset', 'walkin', 'preset.walkin'], ['price', 'free', 'priceFilter.free'], ['indoor', '1', 'fhome.indoor']];
    function filterHome() {
      const go = (screen, icon, label, extra = '') => `<button type="button" class="fgo" data-fscreen="${screen}">${icon}<span class="fgo-t"><span class="fgo-l">${esc(label)}</span><small class="fgo-v" data-sum="${screen}"></small>${extra}</span>${ICON.chev(16)}</button>`;
      const day = (val, label) => `<button type="button" class="fday" data-fkind="when" data-fval="${val}" aria-pressed="false">${esc(label)}</button>`;
      return `<button type="button" class="fback" id="fBack" aria-label="${esc(t('fscreen.back'))}" hidden>${ICON.back(18)}<span>${esc(t('filters.title'))}</span></button>` +
        `<div class="fhome" id="fhome" hidden>` +
        `<div class="ffields">${go('age', ICON.face(20), t('fhome.age'))}${go('place', ICON.pin(20), t('fhome.place'))}</div>` +
        // Shown while the phone's List has a time of day, which has no "Near me" above its results (app.js syncScreens).
        `<button type="button" class="ghost fnear" id="fNear" hidden>${ICON.pin(18)}${esc(t('near.open'))}</button>` +
        `<h3 class="fh" id="fhWhen">${esc(t('fhome.when'))}</h3><div class="fdays" role="group" aria-labelledby="fhWhen">${day('today', t('when.today'))}${day('weekend', t('when.weekend'))}${day('week', t('fhome.week'))}</div>` +
        `<p class="hint fdaynote" id="fDayNote" hidden>${esc(t('fhome.dayNote'))}</p>` +
        `<h3 class="fh" id="fhPrefs">${esc(t('fhome.prefs'))}</h3><div class="fprefs" role="group" aria-labelledby="fhPrefs">${HOME_PREFS.map(([kind, val, key]) => `<button type="button" class="fpref" data-fkind="${kind}" data-fval="${val}" aria-pressed="false">${esc(t(key))}</button>`).join('')}</div>` +
        `<div class="flinks">${go('things', ICON.grid(20), t('fscreen.things'))}${go('language', ICON.speech(20), t('filter.language'))}${go('extra', ICON.lines(20), t('fscreen.extra'), `<small class="fgo-h">${esc(t('fscreen.extraHint'))}</small>`)}</div>` +
        `</div>`;
    }
    // Where distances are measured from: the browser's location (one request, kept in memory) or the centre of a town. The state line
    // and the clear button are filled in by app.js.
    function nearGroup() {
      const towns = C.centreTowns().map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
      return `<div class="group" id="g-near" role="group" aria-labelledby="nearL"><span class="glabel" id="nearL">${esc(t('near.title'))}</span>` +
        `<button type="button" class="ghost near-geo" id="nearGeo">${ICON.pin(18)}${esc(t('near.useLocation'))}</button>` +
        `<label class="near-or" for="nearTown">${esc(t('near.town'))}</label><span class="select"><select class="field" id="nearTown"><option value="">${esc(t('near.townNone'))}</option>${towns}</select></span>` +
        `<label class="near-or" for="nearRadius">${esc(t('near.radius'))}</label><span class="select"><select class="field" id="nearRadius">${window.MinitandemCatalogue.RADIUS_KEYS.map(km => `<option value="${km}">${esc(km ? t('near.radiusKm', {km}) : t('near.radiusAny'))}</option>`).join('')}</select></span>` +
        `<p class="hint" id="nearState" role="status" aria-live="polite"></p><button type="button" class="linkbtn near-clear" id="nearClear" hidden>${esc(t('near.clear'))}</button>` +
        `<p class="hint">${esc(t('near.hint'))}</p></div>`;
    }
    const C_KEYS = {category: window.MinitandemCatalogue.CATEGORY_KEYS, format: window.MinitandemCatalogue.FORMAT_FILTER_KEYS, kind: window.MinitandemCatalogue.KIND_KEYS, animal: window.MinitandemCatalogue.ANIMAL_KEYS, when: window.MinitandemCatalogue.WHEN_KEYS.filter(Boolean),
      days: window.MinitandemCatalogue.DAY_KEYS, language: window.MinitandemCatalogue.LANGUAGE_KEYS, price: window.MinitandemCatalogue.PRICE_KEYS, status: window.MinitandemCatalogue.STATUS_FILTER_KEYS,
      preset: window.MinitandemCatalogue.PRESET_KEYS.filter(Boolean), sort: window.MinitandemCatalogue.SORT_KEYS};

    /* ---------- card page ---------- */
    const fr = (label, value) => `<div class="fr"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
    const np = (value) => value ? esc(value) : `<span class="np">${esc(t('common.notPublished'))}</span>`;
    // The short fields of a card (data-summaries.js, editorial/summary-contract.mjs), in the card's language: a is the shown card, translated
    // with its summary. Not after their date, on that date not after the last session or hour of the day, and not on a card shown in English for want of a current translation.
    const summaryFor = a => !ctx.inEnglish?.(a) && (() => {
      const s = window.MINITANDEM_SUMMARIES?.[a.id];
      return s && a.summary && (!s.until || s.until > C.today() || (s.until === C.today() && !C.doneToday(a.english || a))) ? a.summary : null;
    })();
    const section = (title, body, cls = '') => `<section class="dsec ${cls}"><h3>${esc(title)}</h3>${body}</section>`;
    const bullets = (items, lang = '') => `<ul class="plain"${lang}>${items.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
    // The first source that still has a page; one that only stands in for a dead address comes after the others.
    const organiserURL = a => {
      const urls = a.sources.map(s => s.url).filter(url => /^https:\/\//i.test(url));
      // A poster comes first on some cards; when the last official check read a page of the same site, that page is where a group is chosen.
      const pdf = url => /\.pdf(?:[?#]|$)/i.test(url), host = url => new URL(url).hostname, last = (a.research?.findings || []).filter(f => f.kind === 'official').at(-1)?.url;
      if (urls[0] && pdf(urls[0]) && last && !pdf(last) && urls.includes(last) && host(last) === host(urls[0]) && liveURL(last) === last) return last;
      return urls.find(url => liveURL(url) === url) || urls.map(liveURL).find(Boolean) || '';
    };
    // Links to Google Maps, only for a card that says where it is (planning.js placeTarget): directions to an address, a search for a
    // described place. Without either there is no link and the text says so; the town centre is not offered instead.
    const mapURL = query => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    // Sessions at several places have no link of their own above the dates: each date leads to its place (dateRows).
    const placeLink = (a, target = P.variedAddress(a) ? null : P.placeTarget(a)) => {
      return !target ? '' : target.exact ? link(routeURL(a, target.query), ICON.route(18) + esc(t('card.directions')), 'ghost') : link(mapURL(target.query), ICON.pin(18) + esc(t('card.map')), 'ghost');
    };
    const sourceLink = a => { const url = organiserURL(a); return url ? `<span class="sub">${link(url, esc(t('fact.addressSource')) + ICON.out(14), 'inline-link addr-source')}</span>` : ''; };
    const routeURL = (a, address = P.placeTarget(a)?.query) => {
      const origin = personal().origin ? personal().origin + ', Switzerland' : '';
      return `https://www.google.com/maps/dir/?api=1${origin ? '&origin=' + encodeURIComponent(origin) : ''}&destination=${encodeURIComponent(address)}`;
    };
    function saveButton(card) {
      const a = shown(card), on = personal().favorites.includes(a.id);
      return `<button type="button" class="iconbtn save-button${on ? ' saved' : ''}" data-save="${esc(a.id)}" aria-pressed="${on}" aria-label="${esc(t(on ? 'card.unsave' : 'card.save'))}${F.colon()} ${esc(a.name)}" title="${esc(t(on ? 'card.unsave' : 'card.save'))}">${on ? ICON.bookmarkOn(20) : ICON.bookmark(20)}</button>`;
    }
    // The age as the price field takes it, in half years already reached: 30 months is 2.5, 4 months 0.
    const halfYears = age => Number.isFinite(age) ? Math.floor(age * 2 + 1e-9) / 2 : null;
    // A minimum weight beside the age: said wherever the age matches, because the age alone decides nothing.
    const weightText = a => P.ageKilos(a) ? t('fit.weightFrom', {kg: P.ageKilos(a)}) : t('fit.weight');
    const weightMark = a => Number.isFinite(age()) && P.ageWeight(a) && C.ageFit(a, age()) === true ? `<span class="r-mark ask">${esc(P.ageKilos(a) ? t('row.weight', {kg: P.ageKilos(a)}) : t('row.weightAsk'))}</span>` : '';
    function ageFitNote(a) {
      const a0 = age();
      if (!Number.isFinite(a0)) return '';
      const fit = C.ageFit(a, a0), rec = P.ageRecommended(a);
      if (rec && fit === null) return `<span class="fitnote unknown" id="detail-age-fit">${esc(t('fit.admitted', rec))}</span>`;
      // Found by the year, but not sure for every child of it: the limit in months, and a weight if one is asked for, instead of a tick.
      const part = fit === true && P.agePart(a, a0), weight = fit === true && P.ageWeight(a);
      if (part || weight) {
        const short = part ? F.ageShort({...a, min: part.from ?? null, max: part.upTo ?? null}) : '', limit = short.charAt(0).toLowerCase() + short.slice(1);
        return `<span class="fitnote unknown" id="detail-age-fit">${esc([limit && t('fit.part', {limit, age: F.ageBare(a0)}), weight && weightText(a)].filter(Boolean).join(' '))}</span>`;
      }
      if (fit === true && !P.ageAssumed(a)) return `<span class="fitnote" id="detail-age-fit">${ICON.tick(14)}${esc(t('fit.yes', {age: F.ageBare(a0)}))}</span>`;
      if (fit === false) return `<span class="fitnote mismatch" id="detail-age-fit">${esc(t('fit.no', {age: F.ageBare(a0)}))}</span>`;
      return `<span class="fitnote unknown" id="detail-age-fit">${esc(t('fit.unknown', {age: F.ageBare(a0)}))}</span>`;
    }
    function dateRows(a) {
      const byTime = (x, y) => (x.date + (x.start || '')).localeCompare(y.date + (y.start || ''));
      const events = a.events.slice().sort(byTime);
      const varying = P.addressByDate(a), places = P.variedAddress(a);
      const wherePart = e => { const where = P.eventAddress(a, e), target = places && where && C.inFuture(e) && P.placeTarget(a, e); return !where ? esc(t('common.addressTbc')) : target ? link(mapURL(target.query), `${ICON.pin(14)}<span class="sr">${esc(t('card.map') + F.colon())} </span>${esc(where)}`, 'inline-link') : esc(where); };
      const line = e => {
        const future = C.inFuture(e), idx = a.events.indexOf(e), rule = future && e.start ? sessionRules(a, e.date, e.start)[0] : null;
        return `<li class="drow${future ? '' : ' past'}"><span class="dtxt"><span class="dwhen">${esc(F.dayDate(e.date))} · ${esc(F.clockLabel(e))}${future ? '' : ` <span class="sr">(${esc(t('date.passedShort'))})</span><span aria-hidden="true">· ${esc(t('date.passedShort'))}</span>`}</span>${e.title ? `<span class="dsub">${esc(e.title)}</span>` : ''}${varying ? `<span class="dsub">${wherePart(e)}</span>` : ''}${rule ? `<span class="dsub">${esc(sessionText(rule))}</span>` : ''}</span>` +
          (future ? `<span class="dacts"><button type="button" class="iconbtn" data-plan="${esc(a.id)}" data-plan-event="${idx}" aria-label="${esc(t('dates.plan', {date: F.dayDate(e.date)}))}" title="${esc(t('visit.plan'))}">${ICON.calPlus(20)}</button><button type="button" class="iconbtn" data-ics="${esc(a.id)}" data-event="${idx}" aria-label="${esc(t('dates.ics', {date: F.dayDate(e.date)}))}" title="${esc(t('dates.icsTitle'))}">${ICON.download(20)}</button></span>` : '') + '</li>';
      };
      // Upcoming dates first; dates that have passed are folded away unless they are all there is.
      const coming = events.filter(C.inFuture), gone = events.filter(e => !C.inFuture(e));
      const head = coming.slice(0, 8), rest = coming.slice(8);
      return `<p class="admission ${P.admission(a)}">${esc(F.accessText(a))}</p>` +
        (head.length ? `<ul class="dlist">${head.map(line).join('')}</ul>` : '') +
        (rest.length ? `<details class="more"><summary>${esc(t('dates.showAll', {n: P.countDays(coming)}))}</summary><ul class="dlist">${rest.map(line).join('')}</ul></details>` : '') +
        (coming.length && feedOn() && !C.isArchive(a) ? `<p class="dfeed"><button type="button" class="linkbtn" data-action="calendar-card">${ICON.calPlus(18)}${esc(t('feed.card'))}</button></p>` : '') +
        (gone.length ? (head.length ? `<details class="more"><summary>${esc(t('dates.past', {n: gone.length}))}</summary><ul class="dlist">${gone.map(line).join('')}</ul></details>` : `<ul class="dlist">${gone.map(line).join('')}</ul>`) : '');
    }
    function cost(a) {
      const tariff = a.practical?.tariff;
      if (!tariff) return a.priceKind === 'course' ? section(t('cost.title'), `<p>${esc(F.courseNote(a))}</p>`, 'cost-section') : '';
      const result = P.familyPrice(a, halfYears(age()), 1);
      return section(t('cost.title'), `<div class="costbox"><label class="costl" for="family-adults">${esc(t('cost.adults'))}<input class="field short" id="family-adults" type="number" min="1" max="4" step="1" value="1"></label>` +
        `<div id="family-children"><label class="costl">${esc(t('cost.childAge'))}<input class="field short family-child-age" type="number" min="0" max="15" step="0.5" value="${esc(halfYears(age()) ?? '')}"></label></div>` +
        `<button type="button" class="linkbtn" data-action="add-child">${esc(t('cost.addChild'))}</button>` +
        `<p id="family-total" class="family-total" role="status" aria-live="polite">${result ? 'CHF ' + F.amount(result.total) : esc(t('cost.unknownAge'))}</p><p id="family-breakdown" class="hint">${result ? esc(t('cost.breakdown', {adults: F.amount(result.adultTotal), children: result.childTotals.map(F.amount).join(' + ')})) : ''}</p>` +
        `<p class="hint">${esc(tariff.note)}</p>${tariff.source === a.supersededFlyer ? '' : link(tariff.source, esc(t('cost.tariffSource')) + ICON.out(14), 'inline-link')}</div>`, 'cost-section');
    }
    function visitRows(entries) {
      return entries.map(([id, v]) => {
        const card = C.byId.get(v.activity), a = shown(card), label = visitLabel(v);
        const more = state().view === 'saved' && state().outingDate !== v.date && v.date >= C.today() ? otherDates(card, v) : '';
        return `<div class="visit-row"><div><strong>${esc(label)}</strong><p>${esc(a.name)}</p>${v.eventVenue ? `<p class="hint">${esc(v.eventVenue)}</p>` : ''}<p class="hint">${esc(t('booking.' + v.booking))}${v.outcome ? ' · ' + esc(t('outcome.' + v.outcome)) : ''}</p>${!v.date || v.date >= C.today() ? beforeYouGo(a, v) : ''}${more}</div><button type="button" class="iconbtn" data-edit-visit="${esc(id)}" aria-label="${esc(t('visit.edit'))}${F.colon()} ${esc(a.name)}, ${esc(label)}" title="${esc(t('visit.edit'))}">${ICON.pencil(20)}</button></div>`;
      }).join('');
    }
    const visitTime = v => v.time && v.eventEnd ? v.time + '–' + v.eventEnd : v.time;
    const visitLabel = v => (v.date ? F.dateLabel(v.date) : t('visit.noDate')) + (v.time ? ' · ' + visitTime(v) : '');
    const visitsFor = id => Object.entries(personal().visits).filter(([, v]) => v.activity === id).sort(([, a], [, b]) => (b.date + b.time).localeCompare(a.date + a.time));
    function visitPlans(a) {
      const entries = visitsFor(a.id);
      return `<section class="dsec visit-plans"><h3>${esc(t('visit.title'))}${entries.length ? ' · ' + entries.length : ''}</h3>${visitRows(entries)}<button type="button" class="ghost" data-plan="${esc(a.id)}">${ICON.calPlus(18)}${esc(t('visit.plan'))}</button><p class="hint">${esc(t('visit.note'))}</p></section>`;
    }
    function notesBox(a) {
      return section(t('mine.title'), `<label class="glabel" for="personal-status">${esc(t('mine.status'))}</label><span class="select"><select class="field" id="personal-status">${C.PERSONAL.map(v => `<option value="${v}" ${personal().statuses[a.id] === v ? 'selected' : ''}>${esc(keyed('personalStatus', v))}</option>`).join('')}</select></span>` +
        `<label class="glabel" for="personal-note">${esc(t('mine.note'))}</label><textarea class="field area" id="personal-note" maxlength="10000" placeholder="${esc(t('mine.notePlaceholder'))}">${esc(personal().notes[a.id] || '')}</textarea><p class="hint" id="note-state">${esc(t(store.storageAvailable ? 'mine.stored' : 'mine.notStored'))}</p>`, 'mine');
    }
    // "Report an error": an e-mail to the directory with the card's name, id and link, written by the visitor's own mail app.
    function reportMail(a) {
      const link = (ctx.origin || '') + '/' + hashFor(a.id, 'catalog');
      return 'mailto:hello@minitandem.ch?subject=' + encodeURIComponent(t('report.mailSubject', {name: a.name})) + '&body=' + encodeURIComponent(t('report.mailBody', {name: a.name, id: a.id, link}).replace(/\n/g, '\r\n'));
    }
    // visit: {date, weather}: the day the card was opened from and the forecast.
    function detail(card, {date = '', weather = null} = {}) {
      const chosenDate = date;
      date ||= visitDate(card);
      // why: '' when the card is shown in the interface language, else why it is shown in English; card text then carries lang="en".
      const a = shown(card), status = C.statusOf(a, age()), seen = new Set(), why = ctx.inEnglish?.(a) || '', en = why ? ' lang="en"' : '';
      const cardText = text => `<span${en}>${esc(text)}</span>`;
      const key = text => C.norm(text).replace(/\s+/g, ' ').trim();
      const take = text => { if (!text) return false; const k = key(text); if (seen.has(k)) return false; seen.add(k); return true; };
      take(a.intro); take(a.parentDetails);
      // The first screen: at most one notice, only for what stands against the trip or has to be settled before it, then the facts in rows.
      // What is not published is said in its row, in quiet type; it is never read as free, open to all or without booking.
      const S = !why && summaryFor(a), all = P.warnings(a, C.today(), C.isOver(card)), access = P.access(a);
      const over = C.isOver(card) && all.find(w => ['scheduleExpired', 'datesPassed'].includes(w.code)), ranOut = hoursRanOut(card), live = !over || ranOut;
      const own = a.practical?.warnings || [], english = (a.english || a).practical?.warnings || [], aligned = own.length === english.length;
      const upcoming = C.upcoming(a), part = live && P.groupFull(a, C.today()), noticed = new Set();
      const groups = P.ageGroups(a), timed = groups.length && groups.every(g => g.time);
      // The session the page speaks of, and its day when that alone is past the lead time while another date is still open.
      const session = upcoming.find(e => e.date === date) || upcoming[0];
      const lateDay = session && !C.deadlinePassed(card) && C.dayTooLate(card, session.date) ? session.date : '';
      const {singleVisit, checkPlaces} = P.visitConditions(a), single = cautions(a).single;
      const note = placesToCheck(notice());
      // A request to check places is said once on the first screen, beside whatever else is said there, unless the card is closed or over.
      function placesToCheck(out) {
        if (checkPlaces !== true || access === 'full' || part || over || C.isArchive(card)) return out;
        // Read from older wording, it is our advice, not a request of the organiser's.
        if (!out) return {title: t('first.checkPlaces'), text: t(P.derivedConditions(a).includes('checkPlaces') ? 'first.checkPlacesDerived' : 'first.checkPlacesMore')};
        return {...out, extra: t('first.checkPlacesNote')};
      }
      // The one notice {title, text, card (the text is the card's own), settles (it is about booking or places)}, the most serious first.
      function notice() {
        const plain = (title, text = '', more = {}) => ({title, text, ...more}), place = !P.hasAddress(a) && !a.events.some(e => P.eventAddress(a, e)) && (a.format !== 'self' || !P.placeTarget(a));
        if (C.isArchive(card)) return plain(warningText(all.find(w => ['closed', 'archived'].includes(w.code)) || {code: 'closed'}));
        // The short text says in the card's own words what to do; it stands under the action.
        const advice = S && S.action !== 'go' ? S.verdict : '';
        let settle = {full: () => plain(t('first.full'), t('first.fullMore') + (P.checkAge(a, C.today()) === null ? '' : ' ' + t('first.lastLook', {date: F.dateLabel(a.checked)})), {settles: true}), book: () => plain(t('first.book'), advice || (checkPlaces === true ? '' : t('first.bookMore')), {settles: true}),
          course: () => plain(t('first.course'), advice || t('first.courseMore'), {settles: true}), ask: () => plain(t('first.ask'), advice || t('first.askMore'), {settles: true})}[access];
        // A group kept out of Today for its enrolment or membership: that constraint instead of the general words. What follows outranks it.
        const gate = ['book', 'ask'].includes(access) ? P.enrolmentGate(card) : '';
        if (gate) settle = () => plain(t('first.' + gate), [t('first.' + gate + 'More'), advice].filter(Boolean).join(' '), {settles: true});
        if (['book', 'course'].includes(access) && C.deadlinePassed(card)) settle = () => plain(t('row.deadlinePassed'), t('first.deadlineMore'), {settles: true, deadline: true});
        else if (['book', 'course'].includes(access) && lateDay) settle = () => plain(t('row.deadlinePassedFor', {date: F.dayDate(lateDay)}), t('first.otherDates'), {settles: true, deadline: true});
        // No single visits: before any booking or deadline wording (a course or a full group has its own, stronger notice).
        if (single) settle = () => plain(t('first.noSingle'), t(single === 'row.noSingleTrial' ? 'first.noSingleTrialMore' : 'first.noSingleMore'), {settles: true});
        if (over && ranOut && C.closedToday?.(card)) return plain(t('card.todayClosed'), t('first.hoursMore', {date: F.dateLabel(over.date)}));
        if (over) return !a.events.length ? plain(t('first.hours'), t('first.hoursMore', {date: F.dateLabel(over.date)})) : plain(t('warning.datesPassed'), t('first.passedMore'), {settles: true});
        const risk = P.obstacle(a);
        if (risk >= 0 && aligned) { noticed.add(own[risk]); return plain(t('first.risk'), own[risk], {card: true}); }
        if (C.closedToday?.(card)) return plain(t('card.todayClosed'), S?.action === 'season' ? S.verdict : '');
        if (P.closedNow(a) || S?.action === 'season') return plain(t('first.closedNow'), S?.action === 'season' ? S.verdict : '');
        if (access === 'full') { own.forEach((text, i) => { if (aligned && P.noPlaces(english[i])) noticed.add(text); }); return settle(); }
        if (part) {
          own.forEach((text, i) => { if (aligned && P.repeatsPlaces(english[i])) noticed.add(text); });
          return plain(t('first.places'), ...placesText());
        }
        const rules = P.entryRules(a);
        if (settle) { const out = settle(); if (rules.length) { out.text = [out.text, ...rules.map(F.ruleText)].join(' '); out.rules = true; } else if (place && a.format !== 'self') out.text += ' ' + t('first.placeMore'); return out; }
        if (place) return plain(t('first.place'), advice || t('first.placeMore'));
        if (rules.length) return plain(t('first.hours'), rules.map(F.ruleText).join(' '), {rules: true});
        return advice ? plain(t('first.ask'), advice, {settles: true}) : null;
      }
      // Which groups were full on which day. Up to three are named, more are counted where the times by age mark each of them. Groups that could
      // not be told apart are not named; a long note then stays below, a short one is shown as the card says it.
      function placesText() {
        const old = part.date && Math.round((Date.parse(C.today()) - Date.parse(part.date)) / 86400000) > P.PLACES_DAYS ? 'Old' : '', date = part.date && F.shortDate(part.date), names = part.groups.map(g => g.label), n = names.length;
        const say = (key, params) => [t(key + old, {...params, date}), {settles: true}];
        if (!n) return part.total || part.text.length > 160 ? [t(date ? 'first.groupsSome' : 'first.groupsSomeUndated', {date}), {settles: true}] : [part.text, {settles: true, card: true}];
        if (n === 1) return say('first.groupFull', {group: names[0]});
        if (n === part.total && n > 3) return say('first.groupsAll', {n});
        return n > 3 && timed ? say('first.groupsMany', {n, total: part.total}) : say('first.groupsFull', {groups: `${names.slice(0, -1).join(', ')} ${t('common.and')} ${names.at(-1)}`});
      }
      const noteHtml = note ? `<div class="d-note" role="note">${ICON.notice(26)}<p><strong>${esc(note.title)}</strong>${note.text ? ` <span${note.card ? en : ''}>${esc(note.text)}</span>` : ''}${note.extra ? ` <span>${esc(note.extra)}</span>` : ''}</p></div>` : '';
      // ----- the rows: an icon, the name of the fact, its value and one more line -----
      const quietWord = key => `<span class="np">${esc(t(key))}</span>`, sub = (text, lang = '') => text ? `<span class="sub"${lang}>${esc(text)}</span>` : '';
      const row = (icon, label, value, more = '', cls = '') => `<div class="kv-r${cls}"><dt>${ICON[icon](26)}<span>${esc(label)}</span></dt><dd>${value}${more}</dd></div>`;
      const strong = (text, lang = '') => text.length > 48 ? `<span class="long"${lang}>${esc(text)}</span>` : `<strong${lang}>${esc(text)}</strong>`;
      const SILENT = /^check the age\.?$|^(?:the )?(?:age(?: limits?| range)?|schedule|(?:public |daily )?(?:opening )?hours) (?:is |are )?(?:not published|not stated|to be confirmed)\.?$/i;
      // At a place families visit on their own, "the hours of free access to the playground are not published" says no more than silence does.
      const HUSH = /^(?:the )?(?:public |daily )?(?:opening |access )?hours(?: of (?:free access to )?the playground)? (?:is |are )?not (?:published|stated|confirmed)\.?$/i;
      const silentHours = text => SILENT.test(text) || a.format === 'self' && HUSH.test(text);
      const quiet = text => quietWord(/to be confirmed|not confirmed|^check /i.test(text) ? 'first.open' : 'tile.unknown');
      const left = []; // left: rows with a text the first screen shortened
      const ageRow = (() => {
        const known = F.bounds(a), short = F.ageShort(a), silent = SILENT.test(String((a.english || a).age).trim()), said = known ? {value: short, sub: a.age} : F.lead(a.age, {second: 60});
        if (S) return row('people', t('fact.age'), S.age ? strong(S.age) : quietWord('tile.unknown'), ageFitNote(a));
        if (!known && silent) return row('people', t('fact.age'), quiet((a.english || a).age), ageFitNote(a));
        if (!known && short === t('age.notPublished')) { left.push(row('people', t('fact.age'), `<span class="long"${en}>${esc(a.age)}</span>`)); return row('people', t('fact.age'), quietWord('first.open'), ageFitNote(a)); }
        const same = F.capital(String(a.age)).replace(/[.\s]/g, '') === F.capital(said.value).replace(/[.\s]/g, ''), more = groups.length ? t('first.groups', {n: groups.length}) : known ? (same || a.age.length > 84 || F.onlyAge(a.age) ? '' : a.age) : said.sub;
        if (groups.length ? !timed : known ? !same && !more && !F.onlyAge(a.age) : !said.whole) left.push(row('people', t('fact.age'), `<span class="long"${en}>${esc(a.age)}</span>`));
        return row('people', t('fact.age'), strong(said.value, known ? '' : en), (!known && !said.whole && !more ? sub(t('first.below')) : sub(more, groups.length ? '' : en)) + ageFitNote(a));
      })();
      const priceRow = (() => {
        const p = F.priceRow(a), open = all.some(w => w.code === 'priceUnclear') && !F.noPrice(a) ? sub(t('warning.priceUnclear')) : '';
        if (S) return row('ticket', t('first.price'), S.price ? strong(S.price) : quietWord('tile.unknown'), S.price || !/^price not published/i.test(window.MINITANDEM_SUMMARIES[a.id].priceNote || '') ? sub(S.priceNote) : '');
        if (!p.value) return row('ticket', t('first.price'), quietWord(p.open ? 'first.open' : 'tile.unknown'));
        if (!p.whole) left.push(row('ticket', t('first.price'), `<span class="long"${en}>${esc(a.price)}</span>`));
        // Words built here are in the interface's language, the card's own carry its language.
        const worded = Boolean(P.blockPrice(a)) || p.value === t('price.free'), unit = worded || a.priceKind === 'course' || P.byYear(a);
        return row('ticket', t('first.price'), strong(p.value, worded ? '' : en), sub(p.sub, unit && p.value !== t('price.free') ? '' : en) + (open && !p.sub ? open : !p.whole && !p.sub ? sub(t('first.below')) : ''));
      })();
      let hoursShown = false; // whether the row says the whole schedule
      const whenRow = (() => {
        const state = !C.isArchive(card) && !a.events.length && live && a.days.includes(window.MinitandemCatalogue.weekdayOf(C.today())) && !(a.scheduleValidThrough && a.scheduleValidThrough < C.today()) ? C.hoursOn(card, C.today()).state : '';
        const timedText = /\d{1,2}(?:[:.h]\d{2}|\s?[–-]\s?\d{1,2}\b)/.test((a.english || a).schedule),
          // A walk or a park without any hour has no hours that could fail to hold today.
          today = a.format === 'self' && !timedText ? '' : {usual: 'first.todayUsual', unsure: 'first.todayUnsure'}[state], more = today && !C.closedToday?.(card) ? sub(t(today)) : '';
        if (C.requiresSessionDate(card)) return row('calendar', t('tile.when'), strong(t('day.verifyDate')));
        if (upcoming.length) {
          // With a time for each age one session would stand for all of them.
          const e = upcoming.find(item => item.date === date) || upcoming[0], rest = P.countDays(upcoming) - 1, label = P.admission(a) === 'course' && !C.past(a).length ? 'first.start' : 'tile.when';
          return row('calendar', t(label), strong(F.capital(F.dayLong(e.date))), sub([timed ? t('first.timesByAge') : F.clockLabel(e), rest ? t(rest > 1 ? 'first.moreDates' : 'first.moreDate', {n: rest}) : ''].filter(Boolean).join(' · ')) + (rest && P.variedAddress(a) ? sub(t('first.placesByDate')) : ''));
        }
        if (S) return row('calendar', t('tile.when'), S.when ? strong(F.capital(S.when)) : quietWord('tile.unknown'), more);
        const day = P.undatedStart(a);
        if (day) return row('calendar', t('first.start'), strong(F.undatedDay(day)), sub(t('first.yearOpen')));
        if (silentHours(String((a.english || a).schedule).trim())) { hoursShown = true; return row('calendar', t('tile.when'), quiet((a.english || a).schedule)); }
        if (gone(card) && C.past(a).length) return row('calendar', t('tile.when'), `<span class="np">${esc(t('row.lastDate', {date: F.dateLabel(C.past(a).at(-1).date)}))}</span>`);
        // "Monday closed; Tuesday to Friday 11:00–21:30": the row starts with the first statement that opens.
        const all = F.statements(a.schedule), source = F.statements((a.english || a).schedule), shut = text => /\bclosed\b/i.test(text) && !/\d{1,2}[:.]\d{2}/.test(text);
        const from = all.length === source.length && shut(source[0]) ? Math.max(0, source.findIndex(text => !shut(text) && /\d{1,2}[:.]\d{2}/.test(text))) : 0;
        // "Saturdays 9 January to 20 March 2027: 4–12 months 09:50–10:20, …": the times by age stand below, the row says the days.
        const days = timed ? a.schedule.slice(0, Math.max(0, a.schedule.search(/\d{1,2}[:.h]\d{2}/))) : '', ahead = days.slice(0, Math.max(0, days.lastIndexOf(':'))).trim();
        const season = seasonLine(a), first = ahead ? {value: ahead, sub: '', whole: false} : from ? {value: all[from], sub: '', whole: false} : F.lead(a.schedule), head = season || F.capital(first.value.split(' · ')[0]);
        hoursShown = !season && first.whole && head === F.capital(first.value);
        // What holds in the holidays must not go missing with the rest of a long text.
        const shownText = head + (hoursShown ? first.sub : ''), off = !hoursShown && !more && /\bholidays?\b/i.test((a.english || a).schedule) && !/holiday|ferien|feiertag|vacances|férié/i.test(shownText) ? sub(t('first.holidays')) : '';
        return row('calendar', t('tile.when'), strong(head, season ? '' : en), hoursShown ? sub(first.sub, en) + more : (ahead ? sub(t('first.timesByAge')) : !season && (from || moreHours(a)) ? sub(t('time.more')) : '') + off + more);
      })();
      const trial = P.trialPrice(a), count = P.trialCount(a), settled = note?.settles && !(over && ranOut);
      // A stated deadline is said here, or in the notice above when it has passed: never the same message twice. A day past its own lead
      // time is named while another date can still be booked.
      const due = deadlineText(card), said = note?.deadline, hours = P.bookingDeadline(card)?.hours;
      const missed = due && lateDay && !said ? sub(t('row.deadlinePassedFor', {date: F.dayDate(lateDay)})) : '';
      // Under a notice of a passed deadline the row keeps only the lead time; a passed date has nothing left to add.
      const dueRow = !due ? '' : said && C.deadlinePassed(card) ? (hours ? row('booked', t('practical.booking'), strong(t('row.registerAhead', {n: hours}))) : '') : row('booked', t('practical.booking'), strong(due), missed);
      // Rules by session: the sessions of the day the page speaks of, each with its day and start; under a passed-deadline notice only
      // the one that is still open.
      // A card without dated sessions: the day it was opened for, so that another day's starts are not said of it.
      const rules = sessionRules(card, session?.date || chosenDate).filter(r => !said || !r.late);
      const rulesRow = rules.length ? row('booked', t('practical.booking'), strong(sessionText(rules[0])), rules.slice(1).map(r => sub(sessionText(r))).join('')) : '';
      const accessRow = !live ? '' : rulesRow ? rulesRow : due ? dueRow : singleVisit === false && !['course', 'full'].includes(access) ? (settled ? '' : row('booked', t('practical.singleVisit'), strong(t(single || 'row.noSingle'))))
        : access === 'free' ? row('booked', t('practical.booking'), strong(t('row.noBooking')))
        : access === 'trial' ? row('booked', t('practical.booking'), strong(count ? t('first.trials', {n: count}) : t('first.trialsSome')), sub(t('first.trialsThen')))
        : access && !settled ? row('booked', t('practical.booking'), access === 'ask' ? strong(t('first.open')) : strong(t('row.' + access))) : '';
      // That one session can be had on its own, said once: under the booking row, or in a row of its own when the notice above says how to
      // book. Not beside anything that stands against the visit itself.
      const oneOff = singleOffered(a) && live && !over && !part && !said && !C.deadlinePassed(card) && P.obstacle(a) < 0 &&
        !C.closedToday?.(card) && !P.closedNow(a) && S?.action !== 'season';
      const bookingRow = !oneOff ? accessRow : accessRow ? accessRow.replace(/<\/dd><\/div>$/, () => sub(t('row.singleVisit')) + '</dd></div>')
        : row('booked', t('practical.singleVisit'), strong(t('row.singleVisit')));
      const trialRow = trial ? row('tryout', t('practical.trial'), strong(t('price.sessions', {price: F.francs(trial.amount), n: trial.n}))) : '';
      const termKeys = P.termKeys(a), termsRow = termKeys.length ? row('paper', t('first.terms'), `<span class="long">${esc(F.capital(termKeys.map(k => t('terms.' + k)).join(' · ')))}</span>`) : '';
      const langs = F.langText(a);
      const langRow = langs ? row('bubble', t('first.language'), strong(langs), a.languages.includes('DE') ? sub(t('fact.germanNote')) : '') : a.format !== 'self' ? row('bubble', t('first.language'), strong(t('first.open'))) : '';
      // The whole schedule, folded: by age group where the page lists one start for each, otherwise statement by statement.
      const pieces = F.statements(a.schedule).flatMap(text => text.split(' · '));
      const byAge = timed ? `<ul class="fold-l">${groups.map(g => `<li><span${en}>${esc(g.label)}</span><strong>${esc(g.time)}</strong>${part && part.groups.some(x => x.english === g.english) ? `<small>${esc(t('first.fullOn', {date: F.shortDate(part.date)}))}</small>` : ''}</li>`).join('')}</ul>${part ? `<p class="hint">${esc(t('first.placesMove'))}</p>` : ''}<p class="hint"${en}>${esc(a.schedule)}</p>` : '';
      const fold = !byAge && (S || hoursShown) ? '' : `<details class="fold"><summary><span>${esc(t(byAge ? 'first.byAge' : 'first.allHours'))}</span>${ICON.chev(22)}</summary>${byAge || `<ul class="plain"${en}>${pieces.map(text => `<li>${esc(text)}</li>`).join('')}</ul>`}</details>`;
      // Under the rows: who comes along, the texts the rows shortened, the place, the animals and the kind of outing.
      const adult = ['yes', 'no'].includes(a.parent) ? strong(t('tile.adult.' + a.parent)) : a.format === 'self' ? quietWord('tile.unknown') : strong(t('first.open'));
      const selected = upcoming.filter(e => e.date === chosenDate);
      const one = P.addressByDate(a) && (selected.length === 1 || upcoming.length === 1) ? P.eventAddress(a, selected[0] || upcoming[0]) : '';
      const address = one ? `<span class="long"${en}>${esc(one)}</span>` : P.addressByDate(a) ? `<span class="np">${esc(t('fact.addressByDate'))}</span>` : !P.hasAddress(a) ? `<span class="np">${esc(t('common.addressTbc'))}</span>` + sourceLink(a) : `<span class="long"${en}>${esc(a.address)}</span>` + (a.addressPrecision === 'area' ? sub(t('fact.areaOnly')) : '');
      // What the page says of its animals: seeing, touching and riding apart, and silence about touching them named as that.
      const animals = C.is(a, 'see') ? [t('animals.see'), t(C.is(a, 'contact') ? 'animals.contact' : 'animals.contactAsk'), C.is(a, 'ride') ? t('animals.ride') : C.is(a, 'rideMaybe') ? t('animals.rideMaybe') : ''].filter(Boolean).join(' · ') : '';
      // A meet-up of families is said as one: "group or course" would name the very thing it is not.
      const format = !C.meets(a) ? t('format.' + a.format) : a.format === 'group' ? t('format.meet') : t('format.meet') + ' · ' + t('format.' + a.format);
      const silentAdult = /^conditions for adult participation not published\.?$/i.test(String((a.english || a).parentDetails ?? '').trim());
      const adultRow = row('people', t('tile.adult'), adult, silentAdult ? '' : sub(a.parentDetails, en)), adultOpen = !['yes', 'no'].includes(a.parent) && (silentAdult || !a.parentDetails);
      const addressRow = row('pin', t('fact.address'), address), formatRow = row('grid', t('fact.format'), `<span class="long">${esc(format)}</span>`), animalsRow = animals ? row('paw', t('fact.animals'), `<span class="long">${esc(animals)}</span>`) : '';
      // A place families visit on their own often publishes little. Two or more facts nobody states then share one quiet line at the end, and
      // what is known comes first. "Not published" and "to be confirmed" stay apart; a row that says anything more stays a row.
      const word = html => html.endsWith(`<dd>${quietWord('tile.unknown')}</dd></div>`) ? 'tile.unknown' : html.endsWith(`<dd>${quietWord('first.open')}</dd></div>`) ? 'first.open' : '';
      const silence = a.format !== 'self' || C.isArchive(card) ? [] : [['age', ageRow], ['price', priceRow], ['times', whenRow], ['adult', adultOpen ? adultRow : '']].map(([k, html]) => ({k, html, word: word(html)})).filter(x => x.word);
      const sparse = silence.length > 1, spoken = html => sparse && silence.some(x => x.html === html) ? '' : html;
      const line = key => { const what = silence.filter(x => x.word === key).map(x => t('silent.' + x.k)); return what.length ? t(key === 'first.open' ? 'silent.open' : 'silent.unknown', {what: what.join(', ')}) : ''; };
      const silentHtml = sparse ? `<p class="d-silent">${esc([line('tile.unknown'), line('first.open')].filter(Boolean).join(' '))}</p>` : '';
      // What the page does say of the way in and of the play area moves up with its source, and is not said again below.
      const knownRow = (k, icon) => { const f = a.practical?.[k]; return sparse && f?.text && f.value !== null && f.value !== undefined && take(f.text) ? row(icon, t('practical.' + k), `<span class="long"${en}>${esc(f.text)}</span>`, f.source && f.source !== a.supersededFlyer ? `<span class="sub">${link(f.source,esc(t('card.source')), 'inline-link')}</span>` : '') : ''; };
      const firstRows = [ageRow, priceRow, whenRow].map(spoken).join('') + bookingRow + trialRow + termsRow + langRow;
      const laterRows = sparse ? addressRow + formatRow + knownRow('access', 'pushchair') + knownRow('playArea', 'tryout') + spoken(adultRow) + left.join('') + animalsRow : adultRow + left.join('') + addressRow + animalsRow + formatRow;
      const rows = firstRows ? `<dl class="kv">${firstRows}</dl>` : '', moreRows = `<dl class="kv${rows ? ' kv-more' : ''}">${laterRows}</dl>${silentHtml}`;
      // "Before you go": the terms of enrolling, rules for some hours and the card's own warnings, each said once and not again below.
      const againWarning = text => { const i = own.indexOf(text); return live && i >= 0 && aligned && P.repeatsTerms(a, english[i]); };
      const before = [], add = (text, lang) => { if (take(text)) before.push(`<li${lang}>${esc(text)}</li>`); };
      for (const text of noticed) take(text);
      if (note?.card) take(note.text);
      // The short text's own advice is never lost: where another notice took the first place, it opens this list.
      if (S && live && !note?.text.includes(S.verdict)) add(S.verdict, '');
      if (live && !note?.rules) for (const rule of P.entryRules(a)) add(F.ruleText(rule), en);
      // "Sold as one course, not per visit" is what the price row says already.
      const saidByPrice = P.blockPrice(a) && P.terms(a).length === 1 && /\bnot per visit\b/i.test((a.english || a).practical?.commitment?.text ?? '');
      if (live && !saidByPrice) for (const text of P.terms(a)) add(text, en);
      if (live && P.terms(a).some(text => a.practical.booking?.text?.includes(text.split('. ')[0]))) take(a.practical.booking.text); // the rule itself is said above
      if (S && live && F.yearText(a)) add(F.yearText(a).trim(), '');
      for (const text of own) if (!againWarning(text)) add(text, en);
      const beforeHtml = before.length ? section(t('practical.warnings'), `<ul class="plain">${before.join('')}</ul>`, 'before') : '';
      // The whole texts once more, for the closed block of a card with short fields.
      const facts = () => fr(t('fact.age'), cardText(a.age)) + (a.parentDetails ? fr(t('fact.parent'), cardText(a.parentDetails)) : '') + fr(t('fact.schedule'), cardText(a.schedule)) + fr(t('fact.price'), cardText(a.price));
      const introFirst = live && a.intro && a.intro.length <= 320;
      const introHtml = introFirst ? `<p class="d-intro"${en}>${esc(a.intro)}</p>` : '';
      let out = `<div class="d-top"><button type="button" class="ghost" data-close>${ICON.back(18)}${esc(t('card.back'))}</button><span class="d-actions"><span id="detail-save">${saveButton(a)}</span><button type="button" class="iconbtn" data-action="copy-link" aria-label="${esc(t('card.copyLink'))}" title="${esc(t('card.copyLink'))}">${ICON.link(20)}</button></span></div>` +
        `<div class="d-body" tabindex="-1" autofocus>` +
        `<p class="d-kicker">${categoryIcon(a.category, 84)}${esc(t('category.' + a.category))}</p><h2 class="d-name" id="dTitle"${en}>${nm(a.name)}</h2><p class="d-where">${esc(placeLine(a))}</p>` +
        (why ? `<p class="hint d-english">${esc(t(why === 'failed' ? 'card.notLoaded' : 'card.inEnglish'))}</p>` : '') +
        noteHtml + rows + fold + (live ? `<h3 class="visit-first">${esc(t('day.first'))}</h3>${introHtml}` : '') + moreRows + beforeHtml + `<!--second-->` +
        (C.venueFor(a) ? `<button type="button" class="ghost venue-link" data-venue="${esc(C.venueFor(a).id)}">${esc(t('card.venue', {name: C.venueFor(a).name}))}</button>` : '') +
        (S ? (a.intro && !introFirst ? `<p class="d-intro">${esc(a.intro)}</p>` : '') + section(t('card.goodToKnow'), bullets(S.good)) : '');
      if (a.events.length) out += S ? `<details class="more"><summary>${esc(t('dates.title'))}</summary>${dateRows(a)}</details>` : section(t('dates.title'), dateRows(a));
      const sky = detailWeather(card, date, weather);
      if (sky) out += `<section class="dsec d-wx"><h3>${esc(t('wx.title'))}</h3><div data-wx="detail" data-hours>${sky}</div>${planBox(card, date, weather)}</section>`;
      // With short fields, everything the card says follows in one closed block: nothing is dropped, only folded.
      const cut = out.length;
      if (!introFirst || S) out += section(t('card.about'), `<p${a.intro ? en : ''}>${a.intro ? esc(a.intro) : `<span class="np">${esc(t('card.noDescription'))}</span>`}</p>`);
      const englishNotes = (a.english || a).notes, notes = a.notes.filter((text, i) => !(englishNotes.length === a.notes.length && (!over && P.repeatsRule(a, englishNotes[i]) || live && P.repeatsTerms(a, englishNotes[i]))) && take(text));
      if (notes.length) out += section(t('card.goodToKnow'), bullets(notes, en));
      const practical = [];
      for (const k of PRACTICAL_ORDER) {
        const f = a.practical?.[k];
        if (f?.text && take(f.text)) practical.push([k, f]);
      }
      const warn = (a.practical?.warnings || []).filter(text => !againWarning(text) && take(text));
      if (practical.length || warn.length) out += section(t('card.practical'), `<dl class="pr">${practical.map(([k, f]) => `<div class="fr"><dt>${esc(t('practical.' + k))}</dt><dd>${cardText(f.text)}${f.source && f.source !== a.supersededFlyer ? ' ' + link(f.source, esc(t('card.source')), 'inline-link') : ''}</dd></div>`).join('')}${warn.length ? `<div class="fr"><dt>${esc(t('practical.warnings'))}</dt><dd${en}>${warn.length > 1 ? `<ul>${warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : esc(warn[0])}</dd></div>` : ''}</dl>`);
      out += cost(a);
      // A heading that is a field name shows the interface's label for the field (fieldLabel). The English heading decides, since a
      // translation may have rendered the name word by word ("Angaben zum Elternteil"); when a finding was dropped as over (planning.js
      // current), the positions no longer match the English card and the shown heading decides. Such a label is in the interface language.
      const findings = a.research?.findings || [], englishFindings = (a.english || a).research?.findings || [], uiLang = ctx.lang ? ctx.lang() : 'en';
      const found = findings.map((f, i) => {
        const key = fieldLabel(englishFindings.length === findings.length ? englishFindings[i]?.field : f.field);
        return key ? {...f, field: t(key), label: true} : f;
      }).filter(f => take(f.text));
      const checkedHtml = !found.length ? '' : section(t('card.checkedTitle'), `<div class="found"${en}>${found.map(f => `<div>${f.field ? `<span class="ff"${f.label && en ? ` lang="${esc(uiLang)}"` : ''}>${esc(f.field)}</span>` : ''}<p>${esc(f.text)}</p></div>`).join('')}</div><p class="hint">${esc(t('card.checkedOn', {date: F.dateLabel(a.research.date)}))}</p>`);
      const rem = (a.research?.remaining || []).filter(take);
      const askTo = a.contacts.find(c => c.email)?.email;
      if (rem.length) out += section(t('card.askTitle'), bullets(rem, en) + `<div class="rowbtns">${askTo ? `<a class="ghost" href="mailto:${esc(askTo)}?subject=${encodeURIComponent(t('card.askSubject', {name: a.name}))}&amp;body=${encodeURIComponent(rem.map(q => '– ' + q).join('\n'))}">${ICON.mail(18)}${esc(t('card.askMail'))}</a>` : ''}<button type="button" class="linkbtn" data-action="copy-questions">${ICON.copy(16)} ${esc(t('card.copyQuestions'))}</button></div>`);
      if (S) {
        const full = out.slice(cut);
        out = out.slice(0, cut) + (S.ask.length ? section(t('card.askTitle'), bullets(S.ask) + (askTo ? `<div class="rowbtns"><a class="ghost" href="mailto:${esc(askTo)}?subject=${encodeURIComponent(t('card.askSubject', {name: a.name}))}&amp;body=${encodeURIComponent(S.ask.map(q => '– ' + q).join('\n'))}">${ICON.mail(18)}${esc(t('card.askMail'))}</a></div>` : '')) : '') +
          `<details class="more how full-text"><summary>${esc(t('card.fullText'))}</summary><dl class="facts">${facts()}</dl>${full}</details>`;
      }
      out += visitPlans(a) + notesBox(a);
      const contacts = a.contacts.map(c => `<div class="contact">${c.name ? `<strong${en}>${esc(c.name)}</strong>` : ''}${c.phone ? `<a href="${esc(phoneHref(c.phone))}">${ICON.phone(16)} ${esc(c.phone)}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}">${ICON.mail(16)} ${esc(c.email)}</a>` : ''}</div>`).join('');
      // A contact may be just a name; without a phone or address the family still needs the pointer to the sources.
      out += section(t('card.contacts'), contacts + (a.contacts.some(c => c.phone || c.email) ? '' : `<p class="np">${esc(t('card.noContact'))}</p>`));
      const photo = a.practical?.photo;
      if (photo || a.practical?.gallery) out += section(t('card.photos'), (photo ? `<figure class="place-photo"><img src="${esc(photo.path)}" alt="${esc(photo.alt)}" loading="lazy" width="960" height="443"><figcaption>${esc(photo.caption)} ${link(photo.source, esc(photo.credit), 'inline-link')}</figcaption></figure>` : '') + (a.practical.gallery ? link(a.practical.gallery, esc(t('card.gallery')) + ICON.out(14), 'inline-link') : '') + `<p class="hint">${esc(t('card.photoNote'))}</p>`);
      const listed = P.listedSources(a.sources.filter(s => /^https:\/\//i.test(s.url)), liveURL);
      const sourcesHtml = section(t('card.sources'), listed.length ? `<ul class="srcs"${en}>${listed.map(s => `<li>${link(s.url, `${s.replaced || P.technicalSource((a.english || a).sources.find(e => e.url === s.url)?.label) ? `<span${en ? ` lang="${esc(uiLang)}"` : ''}>${esc(t('card.source'))}` :`<span>${esc(s.label)}`}</span>${ICON.out(16)}`, '', en ? uiLang : '')}</li>`).join('')}</ul><p class="hint">${esc(P.checkAge(a, C.today()) === null ? t('card.sourceNoteUndated') : t('card.sourceNote', {date: F.dateLabel(a.checked)}))}${C.needsReview(a) ? ' ' + esc(t('card.reviewDue')) : ''}</p>` : `<p class="np">${esc(t('card.noSources'))}</p>`);
      // The check and its sources are about trust in the card, not about the outing: one closed block at the end, its date in the heading.
      out += `<details class="more how"><summary>${esc(t('card.how'))}${P.checkAge(a, C.today()) === null ? '' : ' · ' + esc(F.dateLabel(a.checked))}</summary><p class="d-status" id="detail-data-status"><i class="dot ${statusClass[status]}" aria-hidden="true"></i>${esc(t('status.' + status + '.long'))}</p>${checkedLine(a)}${checkedHtml}${sourcesHtml}</details>`;
      // The correction form reaches the editors only through the family service; without it, the e-mail under the facts is the way.
      out += `<div class="d-more">${ctx.syncConnected?.() ? `<button type="button" class="linkbtn" data-action="report-change">${ICON.flag(16)} ${esc(t('card.report'))}</button>` : ''}${!C.isArchive(a) ? `<a class="linkbtn" href="${esc(plainPage(a.id))}">${esc(t('card.publicPage'))}</a>` : ''}</div></div>`;
      const url = organiserURL(a), first = a.contacts.find(c => c.phone), mail = a.contacts.find(c => c.email);
      const secondary = [placeLink(a),
        first ? `<a class="ghost" href="${esc(phoneHref(first.phone))}">${ICON.phone(18)}${esc(t('card.call'))}</a>` : '', mail ? `<a class="ghost" href="mailto:${esc(mail.email)}">${ICON.mail(18)}${esc(t('card.write'))}</a>` : '',
        `<button type="button" class="ghost" data-action="share-card">${ICON.share(18)}${esc(t('card.share'))}</button>`].filter(Boolean).join('');
      // The bottom bar keeps the one primary action; directions, phone, e-mail and sharing sit under the facts and scroll with the page,
      // and right below them the way to report an error.
      out = out.replace('<!--second-->', `<div class="d-second">${secondary}</div><p class="d-report"><a class="linkbtn" href="${esc(reportMail(a))}">${ICON.flag(16)} ${esc(t('card.reportError'))}</a></p>`);
      out += `<div class="d-foot">${url ? `<a class="go" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t('card.open'))}${ICON.out(18)}</a><p class="fine">${esc(t('card.openNote'))}</p>` : `<p class="fine">${esc(t(a.sources.length ? 'card.allGone' : 'card.noSources'))}</p>`}</div>`;
      return out;
    }

    /* ---------- saved view ---------- */
    function changesBox() {
      const changed = personal().favorites.map(id => ({a: C.byId.get(id), previous: personal().tracked[id]})).filter(x => x.a).map(x => ({...x, changes: P.changes(x.a, x.previous)})).filter(x => x.changes.length);
      const body = changed.map(({a, previous, changes}) => `<details class="more"><summary>${esc(shown(a).name)}</summary><p class="hint">${esc(t('saved.changesSince', {date: F.dateLabel(previous.date), checked: F.dateLabel(a.checked)}))}</p><dl class="changes">${changes.map(c => `<div><dt>${esc(t('tracked.' + c.key))}</dt><dd><span>${esc(t('saved.was'))}</span> ${esc(c.key === 'status' ? t('status.' + c.before + '.long') : c.before || t('common.notPublished'))}</dd><dd><span>${esc(t('saved.now'))}</span> ${esc(c.key === 'status' ? t('status.' + c.after + '.long') : c.after || t('common.notPublished'))}</dd></div>`).join('')}</dl><div class="rowbtns"><button type="button" class="ghost" data-open="${esc(a.id)}">${esc(t('saved.openCard'))}</button><button type="button" class="ghost" data-ack="${esc(a.id)}">${ICON.check(16)}${esc(t('saved.markRead'))}</button></div></details>`).join('');
      return {count: changed.length, html: changed.length ? `<section class="dsec" id="saved-changes" tabindex="-1"><h3>${esc(t('saved.changes'))} · ${changed.length}</h3>${body}</section>` : `<section class="dsec" id="saved-changes" tabindex="-1"><h3>${esc(t('saved.changes'))}</h3><p class="hint">${esc(t('saved.noChanges'))}</p></section>`};
    }
    const sentence = text => /[.!?]$/.test(text) ? text : text + '.';
    function planEventButton(card, index) {
      const e = card.events[index];
      if (!e || !C.inFuture(e) || C.isArchive(card)) return '';
      const planned = P.plannedVisitId(personal().visits, P.sessionPlan(card, e));
      const label = t(planned ? 'visit.edit' : 'visit.saveDate');
      const name = label + F.colon() + ' ' + shown(card).name + ', ' + F.dayDate(e.date) + (e.start ? ' ' + e.start : '');
      return `<button type="button" class="ghost plan-event" data-plan="${esc(card.id)}" data-plan-event="${index}" aria-label="${esc(name)}">${planned ? ICON.check(18) : ICON.calPlus(18)}${esc(label)}</button>`;
    }
    function weeklyPlanButton(card, date, time) {
      const planned = P.plannedVisitId(personal().visits, {activity: card.id, date, time});
      const label = t(planned ? 'visit.edit' : 'visit.plan');
      const name = [label, shown(card).name, F.dayDate(date), time].filter(Boolean).join(' · ');
      return `<button type="button" class="ghost plan-event" data-plan="${esc(card.id)}" data-plan-day="${esc(date)}" data-plan-time="${esc(time)}" aria-label="${esc(name)}">${ICON.calPlus(18)}${esc(label)}</button>`;
    }
    const visitChanged = v => P.sessionChanged(C.byId.get(v.activity), v);
    function visitQuestions(v) {
      const card = C.byId.get(v.activity);
      const fields = {ageNotPublished: 'age', languageUnconfirmed: 'language', priceUnclear: 'price', adultUnconfirmed: 'adult'};
      const ask = P.warnings(card, C.today()).map(w => fields[w.code]).filter(Boolean);
      if (!ask.includes('age') && Number.isFinite(age()) && C.ageFit(card, age()) === null) ask.push('age');
      return ask.length ? t('row.ask', {what: ask.map(k => t('ask.' + k)).join(', ')}) : '';
    }
    function otherDates(card, v) {
      if (C.isArchive(card) || v.booking === 'cancelled' || !v.date) return '';
      const dates = C.upcoming(card).filter(e => e.date > v.date).slice(0, 3);
      if (!dates.length) return '';
      const a = shown(card), varied = P.addressByDate(card);
      return `<details class="more"><summary>${esc(t('visit.otherDates'))}</summary><div class="rowbtns">` + dates.map(e => {
        const index = card.events.indexOf(e), event = a.events[index];
        const where = varied ? P.eventAddress(a, event) || t('visit.addressTbc', {town: a.town}) : '';
        const label = [F.dayDate(e.date), e.start, where].filter(Boolean).join(' · ');
        return `<button type="button" class="ghost" data-plan="${esc(card.id)}" data-plan-event="${index}">${ICON.calPlus(16)}${esc(label)}</button>`;
      }).join('') + '</div></details>';
    }
    // Beside a planned visit: what still has to be settled, until the family has noted an answer; and a rule for that day's hours.
    // The rule of the one session a visit is planned for.
    const plannedRule = v => v.date && v.time ? sessionRules(C.byId.get(v.activity), v.date, v.time).map(sessionText) : [];
    const beforeYouGo = (a, v) => v.booking === 'cancelled' ? '' : [
      visitChanged(v) && t('visit.changed'),
      v.date && C.requiresSessionDate(a) && t('day.verifyDate'),
      typeof v.eventVenue === 'string' && ['unconfirmed', 'requested'].includes(v.booking) && visitQuestions(v),
      ...(['book', 'trial', 'course', 'full', 'ask'].includes(P.access(a)) || cautions(a).single || cautions(a).places) && ['unconfirmed', 'requested'].includes(v.booking) ? [sentence(F.accessText(a)), ...plannedRule(v), ...P.terms(a)] : [],
      ...P.entryRules(a, v.date).map(rule => F.ruleText(rule))].filter(Boolean).map(text => `<p class="verdict ask before-go">${esc(text)}</p>`).join('');
    function outing() {
      const day = state().outingDate, a0 = age();
      const days = [...new Set(Object.values(personal().visits).filter(v => v.booking !== 'cancelled' && v.date >= C.today()).map(v => v.date))].sort();
      const dates = days.length > 1 ? `<div class="day-filters">${days.slice(0, 7).map(d => `<button type="button" class="day-filter" data-visit-day="${esc(d)}" aria-pressed="${day === d}">${esc(F.dayDate(d))}</button>`).join('')}</div>` : '';
      const entries = Object.entries(personal().visits).filter(([, v]) => v.date === day && v.booking !== 'cancelled').sort(([, a], [, b]) => a.time.localeCompare(b.time));
      const cards = entries.map(([id, v]) => {
        const card = C.byId.get(v.activity), a = shown(card);
        const where = visitChanged(v) ? {address: v.eventVenue, target: null} : P.visitPlace(a, v.date);
        const backup = day >= C.today() && Number.isFinite(a0) && C.dayPicks(day, {age: a0, weekCounts: false, limit: 1,
          only: c => c.id !== a.id && c.town === a.town && P.scenario(c) === 'visit' && C.ageSure(c, a0)}).picks[0]?.card;
        const packing = v.bring.split('\n').map((line, i) => line.trim() ? `<li>${v['pack' + i] ? '✓ ' : ''}${esc(line.trim())}</li>` : '').join('');
        return `<article class="outing-item"><div class="outing-head"><span>${esc(visitTime(v) || t('visit.noTime'))}</span><strong>${esc(a.name)}</strong><button type="button" class="iconbtn" data-edit-visit="${esc(id)}" aria-label="${esc(t('visit.edit'))}" title="${esc(t('visit.edit'))}">${ICON.pencil(20)}</button></div><p>${esc(where.address || t(where.open === 'byDate' ? 'ics.addressByDate' : 'visit.addressTbc', {town: a.town}))}${where.address ? '' : sourceLink(a)}</p><p class="hint">${esc(v.booking === 'unconfirmed' && P.access(card) === 'free' && !cautions(card).single ? t('row.noBooking') : t('booking.' + v.booking))} · ${esc(F.parentShort(a))}</p>${beforeYouGo(a, v)}${organiserURL(a) ? link(organiserURL(a), esc(t('card.source')) + ICON.out(14), 'inline-link day-source') : ''}${otherDates(card, v)}${packing ? `<details class="more"><summary>${esc(t('visit.bring'))}</summary><ul class="plain">${packing}</ul></details>` : ''}<div class="rowbtns">${placeLink(a, where.target)}<button type="button" class="ghost" data-open="${esc(a.id)}">${esc(t('saved.openCard'))}</button></div>${backup ? `<p class="hint">${esc(t('outing.backup', {town: a.town}))} <button type="button" class="linkbtn" data-open="${esc(backup.id)}">${esc(shown(backup).name)}</button></p>` : ''}<p class="hint">${esc(t('outing.checked', {date: F.dateLabel(a.checked)}))}</p></article>`;
      }).join('');
      return `<section class="dsec outing"><h3>${esc(t('outing.title'))}</h3>${dates}<label class="glabel" for="outing-date">${esc(t('outing.date'))}</label><input class="field short" id="outing-date" type="date" value="${esc(day)}">${cards || `<p class="hint">${esc(t('outing.empty'))}</p>`}</section>`;
    }
    function saved() {
      const entries = Object.entries(personal().visits).sort(([, a], [, b]) => {
        const pa = a.booking === 'cancelled' || a.date && a.date < C.today(), pb = b.booking === 'cancelled' || b.date && b.date < C.today();
        return Number(pa) - Number(pb) || (pa ? (b.date + b.time).localeCompare(a.date + a.time) : (a.date || '9999').localeCompare(b.date || '9999') || a.time.localeCompare(b.time));
      });
      const changes = changesBox();
      return {changes: changes.count, html: outing() + `<section class="dsec saved-visits"><h3>${esc(t('saved.visits'))} · ${entries.length}</h3><div class="rowbtns"><button type="button" class="ghost" data-action="plan-exchange" ${entries.some(([, v]) => v.date) ? '' : 'disabled'}>${ICON.calPlus(18)}${esc(t('saved.sharePlan'))}</button><button type="button" class="ghost" data-action="plan-import">${ICON.upload(18)}${esc(t('saved.loadPlan'))}</button>${entries.length ? `<button type="button" class="ghost" data-action="pilot-summary">${esc(t('saved.summary'))}</button>` : ''}</div>${entries.length ? visitRows(entries) : `<p class="hint">${esc(t('saved.noVisits'))}</p>`}</section>` + (personal().favorites.length ? changes.html : '')};
    }
    function viewTools(view, hasFavorites, itemsCount) {
      if (view === 'saved') {
        if (!hasFavorites && Object.keys(personal().visits).length) return '';
        const calendar = feedOn() && personal().favorites.some(id => datedAhead(C.byId.get(id)));
        return `<div class="rowbtns"><button type="button" class="ghost" data-action="share-list" ${hasFavorites ? '' : 'disabled'}>${ICON.share(18)}${esc(t('saved.shareList'))}</button><button type="button" class="ghost" data-action="offline-addresses" ${hasFavorites ? '' : 'disabled'}>${ICON.download(18)}${esc(t('saved.addresses'))}</button>` +
        (calendar ? `<button type="button" class="ghost" data-action="calendar-subscribe">${ICON.calPlus(18)}${esc(t('feed.button'))}</button>` : '') + '</div>' +
        (calendar && calendarChanged() ? `<p class="hint feed-changed">${esc(t('feed.changed'))}</p>` : '') +
        `<label class="glabel" for="plan-status">${esc(t('saved.filterStatus'))}</label><span class="select"><select class="field" id="plan-status"><option value="">${esc(t('saved.allStatuses'))}</option>${C.PERSONAL.map(v => `<option value="${v || 'none'}" ${state().f.planStatus === (v || 'none') ? 'selected' : ''}>${esc(keyed('personalStatus', v))}</option>`).join('')}</select></span><p class="hint">${esc(t('saved.privateNote'))}</p>`;
      }
        // The week view is reached from Today, and goes back to it.
      if (view === 'week') return `<p class="week-back"><button type="button" class="linkbtn" data-view="today">${ICON.back(16)}${esc(t('week.backToday'))}</button></p>`;
      if (view === 'shared') return `<button type="button" class="go" data-action="save-shared" ${itemsCount ? '' : 'disabled'}>${ICON.bookmark(18)}${esc(t('shared.save'))}</button><p class="hint">${esc(t('shared.note'))}</p>`;
      return '';
    }
    function venueBox(venue, members) {
      const a = shown(members[0]);
      return `<section class="dsec venue"><button type="button" class="linkbtn" data-view="catalog">${ICON.back(16)} ${esc(t('venue.back'))}</button><p>${esc(P.address(a) || t('visit.addressTbc', {town: a.town}))}${P.hasAddress(a) ? '' : sourceLink(a)}</p><div class="rowbtns">${placeLink(a)}${a.contacts.map(c => `${c.phone ? `<a class="ghost" href="${esc(phoneHref(c.phone))}">${ICON.phone(18)}${esc(c.phone)}</a>` : ''}${c.email ? `<a class="ghost" href="mailto:${esc(c.email)}">${ICON.mail(18)}${esc(c.email)}</a>` : ''}`).join('')}${link(venue.source, esc(t('venue.site')) + ICON.out(14), 'ghost')}</div><h3>${esc(t('venue.offers', {n: members.length}))}</h3><p class="hint">${esc(t('venue.note'))}</p></section>`;
    }
    function mapBox(cards) {
      const onMap = window.MinitandemCatalogue.onMap, items = cards.map(shown), located = items.filter(onMap), missing = items.filter(a => !onMap(a));
      const matched = new Map(cards.map(a => [a.id, timeText(a)]));
      const list = (rowsList, fallback) => rowsList.map(a => `<div class="map-list-row"><button type="button" class="linkbtn" data-open="${esc(a.id)}">${esc(a.name)}</button>${matched.get(a.id) ? `<p class="map-when">${esc(matched.get(a.id))}</p>` : ''}<p>${esc(P.address(a) || fallback(a))}</p></div>`).join('');
      // Beside the count, the way to the cards the map cannot show, and from their list back; both only where there is a map to return to.
      const jumps = located.length && missing.length, back = jumps ? `<button type="button" class="linkbtn map-back" data-map-back>${esc(t('map.back'))}</button>` : '';
      return `<div class="map-shell"><p class="hint">${esc(t('map.caption', {located: located.length, total: items.length, n: items.length}))}</p>${jumps ? `<button type="button" class="linkbtn map-jump" data-map-missing>${esc(t('map.showMissing', {n: missing.length}))}</button>` : ''}${located.length ? `<div id="places-map" class="places-map" role="region" aria-label="${esc(t('map.label'))}"></div><p id="map-error" role="status" hidden>${esc(t('map.tilesFailed'))}</p>` : ''}<p class="hint">${esc(t('map.credit'))}</p>` +
        `<details class="more"><summary>${esc(t('map.addresses', {n: located.length}))}</summary>${list(located, a => t('visit.addressTbc', {town: a.town}))}</details>` +
        (missing.length ? `<details class="more map-missing"><summary>${esc(t('map.missing', {n: missing.length}))}</summary>${back}<p class="hint">${esc(t('map.missingNote'))}</p>${list(missing, a => t('visit.addressTbc', {town: a.town}))}${missing.length > 5 ? back : ''}</details>` : '') + '</div>';
    }
    // alt (day filters): {n, when, keepsAge} — what the same day filter finds without the other filters, offered instead of a dead end.
    // ways: what one condition less would list ({key, label, n}, app.js waysOut), each a button that takes off that condition only.
    function empty(kind, alt = null, ways = []) {
      const out = ways.length ? `<p class="hint">${esc(t('empty.ways'))}</p><div class="rowbtns ways">${ways.map(w => `<button type="button" class="ghost" data-remove="${esc(w.key)}">${esc(t('empty.without', {name: w.label, n: w.n}))}</button>`).join('')}</div>` : '';
      if (kind === 'when' && alt) {
        const when = t('when.' + alt.when);
        return `<p class="tt">${esc(t('empty.title'))}</p>` + out + (alt.n ? `<p class="hint">${esc(t('empty.whenAlt', {n: alt.n, when}))}</p><button type="button" class="ghost" data-action="when-only">${esc(t('empty.whenAltButton'))}</button>`
          : `<p class="hint">${esc(t('empty.whenNone', {when}))}</p><button type="button" class="ghost" data-reset>${esc(t('empty.reset'))}</button>`);
      }
      const savedEmpty = kind === 'saved';
      return `<p class="tt">${esc(t(savedEmpty ? 'empty.savedTitle' : 'empty.title'))}</p>${ways.length && kind !== 'unknown' ? '' : `<p class="hint">${esc(t(savedEmpty ? 'empty.savedText' : kind === 'unknown' ? 'empty.unknownText' : 'empty.text'))}</p>`}` + out +
        (kind === 'unknown' ? `<button type="button" class="ghost" data-action="include-unknown">${esc(t('empty.includeUnknown'))}</button>` : '') +
        (savedEmpty ? `<button type="button" class="ghost" data-view="catalog">${esc(t('empty.openCatalogue'))}</button>` : `<button type="button" class="ghost" data-reset>${esc(t('empty.reset'))}</button>`);
    }

    /* ---------- dialogs (title + body) ---------- */
    const p = key => `<p>${esc(t(key))}</p>`;
    function about() {
      return {title: t('about.title'), body: `<div class="rowbtns"><button type="button" class="ghost" data-view="archive">${esc(t('about.archive'))}</button></div>` + p('about.intro') + `<h3>${esc(t('about.statusTitle'))}</h3>` +
        ['active', 'check', 'future'].map(k => `<p><span class="st"><i class="dot ${statusClass[k]}" aria-hidden="true"></i><strong>${esc(t('status.' + k + '.long'))}</strong></span><br>${esc(t('about.status.' + k))}</p>`).join('') +
        `<h3>${esc(t('about.datesTitle'))}</h3>` + p('about.dates') + p('about.price') + `<h3>${esc(t('about.privacyTitle'))}</h3>` + p('about.privacy') + p('about.scope') + `<h3>${esc(t('about.termsTitle'))}</h3>` + p('about.terms')};
    }
    function data(syncConfig, hasFavorites, storageOk) {
      return {title: t('data.title'), body: (window.MINITANDEM_FEATURES?.familySync === true ? `<h3>${esc(t('data.syncTitle'))}</h3><form id="sync-form"><label class="glabel" for="sync-url">${esc(t('data.syncUrl'))}</label><input class="field" id="sync-url" type="url" required placeholder="https://family.example.ch/" value="${esc(syncConfig?.url || ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? location.origin + '/' : ''))}">` +
        `<label class="glabel" for="sync-key">${esc(t('data.syncKey'))}</label><input class="field" id="sync-key" type="password" required minlength="40" autocomplete="off" value="${esc(syncConfig?.token || '')}"><div class="rowbtns"><button class="go" type="submit">${ICON.refresh(18)}${esc(t('data.connect'))}</button>${syncConfig ? `<button type="button" class="ghost" data-action="sync-now">${esc(t('data.checkNow'))}</button><button type="button" class="linkbtn" data-action="sync-disconnect">${esc(t('data.disconnect'))}</button>` : ''}</div></form><p class="hint">${esc(t('data.syncNote'))}</p>` : '') +
        `<h3>${esc(t('data.startTitle'))}</h3><label class="glabel" for="detail-origin">${esc(t('data.startLabel'))}</label><input class="field" id="detail-origin" type="text" maxlength="80" autocomplete="off" placeholder="${esc(t('data.startPlaceholder'))}" value="${esc(personal().origin)}"><p class="hint">${esc(t('data.startNote'))}</p>` +
        `<h3>${esc(t('data.backupTitle'))}</h3>${p('data.backupText')}<div class="rowbtns"><button type="button" class="ghost" data-action="backup-export">${ICON.download(18)}${esc(t('data.backupExport'))}</button><button type="button" class="ghost" data-action="backup-import">${ICON.upload(18)}${esc(t('data.backupImport'))}</button></div>` +
        `<h3>${esc(t('data.tripTitle'))}</h3>${p('data.tripText')}<button type="button" class="ghost" data-action="offline-addresses" ${hasFavorites ? '' : 'disabled aria-describedby="trip-why"'}>${ICON.download(18)}${esc(t('data.tripButton'))}</button>${hasFavorites ? '' : `<p class="hint why" id="trip-why">${esc(t('data.tripNone'))}</p>`}` +
        `<h3>${esc(t('data.catalogueTitle'))}</h3>${p('data.catalogueText')}<button type="button" class="ghost" data-action="csv">${ICON.download(18)}${esc(t('data.catalogueButton'))}</button><p class="hint">${esc(t(storageOk ? 'data.storageOk' : 'data.storageOff'))}</p>`};
    }
    function shareList() {
      const items = personal().favorites.map(id => C.byId.get(id)).filter(Boolean).map(shown);
      return {title: t('share.title'), body: `${p('share.text')}<div class="checks">${items.map((a, i) => `<label class="tickrow"><input type="checkbox" name="share-place" value="${esc(a.id)}" ${i < 50 ? 'checked' : ''}><span>${esc(a.name)}</span></label>`).join('')}</div><div class="rowbtns"><button type="button" class="go" data-action="share-send">${ICON.share(18)}${esc(t('share.send'))}</button><button type="button" class="ghost" data-action="share-copy">${ICON.copy(18)}${esc(t('share.copy'))}</button></div>`};
    }
    // The dialog of a subscription: ids are the cards of the feed; saved says it is the Saved view's list (then "subscribe again" applies).
    function calendarDialog(ids, saved = true) {
      const {https, webcal, google} = feedLinks(ids);
      return {title: t('feed.title'), body: `${p('feed.text')}<div class="rowbtns feed-links"><a class="go" href="${esc(webcal)}" data-action="calendar-opened">${ICON.calPlus(18)}${esc(t('feed.open'))}</a>` +
        `<a class="ghost" href="${esc(google)}" target="_blank" rel="noopener noreferrer" data-action="calendar-opened">${esc(t('feed.google'))}${ICON.out(14)}</a>` +
        `<button type="button" class="ghost" data-action="calendar-copy" data-feed="${esc(https)}">${ICON.copy(18)}${esc(t('share.copy'))}</button></div>` +
        `<p class="hint">${esc(t('feed.notBooking'))}${saved ? ' ' + esc(t('feed.again')) : ''}</p>`};
    }
    function planExchange() {
      const entries = Object.entries(personal().visits).filter(([, v]) => P.validDate(v.date)).sort(([, a], [, b]) => (a.date + a.time).localeCompare(b.date + b.time));
      return {title: t('exchange.title'), body: `<p class="notice">${esc(t('exchange.notice'))}</p>${entries.length ? `<div class="checks">${entries.map(([id, v]) => `<label class="tickrow"><input type="checkbox" name="plan-visit" value="${esc(id)}" ${visitChanged(v) ? 'disabled' : v.date >= C.today() && v.booking !== 'cancelled' ? 'checked' : ''}><span>${esc(visitLabel(v))}<br>${esc(shown(C.byId.get(v.activity)).name)}<br><small>${esc(t('booking.' + v.booking))}${visitChanged(v) ? ' · ' + esc(t('visit.changed')) : ''}</small></span></label>`).join('')}</div><div class="rowbtns"><button type="button" class="go" data-action="plan-download">${ICON.download(18)}${esc(t('exchange.file'))}</button><button type="button" class="ghost" data-action="plan-calendar">${ICON.calPlus(18)}${esc(t('exchange.calendar'))}</button></div>` : p('exchange.none')}<p class="hint">${esc(t('exchange.copyNote'))}</p>`};
    }
    function pilot() {
      const m = X.metrics(personal().visits);
      const row = (label, value) => `<div class="fr"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
      return {title: t('pilot.title'), body: `<dl class="pr">${row(t('pilot.planned'), m.planned)}${row(t('pilot.attended'), `${m.attended} / ${m.missed}`)}${row(t('pilot.selected'), `${m.selectedHere} / ${m.knownBefore}`)}${row(t('pilot.information'), `${m.enoughInformation} / ${m.neededClarification}`)}${row(t('pilot.repeat'), m.wantRepeat)}</dl>${p('pilot.note')}<p class="hint">${esc(t('pilot.fileNote'))}</p><button type="button" class="ghost" data-action="pilot-download">${ICON.download(18)}${esc(t('pilot.download'))}</button>`};
    }
    function visitForm(card, draft, isExisting) {
      const a = shown(card);
      const field = (k, label, type = 'text') => `<label class="glabel" for="visit-${k}">${esc(label)}</label><input class="field" id="visit-${k}" name="${k}" type="${type}" value="${esc(draft[k])}" ${type === 'date' ? 'min="2000-01-01" max="2099-12-31"' : ''}>`;
      const text = (k, label, max) => `<label class="glabel" for="visit-${k}">${esc(label)}</label><textarea class="field area" id="visit-${k}" name="${k}" maxlength="${max}" rows="3">${esc(draft[k])}</textarea>`;
      const select = (k, label, keys, prefix) => `<label class="glabel" for="visit-${k}">${esc(label)}</label><span class="select"><select class="field" id="visit-${k}" name="${k}">${keys.map(v => `<option value="${v}" ${draft[k] === v ? 'selected' : ''}>${esc(keyed(prefix, v))}</option>`).join('')}</select></span>`;
      const lines = draft.bring.split('\n').slice(0, 20);
      const packed = lines.filter(line => line.trim());
      // Where: the place of the planned session, else the one address all dates share. The date can be changed in the form, so a card held
      // at several places names none (app.js swaps the two texts).
      const anyDay = P.addressByDate(a) ? t('visit.placeByDate') : P.visitPlace(a, '').address || t('common.addressTbc');
      const opened = typeof draft.eventVenue === 'string' ? draft.eventVenue || t('common.addressTbc') : anyDay;
      return{title: t(isExisting ? 'visit.formEdit' : 'visit.formNew'), body: `<p><strong>${esc(a.name)}</strong></p><p class="notice">${esc(sentence(F.accessText(a)))} ${esc(t('visit.formNote'))}</p>` +
        `<p id="visit-place" data-opened="${esc(opened)}" data-any="${esc(anyDay)}">${esc(opened)}</p>` +
        (visitChanged(draft) ? `<p class="verdict ask">${esc(t('visit.changed'))}</p>` : '') +
        (isExisting && draft.booking !== 'cancelled' ? `<button type="button" class="linkbtn" data-cancel-visit>${esc(t('visit.cancelPlan'))}</button>` : '') +
        plannedRule({...draft, activity: card.id}).map(text => `<p class="notice">${esc(text)}</p>`).join('') +
        P.terms(a).map(text => `<p class="notice">${esc(text)}</p>`).join('') + P.entryRules(a, draft.date).map(rule => `<p class="notice">${esc(F.ruleText(rule))}</p>`).join('') +
        `<p class="hint">${esc(t('visit.formAge', {age: a.age, parent: F.parentShort(a)}))}</p><form id="visit-form" class="visit-form"><div class="two"><div>${field('date', t('visit.date'), 'date')}</div><div>${field('time', t('visit.time'), 'time')}</div></div>` +
        select('booking', t('visit.booking'), P.bookingStateKeys, 'booking') + text('reply', t('visit.reply'), 2000) + text('bring', t('visit.bring'), 1000) +
        (packed.length ? `<fieldset class="group packing"><legend class="glabel">${esc(t('visit.packed'))}</legend>${lines.map((line, i) => line.trim() ? `<label class="tickrow"><input type="checkbox" name="pack${i}" ${draft['pack' + i] ? 'checked' : ''}><span>${esc(line)}</span></label>` : '').join('')}</fieldset>` : '') +
        `<h3>${esc(t('visit.after'))}</h3>` + select('attendance', t('visit.attendance'), P.attendanceKeys, 'attendance') + select('usefulness', t('visit.usefulness'), P.usefulnessKeys, 'usefulness') + select('information', t('visit.information'), P.informationKeys, 'information') +
        select('outcome', t('visit.outcome'), P.outcomeKeys, 'outcome') + text('observations', t('visit.observations'), 3000) +
        `<p class="hint">${esc(t('visit.privateNote'))}</p><div class="rowbtns"><button type="submit" class="go">${ICON.check(18)}${esc(t('visit.save'))}</button><button type="button" class="ghost" data-close-utility>${esc(t('common.cancel'))}</button></div></form>`};
    }
    // childcare: the Daycare applications in the file (store.validateChildcare), or null for a file without them.
    function importConfirm(imported, childcare = null) {
      const applications = childcare ? Object.keys(childcare.applications).length : 0;
      return {title: t('import.title'), body: `<p>${esc(t('import.contents', {favorites: imported.favorites.length, notes: Object.keys(imported.notes).length, statuses: Object.keys(imported.statuses).length, visits: Object.keys(imported.visits).length}))}</p>${applications ? `<p>${esc(t('import.childcare', {n: applications}))}</p>` : ''}<p class="notice">${esc(t('import.note', {age: F.ageLabel(imported.age), origin: imported.origin || t('common.notStated')}))}</p><div class="rowbtns"><button type="button" class="go" id="confirm-import">${esc(t('import.confirm'))}</button><button type="button" class="ghost" data-close-utility>${esc(t('common.cancel'))}</button></div>`};
    }
    function planImportConfirm(preview) {
      return {title: t('planImport.title'), body: `<p>${esc(t('planImport.counts', {added: preview.added, changed: preview.changed}))}</p><p class="notice">${esc(t('planImport.note'))}</p><ul class="plain">${Object.values(preview.clean.visits).map(v => `<li><strong>${esc(shown(C.byId.get(v.activity)).name)}</strong><br>${esc(visitLabel(v))}<br>${esc(t('booking.' + v.booking))}</li>`).join('')}</ul><div class="rowbtns"><button type="button" class="go" id="confirm-plan-import">${ICON.check(18)}${esc(t('planImport.confirm'))}</button><button type="button" class="ghost" data-close-utility>${esc(t('common.cancel'))}</button></div>`};
    }
    const topicKey = topic => ({'Schedule': 'schedule', 'Price': 'price', 'Age or adult participation': 'age', 'Address or closure': 'address', 'Other': 'other'}[topic]);
    function report(a, connected) {
      return {title: t('report.title'), body: `<p><strong>${esc(shown(a).name)}</strong></p><form id="change-report" data-id="${esc(a.id)}"><label class="glabel" for="report-topic">${esc(t('report.topic'))}</label><span class="select"><select class="field" id="report-topic">${X.topics.map(topic => `<option value="${esc(topic)}">${esc(t('report.topic.' + topicKey(topic)))}</option>`).join('')}</select></span>` +
        `<label class="glabel" for="report-text">${esc(t('report.text'))}</label><textarea class="field area" id="report-text" required maxlength="2000" rows="5"></textarea><label class="glabel" for="report-source">${esc(t('report.source'))}</label><input class="field" id="report-source" type="url" maxlength="500" placeholder="https://"><p class="hint">${esc(t('report.note'))}</p>` +
        `<div class="rowbtns"><button class="go" type="submit">${esc(t(connected ? 'report.send' : 'report.download'))}</button><button type="button" class="ghost" data-close-utility>${esc(t('common.cancel'))}</button></div></form>`};
    }
    function conflict(remote) {
      return {title: t('conflict.title'), body: `<p>${esc(t('conflict.text'))}</p><p class="notice">${esc(t('conflict.counts', {lf: personal().favorites.length, lv: Object.keys(personal().visits).length, rf: remote.profile?.favorites?.length || 0, rv: Object.keys(remote.profile?.visits || {}).length}))}</p><div class="rowbtns"><button type="button" class="ghost" data-action="backup-export">${ICON.download(18)}${esc(t('conflict.backup'))}</button><button type="button" class="ghost" data-action="sync-use-remote">${esc(t('conflict.useService'))}</button><button type="button" class="go" data-action="sync-use-local">${esc(t('conflict.keepHere'))}</button></div><p class="hint">${esc(t('conflict.note'))}</p>`};
    }
    const copyFallback = text => ({title: t('copy.title'), body: `<p>${esc(t('copy.denied'))}</p><textarea class="field area copy-fallback" readonly>${esc(text)}</textarea>`});
    return {esc, ICON, categoryIcon, nm, shown, timeLabel, timeNote, timeDetail, mapItem, hoursLine, row, dayRow, rows, timedOrder, groupedRows, unconfirmed, unconfirmedRows, planEventButton, weeklyPlanButton, filterChips, meetNote, themeNote, distanceText, week, weekGroup, today, visitDate, reportMail, panel, ageGroup, nearGroup, detail, saveButton, visitPlans, visitRows, visitLabel, saved, changesBox, outing, viewTools, venueBox, mapBox, empty, about, data, shareList, calendarDialog, calendarIds, feedOn, planExchange, pilot, visitForm,
      importConfirm, planImportConfirm, report, conflict, copyFallback, warningText, hashFor, organiserURL, liveURL, goneSince, mapURL, routeURL, placeOptionsHtml, cost, ageFitNote, statusClass, phoneHref};
  }
  window.MinitandemViews = {create, esc, ICON, PRACTICAL_ORDER, fieldLabel};
})();
