/* Files the visitor can download: backup, catalogue CSV, calendar entries, address list. Each function returns
   {name, text, type}; the page turns that into a download. Private notes and statuses never enter the catalogue files. */
(() => {
  'use strict';
  const ZURICH = ['BEGIN:VTIMEZONE', 'TZID:Europe/Zurich', 'BEGIN:DAYLIGHT', 'DTSTART:19960331T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT', 'BEGIN:STANDARD', 'DTSTART:19961027T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE'];
  const UID_DOMAIN = 'minitandem.local';
  const icsEscape = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  function foldLine(line) {
    let result = '', current = '', bytes = 0;
    for (const ch of line) {
      const size = new TextEncoder().encode(ch).length;
      if (bytes + size > 73) { result += current + '\r\n '; current = ''; bytes = 1; }
      current += ch; bytes += size;
    }
    return result + current;
  }
  const dayAfter = date => { const next = new Date(date + 'T12:00:00Z'); next.setUTCDate(next.getUTCDate() + 1); return next.toISOString().slice(0, 10).replace(/-/g, ''); };
  const phoneLink = phone => phone.replace(/[^+\d]/g, '').replace(/^0(?=\d{9}$)/, '+41');

  // ctx: {t, lang, P, byId, regions, today, format, statusOf}
  function create(ctx) {
    const {t, P, byId, regions, today, format} = ctx;
    const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    // head: properties of the calendar itself, after CALSCALE (the subscription feed names itself and how often it is to be fetched).
    const calendar = (product, body, head = []) => ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//Minitandem//${product}//${ctx.lang().toUpperCase()}`, 'CALSCALE:GREGORIAN', ...head, ...ZURICH, ...body, 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';

    // The card as it reads today (planning.js current): a closure or a "next meeting" that is over does not travel into a file.
    const current = a => P.forParents(P.current(a, today()));
    // The card's source addresses, without one that repeats another (planning.js forParents).
    const sourceURLs = a => a.sources.filter(s => !s.repeated).map(s => s.url);
    // The check date inside a sentence, written as the interface writes dates ('28 Sept 2026'); a card without a valid date keeps what it has.
    const checkedLabel = a => P.validDate(a.checked) ? format.dateLabel(a.checked) : a.checked;

    // One dated session of a card as it reads today (a: current(card)). The UID is made of the card, the date and the start time only, so the
    // entry of a session downloaded on its own and the same session in the subscription feed are one event in the calendar, not two.
    // LOCATION is where a calendar application leads to, so it holds a place or is left out; what is open about the place is in the text.
    const place = text => text ? [`LOCATION:${icsEscape(text)}`] : [];
    function eventLines(a, e) {
      const date = e.date.replace(/-/g, '');
      const lines = ['BEGIN:VEVENT', `UID:${a.id}-${date}-${e.start || 'date'}@${UID_DOMAIN}`, `DTSTAMP:${stamp()}`];
      if (e.start) { lines.push(`DTSTART;TZID=Europe/Zurich:${date}T${e.start.replace(':', '')}00`); if (e.end) lines.push(`DTEND;TZID=Europe/Zurich:${date}T${e.end.replace(':', '')}00`); }
      else lines.push(`DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${dayAfter(e.date)}`);
      const course = P.admission(a) === 'course';
      const participation = (course ? t('admission.course') : format.accessText(a)) + (course ? format.semicolon() + ' ' + t('ics.courseJoin') : '');
      lines.push(`SUMMARY:${icsEscape((course ? t('ics.coursePrefix') + ' · ' : '') + (e.title ? e.title + ' · ' : '') + a.name + (e.start ? '' : ' ' + t('ics.timeTbc')))}`,
        ...place(P.destination(a, e)), `DESCRIPTION:${icsEscape([e.title || a.name, P.eventAddress(a, e) ? '' : t('ics.addressTbc', {town: a.town}), participation, t('ics.notBooking'), a.schedule, a.price, ...a.notes, t('ics.checked', {date: checkedLabel(a)}), ...sourceURLs(a)].filter(Boolean).join('\n'))}`, 'END:VEVENT');
      return lines;
    }
    function eventFile(id, index) {
      const a = current(byId.get(id)), e = a?.events[index];
      if (!e) return null;
      return {name: `${a.id}-${e.date}.ics`, text: calendar('Family Activities', eventLines(a, e)), type: 'text/calendar;charset=utf-8'};
    }
    // The calendar a visitor subscribes to (server.mjs, /api/v1/calendar.ics): every dated session from the day `from` onwards of the cards
    // named, each written as eventFile writes it. Unknown ids and closed or excluded cards give nothing; a schedule given only as text
    // ("Tuesdays 9:30") is not turned into repeating events. The calendar application fetches it again after REFRESH-INTERVAL.
    function feedFile(ids, from) {
      const lines = [];
      for (const id of ids) {
        const card = byId.get(id);
        if (!card || ['closed', 'excluded'].includes(card.status)) continue;
        const a = current(card);
        for (const e of a.events.slice().sort((x, y) => (x.date + (x.start || '')).localeCompare(y.date + (y.start || ''))))
          if (P.validDate(e.date) && e.date >= from) lines.push(...eventLines(a, e));
      }
      const head = ['X-WR-CALNAME:Minitandem', 'X-WR-TIMEZONE:Europe/Zurich', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
      return {name: 'minitandem.ics', text: calendar('Calendar Feed', lines, head), type: 'text/calendar;charset=utf-8'};
    }
    function planFile(plan) {
      const lines = [];
      for (const [id, v] of Object.entries(plan.visits)) {
        const a = byId.get(v.activity), date = v.date.replace(/-/g, '');
        lines.push('BEGIN:VEVENT', `UID:${id}@${UID_DOMAIN}`, `DTSTAMP:${stamp()}`);
        if (v.time) lines.push(`DTSTART;TZID=Europe/Zurich:${date}T${v.time.replace(':', '')}00`);
        else lines.push(`DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${dayAfter(v.date)}`);
        // An end is written only for a derived lesson end that the plan was made with.
        if (a.events.some(e => e.derivedEnd && e.date === v.date && e.start === v.time && e.end === v.eventEnd)) lines.push(`DTEND;TZID=Europe/Zurich:${date}T${v.eventEnd.replace(':', '')}00`);
        const where = P.visitPlace(a, v.date),open = !where.open ? '' : t(where.open === 'byDate' ? 'ics.addressByDate' : 'ics.addressTbc', {town: a.town});
        lines.push(`SUMMARY:${icsEscape(a.name + (v.time ? '' : ' ' + t('ics.noTime')))}`,
          ...place(where.destination), `DESCRIPTION:${icsEscape([open, t('ics.planNote', {state: t('booking.' + v.booking)})].filter(Boolean).join('\n'))}`, `STATUS:${v.booking === 'cancelled' ? 'CANCELLED' : 'TENTATIVE'}`, 'END:VEVENT');
      }
      return {name: `minitandem-plan-${today()}.ics`, text: calendar('Personal Plan', lines), type: 'text/calendar;charset=utf-8'};
    }
    const planJson = plan => ({name: `minitandem-plan-${today()}.json`, text: JSON.stringify(plan, null, 2), type: 'application/json'});
    // The backup holds the family record and, apart from it, the Daycare applications (store.js keeps them under a key of their own).
    const backupFile = (personal, childcare = null) => ({name: `minitandem-backup-${today()}.json`, text: JSON.stringify({...personal, ...(childcare ? {childcare} : {}), exportedAt: new Date().toISOString()}, null, 2), type: 'application/json'});
    const pilotFile = metrics => ({name: 'minitandem-pilot-summary.json', text: JSON.stringify(metrics, null, 2), type: 'application/json'});
    const correctionFile = report => ({name: `minitandem-correction-${report.activity}.json`, text: JSON.stringify(report, null, 2), type: 'application/json'});

    // A spreadsheet treats a leading = + - @ as a formula: such cells are prefixed with an apostrophe.
    function csvFile(items, statusOfCard) {
      const headers = ['name', 'category', 'town', 'district', 'address', 'age', 'adult', 'language', 'schedule', 'price', 'status', 'contacts', 'sources', 'checked'].map(k => t('csv.' + k));
      const cell = s => { let text = String(s ?? ''); if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; };
      const rows = items.map(current).map(a => [a.name, t('category.' + a.category), a.town, regions[a.region], P.address(a) || t('common.addressTbc'), a.age, format.parentLong(a), format.langText(a) || t('lang.unknown'), a.schedule, a.price,
        t('status.' + statusOfCard(a) + '.long'), a.contacts.map(c => [c.name, c.phone, c.email].filter(Boolean).join(' ')).join('; '), sourceURLs(a).join(' '), a.checked]);
      return {name: `minitandem-catalogue-${today()}.csv`, text: '\uFEFF' + [headers, ...rows].map(r => r.map(cell).join(';')).join('\r\n'), type: 'text/csv;charset=utf-8'};
    }
    function addressesFile(items) {
      const text = [t('addresses.title'), t('addresses.saved', {date: format.dateLabel(today())}), t('addresses.noPrivate'), '',
        ...items.map(current).flatMap(a => [a.name, P.address(a) || t('common.addressTbc'), a.schedule, a.price, t('addresses.participation', {value: format.accessText(a)}), t('addresses.age', {value: a.age}), t('addresses.adult', {value: format.parentLong(a)}),
          ...a.contacts.map(c => [c.name, c.phone, c.email].filter(Boolean).join(' · ')), t('addresses.checked', {date: checkedLabel(a)}), ...sourceURLs(a), ''])].join('\n');
      return {name: `minitandem-addresses-${today()}.txt`, text, type: 'text/plain;charset=utf-8'};
    }
    return {eventFile, feedFile, planFile, planJson, backupFile, pilotFile, correctionFile, csvFile, addressesFile};
  }
  window.MinitandemExports = {create, icsEscape, foldLine, phoneLink, UID_DOMAIN};
})();
