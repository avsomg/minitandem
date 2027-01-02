/* The catalogue as the interface sees it: derived facts, filtering, search, sorting, distances and the week agenda. No DOM and
   no interface text, so it can be tested on its own. create() takes the cards, the districts, the town centres and the planning
   helpers; the clock and the translator (used only to make category names searchable) can be replaced in tests. */
(() => {
  'use strict';
  const CATEGORY_KEYS = ['play', 'dining', 'movement', 'water', 'horses', 'music', 'creative', 'nature', 'books', 'events'];
  const FORMAT_KEYS = ['group', 'individual', 'event', 'self'];
  // What the format filter offers: the formats of the cards, and before them the meet-ups of families, which are of several formats (data-traits.js).
  const FORMAT_FILTER_KEYS = ['meet', ...FORMAT_KEYS];
  const LANGUAGE_KEYS = ['DE', 'DE/FR', 'FR', 'none', 'unknown'];
  const PRICE_KEYS = ['free', 'visit', 'course', 'year', 'unknown'];
  const STATUS_FILTER_KEYS = ['active', 'check', 'future'];
  const PERSONAL_KEYS = ['', 'discuss', 'contact', 'waiting', 'booked', 'visited', 'skip'];
  const WHEN_KEYS = ['', 'upcoming', 'today', 'weekend', 'week'];
  // 'indoor' used to be a preset; it is its own switch now (f.indoor) so that it combines with the others.
  // What a place is and what one may do with its animals (data-traits.js); a card can be several of them.
  const KIND_KEYS = ['playground', 'trail', 'library', 'museum'], ANIMAL_KEYS = ['see', 'contact', 'ride'];
  const PRESET_KEYS = ['', 'walkin', 'booked', 'bookask', 'short'];
  const SCENARIO_KEYS = ['', 'visit', 'event', 'course'];
  const SORT_KEYS = ['default', 'name', 'town', 'date', 'near'];
  // A distance limit in km around the point the visitor set (0: none). It needs a point; without one it has no effect.
  const RADIUS_KEYS = [0, 5, 10, 20, 30];
  // The "when" choices that mean days (as opposed to "has upcoming dates"): they count regular groups and opening hours as well.
  const DAY_WHEN = ['today', 'weekend', 'week'];
  const DAY_KEYS = [1, 2, 3, 4, 5, 6, 7];
  // The time-of-day filter (f.time): a named part of the day, or 'from:HH:MM' for a start time of the visitor's own. Swiss clock time.
  // Each is [from, to): 12:00 is afternoon, 17:00 is evening. It applies to the List and the Map only.
  const DAYTIMES = {morning: ['00:00', '12:00'], afternoon: ['12:00', '17:00'], evening: ['17:00', '24:00']};
  const TIME_VIEWS = ['catalog', 'map'];
  function timeWindow(value) {
    if (Object.hasOwn(DAYTIMES, value)) return DAYTIMES[value];
    const own = /^from:((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(String(value || ''));
    return own ? [own[1], '24:00'] : null;
  }
  // 'childcare' is the Daycare tab (childcare.js); the address names it like the other views.
  // 'today' is the start screen (dayPicks below); the address names it like the other views.
  const VIEWS = ['today', 'catalog', 'week', 'map', 'saved', 'archive', 'shared', 'venue', 'childcare'];
  const MAX_AGE = 18;
  // Places have a German and a French name; a visitor may type either.
  const ALIASES = {Fribourg: 'Freiburg', Murten: 'Morat', 'Düdingen': 'Guin', Tafers: 'Tavel', Plaffeien: 'Planfayon', Kerzers: 'Chiètres', Meyriez: 'Merlach',
    Schwarzsee: 'Lac Noir', Giffers: 'Chevrilles', Tentlingen: 'Tinterin', Rechthalten: 'Dirlaret', 'St. Ursen': 'Saint-Ours', 'St. Antoni': 'Saint-Antoine',
    'Estavayer-le-Lac': 'Stäffis am See', 'Gruyères': 'Greyerz', Romont: 'Remund'};
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Search ignores accents and finds parts of words. Three families of words need more than that:
  // - "ferme" (a farm) is "fermé" (closed) without its accent. The searchable text keeps a mark when it has the word itself, not the verb of
  //   "ferme à 18:00", "ferme 3 semaines" or "ferme-t-elle", nor "est ferme" (is firm) before a punctuation mark; typed with the accent, or as
  //   another part of the word, it is searched like any other.
  // - "Tier" also ends Quartier, sentier and garantiert: it has to begin a word or end one of the usual German compounds. "tiers" is French.
  // - animaux, Tiere and animals also find the cards of the category horses, whose texts name only horses and ponies, and the cards where animals
  //   can be seen (data-traits.js). It is a search word, no statement that a child may touch an animal.
  const FARM = '\u0001', HORSES = '\u0002', LENGTH = '\\s+\\d+\\s+(?:jours?|semaines?|mois)(?!\\p{L})',
    FARM_WORD = new RegExp(`(?<!\\p{L})(?<!(?<!\\p{L})(?:est|sont)\\s+(?=fermes?\\s*[.,;:!?)]))fermes?(?!\\p{L}|-t-|\\s+à\\s+\\d|${LENGTH})`, 'iu');
  const searchable = text => norm(text) + (FARM_WORD.test(String(text).normalize('NFC')) ? FARM : '');
  const animal = word => new RegExp(`(?:(?<!\\p{L})|hof|haus|nutz|wild|wald|stall|zoo|streichel|jung|sauge|raub|reit|zug|last|herden|weide|klein|huf|wasser)${word}(?!s(?!\\p{L})|ce)`, 'u');
  const TIER = animal('tier'), TIERE = animal('tiere'), pony = text => text.includes('pony') || text.includes('ponies');
  const farm = (text, typed) => text.includes(norm(typed) === typed.toLowerCase() ? FARM : norm(typed));
  const WORDS = new Map([['ferme', farm], ['fermes', farm], ['pony', pony], ['ponies', pony], ['tier', text => text.includes('tier') && TIER.test(text)],
    ['tiere', text => text.includes(HORSES) || text.includes('tiere') && TIERE.test(text)], ...['animaux', 'animals'].map(word => [word, text => text.includes(word) || text.includes(HORSES)])]);
  // A search that is as a whole the name of a kind of place or of a topic, in any of the three languages: the list then offers that filter
  // beside the cards whose text merely holds the word. "ferme" and feeding are no such names: a farm shop and a baby room have them too.
  const THEMES = new Map(Object.entries({
    'kind:playground': 'playground, playgrounds, Spielplatz, Spielplätze, place de jeux, places de jeux, aire de jeux, aires de jeux',
    'kind:trail': 'trail, trails, walk, walks, Spaziergang, Spaziergänge, Wanderweg, Wanderwege, Lehrpfad, sentier, sentiers, balade, balades, promenade, promenades',
    'kind:library': 'library, libraries, toy library, toy libraries, Bibliothek, Bibliotheken, Ludothek, Ludotheken, bibliothèque, bibliothèques, ludothèque, ludothèques',
    'kind:museum': 'museum, museums, Museen, musée, musées',
    'animal:see': 'animal, animals, Tier, Tiere, animaux',
    'animal:contact': 'petting zoo, petting animals, Streichelzoo, Tiere streicheln, caresser, caresser des animaux, caresser les animaux',
    'animal:ride': 'pony ride, pony rides, pony riding, riding, horse riding, Reiten, Ponyreiten, tour à poney, tours à poney, tour en poney, balade à poney, promenade à poney, équitation'
  }).flatMap(([theme, words]) => words.split(', ').map(word => [norm(word), theme])));
  const themeOf = query => THEMES.get(norm(query).trim().replace(/\s+/g, ' ')) || '';
  const findsWord = (text, typed) => { const word = norm(typed), own = WORDS.get(word); return own ? own(text, typed) : text.includes(word); };
  const swissNow = () => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date()).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  const defaultClock = () => ({today: () => {const p = swissNow(); return `${p.year}-${p.month}-${p.day}`;}, nowHm: () => {const p = swissNow(); return `${p.hour}:${p.minute}`;}});
  const canonicalId = id => id === 'memo-musik' ? 'memo-musik-entdecken-2026-09-29' : id;
  // Whether the published English card says these words (data-traits.js); a translation of the card changes nothing.
  const cardSays = (a, words) => { const c = a.english || a; return Boolean(words) && [c.name, c.intro, c.parentDetails, c.schedule, ...(c.notes || [])].some(text => String(text || '').includes(words)); };
  const isArchive = a => ['closed', 'excluded'].includes(a.status);
  const placeNames = a => a.town.split(/\s+\/\s+/).map(name => name.trim()).filter(Boolean);
  const placeKey = (region, name) => `${region}|${name}`;
  // Only a real bound counts as a published age limit; 'from 0 years' with no upper limit says nothing about who may come.
  const bounded = a => (a.min !== null && a.min > 0) || a.max !== null;
  // The map, its caption, the distance filter and sorting share one test: every session is where the card is (planning.js samePlace).
  const onMap = a => Boolean(a.geo) && a.addressPrecision !== 'area' && !window.MinitandemPlanning.variedAddress(a);
  function defaultFilters() {
    return {query: '', place: '', categories: new Set(), formats: new Set(), kinds: new Set(), animals: new Set(), languages: new Set(), days: new Set(), needs: new Set(), when: '', time: '', price: '', status: '',
      scenario: '', preset: '', indoor: false, radius: 0, parentMatch: false, includeUnknownAge: true, planStatus: '', sort: 'default'};
  }
  // Swiss calendar dates as 'YYYY-MM-DD'; weekdays as on the cards and in the day filter: 1 = Monday ... 7 = Sunday.
  const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekdayOf = date => new Date(date + 'T12:00:00Z').getUTCDay() || 7;
  // Straight-line (great-circle) distance in km between two {lat, lon} points. Not a travel distance.
  function distanceKm(from, to) {
    const rad = x => x * Math.PI / 180, dLat = rad(to.lat - from.lat), dLon = rad(to.lon - from.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // The time a schedule gives for one weekday (1 = Monday ... 7 = Sunday), read from the English text: "Mon–Fri 09–22, Sat–Sun 09–20" gives
  // "09–20" for Saturday. Each time is read with the day words right before it. Nothing is guessed: null when the part that names the day
  // also has a rule a weekday cannot express ("2nd and 4th Saturday", "by arrangement", a season, holidays), ends before the date or starts
  // after it ("until 30.09"), when the day has no time, or when it appears in more than one part.
  const DAY_WORDS = [['mon', 'monday', 'mondays'], ['tue', 'tues', 'tuesday', 'tuesdays'], ['wed', 'wednesday', 'wednesdays'], ['thu', 'thur', 'thurs', 'thursday', 'thursdays'],
    ['fri', 'friday', 'fridays'], ['sat', 'saturday', 'saturdays'], ['sun', 'sunday', 'sundays']];
  const dayOfWord = word => DAY_WORDS.findIndex(words => words.includes(String(word).toLowerCase())) + 1;
  const CONNECTORS = ['–', '-', ',', '/', '&', 'and', 'to'];
  // The days a run of day words stands for: "Sat–Sun" is 6 and 7, "Tue, Thu" is 2 and 4.
  function expandDays(spec) {
    const days = new Set();
    for (let i = 0; i < spec.length; i++) {
      const day = dayOfWord(spec[i]); if (!day) continue;
      const next = (spec[i + 1] || '').toLowerCase(), end = ['–', '-', 'to'].includes(next) && dayOfWord(spec[i + 2] || '');
      if (end) { for (let d = day; ; d = d % 7 + 1) { days.add(d); if (d === end) break; } i += 2; } else days.add(day);
    }
    return days;
  }
  // The days named just before a time: "Sat–Sun", "Tue, Thu, Fri", "Monday to Saturday", "Daily".
  function daysBefore(head) {
    const tokens = head.match(/[A-Za-z]+|[–\-,/&]/g) || [];
    let start = tokens.length;
    while (start > 0 && (dayOfWord(tokens[start - 1]) || CONNECTORS.includes(tokens[start - 1].toLowerCase()))) start--;
    const spec = tokens.slice(start);
    if (!spec.some(dayOfWord)) return /\b(?:daily|every day)\s*$/i.test(head) ? new Set(DAY_KEYS) : null;
    return expandDays(spec);
  }
  const TIME = String.raw`(?:\d{1,2}:\d{2}\s+to\s+\d{1,2}:\d{2}|\d{1,2}(?::\d{2})?\s*[–-]\s*\d{1,2}(?::\d{2})?)`;
  // Not a time: the days of "24–25 Dec 2026".
  const TIMES = new RegExp(String.raw`(?<![\d.:])${TIME}(?:\s*(?:,|and|&|or|/)\s*${TIME})*(?![\d:]|\.\d|\s+[A-Za-z]{3,9}\.?\s+\d{4}\b)`, 'g');
  // A day and month in the text ("until 31.10", "from 01.11.2026") as a date. Without a year it is the occurrence nearest to the day asked
  // about: "until 31.10", read in January, ended last autumn; it is not still running until the next one.
  const isoDay = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const nearestYear = (month, day, date) => {
    const year = Number(date.slice(0, 4)), away = y => Math.abs(Date.UTC(y, month - 1, day) - Date.parse(date));
    return [year, year - 1, year + 1].reduce((best, y) => away(y) < away(best) ? y : best);
  };
  const dayMonth = (match, date) => isoDay(match[3] || nearestYear(+match[2], +match[1], date), +match[2], +match[1]);
  // A schedule in its parts: "Sat 09:30–11:00 · first Tue 17:30–18:30; except holidays" is three.
  // "15 Dec. 2026" and "6 Nov.–15" hold a shortened month, not the end of a sentence.
  const plainMonths = text => String(text || '').replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.(?=\s*[–-]|\s+\d)/gi, '$1');
  const clausesOf = schedule => plainMonths(schedule).split(/\s*(?:;|·|\.\s|\n)\s*/);
  // Weekdays a list of hours calls closed, and the holidays that keep the hours of a weekday, do not put its other hours in doubt.
  const WEEKDAYS_CLOSED = new RegExp(String.raw`,?\s*\b(?:${DAY_WORDS.flat().join('|')})(?:\s*(?:–|-|,|and|&|to)\s*(?:${DAY_WORDS.flat().join('|')}))*\s+closed\b`, 'gi');
  const DAY_AND_HOLIDAYS = new RegExp(String.raw`\b(${DAY_WORDS.flat().join('|')})\s+(?:and|&)\s+public holidays(?=\s+\d)`, 'gi');
  function scheduleSlot(schedule, weekday, date = '') {
    const hits = [];
    for (const part of clausesOf(schedule)) {
      // Only a whole closing day at the end of the clause is independent of the other days' times.
      const closing = part.match(/,\s*closed on ([a-z]+)\s*$/i), closedDay = closing && dayOfWord(closing[1]);
      const openPart = closedDay && closedDay !== weekday ? part.slice(0, closing.index) : part;
      const clause = openPart.replace(WEEKDAYS_CLOSED, '').replace(DAY_AND_HOLIDAYS, '$1');
      let last = 0;
      for (const match of clause.matchAll(TIMES)) {
        const days = daysBefore(clause.slice(last, match.index));
        last = match.index + match[0].length;
        if (!days || !days.has(weekday)) continue;
        if (/\b(?:1st|2nd|3rd|4th|5th|first|second|third|fourth|last|every other|alternate|once a month|monthly|fortnightly|on request|arrangement|winter|summer|spring|autumn|season|holidays?|vacation|closed)\b/i.test(clause)) return null;
        if (date) {
          const until = clause.match(/\buntil (\d{1,2})\.(\d{1,2})\.?(\d{4})?/i), from = clause.match(/\bfrom (\d{1,2})\.(\d{1,2})\.?(\d{4})?/i);
          if ((until && dayMonth(until, date) < date) || (from && dayMonth(from, date) > date)) return null;
        }
        hits.push(match[0].replace(/\s*(?:[–-]|\bto\b)\s*(?=\d)/g, '–').replace(/\s*(?:,|and|&|or|\/)\s*(?=\d)/g, ', '));
      }
    }
    return hits.length === 1 ? hits[0] : null;
  }
  // Whether a schedule goes on after its first ";" with more days or times ("Mon 14:00–21:00; Tue 06:00–21:00"), not just with a remark
  // ("; except holidays"). A row that shows only the first part uses it to say that there is more.
  const moreTimes = schedule => { const rest = String(schedule || '').split(';').slice(1).join(';'); return Boolean(rest.match(TIMES)) || clauseDays(rest).size > 0; };
  // Every weekday one clause names: "Mon, Wed 09:00–18:00", "Sat–Sun", "1st and 3rd Fridays", "Daily".
  function clauseDays(clause) {
    const tokens = clause.match(/[A-Za-z]+|[–\-,/&]/g) || [], days = new Set();
    for (let i = 0; i < tokens.length; i++) {
      if (!dayOfWord(tokens[i])) continue;
      let end = i;
      while (end + 1 < tokens.length && (dayOfWord(tokens[end + 1]) || CONNECTORS.includes(tokens[end + 1].toLowerCase()))) end++;
      expandDays(tokens.slice(i, end + 1)).forEach(day => days.add(day));
      i = end;
    }
    if (/\b(?:daily|every day)\b/i.test(clause)) DAY_KEYS.forEach(day => days.add(day));
    return days;
  }
  // The days of the week are a search facet, not a recurrence rule (editorial/field-contract.mjs), so a card counts as meeting every week on a
  // weekday only when its schedule does not say otherwise. Otherwise: "first Tue", "1st and 3rd Thu", "every other Friday", "once a month", a
  // listed date ("Sat 10.10.") or dates that are not confirmed. Nothing is turned into dates; such a card is simply not claimed for a given day.
  const ORDINAL = String.raw`(?:1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth|last)`, WEEKDAY_WORD = DAY_WORDS.flat().join('|');
  const ORDINAL_DAY = new RegExp(String.raw`\b${ORDINAL}(?:\s*(?:,|and|&|or|/|–|-|to)\s*${ORDINAL})*\s+(${WEEKDAY_WORD})\b`, 'gi');
  // A weekday followed by a day and month ("Sat 10.10."), not a range ("Sat 03.10.–28.11.") and not a time written with a dot ("Sat 09.30").
  const DATED_DAY = new RegExp(String.raw`\b(${WEEKDAY_WORD})\b\.?,?\s+(\d{1,2})\.(\d{1,2})(?:\.(?:\d{4})?)?`, 'gi');
  const datedDays = clause => [...clause.matchAll(DATED_DAY)].filter(m => +m[2] >= 1 && +m[2] <= 31 && +m[3] >= 1 && +m[3] <= 12 && !/^\s*[–-]\s*\d/.test(clause.slice(m.index + m[0].length))).map(m => dayOfWord(m[1]));
  const OTHER_RHYTHM = /\b(?:every (?:other|second|2nd|two weeks|2 weeks)|alternate|alternating|fortnightly|bi-?weekly|monthly|(?:once|twice) (?:a|per) month)\b/i;
  const DATES_UNCONFIRMED = /\b(?:(?:on )?(?:the )?(?:published|listed|announced) dates|dates?\b[^.;·]{0,30}?\b(?:not (?:yet )?(?:confirmed|published|set|known)|to be (?:confirmed|announced)|have not been published))\b/i;
  // A part about the holidays ("open in the summer holidays only on specially published dates") is an exception to the regular hours,
  // like a weekly course that pauses in the school holidays, so its date wording does not make the whole schedule unconfirmed. Only a part
  // that speaks of what happens in or during the holidays: "season and holiday dates not published" still leaves the season unconfirmed.
  const HOLIDAY_PART = /\b(?:in|during) (?:the )?(?:[a-z-]+ )?holidays\b/i;
  // true: the schedule gives this weekday only in such wording (or says its dates are unconfirmed), so it is no weekly opening.
  // false: a weekly slot, or the weekday is not mentioned at all (open places keep all seven days). A plain mention beats a restricted one.
  const missingIndividualDates = schedule =>
    /\bno\b[^.!?]{0,90}\bindividual (?:session )?dates\b(?: are)? (?:published|listed|available|provided)\b/i.test(schedule)
    || /\bindividual (?:session )?dates (?:are )?not (?:yet )?(?:published|listed|available|provided)\b/i.test(schedule)
    || /\bno fixed (?:session )?dates\b/i.test(schedule)
    || /\b(?:organiser|organizer)(?: page)? lists no dates\b/i.test(schedule);
  const unpublishedSchedule = schedule => /^\s*schedule (?:is )?not (?:yet )?published[.\s]*$/i.test(schedule);
  function restrictedOn(schedule, weekday) {
    if (missingIndividualDates(schedule) || unpublishedSchedule(schedule)) return true;
    if (clausesOf(schedule).some(clause => !HOLIDAY_PART.test(clause) && DATES_UNCONFIRMED.test(clause))) return true;
    let named = false, plain = false;
    for (const clause of clausesOf(schedule)) {
      if (!clauseDays(clause).has(weekday)) continue;
      const restricted = new Set([...[...clause.matchAll(ORDINAL_DAY)].map(m => dayOfWord(m[1])), ...datedDays(clause)]);
      if (OTHER_RHYTHM.test(clause)) clauseDays(clause).forEach(day => restricted.add(day));
      named = true; if (!restricted.has(weekday)) plain = true;
    }
    return named && !plain;
  }
  // What a row shows: one decimal under 1 km, whole kilometres above.
  const roundKm = km => km < 1 ? Math.max(0.1, Math.round(km * 10) / 10) : Math.round(km);

  // ---- Today: times of a day ----
  // A clock time as 'HH:MM' ("9" and "09" are 09:00, "8:00" is 08:00); '' when it is none.
  const hm = s => { const m = String(s ?? '').trim().match(/^(\d{1,2})(?::(\d{2}))?$/); return m && +m[1] <= 24 && (!m[2] || +m[2] < 60) ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : ''; };
  const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  // The ranges of a slot as scheduleSlot gives it ("09:30–11:00, 14:00–17:00"); an end at midnight ("–00:00") is the end of the day.
  function slotRanges(slot) {
    return String(slot || '').split(/,\s*/).map(part => {
      const [start, end] = part.split('–').map(hm);
      return start && end ? {start, end: end === '00:00' ? '24:00' : end} : null;
    }).filter(Boolean);
  }
  // Where a day's ranges stand at the clock time now: 'open' (until), 'soon' (starts within two hours: at, minutes), 'later' (at),
  // 'over' (every range has ended) or '' (no time known, or started with no end known).
  function timing(ranges, now) {
    if (!ranges.length || !hm(now)) return {state: ''};
    const n = minutesOf(hm(now));
    const {ended} = window.MinitandemPlanning, live = ranges.find(r => r.end && minutesOf(r.start) <= n && !ended(r.end, now));
    if (live) return {state: 'open', until: live.end};
    const next = ranges.find(r => minutesOf(r.start) > n);
    if (next) { const minutes = minutesOf(next.start) - n; return minutes <= 120 ? {state: 'soon', at: next.start, minutes} : {state: 'later', at: next.start}; }
    return ranges.every(r => ended(r.end, now)) ? {state: 'over'} : {state: ''};
  }
  // The Saturday and Sunday inside the seven days from `date` that are neither that day nor the next: Thursday gives Saturday and Sunday,
  // Friday only Sunday, Saturday none, Sunday the next Saturday.
  const weekendAhead = date => [2, 3, 4, 5, 6].map(n => addDays(date, n)).filter(d => weekdayOf(d) >= 6);
  // Whether the weekly hours of a schedule can be offered as a plan for a date. scheduleSlot reads the times but not the conditions written
  // next to them, and a pick that says "open until 18:30" has to be true. Not a plan: hours given "until" a day that has passed or that
  // cannot be read ("Daily 09:00–18:30 until 30.09", read in December), hours that depend on the season or the weather, and hours the
  // card itself calls unconfirmed. A clause about school or summer holidays is no such condition (the day's holiday mark says that),
  // unless it asks to check dates.
  const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const UNSURE = /to be confirmed|not (?:yet )?(?:confirmed|published|stated)|depends on|\bseasonal|outside the season|current season|\bask\b|\bcheck\b|\bconfirm\b|weather|\b(?:in|during)(?: the)? (?:winter|summer|spring|autumn)\b|\b(?:winter|summer) (?:season|break|lift)/i;
  function hoursCertain(schedule, date) {
    const text = String(schedule || '');
    for (const clause of clausesOf(text)) if (UNSURE.test(clause) && (!/holiday/i.test(clause) || /\bdates?\b/i.test(clause))) return false;
    for (const m of text.matchAll(/\buntil\b\s*/gi)) {
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
      const numeric = rest.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?/), named = rest.match(/^(\d{1,2})\.? ([a-z]+)(?: (\d{4}))?/), monthEnd = rest.match(/^the end of ([a-z]+)(?: (\d{4}))?/);
      let end = '';
      if (numeric && +numeric[2] >= 1 && +numeric[2] <= 12) end = isoDay(numeric[3] || nearestYear(+numeric[2], +numeric[1], date), +numeric[2], +numeric[1]);
      else if (named && MONTH_NAMES.includes(named[2])) end = isoDay(named[3] || nearestYear(MONTH_NAMES.indexOf(named[2]) + 1, +named[1], date), MONTH_NAMES.indexOf(named[2]) + 1, +named[1]);
      else if (monthEnd && MONTH_NAMES.includes(monthEnd[1])) end = isoDay(monthEnd[2] || nearestYear(MONTH_NAMES.indexOf(monthEnd[1]) + 1, 28, date), MONTH_NAMES.indexOf(monthEnd[1]) + 1, 31);
      if (!end || end < date) return false;
    }
    return true;
  }

  // ---- The hours of one date ----
  // The one answer to "do the weekly hours hold on this date?", used by Today, the week view, the day filters and the card page:
  //   closed  the text itself rules the date out: closed on (or except) public or school holidays when the date is one, hours for the
  //           school holidays that leave this weekday out, a dated closure, or a season (scheduleOn) that does not contain the date or this weekday;
  //   unsure  the text ties the hours to something nobody can tell from here (hoursCertain);
  //   usual   the usual hours are known, but the date is a holiday or a notice on the card speaks of a closure: said as such, never
  //           as "open now". An hour printed for holidays in general does not say that this holiday keeps it;
  //   stated  nothing on the card speaks against the hours.
  // Only a dated session is a confirmed date. day: {public, school} for the card's place (holidayCalendar.forDay), school being the key of
  // the period; {unknown: true} outside the holiday data, which counts as "usual".
  const MONTH_WORDS = MONTH_NAMES.map(name => name === 'may' ? 'may' : `${name}|${name === 'september' ? 'sept?' : name.slice(0, 3)}`).join('|');
  const monthOf = word => MONTH_NAMES.findIndex(name => name.startsWith(String(word).toLowerCase().slice(0, 3))) + 1;
  const POINT = String.raw`(?:(\d{1,2})\.(\d{1,2})\.?(\d{4})?|(?:(\d{1,2})\s+|early |mid-|late )?(${MONTH_WORDS})\b\.?(?:\s+(\d{4}))?)`;
  const DATE_RANGE = new RegExp(String.raw`(?<![\d.:])${POINT}\s*(?:–|-|to|until)\s*${POINT}(?!\d)`, 'gi');
  const point = m => m[1] ? {d: +m[1], m: +m[2], y: +m[3] || 0} : {d: +m[4] || 0, m: monthOf(m[5]), y: +m[6] || 0};
  // The periods a clause names ("20 Dec 2026–31 Mar 2027", "14.05–01.11.2026", "March–December"), and whether each contains the date.
  // Without a year a period comes round every year, over New Year too ("4 October to March").
  // "26–30 Dec 2026" (with its year, so that "10–17 March" stays a time).
  const DAY_RANGE = new RegExp(String.raw`(?<![\d.:])(\d{1,2})\s*[–-]\s*(\d{1,2})\s+(${MONTH_WORDS})\b\s+(\d{4})(?!\d)`, 'gi');
  function periodsOf(clause, date) {
    const days = [...clause.matchAll(DAY_RANGE)].map(m => ({m, start: isoDay(m[4], monthOf(m[3]), +m[1]), end: isoDay(m[4], monthOf(m[3]), +m[2])}));
    return [...days.map(({m, start, end}) => ({index: m.index, length: m[0].length, start, end, has: start <= date && date <= end})), ...[...clause.matchAll(DATE_RANGE)].flatMap(m => {
      const from = point(m.slice(0, 7)), to = point([m[0], ...m.slice(7, 13)]);
      if (![from, to].every(p => p.m >= 1 && p.m <= 12 && p.d <= 31)) return [];
      const start = [from.m, from.d || 1], end = [to.m, to.d || 31], before = (a, b) => a[0] - b[0] || a[1] - b[1];
      if (to.y || from.y) {
        const endYear = to.y || from.y + (before(start, end) > 0 ? 1 : 0), startYear = from.y || endYear - (before(start, end) > 0 ? 1 : 0);
        const first = isoDay(startYear, ...start), last = isoDay(endYear, ...end);
        return [{index: m.index, length: m[0].length, start: first, end: last, has: first <= date && date <= last}];
      }
      const day = [+date.slice(5, 7), +date.slice(8)], after = before(day, start) >= 0, until = before(day, end) <= 0, year = +date.slice(0, 4), turns = before(start, end) > 0;
      return [{index: m.index, length: m[0].length, start: isoDay(turns && until ? year - 1 : year, ...start), end: isoDay(turns && !until ? year + 1 : year, ...end), has: turns ? after || until : after && until}];
    })].sort((a, b) => a.index - b.index);
  }
  // The single days a clause names with their year ("Closed 08.12.2026 and 24.12.2026"), as dates.
  const singleDays = clause => [...clause.matchAll(new RegExp(String.raw`(?<![\d.:])(\d{1,2})(?:\.(\d{1,2})\.|\s+(${MONTH_WORDS})\s+)(\d{4})`, 'gi'))].map(m => isoDay(m[4], m[2] ? +m[2] : monthOf(m[3]), +m[1]));
  // Those it names without a year, every year: "25 Dec and 1 Jan", "on 25, 26 and 31 December", as [day, month].
  const yearlessDays = clause => [...clause.matchAll(new RegExp(String.raw`(?<![\d.:])(\d{1,2}(?:\s*(?:,|and|&)\s*\d{1,2})*)\s+(${MONTH_WORDS})\b(?!\s+\d{4})`, 'gi'))].flatMap(m => m[1].match(/\d+/g).map(day => [+day, monthOf(m[2])]));
  // "Closed in July and August": the months named after the word.
  const IN_MONTHS = new RegExp(String.raw`\bin ((?:(?:${MONTH_WORDS})(?:,| and|&)?\s*)+)`, 'i');
  const namedMonths = text => [...text.matchAll(new RegExp(String.raw`\b(${MONTH_WORDS})\b`, 'gi'))].map(m => monthOf(m[1]));
  const MONTH_HEAD = new RegExp(String.raw`^(?:(?:${MONTH_WORDS})(?:,| and|&)?\s*)+:`, 'i');
  // Sentences for these rules: the point of "08.12.2026" ends none.
  const statements = text => plainMonths(text).split(/\s*(?:;|·|\n|(?<!\d)\.\s|(?<=:\d\d)\.\s|(?<=\d)\.\s+(?=[A-Z]))\s*/).filter(Boolean);
  const NOT_HELD = String.raw`(?:closed|except|excluding|not (?:held|open|offered)|no (?:group|class(?:es)?|lessons?|sessions?|courses?|meetings?|opening))`;
  const OFF_PUBLIC = new RegExp(String.raw`\b${NOT_HELD}\b.*\b(?:public|official|bank) (?:public )?holidays?\b`, 'i');
  const OFF_SCHOOL = new RegExp(String.raw`\b${NOT_HELD}\b(?!.*\bweeks?\b).*\bschool holidays?\b|\bfollows the (?:cantonal )?school holidays\b|\bduring the school year\b`, 'i');
  const OFF_PERIOD = {christmas: /christmas/i, summer: /summer/i, autumn: /autumn/i, easter: /easter|spring/i, carnival: /carnival|sports week|winter/i};
  const IN_SCHOOL = /\b(?:in|during)(?: the)? school holidays?\b/i, UNPUBLISHED = /\bdiffer|\bnot published|\bseparate|\blisted\b|\bif the\b/i;
  // "Different hours during Fribourg school holidays", "School-holiday hours differ", "Holiday hours differ", "school holidays separately".
  const HOLIDAYS_DIFFER = /\b(?:different|changed|other|separate|special) (?:opening )?(?:hours|times) (?:during|in|for) (?:the )?(?:[a-z]+ )?school holidays\b|(?<!\bpublic )\b(?:school[- ])?holiday (?:opening )?(?:hours|times) (?:differ\b|are (?:different|listed separately)\b)|\bschool holidays separately\b/i;
  // The weekdays named right before "closed"("Mon–Wed closed"), read after the last time: in "Fri 14:00–18:00, closed 24 Dec" there are none.
  function weekdaysClosed(statement, at) {
    const head = statement.slice(0, at), last = [...head.matchAll(TIMES)].pop();
    return daysBefore(last ? head.slice(last.index + last[0].length) : head);
  }
  // true: a statement closes the date for certain (a dated closure, or a month or period it names).
  function closedByDate(text, date) {
    return statements(text).some(statement => {
      const at = statement.search(/\bclosed\b/i);
      // "Mon–Wed closed, for 1 Feb–30 Jun 2027" closes weekdays; the period after the comma is that of the hours.
      if (at < 0 || weekdaysClosed(statement, at)) return false;
      const rest = statement.slice(at).split(/,(?! ?\d)|\breopen/)[0], periods = periodsOf(rest, date);
      if (periods.length) { if (periods.some(p => p.has)) return true; } else if (namedMonths(statement.slice(at).match(IN_MONTHS)?.[1] || '').includes(+date.slice(5, 7))) return true;
      let left = rest; for (const p of periods.slice().reverse()) left = left.slice(0, p.index) + ' ' + left.slice(p.index + p.length);
      return singleDays(left).includes(date) || yearlessDays(left).some(([day, month]) => day === +date.slice(8) && month === +date.slice(5, 7));
    });
  }
  // ---- The part of a schedule that holds on a date ----
  // A schedule can hold several: "Sat–Sun 13:30–17:00 from 1 Nov to 31 Mar; Thu–Sun … from 1 Apr", "Daily 10–18 until 31.10; 10–17 from 01.11",
  // "July and August: …". Days, hours and conditions belong to the period they stand with. This is the one place that decides which part
  // holds; dayHours and through it every view, filter and row read the days and hours of that part only. Answer:
  //   closed   no part contains the date, or this weekday stands only in a part of another time of the year
  //   text     the statements that hold on the date, with a bound that is met taken out ("Daily 10:00–17:00")
  //   chosen   true when another part was set aside: the whole text is then not the hours of the date
  //   unsure   the text does not say which part holds: two periods that contradict each other, a change of hours whose return is not
  //            published (read more than about half a year after the change), or special hours announced for the date
  const BOUND = new RegExp(String.raw`,?\s*\b(until|from)\s+(?:(\d{1,2})\.(\d{1,2})\.?(\d{4})?(?![\d:])|(?:(\d{1,2})\s+)?(${MONTH_WORDS})\b\.?(?:\s+(\d{4}))?)(?!\s*(?:–|-|to\b|until\b))`, 'i');
  const sortedDays = days => [...days].sort((a, b) => a - b).map(day => DAY_WORDS[day - 1][0]).join(', ');
  // The days a statement opens: those it names, without the ones it calls closed ("Thu–Sun 11–16, Mon–Wed closed", "closed Mon–Tue").
  function openDays(statement) {
    const days = /\b7 days a week\b/i.test(statement) ? new Set(DAY_KEYS) : clauseDays(statement);
    for (const m of statement.matchAll(/\bclosed\b/gi)) for (const day of [...(weekdaysClosed(statement, m.index) || clauseDays(statement.slice(m.index).split(/,(?! ?\d)/)[0]))]) days.delete(day);
    return days;
  }
  const SPECIAL = /\b(?:special|different|other) (?:opening )?hours\b/i;
  const specialOn = (statement, date) => SPECIAL.test(statement) && !statement.match(TIMES) && (singleDays(statement).includes(date) || periodsOf(statement, date).some(p => p.has));
  // "24 Dec 2026: 10:00–16:00": the hours of one day, under its date.
  const ONE_DAY = new RegExp(String.raw`^(\d{1,2})\s+(${MONTH_WORDS})\s+(\d{4})\s*:\s*`, 'i');
  function scheduleParts(schedule, date) {
    const rows = [];
    let head = null;
    // Pieces and what separates them: a heading ("July and August: …; …") holds for what follows it until the sentence ends.
    const pieces = plainMonths(schedule).split(/\s*(;|·|\n|(?<!\d)\.\s|(?<=:\d\d)\.\s|(?<=\d)\.\s+(?=[A-Z]))\s*/);
    for (let i = 0; i < pieces.length; i += 2) {
      const single = pieces[i].match(ONE_DAY), oneDay = single && isoDay(single[3], monthOf(single[2]), +single[1]);
      const text = single && pieces[i].match(TIMES) && !clauseDays(pieces[i]).size ? `${DAY_WORDS[weekdayOf(oneDay) - 1][0]} ${pieces[i].slice(single[0].length)}` : pieces[i];
      if (i && pieces[i - 1] !== ';' && pieces[i - 1] !== '·') head = null;
      if (!text) continue;
      const timed = Boolean(text.match(TIMES)), closedAt = text.search(/\bclosed\b/i);
      // What a statement closes is closedByDate's; its period is no season. "Mon–Wed closed, for 1 Feb–30 Jun 2027" closes weekdays only.
      const scoped = closedAt < 0 || /\bopen\b/i.test(text) || weekdaysClosed(text, closedAt) ? text : text.slice(0, closedAt);
      const over = /\bended\b/i.test(text), summer = /\bsummer hours\b/i.test(text) && !/\bopen\b/i.test(text), monthHead = text.match(MONTH_HEAD);
      let periods = over || summer || (SPECIAL.test(text) && !timed) ? [] : single ? [{start: oneDay, end: oneDay, has: oneDay === date}] : periodsOf(scoped, date);
      if (monthHead && timed) periods = [{index: 0, length: monthHead[0].length, months: true, has: namedMonths(monthHead[0]).includes(+date.slice(5, 7))}];
      else if (!periods.length && /\bopen\b/i.test(scoped) && IN_MONTHS.test(scoped)) periods = [{months: true, has: namedMonths(scoped.match(IN_MONTHS)[1]).includes(+date.slice(5, 7))}];
      if (periods.length) head = monthHead || (periods[0].length && /^\s*:/.test(scoped.slice(periods[0].index + periods[0].length))) ? periods : null;
      else if (head) periods = head;
      rows.push({text, timed, over: over || summer, days: openDays(text), named: clauseDays(text), periods, bound: periods.length ? null : text.match(BOUND)});
    }
    return rows;
  }
  function scheduleOn(schedule, date, checked = '') {
    const raw = String(schedule || ''), shut = {closed: true, text: '', chosen: false, unsure: false}, weekday = weekdayOf(date);
    if (/\bseason (?:has )?ended\b/i.test(raw)) return shut;
    let rows = scheduleParts(raw, date), unsure = rows.some(row => specialOn(row.text, date));
    const periods = rows.flatMap(row => row.periods);
    if (periods.length && !periods.some(p => p.has)) return shut;
    // Two statements that give the same season different limits, one with the date and one without.
    const whole = rows.filter(row => row.periods.length && !row.timed && !row.named.size).flatMap(row => row.periods).filter(p => p.start);
    // Terms that follow one another ("mid-March") meet in a month; the same season given twice shares most of its days.
    const length = (from, to) => (Date.parse(to) - Date.parse(from)) / 864e5, later = (x, y) => x > y ? x : y, sooner = (x, y) => x < y ? x : y;
    const same = (p, q) => 2 * length(later(p.start, q.start), sooner(p.end, q.end)) > Math.min(length(p.start, p.end), length(q.start, q.end));
    if (whole.some(p => p.has && whole.some(q => !q.has && same(p, q)))) unsure = true;
    const all = rows, out = row => row.over || (row.periods.length > 0 && !row.periods.some(p => p.has));
    rows = rows.filter(row => !(out(row) && (row.timed || row.periods.length)));
    // Hours for a few days inside a longer period ("16 Dec–31 May daily; 24–25 Dec 09:00–16:00") take its place on those days. When they do
    // not name this weekday, the text contradicts itself or leaves the day out: nobody can tell from here.
    const span = row => row.periods.filter(p => p.has && p.start)[0];
    const short = rows.find(row => row.timed && span(row) && rows.some(other => other !== row && other.timed && span(other) && span(other).start <= span(row).start && span(row).end <= span(other).end && length(span(row).start, span(row).end) < length(span(other).start, span(other).end)));
    if (short) {
      if (short.days.size && !short.days.has(weekday)) return {closed: false, text: short.text, chosen: true, unsure: true};
      rows = rows.filter(row => row === short || !row.timed || !span(row));
    }
    // "Daily 10:00–18:00 until 31.10; 10:00–17:00 from 01.11": the second part takes the days of the first when it names none.
    const before = rows.find(row => row.timed && row.days.size && row.bound?.[1].toLowerCase() === 'until');
    const after = before && rows.find(row => row !== before && row.timed && row.bound?.[1].toLowerCase() === 'from');
    if (after) {
      const day = (m, near) => { const month = m[3] ? +m[3] : monthOf(m[6]), d = +(m[2] || m[5] || 0) || (m[1].toLowerCase() === 'until' ? 28 : 1); return isoDay(m[4] || m[7] || nearestYear(month, d, near), month, d); };
      const end = day(before.bound, date), start = day(after.bound, date), first = date <= end, second = date >= start;
      const yearless = ![before, after].some(row => row.bound[4] || row.bound[7]);
      if (first === second || (yearless && checked && first && end > day(before.bound, checked))) unsure = true;
      const plain = row => row.text.replace(BOUND, '').replace(/^\s*[,:]?\s*/, '');
      if (first !== second) {
        rows = rows.filter(row => row !== (first ? after : before));
        const kept = first ? before : after;
        rows = rows.map(row => row !== kept ? row : {...row, text: (row.days.size ? '' : sortedDays(before.days) + ' ') + plain(row), days: row.days.size ? row.days : before.days, named: row.days.size ? row.named : before.days});
      }
    }
    // "26–30 Dec 2026: Monday–Thursday and Sunday" begins on a Saturday it leaves out: a week that contradicts itself does not close the day.
    const torn = rows.find(row => row.timed && row.days.size && !row.days.has(weekday) && row.periods.some(p => p.has && p.start && p.end < addDays(p.start, 7) && (p.start === date || p.end === date)));
    if (torn && !rows.some(row => row.timed && row.days.has(weekday))) return {closed: false, text: torn.text, chosen: true, unsure: true};
    const gone = all.filter(row => row.timed && !rows.some(kept => kept.text === row.text));
    if (rows.length < all.length && all.some(row => row.days.has(weekday) && !rows.includes(row)) && !rows.some(row => row.days.has(weekday)) && rows.some(row => row.days.size)) return shut;
    return {closed: false, text: rows.length === all.length && !gone.length ? raw : rows.map(row => row.text).join('; '), chosen: gone.length > 0, unsure};
  }
  // ---- Closures printed among the notes ----
  // A note is free text: "The library is closed on Saturday 26 December 2026" closes the day, "The commune office is closed" does not. Answer:
  //   closed   the note says, without reservation, that the place itself or its offer is closed on the date;
  //   unclear  a closure falls on the date, but of something the card does not name as its own (a shop, the house a group meets in), for part
  //            of the day, with an exception, or hedged ("usually", "not confirmed"): the usual hours stay, said as usual;
  //   ''       nothing about the date.
  // own: what the card is (ownWords). A date without a year is the next one after the note was read (checked), not every year's.
  const CLOSING = /\b(?:closed|closes|closures?|not open)\b/i;
  const NO_OFFER = /\bno (?:[\p{L}'’-]+ ){0,2}?(?:groups?|class(?:es)?|lessons?|sessions?|courses?|meetings?|afternoons?|mornings?|opening)\b/iu;
  const HEDGED = /\b(?:usually|generally|normally|mostly|partly|partially|probably|possibly|may be|might|could|sometimes|some|certain|selected|if|unless|depending|(?:not|un)[ -]?confirmed|unclear|except|excluding|apart from)\b/i;
  const PART_OF_DAY = /\d{1,2}:\d{2}|\b\d{1,2} ?h\b|\bat \d{1,2}\b|\b(?:mornings?|afternoons?|evenings?|noon|lunchtime)\b/i;
  const PARTS_OF_PLACE = new Set('terrace garden shop boutique office administration kitchen cafeteria corner section room hall floor path road entrance park parking slide lift bank sauna wellness'.split(' '));
  const SUBJECT_STOP = new Set(('the are was will has have had been also and but from until till that this its his her our says say said states stated according announces announced announce lists listed mentions published publishes gives '
    + 'page homepage website official organiser organizer organisation holiday holidays christmas easter summer winter autumn spring new year end break annual yearly upcoming planned exceptional exceptionally due for with special temporarily '
    + 'remains stays fully completely entirely whole all during between only then next following school public open opens opening weeks week dates date').split(' '));
  const GENERIC_PLACE = new Set('venue place centre center premises house building facility establishment site group offer'.split(' '));
  const SAME_WORD = {bibliotheque: 'library', bibliothek: 'library', stadtbibliothek: 'library', mediatheque: 'library', ludothek: 'ludotheque', ludothequ: 'ludotheque', musee: 'museum', piscine: 'pool', hallenbad: 'pool', schwimmbad: 'pool', ferme: 'farm'};
  const wordsOf = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}]+/u).filter(w => w.length > 2).map(w => SAME_WORD[w] || w.replace(/s$/, '')).map(w => SAME_WORD[w] || w);
  // What a card calls itself: its name and town, what the first words of its description say it is ("Public library", not "with a terrace"),
  // and whose hours its schedule gives ("these are the aquatic area hours").
  function ownWords(card) {
    const kind = String(card.intro || '').split(/\b(?:with|at|in|for|near|where|next to|beside|that|which|on)\b|[.,;:]/)[0];
    const hours = statements(card.schedule).filter(s => /\bhours\b/i.test(s) && !/\bno\b|\bnot\b|\bseparate/i.test(s)).map(s => s.split(/\d/)[0]);
    return new Set([card.name, card.town, kind, ...hours].flatMap(wordsOf));
  }
  const MONTH_AHEAD = String.raw`(?:${MONTH_WORDS})\b`;
  // The dates of a note in the forms the readers below know: no weekday before a date, a list or a range with its month (and year) on each day.
  const plainDates = text => text.replace(new RegExp(String.raw`\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+(?=\d{1,2}(?:\.\d{1,2}\.|\s+${MONTH_AHEAD}))`, 'gi'), '')
    .replace(new RegExp(String.raw`\b(?:the )?end of (?=${MONTH_AHEAD})`, 'gi'), '')
    .replace(new RegExp(String.raw`(?<![\d.:])(\d{1,2})\s*(?:–|-|to|until)\s*(\d{1,2})\s+(${MONTH_WORDS})\b(\s+\d{4})?`, 'gi'), (m, a, b, month, year = '') => `${a} ${month}${year}–${b} ${month}${year}`)
    .replace(new RegExp(String.raw`(?<![\d.:])(\d{1,2}(?:(?:,? and |, )\d{1,2})+)\s+(${MONTH_WORDS})\b(\s+\d{4})?`, 'gi'), (m, list, month, year = '') => list.match(/\d+/g).map(d => `${d} ${month}${year}`).join(', '))
    .replace(/,? and (?=\d)/gi, ', ');
  // Whether the dates of a clause contain the date: 'in', 'open' (from a day on, with no end given) or ''.
  function datesHold(clause, date, checked) {
    const near = !checked || date <= addDays(checked, 330), months = clause.match(IN_MONTHS);
    let left = clause;
    for (const p of periodsOf(clause, date).reverse()) {
      const words = clause.slice(p.index, p.index + p.length);
      if (p.has && (/\d{4}/.test(words) || near || !/\d/.test(words))) return 'in';
      left = left.slice(0, p.index) + ' ' + left.slice(p.index + p.length);
    }
    const until = left.match(/\b(?:until|till|through)\s+(.*)$/i), from = /\b(?:from|since|as of|starting)\s+\d/i.test(left), days = singleDays(left);
    if (until && days.length === 1) return date < days[0] && (!checked || date >= checked) ? 'in' : date === days[0] ? 'open' : '';
    if (days.includes(date) || (near && yearlessDays(left).some(([day, month]) => day === +date.slice(8) && month === +date.slice(5, 7)))) return 'in';
    if (from && days.length === 1 && date > days[0] && date <= addDays(days[0], 330)) return 'open';
    return months && !/\d{4}/.test(clause) && namedMonths(months[1]).includes(+date.slice(5, 7)) ? 'in' : '';
  }
  // Whether what a clause closes is the card's own: true, or false for a part of it and for anything the card does not name.
  function closesOwn(clause, at, word, own) {
    if (NO_OFFER.test(clause)) return true;
    const of = /^closure/i.test(word) && clause.slice(at + word.length).match(/^\s+of\s+([^:,(\d]+)/i);
    const subject = wordsOf((clause.slice(0, at) + ' ' + (of ? of[1] : '')).replace(new RegExp(String.raw`\b${MONTH_AHEAD}`, 'gi'), ' ')).filter(w => !SUBJECT_STOP.has(w) && !SUBJECT_STOP.has(w + 's'));
    return subject.every(w => own.has(w) || (GENERIC_PLACE.has(w) && !PARTS_OF_PLACE.has(w))) && !subject.some(w => PARTS_OF_PLACE.has(w) && !own.has(w));
  }
  function closedByNotice(note, date, {own = new Set(), checked = '', day = null} = {}) {
    if (!CLOSING.test(note) && !NO_OFFER.test(note)) return '';
    if (!Number.isFinite(Date.parse(checked))) checked = '';
    const all = statements(plainDates(String(note || ''))), doubted = all.some(s => !CLOSING.test(s) && /\b(?:not|un)[ -]?confirmed\b/i.test(s));
    let answer = '';
    for (const statement of all) {
      const text = statement.replace(/\bre-?open.*$/i, '');
      if (/\b(?:not|never) closed\b|\bno closures?\b/i.test(text)) continue;
      const found = [];
      for (const clause of text.split(/,(?! ?\d)/)) {
        const m = clause.match(CLOSING) || clause.match(NO_OFFER);
        // "a closed section" describes something; "Mon–Wed closed" is the week, which the schedule tells.
        if (!m || /\b(?:a|an) $/i.test(clause.slice(0, m.index)) || weekdaysClosed(clause, m.index)) continue;
        const scope = /\bopen\b/i.test(clause.slice(0, m.index)) ? clause.slice(m.index) : clause, holds = datesHold(scope, date, checked);
        const days = clauseDays(clause.slice(m.index)), whole = closesOwn(clause, m.index, m[0], own);
        if (holds && (!days.size || days.has(weekdayOf(date)))) found.push(whole && holds === 'in' && !HEDGED.test(statement) && !PART_OF_DAY.test(clause.replace(NO_OFFER, '')) ? 'closed' : 'unclear');
        // Holidays without dates: "Closed on public holidays, during school holidays, and in July and August." is one list; "from 24 December to 4 January for
        // the Christmas holidays" has its dates and speaks of no other year.
        const list = text.slice(text.indexOf(clause) + m.index);
        if (!days.size && !holds && !/\d|\bopen\b|\bhours\b/i.test(list) && ((day?.public && OFF_PUBLIC.test(list)) || (day?.school && (OFF_SCHOOL.test(list) || (OFF_PERIOD[day.school] && !/\bweeks?\b/i.test(list) && /\bholidays\b/i.test(list) && OFF_PERIOD[day.school].test(list)))) || datesHold(list, date, checked) === 'in'))
          found.push(whole && !HEDGED.test(statement) && !PART_OF_DAY.test(list) ? 'closed' : 'unclear');
      }
      if (found.includes('closed') && !doubted) return 'closed';
      if (found.length) answer = 'unclear';
    }
    return answer;
  }
  // Whether one statement both closes the date and prints the year of the day or period that holds it: a month, or a day of every year, does not.
  function closedWithYear(schedule, notices, date, {checked = '', own = new Set()} = {}) {
    const dated = statement => { const text = statement.replace(/\bre-?open.*$/i, ''); return singleDays(text).includes(date) || periodsOf(text, date).some(p => p.has && /\d{4}/.test(text.slice(p.index, p.index + p.length))); };
    const closes = note => closedByNotice(note, date, {own, checked}) === 'closed';
    return statements(plainDates(String(schedule || ''))).some(s => closedByDate(s, date) && dated(s))
      || notices.some(note => closes(note) && statements(plainDates(String(note || ''))).some(s => closes(s) && dated(s)));
  }
  // checked: the day the card's text was read, for a change of hours printed without a year. own: what the card calls itself (ownWords).
  // by: 'date' when a dated closure decided, whatever the weekday.
  function dayHours(schedule, date, {day = null, notices = [], checked = '', own = new Set()} = {}) {
    const raw = String(schedule || ''), weekday = weekdayOf(date), now = scheduleOn(raw, date, checked), shut = {state: 'closed', slot: ''};
    const noted = notices.map(n => closedByNotice(n, date, {own, checked, day}));
    // Hours the schedule prints for these very days speak against a note that closes them.
    const printed = noted.includes('closed') && scheduleParts(raw, date).some(row => row.timed && row.periods.some(p => p.has && p.start && p.end <= addDays(p.start, 13)));
    const dated = closedByDate(raw, date) || (!printed && notices.some(n => closedByNotice(n, date, {own, checked}) === 'closed'));
    if (dated || (noted.includes('closed') && !printed)) return dated ? {...shut, by: 'date'} : shut;
    if (now.closed) return shut;
    const text = now.text, parts = statements(text), usual = scheduleSlot(text, weekday, date) || '', holiday = !day || Boolean(day.unknown || day.public || day.school);
    if (day?.public && parts.some(s => OFF_PUBLIC.test(s))) return shut;
    let slot = usual;
    if (day?.school) {
      if (parts.some(s => OFF_SCHOOL.test(s)) || (OFF_PERIOD[day.school] && parts.some(s => /\bclosed\b(?!.*\bweeks?\b).*\bholidays\b/i.test(s) && OFF_PERIOD[day.school].test(s)))) return shut;
      // Hours of their own for the school holidays: "During school holidays: Thu 18:00–19:30 and Sat 09:30–11:30", "open only on Mondays".
      const own = parts.map(s => { const m = s.match(IN_SCHOOL); return m && !UNPUBLISHED.test(s) ? s.slice(m.index + m[0].length) : ''; }).filter(rest => clauseDays(rest).size);
      if (own.length) {
        if (!own.some(rest => clauseDays(rest).has(weekday))) return shut;
        const timed = own.map(rest => scheduleSlot(rest.replace(/^[\s:,]+/, ''), weekday, date)).find(Boolean);
        slot = timed || usual;
        // "Open on Monday and Thursday evenings only": of the weekday's ranges, only the one evening range can be meant.
        if (!timed && own.some(rest => /\bevenings?\b/i.test(rest))) {
          const ranges = usual.split(', ').filter(Boolean), starts = range => slotRanges(range)[0]?.start;
          const evening = ranges.filter(range => starts(range) >= '17:00');
          if (own.some(rest => /\b(?:mornings?|afternoons?)\b/i.test(rest)) || evening.length !== 1
              || ranges.some(range => starts(range) < '17:00' && slotRanges(range)[0].end > '18:00')) return {state: 'unsure', slot: ''};
          slot = evening[0];
        }
      } else {
        // The same printed among the notes: "During school holidays the library is open only Wed 18:00–20:00 and Sat 10:00–12:00". Without
        // "only" a weekday it leaves out is not said to be closed: nobody can tell from here.
        const noted = notices.flatMap(statements).filter(s => IN_SCHOOL.test(s) && !UNPUBLISHED.test(s) && !HEDGED.test(s) && !CLOSING.test(s)).map(s => s.slice(s.match(IN_SCHOOL).index).replace(IN_SCHOOL, '')).filter(rest => clauseDays(rest).size && rest.match(TIMES));
        if (noted.length && !noted.some(rest => clauseDays(rest).has(weekday))) return noted.some(rest => /\bonly\b/i.test(rest)) ? shut : {state: 'unsure', slot: ''};
        if (noted.length) slot = noted.map(rest => scheduleSlot(rest.replace(/^.*?(?=\b(?:mon|tue|wed|thu|fri|sat|sun))/i, ''), weekday, date)).find(Boolean) || '';
        // Said to differ, with the holiday hours nowhere on the card: the general timetable is no statement about this date.
        else if (parts.some(s => HOLIDAYS_DIFFER.test(s) && !s.match(TIMES))) return {state: 'unsure', slot: ''};
      }
    }
    // An hour printed for public holidays takes the place of the weekday's.
    if (day?.public) { const own = text.match(new RegExp(String.raw`\bpublic holidays:?\s+(${TIME})`, 'i')); if (own) slot = own[1].replace(/\s*(?:[–-]|\bto\b)\s*/, '–'); }
    // Which part holds is not clear: no hours are named for the day, the text itself is shown.
    if (now.unsure) return {state: 'unsure', slot: ''};
    return {state: !hoursCertain(text, date) ? 'unsure' : holiday || noted.some(Boolean) ? 'usual' : 'stated', slot};
  }

  // Canton Fribourg's school and public holidays (data-holidays.js), for the week view and the day filters. Nothing is known outside
  // coversFrom..coversUntil, nor without the data: then every answer is null and the interface keeps its general wording.
  // A town is matched by its exact name only (or a spelling the data lists as the same commune); anything else counts as the canton's
  // general case: the majority school calendar and the Catholic list of public holidays.
  function holidayCalendar(data) {
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.coversFrom || '') || !/^\d{4}-\d{2}-\d{2}$/.test(data.coversUntil || '')) return null;
    const names = list => new Set((list || []).flatMap(name => [name, ...(data.aliases?.[name] || [])]));
    const schoolTowns = Object.fromEntries(Object.entries(data.schoolCalendars || {}).map(([id, list]) => [id, names(list)]));
    const reformed = new Set([...names(data.reformedPart?.communes), ...(data.reformedPart?.localities || [])]);
    const known = date => date >= data.coversFrom && date <= data.coversUntil;
    const calendarOf = town => Object.keys(schoolTowns).find(id => schoolTowns[id].has(town)) || 'majority';
    const ALL = ['majority', ...Object.keys(schoolTowns)];
    // The day as the canton has it: school {key, to, single, where} and public holidays [{key, scope}], or null outside the data.
    // where: 'canton' when every calendar has the same period, 'most' when the majority calendar has it (its end is the one named),
    // else the one region whose calendar has it.
    function on(date) {
      if (!known(date)) return null;
      const hits = (data.school || []).filter(p => p.from <= date && date <= p.to);
      const main = hits.find(p => p.calendars.includes('majority')) || hits[0];
      let school = null;
      if (main) {
        const covered = new Set(hits.flatMap(p => p.calendars));
        const same = hits.every(p => p.to === main.to && p.key === main.key);
        const where = ALL.every(id => covered.has(id)) && same ? 'canton' : main.calendars.includes('majority') ? 'most' : main.calendars[0];
        school = {key: main.key, to: main.to, single: main.from === main.to, where};
      }
      const publicDays = (data.publicHolidays || []).filter(h => h.date === date).map(h => ({key: h.key, scope: h.scope}));
      return {school, public: publicDays};
    }
    // Whether a day may differ for a card in a given town: 'public' (a public holiday there), 'school' (school holidays of its calendar),
    // or '' (neither, or not known).
    function forTown(towns, date) {
      if (!known(date)) return '';
      const inReformed = towns.some(town => reformed.has(town));
      const holiday = (data.publicHolidays || []).some(h => h.date === date && (h.scope === 'canton' || (h.scope === 'catholic' ? !inReformed : inReformed)));
      if (holiday) return 'public';
      const calendars = new Set(towns.map(calendarOf));
      return (data.school || []).some(p => p.from <= date && date <= p.to && p.calendars.some(id => calendars.has(id))) ? 'school' : '';
    }
    // The same for the hours of a card: {public, school (key of the period)}; {unknown: true} outside the data.
    function forDay(towns, date) {
      if (!known(date)) return {unknown: true};
      const calendars = new Set(towns.map(calendarOf)), isPublic = forTown(towns, date) === 'public';
      const period = (data.school || []).find(p => p.from <= date && date <= p.to && p.calendars.some(id => calendars.has(id)));
      return {public: isPublic, school: period?.key || ''};
    }
    // Outside the canton only the holidays of the whole canton count (Christmas, New Year): its school calendars say nothing there.
    // What the strip of days marks on a date, each on its own (a day can be both): publicDay and school are null or {here, ...}. here: it holds
    // for the visitor's town, or for the whole canton when no town is chosen (or the town is not the canton's: region 'outside', unknown).
    // here false: it holds in another part of the canton only. starts and ends: the first and the last day of the school holidays.
    // known false: the data does not cover the date, which says nothing about holidays.
    function marks(date, town = '') {
      if (!known(date)) return {known: false, publicDay: null, school: null};
      const isReformed = reformed.has(town), calendar = town ? calendarOf(town) : '';
      const days = (data.publicHolidays || []).filter(h => h.date === date)
        .map(h => ({key: h.key, scope: h.scope, here: h.scope === 'canton' || (Boolean(town) && (h.scope === 'reformed') === isReformed)}));
      const periods = (data.school || []).filter(p => p.from <= date && date <= p.to);
      const own = town ? periods.find(p => p.calendars.includes(calendar)) : null;
      const day = on(date), whole = !town && day.school?.where === 'canton' ? periods[0] : null, period = own || whole || periods.find(p => p.calendars.includes('majority')) || periods[0];
      return {known: true, publicDay: days.sort((x, y) => Number(y.here) - Number(x.here))[0] || null,
        school: period ? {key: period.key, to: period.to, single: period.from === period.to, here: Boolean(own || whole), starts: period.from === date, ends: period.to === date} : null};
    }
    const everywhere = date => known(date) && (data.publicHolidays || []).some(h => h.date === date && h.scope === 'canton');
    return {on, forTown, forDay, everywhere, known, marks, coversUntil: data.coversUntil, coversFrom: data.coversFrom};
  }

  function create({activities, venues = [], regions, towns = {}, coverage = {}, planning: P, clock = defaultClock(), t = key => key, holidays = null, traits = {}}) {
    const O = window.MinitandemOutdoor;
    // The newer course flyer and derived lesson ends (planning.js forParents), once for lists, details, plans and expiry alike.
    activities = activities.map(a => P.forParents(a));
    const byId = new Map(activities.map(a => [a.id, a]));
    const localities = [...new Map(activities.flatMap(a => placeNames(a).map(name => {
      const key = placeKey(a.region, name);
      return [key, {key, name, region: a.region}];
    }))).values()].sort((a, b) => a.name.localeCompare(b.name, 'de-CH'));
    const localityByKey = new Map(localities.map(place => [place.key, place]));
    const today = () => clock.today();
    const inFuture = e => e.date > today() || (e.date === today() && !P.ended(e.end, clock.nowHm()));
    const upcoming = a => a.events.filter(inFuture).sort((x, y) => (x.date + (x.start || '')).localeCompare(y.date + (y.start || '')));
    const past = a => a.events.filter(e => !inFuture(e));
    const venueFor = a => venues.find(v => v.members.includes(a.id));
    // Town centres (data-towns.js): {lat, lon, ...} or null when the town could not be matched.
    const townCentre = name => { const c = Object.hasOwn(towns, name) ? towns[name] : null; return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? c : null; };
    // The point a card is measured to: its checked address point (the same rule as the map: not an area, not an address that
    // changes by date), else the centre of its town, approximate. null: no point at all, the distance is unknown.
    const exactPoint = a => onMap(a) ? a.geo : null;
    // A date counts for a card when a dated session falls on it (today: one not over yet), or when the card has no dated sessions, names
    // that weekday, its schedule has not run out by then and does not limit that weekday (restrictedOn: "first Tue", every other week,
    // listed or unconfirmed dates). Such a card stays findable through the weekday filter but is not claimed for a particular day.
    // The week view and the day filters use the same two tests.
    const sessionsOn = (a, date) => a.events.filter(e => e.date === date && inFuture(e));
    // A weekday does not identify an occurrence if the source explicitly
    // lacks session dates or the series rotates venues. Keep the general
    // listing. Published occurrences enter through sessionsOn instead.
    const needsDates = new WeakMap();
    function requiresSessionDate(a) {
      const source = a.english || a;
      if (source.events.length) return false;
      if (!needsDates.has(source)) {
        const schedule = source.schedule || '';
        const missing = missingIndividualDates(schedule)
          || (source.format === 'group' && source.days.length > 0 && unpublishedSchedule(schedule));
        const rotates = [schedule, ...(source.notes || [])].some(text => /\b(?:meetings?|sessions?|locations?|venues?) (?:alternate|alternates|alternating) between\b/i.test(text));
        needsDates.set(source, missing || rotates);
      }
      return needsDates.get(source);
    }
    const repeatsOn = (a, date) => !isArchive(a) && !a.events.length && a.days.includes(weekdayOf(date)) && !requiresSessionDate(a) && (!a.scheduleValidThrough || a.scheduleValidThrough >= date)
      && !restrictedOn((a.english || a).schedule, weekdayOf(date)) && hoursOn(a, date).state !== 'closed';
    const OWN = new WeakMap();
    // The weekly hours of a card on a date (dayHours): {state, slot}, with the holidays of its own town and the notices printed on it.
    const noticesOf = source => [...(source.notes || []), ...(source.practical?.warnings || [])];
    function hoursOn(a, date) {
      const day = !H ? null : a.region !== 'outside' ? H.forDay(placeNames(a), date) : H.known(date) ? {public: H.everywhere(date), school: ''} : {unknown: true}, source = a.english || a;
      if (!OWN.has(source)) OWN.set(source, ownWords(source));
      return dayHours(source.schedule, date, {day, notices: noticesOf(source), checked: a.checked, own: OWN.get(source)});
    }
    // The moment the clock of this catalogue shows, in milliseconds.
    const nowMs = () => O.moment(today(), clock.nowHm());
    // The public point a card's (or a session's) forecast is for, and the one of the town the visitor starts from (outdoor.js). A position from
    // the browser has none: it has no name, and it never leaves the page.
    const forecastPoint = (a, event = null) => O.pointFor(a.english || a, towns, event);
    const startPoint = near => near?.kind === 'town' ? O.townPoint(towns, near.name) : null;
    // Whether a place visited on one's own can be visited on a date by its confirmed access (practical.openAccess): outdoor.js accessOn, with
    // the card's own limits on top. null for a card without a confirmed statement: nothing is concluded from what it leaves out.
    function accessOn(a, date) {
      const fact = (a.english || a).practical?.openAccess;
      if (a.format !== 'self' || isArchive(a) || !fact) return null;
      const point = forecastPoint(a) || (exactPoint(a) || townCentre(a.town)), access = O.accessOn(fact, date, point);
      if (access.state === 'unknown') return null;
      if ((a.scheduleValidThrough && a.scheduleValidThrough < date) || hoursOn(a, date).state === 'closed') return {state: 'closed', start: null, end: null};
      return access;
    }
    // Whether a card with weekly hours is closed today: on one of its weekdays, or by a closure with dates whatever the weekday.
    // After the weekly hours have run out, only a closure printed with its year still says so.
    function closedToday(a) {
      if (isArchive(a) || a.events.length || !a.days.length) return false;
      const {state, by} = hoursOn(a, today()), source = a.english || a;
      if (a.scheduleValidThrough && a.scheduleValidThrough < today()) return by === 'date' && closedWithYear(source.schedule, noticesOf(source), today(), {checked: a.checked, own: OWN.get(source)});
      return state === 'closed' && (by === 'date' || a.days.includes(weekdayOf(today())));
    }
    // The part of the schedule that holds on a date, when the text holds others too: [{days, slot}] for the seven days from it, the days
    // with the same hours together; slot '' for days whose hours the text leaves open (state 'unsure' of hoursOn). One such day says nothing
    // about the others. When the part changes within the seven days, they stay in their order, today's first. null when the whole text applies,
    // or when none of the days has hours that can be read from it and none is in doubt: then the text itself is shown.
    const partOn = (a, date) => scheduleOn((a.english || a).schedule, date, a.checked);
    function seasonHours(a, from = today()) {
      if (a.events.length) return null;
      const groups = new Map(), parts = new Set();
      let varies = false, told = false;
      for (let n = 0; n < 7; n++) {
        const date = addDays(from, n), part = partOn(a, date), weekday = weekdayOf(date);
        if (part.chosen || part.unsure) varies = true;
        if (part.closed || !a.days.includes(weekday)) continue;
        parts.add(part.unsure ? '' : part.text);
        const slot = !part.unsure && hoursCertain(part.text, date) && scheduleSlot(part.text, weekday, date) || '';
        if (part.unsure || slot) told = true;
        groups.set(slot, [...(groups.get(slot) || []), weekday]);
      }
      if (!varies || !told) return null;
      const list = [...groups].map(([slot, days]) => ({slot, days}));
      return parts.size > 1 ? list : list.map(g => ({...g, days: g.days.sort((x, y) => x - y)})).sort((x, y) => x.days[0] - y.days[0]);
    }
    // The weekdays a card is found by: without those that belong to another part of the year, as long as it is open at all this week.
    function weekdaysNow(a) {
      if (a.events.length) return a.days;
      const open = a.days.filter(day => !partOn(a, addDays(today(), (day - weekdayOf(today()) + 7) % 7)).closed);
      return open.length ? open : a.days;
    }
    function whenDates(mode) {
      if (!DAY_WHEN.includes(mode)) return null;
      const [from, to] = P.range(mode, today()), dates = [];
      for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
      return dates;
    }
    // How a card meets a day filter: {date, kind} with kind 'session', 'regular' (a group or course) or 'place' (visited on one's own);
    // null when it does not, or when no day filter is on.
    // The date named is a chosen weekday when there is one (days first): a row under "next 7 days" and "Sun" says Sunday, not today.
    function whenInfo(a, f) {
      const all = whenDates(f.when);
      if (!all) return null;
      const dates = f.days?.size ? [...all.filter(d => f.days.has(weekdayOf(d))), ...all.filter(d => !f.days.has(weekdayOf(d)))] : all;
      for (const date of dates) if (sessionsOn(a, date).length) return {date, kind: 'session'};
      for (const date of dates) if (listedOn(a, date)) return {date, kind: a.format === 'self' ? 'place' : 'regular'};
      return null;
    }
    // The days a time of day is looked for on: those of the chosen day filter, else today and the six days after it (also beside "has
    // upcoming dates"), and of these the chosen weekdays. null while no time of day is chosen.
    function timeDates(f) {
      if (!timeWindow(f.time)) return null;
      const dates = whenDates(f.when) || [0, 1, 2, 3, 4, 5, 6].map(n => addDays(today(), n));
      return f.days?.size ? dates.filter(date => f.days.has(weekdayOf(date))) : dates;
    }
    // How a card meets the time of day, on the first of those days that does: {state: 'match', date, kind, ...}. A dated session counts by
    // its start (eventIndex); a regular group or course by the start of its hours that day; a place visited on one's own when its hours
    // overlap the time (ranges: the hours that meet it), today only with what is left of them. 'unknown': no day matches, and on at least
    // one the card may be on at a time nobody can tell (no start, no or uncertain hours, dates not published). 'no': nothing speaks for it.
    function timeMatch(a, f) {
      const dates = timeDates(f);
      if (!dates) return null;
      const [from, to] = timeWindow(f.time), startsIn = start => start >= from && start < to;
      let unknown = false;
      for (const date of dates) {
        const sessions = sessionsOn(a, date).map(e => ({e, start: hm(e.start)})).sort((x, y) => x.start.localeCompare(y.start));
        // Today a meeting that has already started is no time to choose any more; a place stays while its hours last.
        const now = date === today() ? hm(clock.nowHm()) : '', place = a.format === 'self';
        const session = sessions.find(s => s.start && startsIn(s.start) && s.start >= now);
        if (session) return {state: 'match', date, kind: 'session', eventIndex: a.events.indexOf(session.e)};
        if (sessions.some(s => !s.start)) unknown = true;
        // A card with dates of its own has no other days; "has upcoming dates" asks for published dates alone.
        if (a.events.length || isArchive(a) || f.when === 'upcoming') continue;
        if (a.days.length && !a.days.includes(weekdayOf(date))) continue;
        const {state, slot} = hoursOn(a, date), access = accessOn(a, date);
        if (state === 'closed' || (access && ['closed', 'season'].includes(access.state))) continue;
        // No weekdays, weekdays that do not say which date, or hours past their confirmed period.
        if (!a.days.length || requiresSessionDate(a) || restrictedOn((a.english || a).schedule, weekdayOf(date)) || (a.scheduleValidThrough && a.scheduleValidThrough < date)) { unknown = true; continue; }
        if (date === today() && doneToday(a)) continue;
        const all = slotRanges(slot);
        if (state === 'unsure' || !all.length) { unknown = true; continue; }
        const ranges = all.filter(r => {
          if (!place) return startsIn(r.start) && r.start >= now;
          if (now && P.ended(r.end, now)) return false;
          // Hours that end after midnight are open to the end of this day.
          const end = r.end > r.start ? r.end : '24:00', first = [r.start, from, now].sort().at(-1);
          return first < (end < to ? end : to);
        });
        if (ranges.length) return {state: 'match', date, kind: place ? 'place' : 'regular', ranges};
      }
      return {state: unknown ? 'unknown' : 'no'};
    }
    // The cards the other filters would list whose time cannot be told: said beside the results, never counted as matches.
    function timeUnknownCards(f, context = {}) {
      if (!timeWindow(f.time) || !TIME_VIEWS.includes(context.view || 'catalog')) return [];
      // Every other filter applies, the day too: a card the day alone leaves out is not left out for want of a time.
      const other = {...f, time: ''};
      return sortItems(activities.filter(a => matches(a, other, context) && timeMatch(a, f).state === 'unknown'), other, context);
    }
    const timeUnknown = (f, context = {}) => timeUnknownCards(f, context).length;
    // The end belongs to this visit, regardless of admission. The weekday and the general catalogue still show the offer.
    const listedOn = (a, date) => repeatsOn(a, date) && (date !== today() || !doneToday(a));
    function distanceOf(a, from) {
      if (!from) return null;
      const exact = exactPoint(a);
      if (exact) return {km: distanceKm(from, exact), exact: true};
      // A card in "Giffers / Tentlingen" takes the nearer of its two towns.
      const centres = placeNames(a).map(townCentre).filter(Boolean);
      return centres.length ? {km: Math.min(...centres.map(c => distanceKm(from, c))), exact: false} : null;
    }

    // true: the published limits include this age; false: they exclude it; null: nothing published that decides it.
    function ageFit(a, age) {
      if (!Number.isFinite(age)) return null;
      if (!P.ageInside(a, age)) return false;
      if (P.ageUncertain(a, age)) return null;
      // Admitted is not recommended: outside the recommended ages nothing published says that it suits the child.
      if (a.ageException) { const r = P.ageRecommended(a), at = r && P.ageWithin({from: r.min * 12, until: (r.max + 1) * 12}, age); return !at || (at.fits && !at.part) ? true : null; }
      if (a.min === null) return null;
      return true;
    }
    // The published limits hold for every child of the chosen age (a year of life, or a month), they are published and not assumed, and no weight is asked for: only then is a tick shown.
    const ageSure = (a, age) => ageFit(a, age) === true && !P.agePart(a, age) && !P.ageAssumed(a) && !P.ageWeight(a);
    const ageRank = (a, age) => { const fit = ageFit(a, age); return fit === true ? 0 : fit === null ? 1 : 2; };
    // Nothing is left of today for a card: every session of the day has ended, or its weekly hours have. A session without a published end
    // lasts for its day. By the clock of Zurich (swissNow), like inFuture.
    function doneToday(a) {
      const sessions = a.events.filter(e => e.date === today());
      if (a.events.length) return sessions.length > 0 && !sessions.some(inFuture);
      if (!a.days.includes(weekdayOf(today()))) return false;
      const {state, slot} = hoursOn(a, today());
      return state !== 'unsure' && timing(slotRanges(slot), clock.nowHm()).state === 'over';
    }
    // Every published date is over, today's by the hour: the card stays as history, and nothing on it invites a visit until new dates are published.
    const isOver = a => Boolean((a.scheduleValidThrough && (a.scheduleValidThrough < today() || (a.scheduleValidThrough === today() && !a.events.some(inFuture) && doneToday(a)))) || (a.events.length && !a.events.some(inFuture)));
    const needsReview = a => Boolean((a.reviewAfter && a.reviewAfter < today()) || isOver(a));
    // The status a visitor sees. A card for older children is 'future' until the chosen age reaches its minimum; from then on it
    // needs checking until the season is confirmed. (With an age below the minimum the age filter hides the card.)
    const statusOf = (a, age) => isArchive(a) ? a.status
      : a.status === 'future' ? (Number.isFinite(age) && P.ageFrom(a, age) ? 'check' : 'future')
      : needsReview(a) ? 'check' : a.status;

    // Whether the published card shows a trait (data-traits.js): never guessed from its category, its name or a word in passing.
    const is = (a, trait) => cardSays(a, traits[trait]?.[a.id]);
    // The card's text in the interface language, when a translation is shown (set by app.js): search finds both it and the English.
    let localText = () => '';
    const setLocalText = fn => { localText = typeof fn === 'function' ? fn : () => ''; };
    const searchText = (a, note = '') => searchable([localText(a), a.name, a.town, regions[a.region], P.address(a), a.age, a.schedule, a.price, a.intro || '', a.parentDetails || '',
      /ludo/i.test(a.name) ? 'toy library ludothek ludotheque' : '', /elki|muki|vaki/i.test(a.name) ? 'parent child eltern kind' : '',
      a.category === 'music' ? 'music musik rhythmique chansons' : '', ...a.notes, ...(a.research?.findings || []).map(f => f.text), ...(a.research?.remaining || []),
      ...Object.values(a.practical || {}).map(f => f?.text).filter(Boolean),
      t(a.category === 'nature' ? 'search.nature' : 'category.' + a.category), ...KIND_KEYS.filter(kind => is(a, kind)).map(kind => t('kind.' + kind)), ALIASES[a.town] || '', note].join(' ')) + (a.category === 'horses' || is(a, 'see') ? HORSES : '');
    const matchesSearch = (text, query) => query.trim().split(/\s+/).every(word => findsWord(text, word));

    const meets = a => is(a, 'meet');
    const isAny = (a, set) => Array.from(set).some(trait => is(a, trait));
    const inFormats = (a, set) => set.has(a.format) || (set.has('meet') && meets(a));

    function matches(a, f, {age = null, view = 'catalog', personal = null, venueId = '', sharedIds = [], near = null} = {}) {
      if (view === 'venue') return Boolean(venues.find(v => v.id === venueId)?.members.includes(a.id));
      if (view === 'shared') return sharedIds.includes(a.id);
      if (f.place) {
        const kind = f.place.slice(0, 2), value = f.place.slice(2);
        if (kind === 'd:' && a.region !== value) return false;
        if (kind === 't:' && !placeNames(a).some(name => placeKey(a.region, name) === value)) return false;
      }
      if (view === 'archive' && !isArchive(a)) return false;
      if (!['archive', 'saved'].includes(view) && isArchive(a)) return false;
      if (view === 'saved' && !personal?.favorites.includes(a.id)) return false;
      if (view === 'saved' && f.planStatus && (personal.statuses[a.id] || 'none') !== f.planStatus) return false;
      if (f.scenario && P.scenario(a) !== f.scenario) return false;
      if (!P.matches(a, f.preset)) return false;
      // Rainy day: only cards whose organiser states the activity is indoors; unknown and outdoor cards are left out.
      if (f.indoor && !P.matches(a, 'indoor')) return false;
      if (!P.matchesNeeds(a, f.needs)) return false;
      // With a time of day, the day and the time have to hold on one and the same date (timeMatch, below).
      const timed = TIME_VIEWS.includes(view) && Boolean(timeWindow(f.time));
      if (f.when) {
        if (DAY_WHEN.includes(f.when)) { if (!timed && !whenInfo(a, f)) return false; }
        else if (!P.matchesWhen(a, f.when, today(), clock.nowHm())) return false;
      }
      // A distance limit: only cards with a known distance within it (unknown distances are left out while it is on).
      if (f.radius && near) { const d = distanceOf(a, near); if (!d || d.km > f.radius) return false; }
      if (f.categories.size && !f.categories.has(a.category)) return false;
      if (f.formats.size && !inFormats(a, f.formats)) return false;
      if (f.kinds.size && !isAny(a, f.kinds)) return false;
      if (f.animals.size && !isAny(a, f.animals)) return false;
      if (f.languages.size && !Array.from(f.languages).some(l => l === 'unknown' ? !a.languages.length : ['DE', 'FR'].includes(l) ? a.languages.includes(l) || a.languages.includes('DE/FR') : a.languages.includes(l))) return false;
      if (f.days.size && !(a.days.some(d => f.days.has(d)) && weekdaysNow(a).some(d => f.days.has(d))) && !a.events.some(e => f.days.has(new Date(e.date + 'T12:00:00Z').getUTCDay() || 7))) return false;
      if (f.price && (f.price === 'free' ? !['free', 'donation'].includes(a.priceKind) : a.priceKind !== f.price)) return false;
      if (f.status && view !== 'archive' && statusOf(a, age) !== f.status) return false;
      if (Number.isFinite(age)) { const fit = ageFit(a, age); if (fit === false || (fit === null && !f.includeUnknownAge)) return false; }
      if (f.parentMatch && a.parent !== 'yes') return false;
      if (f.query.trim()) {
        const text = searchText(a, personal?.notes?.[a.id] || '');
        if (!matchesSearch(text, f.query) && !a.events.some(e => matchesSearch(text + ' ' + searchable(e.title || ''), f.query))) return false;
      }
      if (timed && timeMatch(a, f).state !== 'match') return false;
      return true;
    }
    function sortItems(items, f, {age = null, view = 'catalog', near = null} = {}) {
      const byName = (a, b) => a.name.localeCompare(b.name, 'en');
      // Nearest first needs a point; without one the default order applies. Cards are ordered by the kilometre a row shows (under 1 km
      // counts as 0), within one kilometre a checked address before a town-centre estimate, then by distance; no distance comes last.
      const key = a => { const d = distanceOf(a, near); return d ? [d.km < 1 ? 0 : Math.round(d.km), d.exact ? 0 : 1, d.km] : [Infinity, 1, Infinity]; };
      const keys = f.sort === 'near' && near ? new Map(items.map(a => [a.id, key(a)])) : null;
      // Somebody who asks for meet-ups wants to go to one: in the default order, without a day chosen, those whose dates are all over come last.
      const last = view === 'catalog' && f.formats.has('meet') && !f.when && !f.days.size ? new Set(items.filter(isOver)) : null, overLast = a => last?.has(a) ? 1 : 0;
      const cmp = (x, y) => x === y ? 0 : x < y ? -1 : 1;
      return items.sort((a, b) => {
        if (keys) {
          const x = keys.get(a.id), y = keys.get(b.id);
          return cmp(x[0], y[0]) || cmp(x[1], y[1]) || cmp(x[2], y[2]) || (view === 'today' ? ageRank(a, age) - ageRank(b, age) : 0) || byName(a, b);
        }
        if (f.sort === 'name') return byName(a, b);
        if (f.sort === 'town') return a.town.localeCompare(b.town, 'de-CH') || byName(a, b);
        if (f.sort === 'date') {
          const da = upcoming(a)[0]?.date || '9999', db = upcoming(b)[0]?.date || '9999';
          return da.localeCompare(db) || byName(a, b);
        }
        return view === 'archive' ? 0 : overLast(a) - overLast(b) || ageRank(a, age) - ageRank(b, age) || byName(a, b);
      });
    }
    function filter(f, context = {}) {
      return sortItems(activities.filter(a => matches(a, f, context)), f, context);
    }
    // The quick conditions the list offers beside its chips, as 'kind:value'. One is offered only while its part of the filter is free, so that it
    // never replaces or widens a choice: no "meet-up" beside another format, no "no booking" in place of another preset.
    const quickFilters = f => [!f.indoor && 'indoor', !f.formats.size && 'fmt:meet', !f.preset && 'preset:walkin'].filter(Boolean);
    // Nothing for today, this weekend or the next 7 days: how many the same filters list without the day alone (0 when the day is not what
    // empties the list, or when the list is empty without it too). The filter sheet offers to take off the day with this number.
    const withoutDay = (f, context = {}) => DAY_WHEN.includes(f.when) && !filter(f, context).length ? filter({...f, when: ''}, context).length : 0;
    // How many cards each category, format, kind of place and use of animals would leave under all the other conditions: everything but these
    // four groups in one pass, then each group is counted within the choices of the other three. Between groups all hold, within one any does.
    // list: the filtered cards, when at hand.
    function facetCounts(f, context = {}, list = null) {
      const zeros = keys => Object.fromEntries(keys.map(key => [key, 0]));
      const groups = [['category', CATEGORY_KEYS, f.categories, a => [a.category]], ['format', FORMAT_FILTER_KEYS, f.formats, a => meets(a) ? ['meet', a.format] : [a.format]],
        ['kind', KIND_KEYS, f.kinds, a => KIND_KEYS.filter(key => is(a, key))], ['animal', ANIMAL_KEYS, f.animals, a => ANIMAL_KEYS.filter(key => is(a, key))]];
      const free = groups.every(([, , set]) => !set.size), counts = Object.fromEntries(groups.map(([name, keys]) => [name, zeros(keys)]));
      const cards = free && list ? list : activities.filter(a => matches(a, {...f, categories: new Set(), formats: new Set(), kinds: new Set(), animals: new Set()}, context));
      for (const a of cards) {
        const own = groups.map(([, , , values]) => values(a)), misses = groups.map(([, , set], i) => set.size > 0 && !own[i].some(value => set.has(value)));
        groups.forEach(([name], i) => { if (misses.every((miss, k) => k === i || !miss)) for (const value of own[i]) counts[name][value]++; });
      }
      return counts;
    }
    // This week: today and the next six days, for cards that already passed the filters. Each day lists the dated sessions on it
    // (today only those not yet over) and, apart, what repeats on that weekday: cards without dated sessions whose weekdays include
    // the day, whose schedule has not run out by then (scheduleValidThrough) and does not limit that weekday (repeatsOn). These are cards of the list, with the same
    // status on each row, so "check details" and "for later" stay visible as such. They are split into regular groups, courses and
    // individual offers (regular) and places to visit on your own during their hours (places, format 'self'). Weekly times are never
    // turned into dates; a day carries canton Fribourg's school and public holidays where the data knows them (holidays: holidaysOn), and an
    // organiser's own breaks stay unknown. A day outside a chosen weekday or "when" filter is left out.
    function week(items, f, {age = null, near = null} = {}) {
      const start = today(), [from, to] = f.when ? P.range(f.when, start) : [start, '9999-12-31'];
      const byTime = (x, y) => (x.e.start || '99:99').localeCompare(y.e.start || '99:99') || x.a.name.localeCompare(y.a.name, 'en');
      const days = [];
      for (let offset = 0; offset < 7; offset++) {
        const date = addDays(start, offset), weekday = weekdayOf(date);
        if ((f.days.size && !f.days.has(weekday)) || date < from || date > to) continue;
        const sessions = items.flatMap(a => a.events.map((e, index) => ({a, e, index}))).filter(({e}) => e.date === date && inFuture(e)).sort(byTime);
        const repeating = items.filter(a => listedOn(a, date));
        days.push({date, weekday, offset, holidays: holidaysOn(date), sessions, regular: sortItems(repeating.filter(a => a.format !== 'self'), f, {age, near}),
          places: sortItems(repeating.filter(a => a.format === 'self'), f, {age, near})});
      }
      return days;
    }
    // Public playgrounds to look up, never evidence of opening hours or permission to enter now. The playground trait alone
    // covers school sites and private venues too. Require a current, explicit public designation and a sourced play area.
    function walkUpPlaces(date, {age = null, near = null} = {}) {
      const places = activities.filter(a => {
        if (a.status !== 'active' || a.format !== 'self' || a.events.length || a.days.length || !is(a, 'playground')) return false;
        const source = a.english || a, p = source.practical || {};
        if (!/^Public (?:outdoor )?playground\b/i.test(source.intro) || source.schedule !== 'Schedule not published'
            || p.playArea?.value !== true || !p.playArea.source || !(p.playArea.checked <= date) || p.indoor?.value === true || p.openAccess) return false;
        if (!(source.checked <= date && date <= source.reviewAfter) || source.scheduleValidThrough || ageFit(a, age) === false
            || !['', 'free'].includes(P.access(source)) || P.noSingleVisit(source) || P.obstacle(source) >= 0 || hoursOn(a, date).state === 'closed') return false;
        const words = [source.name, source.intro, source.address, ...(source.notes || []), ...(p.warnings || []), ...Object.values(p).map(f => f?.text)].join(' ');
        return !CLOSING.test(words) && !/\b(?:school|season(?:s|al)?|winter|summer|private|only|restricted|residents?|members?|construction|works|unavailable|renovation|access rules|not confirmed|not been checked)\b/i.test(words);
      });
      return sortItems(places, {...defaultFilters(), sort: 'near'}, {view: 'today', age, near});
    }
    // Today: what a parent can simply come to on one date, at most `limit`, in the order the start screen shows them. The catalogue's
    // filters play no part; only the child's age and the point distances are measured from. Left out: archived cards, cards for older
    // children (status 'future'), courses with enrolment (admission 'course'), places without published hours for that day (they are only
    // counted), and on the current day what is over. A candidate is a dated session not over yet, a regular group or individual offer
    // that meets on that weekday (repeatsOn), a place visited on one's own whose hours give a time for that day (scheduleSlot), or one whose
    // access without hours is confirmed for the date (accessOn; kind 'open').
    // Usual hours (hoursOn: a holiday, or a closure notice) are offered as such, after what is stated for the day.
    // Order: with a time for that day and walk-in confirmed, or a dated session with a time and no required booking; then the rest with
    // a time; then what has no time for the day (it may be over, nobody can tell); what needs booking last. Within that: with a point to measure from, what lies within 10 km, then within 25 km, then the rest (a museum 45 km away is not a
    // plan for this morning, however well it fits); the published age fit before an age not published (with an age); nearest first;
    // then by start time. No more than two of one category and one café or restaurant (they are open all day, every day, and would fill the
    // screen); one entry per card. Weekly hours whose own wording makes them conditional are not offered as a plan (hoursCertain);
    // those cards stay in the week view and in the counts. Cards whose information is current (status 'active') come before those to check.
    // The weather plays no part, neither in the order nor in what is left out: it may rain at home and be dry at the lake. Who wants to stay
    // indoors has the list's own filter for it.
    // only: a test a card must pass (the suggestions of views.js outings); all of a category may then be shown.
    // A group its organiser calls full is no plan for the day either; the week and the list keep it, with that mark.
    // Returns {date, picks, count, more, places}: count is every candidate (one per card), more and places what the day lists beyond the
    // picks as the week view counts it (dated sessions and regular offers; places), with the same age rule.
    // weekCounts: false skips the week totals (more and places) when looking ahead for the next visit.
    // A group's weekly schedule priced by the year, or one that takes enrolment or a membership (planning.js enrolmentGate), is no single
    // visit to suggest, unless the card explicitly says one may come without booking, on trial or without committing. Enrolment or a
    // membership alone does not leave out a free card. What is left out is missing from the picks and from `more`; the week view and the card keep it.
    // An explicit statement that one session cannot be had on its own, with no trial (noSingleVisit), leaves the card out as well; an
    // explicit statement that it can (singleVisitUnknown is then false) overrides both guesses, never a course or a full group.
    const notOneVisit = a => P.noSingleVisit(a) || a.priceKind === 'year' && P.singleVisitUnknown(a) || P.enrolmentGate(a) !== '';
    // Definitely too late to register (planning.js sessionDeadline) for a visit on `date` starting at `start`. A dated deadline counts to the
    // end of that day in Zurich; hours ahead count in elapsed time up to the start, and say nothing without a start or for a place one visits.
    // A rule of one session (by, time) counts for that session alone.
    function tooLate(a, date, start) {
      const due = P.sessionDeadline(a, date, start);
      if (!due) return false;
      if (due.date) return today() > due.date;
      if (due.by) {
        if (!due.time) return today() > due.by;
        const by = O.moment(due.by, due.time);
        return by !== null && nowMs() > by;
      }
      const at = a.format !== 'self' && start ? O.moment(date, start) : null;
      return at !== null && nowMs() > at - due.hours * O.HOUR;
    }
    // Under hours ahead, a date with several starts of which some are already too late and some not: each start has to be told apart.
    // Dated sessions, else the ranges of the weekly hours; without a date, that of the next session or weekly day. [] otherwise: the
    // general words then hold.
    function startRules(a, hours, date, start) {
      const startsOn = day => a.events.length ? upcoming(a).filter(e => e.date === day && e.start).map(e => e.start)
        : repeatsOn(a, day) ? slotRanges(hoursOn(a, day).slot).filter(r => day !== today() || !P.ended(r.end, clock.nowHm())).map(r => r.start) : [];
      const day = date || (a.events.length ? upcoming(a)[0]?.date : [0, 1, 2, 3, 4, 5, 6].map(n => addDays(today(), n)).find(d => startsOn(d).length));
      if (!day) return [];
      const all = [...new Set(startsOn(day))].map(time => ({date: day, start: time, by: '', time: null, hours, stated: true, late: tooLate(a, day, time)}));
      if (!all.some(r => r.late) || all.every(r => r.late)) return [];
      return start ? all.filter(r => r.start === start) : all;
    }
    // What is said for the sessions of a date: [{date, start, by, time, late, stated}], in order. Under rules by session, a session the list
    // does not name has stated false, and when every one of them is late, the next later one that is not follows. start: that session alone.
    // Under hours ahead: startRules. [] under a dated deadline, or when nothing is to be said here.
    function sessionRules(a, date, start = '') {
      const due = P.bookingDeadline(a);
      if (due?.hours) return startRules(a, due.hours, date, start);
      if (!due?.sessions) return [];
      const all = upcoming(a).filter(e => e.start);
      const rule = e => {
        const due = P.sessionDeadline(a, e.date, e.start);
        return {date: e.date, start: e.start, by: due?.by || '', time: due?.time || null, stated: Boolean(due), late: tooLate(a, e.date, e.start)};
      };
      const from = date || all[0]?.date, day = all.filter(e => e.date === from && (!start || e.start === start)).map(rule);
      if (!start && day.length && day.every(r => r.late)) {
        const next = all.filter(e => e.date > from).map(rule).find(r => !r.late);
        if (next) day.push(next);
      }
      return day.some(r => r.stated) ? day : [];
    }
    // For the card as a whole: the dated deadline has passed, or every upcoming session is past its own.
    function deadlinePassed(a) {
      const due = P.bookingDeadline(a);
      if (!due) return false;
      const next = upcoming(a);
      if (a.events.length && !next.length) return false;
      return due.date ? today() > due.date : next.length > 0 && next.every(e => tooLate(a, e.date, e.start));
    }
    // Too late for every session still ahead on that date: one that is still open, or has no start time, keeps the day open.
    function dayTooLate(a, date) {
      if (!P.bookingDeadline(a)) return false;
      const sessions = upcoming(a).filter(e => e.date === date);
      return sessions.length > 0 && sessions.every(e => tooLate(a, e.date, e.start));
    }
    function dayPicks(date, {age = null, near = null, limit = 5, only = null, weekCounts = true} = {}) {
      const now = date === today() ? clock.nowHm() : '', byAge = Number.isFinite(age), candidates = [];
      const rank = (a, kind, timed) => a.practical?.booking?.value === true ? 3 : kind === 'open' ? 1 : !timed ? 2 : P.admission(a) === 'dropin' || kind === 'session' ? 0 : 1;
      const band = d => !near ? 0 : !d ? 2 : d.km <= 10 ? 0 : d.km <= 25 ? 1 : 2;
      for (const a of activities) {
        if (isArchive(a) || a.status === 'future' || P.admission(a) === 'course' || P.access(a) === 'full' || (byAge && ageFit(a, age) === false) || (only && !only(a))) continue;
        const add = (kind, ranges, extra) => {
          const clockNow = now ? timing(ranges, now) : {state: ''}, usual = extra.hours === 'usual';
          // A rule by session closes only its own start: any other start of the day keeps it open.
          const late = P.bookingDeadline(a)?.sessions ? ranges.length > 0 && ranges.every(r => tooLate(a, date, r.start)) : tooLate(a, date, ranges[ranges.length - 1]?.start);
          if (clockNow.state === 'over' || late) return;
          // Usual hours on a holiday are no promise: no "open now", no "starts in 20 minutes".
          const when = usual ? {state: ''} : clockNow;
          const d = distanceOf(a, near);
          candidates.push({card: a, kind, ranges, start: ranges[0]?.start || '', end: ranges[ranges.length - 1]?.end || '', timing: when, usual, ...extra,
            key: [rank(a, kind, ranges.length > 0), usual ? 1 : 0, band(d), a.status === 'active' ? 0 : 1, byAge ? ageRank(a, age) : 0, d ? (d.km < 1 ? 0 : Math.round(d.km)) : Infinity, ranges[0]?.start || '99:99']});
        };
        if (notOneVisit(a)) continue;
        const access = accessOn(a, date);
        for (const e of sessionsOn(a, date)) add('session', e.start ? [{start: e.start, end: e.end || ''}] : [], {event: e, eventIndex: a.events.indexOf(e), slot: ''});
        // A confirmed closure or season counts for places with weekly hours as well.
        if (access && ['closed', 'season'].includes(access.state)) continue;
        if (!repeatsOn(a, date) || (access && !hoursOn(a, date).slot)) {
          // No hours for the day, but access confirmed for it ('open'). Without known bounds (daylight, no point) nobody can tell whether the
          // current day is over: it is then left out.
          if (access && !a.events.length && (!now || access.end > nowMs())) add('open', [], {event: null, eventIndex: -1, slot: '', access});
          continue;
        }
        const {state, slot} = hoursOn(a, date);
        if ((a.format === 'self' && !slot) || state === 'unsure') continue;
        // Keep the schedule intact on the card but lead with the remaining visit after a morning close.
        const remaining = now && slot.includes(',') ? slot.split(', ').filter(part => !P.ended(slotRanges(part)[0]?.end, now)).join(', ') : slot;
        if (slot && !remaining) continue;
        add(a.format === 'self' ? 'place' : 'regular', slotRanges(remaining), {event: null, eventIndex: -1, slot: remaining, hours: state});
      }
      const cmp = (x, y) => x === y ? 0 : x < y ? -1 : 1;
      candidates.sort((x, y) => x.key.reduce((r, v, i) => r || cmp(v, y.key[i]), 0) || x.card.name.localeCompare(y.card.name, 'en'));
      const seen = new Set(), unique = candidates.filter(c => !seen.has(c.card.id) && seen.add(c.card.id));
      const perCategory = new Map(), picks = [];
      for (const c of unique) {
        if (picks.length >= limit) break;
        const n = perCategory.get(c.card.category) || 0;
        if (!only && n >= (c.card.category === 'dining' ? 1 : 2)) continue;
        perCategory.set(c.card.category, n + 1); picks.push(c);
      }
      if (!weekCounts) return {date, picks, count: unique.length};
      // What the week view lists for this date with no filter but the age: dated sessions (each), regular offers, places.
      const pool = activities.filter(a => matches(a, defaultFilters(), {age}));
      const sessions = pool.reduce((n, a) => n + sessionsOn(a, date).filter(e => !tooLate(a, date, e.start)).length, 0);
      const repeating = pool.filter(a => {
        if (!listedOn(a, date) || notOneVisit(a)) return false;
        const ranges = slotRanges(hoursOn(a, date).slot);
        return P.bookingDeadline(a)?.sessions ? !ranges.length || !ranges.every(r => tooLate(a, date, r.start)) : !tooLate(a, date, ranges.at(-1)?.start);
      });
      const places = repeating.filter(a => a.format === 'self').length, others = sessions + repeating.length - places;
      const shownPlaces = picks.filter(p => p.kind === 'place').length, shownOthers = picks.filter(p => ['session', 'regular'].includes(p.kind)).length;
      return {date, picks, count: unique.length, more: Math.max(0, others - shownOthers), places: Math.max(0, places - shownPlaces)};
    }
    // Holidays. The data is the canton's, so a card outside canton Fribourg gets a mark only on the canton-wide public holidays; a dated session gets none either (callers ask only
    // for rows that come from weekly hours). holidaysKnown: every one of the dates lies inside the data.
    const H = holidayCalendar(holidays);
    const holidaysOn = date => H ? H.on(date) : null;
    // The marks of a day for a town of the canton (holidayCalendar marks); any other name, or none, is the canton as a whole.
    const cantonTowns = new Set(activities.filter(a => a.region !== 'outside').flatMap(placeNames));
    const dayMarks = (date, town = '') => H ? H.marks(date, cantonTowns.has(town) ? town : '') : {known: false, publicDay: null, school: null};
    const holidayMark = (a, date) => !H ? '' : a.region === 'outside' ? (H.everywhere(date) ? 'public' : '') : H.forTown(placeNames(a), date);
    const holidaysKnown = dates => Boolean(H) && dates.length > 0 && dates.every(H.known);
    // The cards a week lists, each once.
    const weekCards = days => [...new Map(days.flatMap(d => [...d.sessions.map(s => s.a), ...d.regular, ...d.places]).map(a => [a.id, a])).values()];
    // Filters shown as active: every option chosen in the panel counts once; the search text has its own field.
    function activeCount(f, age) {
      return (Number.isFinite(age) ? 1 : 0) + (f.place ? 1 : 0) + f.categories.size + f.formats.size + f.kinds.size + f.animals.size + f.languages.size + f.days.size + f.needs.size
        + (f.when ? 1 : 0) + (f.time ? 1 : 0) + (f.price ? 1 : 0) + (f.status ? 1 : 0) + (f.scenario ? 1 : 0) + (f.preset ? 1 : 0) + (f.indoor ? 1 : 0) + (f.radius ? 1 : 0) + (f.parentMatch ? 1 : 0);
    }
    const anyFilter = (f, age) => Boolean(f.query.trim()) || activeCount(f, age) > 0;
    function ageSummary(items, age) {
      const fits = items.filter(a => ageFit(a, age) === true).length;
      return {fits, unknown: items.length - fits};
    }

    // Filters kept for the session: only values that exist are restored.
    function restoreFilters(saved) {
      const f = defaultFilters();
      if (!saved || typeof saved !== 'object') return f;
      const places = (saved.place || '').toString();
      if ((places.startsWith('d:') && Object.hasOwn(regions, places.slice(2))) || (places.startsWith('t:') && localityByKey.has(places.slice(2)))) f.place = places;
      const set = (key, allowed, number = false) => { f[key] = new Set((Array.isArray(saved[key]) ? saved[key] : []).map(x => number ? Number(x) : x).filter(x => allowed.includes(x))); };
      set('categories', CATEGORY_KEYS); set('formats', FORMAT_FILTER_KEYS); set('kinds', KIND_KEYS); set('animals', ANIMAL_KEYS); set('languages', LANGUAGE_KEYS); set('days', DAY_KEYS, true); set('needs', P.needKeys);
      const one = (key, allowed) => { if (allowed.includes(saved[key])) f[key] = saved[key]; };
      one('when', WHEN_KEYS); if (timeWindow(saved.time)) f.time = saved.time; if (RADIUS_KEYS.includes(Number(saved.radius))) f.radius = Number(saved.radius); one('price', ['', ...PRICE_KEYS]); one('status', ['', ...STATUS_FILTER_KEYS]); one('scenario', SCENARIO_KEYS); one('preset', PRESET_KEYS);
      one('sort', SORT_KEYS); one('planStatus', ['', 'none', ...PERSONAL_KEYS.filter(Boolean)]);
      if (typeof saved.query === 'string') f.query = saved.query.slice(0, 500);
      f.parentMatch = saved.parentMatch === true;
      // A session saved while "indoors" was a preset keeps the filter on.
      f.indoor = saved.indoor === true || saved.preset === 'indoor';
      f.includeUnknownAge = saved.includeUnknownAge !== false;
      return f;
    }
    const serializeFilters = f => ({...f, categories: [...f.categories], formats: [...f.formats], kinds: [...f.kinds], animals: [...f.animals], languages: [...f.languages], days: [...f.days], needs: [...f.needs]});

    // Options of the district-or-town menu: {value, name, count}. A district value is 'd:id', a town value 't:id|name'.
    function placeOptions() {
      const items = activities.filter(a => !isArchive(a));
      const districts = Object.keys(regions).map(id => ({value: 'd:' + id, id, name: regions[id], count: items.filter(a => a.region === id).length})).filter(o => o.count);
      const towns = localities.map(place => ({value: 't:' + place.key, id: place.key, name: place.name, region: place.region, count: items.filter(a => placeNames(a).some(n => placeKey(a.region, n) === place.key)).length})).filter(o => o.count);
      return {districts, towns};
    }
    // Towns a visitor can measure from: those with a centre, by name.
    const centreTowns = () => [...new Set(localities.map(place => place.name))].filter(townCentre).sort((a, b) => a.localeCompare(b, 'de-CH'));
    return {PERSONAL: PERSONAL_KEYS, norm, isArchive, byId, localities, localityByKey, today, inFuture, upcoming, past, venueFor, ageFit, ageSure, ageRank, bounded, tooLate, sessionRules, deadlinePassed, dayTooLate, doneToday,isOver, needsReview, statusOf, searchText, setLocalText, matchesSearch, matches, filter, quickFilters, withoutDay, facetCounts, meets, is,
      sortItems, activeCount, anyFilter, ageSummary, restoreFilters, serializeFilters, placeOptions, townCentre, centreTowns, distanceOf, week, weekCards, dayPicks, walkUpPlaces, whenDates, whenInfo, timeDates, timeMatch, timeUnknown, timeUnknownCards, sessionsOn, repeatsOn, requiresSessionDate, hoursOn, accessOn, forecastPoint, startPoint, nowMs, closedToday, seasonHours, holidaysOn, dayMarks, holidayMark, holidaysKnown, regions, coverage, venues, activities};
  }
  window.MinitandemCatalogue = {create, TIME_VIEWS, timeWindow, holidayCalendar, defaultFilters, swissNow, norm, canonicalId, isArchive, placeNames, placeKey, bounded, onMap, addDays, weekdayOf, distanceKm, roundKm, scheduleSlot, moreTimes, restrictedOn,
    slotRanges, timing, weekendAhead, hoursCertain, scheduleOn, dayHours, closedByNotice, ownWords, RADIUS_KEYS, DAY_WHEN, ALIASES, MAX_AGE,
    CATEGORY_KEYS, FORMAT_KEYS, FORMAT_FILTER_KEYS, KIND_KEYS, ANIMAL_KEYS, cardSays, themeOf, LANGUAGE_KEYS, PRICE_KEYS, STATUS_FILTER_KEYS, PERSONAL_KEYS, WHEN_KEYS, PRESET_KEYS, SCENARIO_KEYS, SORT_KEYS, DAY_KEYS, VIEWS};
})();
