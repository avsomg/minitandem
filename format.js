/* Wording of card facts in the current language. The card text itself (names, schedules, notes, prices) is shown as written, in
   English or in its German or French translation (catalogue-i18n.js); what is built here are the short labels around it: dates, age
   summaries, adult participation. */
(() => {
  'use strict';
  function create({t, locale = () => 'en-GB'}) {
    const utc = {timeZone: 'UTC'};
    const at = d => new Date(`${d}T12:00:00Z`);
    const dateLabel = d => new Intl.DateTimeFormat(locale(), {...utc, day: 'numeric', month: 'short', year: 'numeric'}).format(at(d));
    // French writes the first of a month as an ordinal: '1er janvier'.
    const ordinal = text => locale().startsWith('fr') ? text.replace(/(^|\s)1(?=\s)/, '$11er') : text;
    const shortDate = d => new Intl.DateTimeFormat(locale(), {...utc, day: 'numeric', month: 'short'}).format(at(d));
    const dayDate = d => new Intl.DateTimeFormat(locale(), {...utc, weekday: 'short', day: 'numeric', month: 'short'}).format(at(d));
    // 'Wednesday 14 October' for the day headings of the week view ('mercredi 14 octobre' in French).
    const dayLong = d => ordinal(new Intl.DateTimeFormat(locale(), {...utc, weekday: 'long', day: 'numeric', month: 'long'}).format(at(d)));
    // '3 December' beside the weekday of the start screen's heading ('3. Dezember', '3 décembre'); 'Thursday' alone.
    const dayMonth = d => ordinal(new Intl.DateTimeFormat(locale(), {...utc, day: 'numeric', month: 'long'}).format(at(d)));
    const weekdayLong = d => new Intl.DateTimeFormat(locale(), {...utc, weekday: 'long'}).format(at(d));
    // 1 = Monday ... 7 = Sunday (1 January 2024 was a Monday).
    const weekdayName = n => new Intl.DateTimeFormat(locale(), {...utc, weekday: 'short'}).format(new Date(Date.UTC(2024, 0, n)));
    const clockLabel = e => e.start ? `${e.start}${e.end ? '–' + e.end : ''}` : t('time.tbc');
    const first = s => String(s).split(';')[0].trim();
    const bounds = a => (a.min !== null && a.min > 0) || a.max !== null;
    // A bound under 2 years that is not a whole year reads in months (0.33 is 4 months, 1.5 is 18 months); from 2 years on it stays in years.
    const inMonths = n => n !== null && n < 2 && !Number.isInteger(n), months = n => Math.round(n * 12), P = () => window.MinitandemPlanning;
    // 'From 3 years', 'Up to 5 years', '2–4 years', 'From 4 months', '4 months–4 years', '4–12 months'; without a real bound, the organiser's own first phrase.
    function ageShort(a) {
      if (bounds(a)) {
        // An organiser who counts in months to the end ("18–36 months") is quoted in months: "3 years" would include the year of 3.
        if (P().maxInMonths(a)) return a.min ? t('age.rangeMonths', {min: months(a.min), max: months(a.max), n: months(a.max)}) : t('age.upToMonths', {n: months(a.max)});
        if (a.max === null) return inMonths(a.min) ? t('age.fromMonths', {n: months(a.min)}) : t('age.from', {n: a.min});
        if (a.min === null || a.min === 0) return inMonths(a.max) ? t('age.upToMonths', {n: months(a.max)}) : t('age.upTo', {n: a.max});
        if (inMonths(a.min) || inMonths(a.max)) return a.max < 2 ? t('age.rangeMonths', {min: months(a.min), max: months(a.max), n: months(a.max)}) : t('age.rangeMonthsYears', {min: months(a.min), max: a.max, n: a.max});
        return t('age.range', {min: a.min, max: a.max});
      }
      // The decision reads the English phrase (a translated card keeps it in a.english); the translated phrase is what is shown.
      const phrase = first(a.age);
      return /confirm|check|not published|restriction|to be/i.test(first((a.english || a).age)) ? t('age.notPublished') : phrase;
    }
    // A price that is not known. The cards say so in many ways ("Price not published", "The price is not published.", "Entry price not
    // published", "The cost of access is not stated."); the interface says it once. Only that bare placeholder is replaced: a text that
    // carries something (a menu, "no tariff stated", "Check the price") is shown as written. The decision reads the English phrase; the
    // list and the text for sharing use the interface phrase, the card page keeps the organiser's wording (as it does for the age).
    const NO_PRICE = /^(?:the )?(?:(?:entry|entrance) )?(?:price|cost of access) (?:is )?not (?:published|stated)\.?$/i;
    const noPrice = a => a.priceKind === 'unknown' && NO_PRICE.test(String((a.english || a).price ?? '').trim());
    // Before you go, in one sentence: what to settle about a place (planning.js access).
    // What a year's or a season's fee means for the first visit is part of it, so it is not lost when only the booking rule changes.
    const yearText = a => P().byYear(a) ? ' ' + t(P().priceUnit(a) === 'period' && !/\b(?:year|season)\b/i.test(first((a.english || a).price).split('(')[0]) ? 'admission.period' : 'admission.year') : '';
    // What a course price pays for. The unit of the tariff and the duty to buy more than one lesson are two facts: neither is guessed.
    const courseText = a => { const unit = P().priceUnit(a), bound = a.practical?.commitment?.value; return t('fact.price.' + (unit !== 'lesson' ? unit || 'unclear' : bound === true ? 'lessonBound' : bound === false ? 'lessonSingle' : 'lesson')); };
    const courseNote = a => courseText(a) + ' ' + t(a.practical?.trial?.value === true ? 'cost.askExtras' : 'cost.askTrial');
    // An explicit statement about single sessions takes the place of the year's fee sentence; one that rules them out, of the booking
    // sentence too (a course or a full group says more). A request to check places is added to whatever else holds.
    const sentences = (...parts) => parts.filter(Boolean).map((text, i, all) => i < all.length - 1 ? text.replace(/[.]?$/, '.') : text).join(' ');
    const accessText = a => {
      const access = P().access(a), {singleVisit, trial, checkPlaces} = P().visitConditions(a), settledElsewhere = access === 'course' || access === 'full';
      const rule = () => ({free: () => t('admission.dropin'), trial: () => t('admission.trial'), book: () => t(P().scenario(a) === 'event' ? 'admission.reservation' : checkPlaces ? 'admission.bookOnly' : 'admission.book'), course: () => t('admission.course') + '. ' + t('admission.courseJoin'),
        full: () => t('admission.full'), ask: () => t(checkPlaces ? 'admission.ruleUnknown' : a.format === 'self' ? 'admission.entry' : 'admission.unknown')}[access] || (() => t('admission.self')))();
      const main = singleVisit === false && !settledElsewhere ? t(trial === true ? 'admission.noSingleTrial' : 'admission.noSingle') : rule();
      // A single visit only read from older wording does not take the year's fee sentence away.
      return sentences(main, singleVisit === null || P().derivedConditions(a).includes('singleVisit') ? yearText(a).trim() : '', checkPlaces === true && access !== 'full' ? t('admission.checkPlaces') : '');
    };
    // A rule for some hours (planning.js entryRules) as a sentence of its own, with the language's colon.
    const ruleText = rule => t('card.entryRule', {rule: (rule.charAt(0).toUpperCase() + rule.slice(1)).replace(/^([^:\d]+): /, (_, day) => day + colon() + ' ')});
    const priceShort = a => noPrice(a) ? t('price.notPublished') : first(a.price);
    // The age as a bare number for sentences such as 'Fits age 3'.
    const inFullMonths = age => t('age.months', {n: P().ageMonths(age)});
    const ageBare = age => P().ageMonths(age) !== null ? inFullMonths(age) : age === 0 ? t('age.underOne') : String(age);
    // A choice of the exact age, beside the years already chosen: '4 months', '2 years', '2 years and 6 months'. Never the total, so nobody
    // adds the two up, and short enough for the field on a phone 320 px wide.
    const ageExact = n => { const years = Math.floor(n / 12), rest = n % 12, own = t('age.months', {n: rest}); return !years ? own : t('age.years', {n: years}) + (rest ? ` ${t('common.and')} ${own}` : ''); };
    const ageLabel = age => !Number.isFinite(age) ? t('common.any') : P().ageMonths(age) !== null ? inFullMonths(age) : age === 0 ? t('age.under1') : t('age.years', {n: age});
    const parentLong = a => a.parentDetails || t('parent.' + (['yes', 'no'].includes(a.parent) ? a.parent : 'unknown') + '.long');
    const parentShort = a => t('parent.' + (['yes', 'no'].includes(a.parent) ? a.parent : 'unknown') + '.short');
    const langText = a => a.languages.length ? a.languages.map(l => l === 'none' ? t('lang.none') : l === 'DE/FR' ? t('lang.bilingual') : l === 'DE' ? t('lang.de') : l === 'FR' ? t('lang.fr') : l).join(' · ') : null;
    const nextText = (a, upcoming, past) => {
      if (upcoming.length) { const e = upcoming[0]; return t('date.next', {date: dayDate(e.date), time: e.start ? clockLabel(e) : t('time.tbc')}) + (P().countDays(upcoming) > 1 ? ' ' + t('date.more', {n: P().countDays(upcoming) - 1}) : ''); }
      if (past.length) return t('date.passed', {date: dayDate(past[past.length - 1].date)});
      return null;
    };
    // The next date without "Next:", for the table column that is already headed "Next date".
    const nextShort = upcoming => { const e = upcoming[0]; return `${dayDate(e.date)}, ${e.start ? clockLabel(e) : t('time.tbc')}` + (P().countDays(upcoming) > 1 ? ' ' + t('date.more', {n: P().countDays(upcoming) - 1}) : ''); };
    // ---- The rows of a card's first screen: a short value, a second line, and whether the two say all of the card's own text (whole). ----
    // The first statement of a text, and the others: "Adult CHF 8; child CHF 3 …" and "Free entry. The book can be bought."
    // A separator inside brackets separates nothing: "(announcement of the commune; no date on the page)" stays whole.
    // Nor does the point of a German ordinal number: "9. Januar bis 20. März", "vom 5. bis zum 16. Geburtstag".
    const ORDINAL = /(?:^|[^\d.:–-])\d{1,2}$/, MONTH = /^\.\s+(?:Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)/;
    const statements = text => {
      const out = []; let depth = 0, from = 0; const raw = String(text ?? '').trim();
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] === '(') depth++; else if (raw[i] === ')') depth = Math.max(0, depth - 1);
        else if (!depth && (raw[i] === ';' || raw[i] === '.' && /[\p{L})\d]{2}$/u.test(raw.slice(0, i)) && /^\.\s+\p{Lu}/u.test(raw.slice(i, i + 12)) && !ORDINAL.test(raw.slice(0, i)) && !(/\d$/.test(raw.slice(0, i)) && MONTH.test(raw.slice(i, i + 12))))) { out.push(raw.slice(from, i)); from = i + 1; }
      }
      return [...out, raw.slice(from)].map(part => part.trim().replace(/\.$/, '')).filter(Boolean);
    };
    const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
    // A long statement gives way to what it says before its brackets; a second line is short or it is not there.
    function lead(text, {room = 48, second = 84, comma = false} = {}) {
      const [head = '', ...rest] = statements(text), plain = head.length > room ? head.replace(/\s*\([^()]*\)/g, '').trim() || head : head, more = rest.join('; ');
      // Still long: up to its first comma, when that part already holds a number ("CHF 23 per 15-minute lesson, billed …").
      const cut = comma && plain.length > room ? plain.split(/,\s/)[0] : plain, bare = cut.length > 11 && /\d/.test(cut) && !/\(/.test(cut) ? cut : plain;
      const sub = more.length <= second && (bare === plain) ? capital(more) : ''; // what follows a sentence cut in the middle would read as its end
      return {value: capital(bare), sub, whole: bare === head && sub.length === more.length};
    }
    // Whether an age text holds nothing but the numbers the short age says ("0 to 6 years").
    const onlyAge = text => !String(text).toLowerCase().replace(/\d+|years?|jahren?|ans?|months?|monaten?|mois|from|ab|dès|de|von|to|bis|à|zu|old|alt|[–—.\s-]/g, '');
    // Francs without empty cents, and the French order: "198 CHF", "CHF 198", "CHF 19.50".
    const francs = n => t('price.francs', {amount: Number.isInteger(n) ? String(n) : amount(n)});
    // The amounts of the card's own words in the same form; a range ("CHF 50–70", "CHF 2 to 5") keeps its order.
    const francsIn = text => /CHF\s\d+(?:\.\d+)?\s(?:to|or|à|ou|bis|oder)\s(?:CHF\s)?\d/.test(text) ? text : text.replace(/CHF\s(\d+(?:\.\d\d)?)(?:\.[-–—]+)?(?![\d'’.,]*\d)(?!\s?[–-]\s?\d|\s(?:to|or|à|ou|bis|oder|und|et|and)\s(?:CHF\s)?\d)/g, (_, n) => francs(Number(n)));
    const FREE = /^(?:free(?: (?:of charge|entry|admission|access))?|visiting is free)(?=[.;,(\s]|$)(?! (?:to|for)\b)/i;
    function priceRow(a) {
      const english = String((a.english || a).price ?? ''), unit = P().priceUnit(a), bound = a.practical?.commitment?.value, block = P().blockPrice(a), course = a.priceKind === 'course';
      if (noPrice(a)) return {value: '', sub: '', whole: true};
      if (/^(?:check the price|price to be confirmed)\.?$/i.test(english.trim())) return {value: '', sub: '', whole: true, open: true};
      if (a.priceKind === 'free' && FREE.test(english)) { const rest = lead(a.price, {second: 60}); return {value: t('price.free'), sub: rest.sub, whole: rest.whole && rest.value.length < 24}; }
      if (block) return {value: t('price.sessions', {price: francs(block.amount), n: block.n}), sub: t(bound === true ? 'price.noSingle' : 'price.whole'), whole: false};
      const said = lead(a.price, {comma: true}), own = {...said, value: francsIn(said.value), sub: francsIn(said.sub)}, note = course ? t({period: 'price.period', course: 'price.whole', lesson: bound === true ? 'price.lessonBound' : bound === false ? 'price.lessonSingle' : 'price.lessonAsk'}[unit] || 'price.unclear') : P().byYear(a) && (P().visitConditions(a).singleVisit !== true || P().derivedConditions(a).includes('singleVisit')) ? t(unit === 'period' && !/\b(?:year|season)\b/i.test(first(english).split('(')[0]) ? 'price.period' : 'price.year') : '';
      // A fee on top that the short value leaves out is named, the whole price stands further down.
      const extra = !said.whole && /\bplus\b|\benrolment fee\b/i.test(english) ? t('price.extras') : '';
      return note || extra ? {...own, sub: [note, extra].filter(Boolean).join(' · '), whole: own.whole && !own.sub} : own;
    }
    // "Saturday 9 January", also without a year (planning.js undatedStart); the year itself is then said to be open.
    const undatedDay = ({weekday, day, month}) => {
      // Any year in which that date falls on that weekday: only the wording is taken from it.
      for (let year = 2024; year < 2052; year++) { const d = new Date(Date.UTC(year, month - 1, day, 12)); if ((d.getUTCDay() || 7) === weekday && d.getUTCDate() === day) return capital(dayLong(d.toISOString().slice(0, 10))); }
      return '';
    };
    const cell = value => String(value ?? '');
    // An amount in francs as the Swiss write it, in every language: two decimals and a point (12.50, 19.00). Passed to t() as text, so
    // that the interface language does not turn the point into a comma.
    const amount = n => Number(n).toFixed(2);
    // The colon or semicolon the code puts between two parts (a label and a name, two clauses): French sets a no-break space before it.
    const NBSP = String.fromCharCode(160);
    const mark = sign => (/^fr\b/.test(locale()) ? NBSP : '') + sign;
    const colon = () => mark(':'), semicolon = () => mark(';');
    return {statements, onlyAge, capital, lead, francs, priceRow, undatedDay, accessText, yearText, courseText, courseNote, ruleText, dateLabel, shortDate, dayDate, dayLong, dayMonth, weekdayLong, weekdayName, clockLabel, first, ageShort, noPrice, priceShort, ageLabel, ageBare, ageExact, parentLong, parentShort, langText, nextText, nextShort, bounds, cell, amount, colon, semicolon};
  }
  window.MinitandemFormat = {create};
})();
