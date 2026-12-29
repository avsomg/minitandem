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
    const accessText = a => (text => yearText(a) ? text.replace(/[.]?$/, '.') + yearText(a) : text)(({free: () => t('admission.dropin'), trial: () => t('admission.trial'), book: () => t(P().scenario(a) === 'event' ? 'admission.reservation' : 'admission.book'), course: () => t('admission.course') + '. ' + t('admission.courseJoin'),
      full: () => t('admission.full'), ask: () => t(a.format === 'self' ? 'admission.entry' : 'admission.unknown')}[P().access(a)] || (() => t('admission.self')))());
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
      if (upcoming.length) { const e = upcoming[0]; return t('date.next', {date: dayDate(e.date), time: e.start ? clockLabel(e) : t('time.tbc')}) + (upcoming.length > 1 ? ' ' + t('date.more', {n: upcoming.length - 1}) : ''); }
      if (past.length) return t('date.passed', {date: dayDate(past[past.length - 1].date)});
      return null;
    };
    // The next date without "Next:", for the table column that is already headed "Next date".
    const nextShort = upcoming => { const e = upcoming[0]; return `${dayDate(e.date)}, ${e.start ? clockLabel(e) : t('time.tbc')}` + (upcoming.length > 1 ? ' ' + t('date.more', {n: upcoming.length - 1}) : ''); };
    const cell = value => String(value ?? '');
    // An amount in francs as the Swiss write it, in every language: two decimals and a point (12.50, 19.00). Passed to t() as text, so
    // that the interface language does not turn the point into a comma.
    const amount = n => Number(n).toFixed(2);
    // The colon or semicolon the code puts between two parts (a label and a name, two clauses): French sets a no-break space before it.
    const NBSP = String.fromCharCode(160);
    const mark = sign => (/^fr\b/.test(locale()) ? NBSP : '') + sign;
    const colon = () => mark(':'), semicolon = () => mark(';');
    return {accessText, yearText, courseText, courseNote, ruleText, dateLabel, shortDate, dayDate, dayLong, dayMonth, weekdayLong, weekdayName, clockLabel, first, ageShort, noPrice, priceShort, ageLabel, ageBare, ageExact, parentLong, parentShort, langText, nextText, nextShort, bounds, cell, amount, colon, semicolon};
  }
  window.MinitandemFormat = {create};
})();
