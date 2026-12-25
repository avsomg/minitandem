// Outings in the open air: when a place can be visited without published hours, which public point its forecast is for, and what the forecast
// says for an hour (outdoor.js). No DOM and no request to anyone but this service. Used by the page (catalogue.js, views.js, app.js) and by the
// service, which takes the same points from the same rules (weather.mjs), so a card and its forecast can never mean two places.
(() => {
  const ZONE = 'Europe/Zurich', HOUR = 3600000, DATE = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/;

  /* ---------- time in Zurich ---------- */
  // Moments are milliseconds; dates and clock times are always those of Zurich, whatever the visitor's own time zone. One formatter, made once.
  let clockFormat = null;
  function local(ms) {
    clockFormat ||= new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
    const p = {}; for (const part of clockFormat.formatToParts(ms)) p[part.type] = part.value;
    return {date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`};
  }
  // The moment of a date and a clock time in Zurich. Of the hour that happens twice in October it is the first; a time that the night of
  // March leaves out has no moment: null.
  function moment(date, hm) {
    const guess = Date.parse(`${date}T${hm === '24:00' ? '00:00' : hm}:00Z`) + (hm === '24:00' ? 24 * HOUR : 0);
    if (!Number.isFinite(guess)) return null;
    const wanted = hm === '24:00' ? {date: new Date(guess).toISOString().slice(0, 10), hm: '00:00'} : {date, hm};
    for (const offset of [2, 1]) { const ms = guess - offset * HOUR, back = local(ms); if (back.date === wanted.date && back.hm === wanted.hm) return ms; }
    return null;
  }
  const minutes = hm => +hm.slice(0, 2) * 60 + +hm.slice(3);
  // Sunrise and sunset of a date at a point (NOAA's solar equations, the sun's upper edge on a flat horizon: within a minute or two at this
  // latitude; a mountain to the south makes the real day shorter). Moments, or null where the input is no date or point.
  function sun(date, point) {
    if (!DATE.test(date) || !Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) return null;
    const rad = Math.PI / 180, noon = Date.parse(date + 'T12:00:00Z');
    const century = (noon / 86400000 + 2440587.5 - 2451545) / 36525;
    const mean = (280.46646 + century * (36000.76983 + century * 0.0003032)) % 360, anomaly = 357.52911 + century * (35999.05029 - 0.0001537 * century);
    const e = 0.016708634 - century * (4.2037e-5 + 1.267e-7 * century);
    const centre = Math.sin(anomaly * rad) * (1.914602 - century * (0.004817 + 0.000014 * century)) + Math.sin(2 * anomaly * rad) * (0.019993 - 0.000101 * century) + Math.sin(3 * anomaly * rad) * 0.000289;
    const omega = 125.04 - 1934.136 * century, long = mean + centre - 0.00569 - 0.00478 * Math.sin(omega * rad);
    const tilt = 23 + (26 + (21.448 - century * (46.815 + century * (0.00059 - century * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * rad);
    const decl = Math.asin(Math.sin(tilt * rad) * Math.sin(long * rad)) / rad, y = Math.tan(tilt / 2 * rad) ** 2;
    const equation = 4 / rad * (y * Math.sin(2 * mean * rad) - 2 * e * Math.sin(anomaly * rad) + 4 * e * y * Math.sin(anomaly * rad) * Math.cos(2 * mean * rad) - 0.5 * y * y * Math.sin(4 * mean * rad) - 1.25 * e * e * Math.sin(2 * anomaly * rad));
    const cos = Math.cos(90.833 * rad) / (Math.cos(point.lat * rad) * Math.cos(decl * rad)) - Math.tan(point.lat * rad) * Math.tan(decl * rad);
    if (Math.abs(cos) > 1) return null;
    const half = Math.acos(cos) / rad * 4, midday = 720 - 4 * point.lon - equation, start = Date.parse(date + 'T00:00:00Z');
    return {rise: start + Math.round(midday - half) * 60000, set: start + Math.round(midday + half) * 60000};
  }

  /* ---------- when a place can be visited without published hours ---------- */
  // practical.openAccess of a card: a confirmed statement on access, never read out of its schedule text, an empty list of weekdays, the format
  // or the price. {value, text, source, checked} like every practical fact. Everything it says is inside value, because value is what the
  // editorial pipeline checks against the quoted source and has approved (editorial/field-contract.mjs uses the rule below as it is).
  // value: null when nobody confirmed anything, else all six parts, each null when the source names no such limit:
  //   mode     'free' at any time · 'daylight' between sunrise and sunset · 'hours' within `hours`
  //   hours    {start, end}, only with mode 'hours'   days    [1..7] in order, only on these weekdays
  //   season   {from: 'MM-DD', to: 'MM-DD'}, both days included, only then, every year (may run over New Year)
  //   closed   [{from, to}] dates when it is shut although it would be open otherwise, in order
  //   snow     true: the visit also works in snow (a sledging slope, a winter trail) · false: the source says it does not
  // accessValueProblem says what is wrong with a value, accessProblem with the whole fact, '' when nothing is; a fact with a problem counts as
  // unknown. A confirmation older than a year counts as unknown, and so does one dated after the day asked about.
  const ACCESS_DAYS = 366, ACCESS_CLOSURES = 40;
  const ACCESS_KEYS = ['free', 'daylight', 'hours'], ACCESS_PARTS = ['mode', 'hours', 'days', 'season', 'closed', 'snow'], ACCESS_FIELDS = ['value', 'text', 'source', 'checked'];
  const validDate = d => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  const nextDay = d => new Date(Date.parse(d + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10), weekday = d => new Date(d + 'T12:00:00Z').getUTCDay() || 7;
  // A day of a year without the year: 2028 has a 29 February.
  const validMonthDay = d => typeof d === 'string' && /^\d{2}-\d{2}$/.test(d) && validDate('2028-' + d);
  const plain = x => Boolean(x) && typeof x === 'object' && !Array.isArray(x), exactly = (x, keys) => plain(x) && Object.keys(x).length === keys.length && keys.every(key => Object.hasOwn(x, key));
  const inSeason = (season, day) => !season || (season.from <= season.to ? season.from <= day && day <= season.to : day >= season.from || day <= season.to);
  function accessValueProblem(value) {
    if (!plain(value)) return 'not an object';
    const extra = Object.keys(value).find(key => !ACCESS_PARTS.includes(key)), missing = ACCESS_PARTS.find(key => !Object.hasOwn(value, key));
    if (extra) return 'unknown part ' + extra;
    if (missing) return `part ${missing} is missing (null when the source names no such limit)`;
    const {mode, hours, days, season, closed, snow} = value;
    if (!ACCESS_KEYS.includes(mode)) return 'unknown mode';
    if ((mode === 'hours') !== (hours !== null)) return 'hours do not go with the mode';
    if (hours !== null) {
      if (!exactly(hours, ['start', 'end']) || !HM.test(hours.start) || !(HM.test(hours.end) || hours.end === '24:00') || hours.start >= hours.end) return 'bad hours';
      if (hours.start === '00:00' && hours.end === '24:00') return 'hours of a whole day are mode free';
    }
    if (days !== null) {
      if (!Array.isArray(days) || !days.length || !days.every((d, i) => Number.isInteger(d) && d >= 1 && d <= 7 && (!i || days[i - 1] < d))) return 'bad weekdays';
      if (days.length === 7) return 'every weekday is no limit: days null';
    }
    if (season !== null) {
      if (!exactly(season, ['from', 'to']) || !validMonthDay(season.from) || !validMonthDay(season.to)) return 'bad season';
      if (nextDay('2028-' + season.to).slice(5) === season.from) return 'a season of the whole year is no limit: season null';
    }
    if (closed !== null) {
      if (!Array.isArray(closed) || !closed.length || closed.length > ACCESS_CLOSURES || !closed.every(c => exactly(c, ['from', 'to']) && validDate(c.from) && validDate(c.to) && c.from <= c.to && Date.parse(c.to) - Date.parse(c.from) <= ACCESS_DAYS * 86400000)) return 'bad closure';
      if (closed.some((c, i) => i && closed[i - 1].to >= c.from)) return 'closures overlap or are out of order';
      const shuts = c => { for (let d = c.from; d <= c.to; d = nextDay(d)) if (inSeason(season, d.slice(5)) && (days === null || days.includes(weekday(d)))) return true; return false; };
      if (!closed.every(shuts)) return 'a closure holds no day that would be open';
    }
    if (snow !== null && typeof snow !== 'boolean') return 'bad snow';
    return '';
  }
  function accessProblem(fact) {
    if (!plain(fact)) return 'not an object';
    const extra = Object.keys(fact).find(key => !ACCESS_FIELDS.includes(key));
    if (extra) return 'unknown field ' + extra;
    if (typeof fact.text !== 'string' || !fact.text.trim()) return 'no text';
    if (!/^https:\/\/[^\s"'<>]+$/.test(fact.source || '')) return 'no source';
    if (!validDate(fact.checked)) return 'no date of the check';
    return fact.value === null ? '' : accessValueProblem(fact.value);
  }
  // What the fact says for a date: {state, start, end}. state: 'free', 'daylight', 'hours' (it can be visited, between the moments start and
  // end; both null when they cannot be told, as for daylight without a point), 'season' or 'closed' (it cannot), 'unknown' (nobody confirmed it).
  function accessOn(fact, date, point) {
    const no = state => ({state, start: null, end: null});
    if (!fact || accessProblem(fact) || fact.value === null || !validDate(date) || date < fact.checked || Date.parse(date) - Date.parse(fact.checked) > ACCESS_DAYS * 86400000) return no('unknown');
    const {mode, hours, days, season, closed} = fact.value;
    if (!inSeason(season, date.slice(5))) return no('season');
    if ((closed || []).some(c => c.from <= date && date <= c.to) || (days && !days.includes(weekday(date)))) return no('closed');
    if (mode === 'hours') return {state: 'hours', start: moment(date, hours.start), end: moment(date, hours.end)};
    if (mode === 'free') return {state: 'free', start: moment(date, '00:00'), end: moment(date, '24:00')};
    const light = sun(date, point);
    return {state: 'daylight', start: light?.rise ?? null, end: light?.set ?? null};
  }

  /* ---------- the point a forecast is for ---------- */
  // Public points only: the centres of the towns in the catalogue (data-towns.js) and the confirmed address points of outdoor cards. The id is
  // made from the place, so cards at one address share a point and a changed address gets another.
  const round3 = value => Math.round(value * 1000) / 1000;
  const slug = name => name.replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const centreOf = (towns, name) => { const c = Object.hasOwn(towns || {}, name) ? towns[name] : null; return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? c : null; };
  const townPoint = (towns, name) => { const c = centreOf(towns, name); return c && {id: 't-' + slug(name), name, exact: false, lat: round3(c.lat), lon: round3(c.lon)}; };
  // Cards whose own place lies far above or beside their town, where the town's weather would mislead. Kept by hand, each with its reason.
  const NO_POINT = {
    riggli: 'the top station of the chairlift, about 450 m above Schwarzsee'
  };
  // The point for a card, or for one of its dated sessions when that is held elsewhere; null when there is none to rely on. Only what is
  // confirmed to be outdoors (indoor false) has one: not known is not outdoors. The town of a moved session is the one its address ends with.
  function pointFor(card, towns, event = null) {
    if (card.practical?.indoor?.value !== false || Object.hasOwn(NO_POINT, card.id)) return null;
    const moved = event?.address && event.address !== card.address;
    if (moved) {
      const name = String(event.address).split(',').pop().trim().replace(/^(?:CH-)?\d{4}\s+/, '');
      return townPoint(towns, name);
    }
    const geo = card.addressPrecision !== 'area' ? card.geo : null;
    if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lon)) {
      const lat = round3(geo.lat), lon = round3(geo.lon);
      return {id: `p-${lat.toFixed(3)}-${lon.toFixed(3)}`, name: card.town, exact: true, lat, lon};
    }
    // 'Giffers / Tentlingen' is two places: neither is chosen.
    return townPoint(towns, card.town);
  }
  // Every point a forecast is fetched for, in a fixed order.
  function points(cards, towns) {
    const all = new Map(Object.keys(towns).map(name => townPoint(towns, name)).filter(Boolean).map(p => [p.id, p]));
    for (const card of cards) if (!['closed', 'excluded'].includes(card.status)) for (const event of [null, ...(card.events || [])]) { const p = pointFor(card, towns, event); if (p && !all.has(p.id)) all.set(p.id, p); }
    return [...all.values()].sort((a, b) => a.id < b.id ? -1 : 1);
  }

  /* ---------- the forecast as the page keeps it ---------- */
  // The WMO weather codes (https://open-meteo.com/en/docs). A code that is not in the table has no kind: nothing is drawn for it.
  const KIND = new Map([[0, 'clear'], [1, 'clear'], [2, 'partly'], [3, 'cloudy'], [45, 'fog'], [48, 'fog'],
    ...[51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].map(c => [c, 'rain']), ...[71, 73, 75, 77, 85, 86].map(c => [c, 'snow']), ...[95, 96, 97, 99].map(c => [c, 'storm'])]);
  // Freezing rain and drizzle (56, 57, 66, 67) make every path dangerous.
  const ICY = new Set([56, 57, 66, 67]), WET = new Set(['rain', 'snow', 'storm']);
  const kindOf = code => KIND.get(code) || '';
  const FRESH = 90 * 60000, STALE = 6 * HOUR;
  // fresh: advice may be given; old: shown with the time it is from, no advice; '': not shown any more (or it claims to be from the future).
  const age = (updated, now) => { const a = now - updated; return !(a >= -10 * 60000) || a > STALE ? '' : a <= FRESH ? 'fresh' : 'old'; };
  const temp = v => typeof v === 'number' && Number.isFinite(v) && v >= -60 && v <= 60;
  const series = (list, n, ok) => Array.isArray(list) && list.length === n && list.every(v => v === null || ok(v));
  const number = (low, high) => v => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;
  const VERSION = 2;
  // Both answers of the service (weather.mjs) are a list of blocks, each with its own time of retrieval. Read into {points: Map(id → …)}; a block
  // or a point that is not well formed is left out, never guessed; an answer of another version is null.
  function readBlocks(raw, readPoint) {
    if (raw?.version !== VERSION || typeof raw.source !== 'string' || !Array.isArray(raw.blocks)) return null;
    const found = new Map();
    for (const block of raw.blocks) {
      const updated = Date.parse(block?.updated);
      if (!Number.isFinite(updated) || !Array.isArray(block.points)) continue;
      for (const p of block.points) if (typeof p?.id === 'string' && !found.has(p.id)) { const value = readPoint(block, p); if (value) found.set(p.id, {...value, updated}); }
    }
    return found.size ? {points: found} : null;
  }
  function readDays(raw) {
    return readBlocks(raw, (block, p) => {
      const n = block.dates?.length;
      if (!n || !block.dates.every(validDate) || !series(p.code, n, Number.isInteger) || !series(p.min, n, temp) || !series(p.max, n, temp)) return null;
      return {name: String(p.name || ''), days: new Map(block.dates.map((date, i) => [date, {kind: kindOf(p.code[i]), min: p.min[i], max: p.max[i]}]))};
    });
  }
  // Hour by hour. Open-Meteo gives temperature and sky for the full hour, but precipitation (amount, probability and a code of rain, snow or
  // storm) for the hour before it. So the hour from 14:00 to 15:00 takes its temperature from 14:00 and its rain from 15:00.
  // [{at, temp, kind, icy, prob, mm}]; kind '' and null: not known. The last hour given has no rain to go with it and is left out.
  function readHours(raw) {
    return readBlocks(raw, (block, p) => {
      const at = block.hours, n = at?.length;
      if (!n || !at.every((v, i) => Number.isInteger(v) && (i === 0 || v > at[i - 1])) || !series(p.code, n, Number.isInteger) || !series(p.temp, n, temp) || !series(p.prob, n, number(0, 100)) || !series(p.mm, n, number(0, 500))) return null;
      const hours = [];
      for (let i = 0; i + 1 < n; i++) {
        if (at[i + 1] - at[i] !== 3600) continue;
        const next = kindOf(p.code[i + 1]), sky = kindOf(p.code[i]);
        hours.push({at: at[i] * 1000, temp: p.temp[i], kind: p.code[i + 1] === null ? '' : WET.has(next) ? next : WET.has(sky) ? next : sky, icy: ICY.has(p.code[i + 1]), prob: p.prob[i + 1], mm: p.mm[i + 1]});
      }
      return {hours};
    });
  }
  // How likely rain or snow is in an hour, in three words: 'none', 'possible', 'likely'; '' when the forecast does not say.
  const wetness = h => h.prob === null || h.mm === null ? '' : h.prob >= 60 ? 'likely' : h.prob >= 20 || h.mm >= 0.1 || WET.has(h.kind) ? 'possible' : 'none';
  const hoursOn = (list, date, from = 0) => (list || []).filter(h => h.at + HOUR > from && local(h.at).date === date);

  // Hours put together: the range of temperatures, the most serious sky and the greatest chance of rain or snow. An hour without a statement on
  // rain makes the whole unknown ('' in wet): a gap is not a dry hour. null without hours or with a temperature missing.
  const SERIOUS = ['clear', 'partly', 'cloudy', 'fog', 'rain', 'snow', 'storm'], WET_ORDER = ['none', 'possible', 'likely'];
  function together(hours) {
    if (!hours.length || hours.some(h => h.temp === null)) return null;
    const wet = hours.map(wetness), temps = hours.map(h => h.temp), kinds = hours.map(h => h.kind);
    return {min: Math.min(...temps), max: Math.max(...temps), kind: kinds.includes('') ? '' : SERIOUS[Math.max(...kinds.map(k => SERIOUS.indexOf(k)))], wet: wet.includes('') ? '' : WET_ORDER[Math.max(...wet.map(w => WET_ORDER.indexOf(w)))]};
  }
  // The hours that cover [start, end) without a gap, or [] when one is missing.
  function covering(list, start, end) {
    const found = (list || []).filter(h => h.at < end && h.at + HOUR > start);
    return found.length && found[0].at <= start && found[found.length - 1].at + HOUR >= end && found.every((h, i) => i === 0 || h.at === found[i - 1].at + HOUR) ? found : [];
  }
  // The one line of forecast for a visit on a date: {mode, start, end, min, max, kind, wet, updated, age}, or null.
  //   'visit'  spans: when it takes place (a session, a group): the forecast for the part of it still to come; a span whose end is not published
  //            (open) covers its first hour only, and its end is null
  //   'next'   free: when it can be visited at one's own time: the next full hour without rain expected, only from a fresh forecast
  //   'day'    otherwise the range of the whole day; wet is then 'possible' where the day has rain or snow in it at all
  function glance({id, date, spans = [], free = [], forecast, now = forecast.now()}) {
    const hourly = forecast.hours(id), day = forecast.day(id, date);
    const span = spans.find(s => s.end > now);
    if (hourly && span) {
      const start = Math.max(span.start, now), sum = together(covering(hourly.hours, start, span.end));
      if (sum) return {mode: 'visit', start: span.start, end: span.open ? null : span.end, ...sum, updated: hourly.updated, age: hourly.age};
    }
    if (hourly?.age === 'fresh' && !span) {
      const next = hourly.hours.find(h => h.at >= now && h.temp !== null && wetness(h) === 'none' && ['clear', 'partly', 'cloudy'].includes(h.kind) && free.some(f => f.start <= h.at && h.at + HOUR <= f.end));
      if (next) return {mode: 'next', start: next.at, end: next.at + HOUR, ...together([next]), updated: hourly.updated, age: 'fresh'};
    }
    return day && day.max !== null ? {mode: 'day', start: null, end: null, min: day.min, max: day.max, kind: day.kind, wet: WET.has(day.kind) ? 'possible' : '', updated: day.updated, age: day.age} : null;
  }

  /* ---------- a time for the visit ---------- */
  // Advice is given only where all of it is known: the exact place, a fresh forecast without a gap, the times it can be visited and how long the
  // family wants to stay. Everything else has a reason instead. It is no statement on the safety of a path.
  //   an hour suits when no rain or snow is expected (wetness 'none'), without fog, storm or ice, between -8 and 30 degrees
  const COLD = -8, HOT = 30, QUARTER = 15 * 60000, LIGHT_SNOW = 1;
  // Why an hour does not suit, '' when it does. snowOk: the visit works in snow (openAccess value.snow): light snow (at most 1 mm of water in the hour)
  // is then no obstacle; every other limit holds as before.
  function unfit(h, snowOk = false) {
    if (h.icy || h.kind === 'storm') return 'storm';
    if (!h.kind || h.temp === null || !wetness(h)) return 'gap';
    if (wetness(h) !== 'none' && !(snowOk && h.kind === 'snow' && h.mm <= LIGHT_SNOW)) return 'rain';
    if (h.kind === 'fog') return 'fog';
    return h.temp < COLD || h.temp > HOT ? 'temperature' : '';
  }
  const SUNNY = new Set(['clear', 'partly']);
  // How long it stays suitable from a moment on, hour after hour without a gap, at most until `limit`.
  function suitableUntil(list, from, limit, snowOk = false) {
    let until = from;
    for (let next; until < limit && (next = list.find(h => h.at <= until && until < h.at + HOUR)) && !unfit(next, snowOk);) until = Math.min(limit, next.at + HOUR);
    return until;
  }
  // The earliest suitable window for a visit at one's own time.
  //   free: [{start, end}] when it can be visited; hours: the forecast of the exact place ({hours, age}) or null; stay, travel: minutes or null
  // {state: 'window', start, end, leave, until}: from start to end; leave: when to set off (null: the way is not known, so nothing is said about
  //   being there in time); until: how long it stays suitable after start; snow: light snow is possible in
  //   that time, and the place allows for it
  // {state: 'hours', until, start}: suitable from start until `until`, no visit is proposed (how long is not known)
  // {state: 'none', reason}: 'centre' (only the town's forecast), 'forecast', 'old', 'access' (times not known), 'late' (no time left that day), or
  //   what stands in the way of the last window looked at: 'rain', 'storm', 'fog', 'gap', 'temperature'
  function plan({exact, free, hours, stay = null, travel = null, now, snowOk = false}) {
    const none = reason => ({state: 'none', reason});
    if (!exact) return none('centre');
    if (!hours) return none('forecast');
    if (hours.age !== 'fresh') return none('old');
    if (!free.length) return none('access');
    const length = (stay || 60) * 60000, earliest = Math.ceil((now + (travel || 0) * 60000) / QUARTER) * QUARTER;
    let reason = 'late';
    for (const {start: open, end: close} of free) for (let start = Math.max(open, earliest); start + length <= close; start = Math.floor(start / HOUR) * HOUR + HOUR) {
      const during = covering(hours.hours, start, start + length), bad = during.length ? during.map(h => unfit(h, snowOk)).find(Boolean) : 'gap';
      if (bad) { reason = bad; continue; }
      const until = suitableUntil(hours.hours, start + length, close, snowOk), snow = hours.hours.some(h => h.at < until && h.at + HOUR > start && wetness(h) !== 'none');
      return stay ? {state: 'window', start, end: start + length, leave: travel === null ? null : start - travel * 60000, until, snow} : {state: 'hours', start, until, snow};
    }
    return none(reason);
  }
  // Whether it is sunny at a place when it is visited (a glance): sun or sun with some clouds and no rain expected in every hour of the visit, from
  // a fresh forecast. A sunny day as a whole says nothing about the hour of the visit and does not count.
  const sunny = g => Boolean(g) && g.age === 'fresh' && g.mode !== 'day' && SUNNY.has(g.kind) && g.wet === 'none';

  // Asks the service for one of its two answers when it is needed. The request is the same for everyone: no place, no card, no age is in it.
  // One request at a time; a good answer is asked for again after ten minutes at the earliest and only once its oldest block is an hour old;
  // after a failure the page waits a minute. The copy in sessionStorage keeps the time the service got the forecast, so it never looks newer.
  const RETRY = 60000, AGAIN = 10 * 60000;
  function client({url, key, read, fetch, enabled, storage = null, now = Date.now}) {
    let data = null, asked = null, failed = null, pending = null, looked = false;
    const oldest = d => Math.min(...[...d.points.values()].map(p => p.updated));
    const due = () => !data || (now() - oldest(data) >= HOUR && !(asked !== null && now() - asked >= 0 && now() - asked < AGAIN));
    function stored() {
      looked = true;
      try { const saved = JSON.parse(storage?.getItem(key) || 'null'), found = saved && read(saved.body); if (found && now() - oldest(found) <= STALE) { data = found; asked = Number.isFinite(saved.at) ? saved.at : null; } } catch {}
    }
    // Resolves to true when there is something new to show.
    function load() {
      if (!enabled() || typeof fetch !== 'function') return Promise.resolve(false);
      const had = data;
      if (!looked) stored();
      if (!due()) return Promise.resolve(data !== had);
      if (pending) return pending;
      if (failed !== null && now() - failed >= 0 && now() - failed < RETRY) return Promise.resolve(false);
      pending = Promise.resolve().then(() => fetch(url, {credentials: 'omit', headers: {accept: 'application/json'}}))
        .then(r => r && r.ok && /application\/json/i.test(r.headers?.get?.('content-type') || '') ? r.json() : null).catch(() => null)
        .then(body => {
          pending = null;
          let found = null; try { found = read(body); } catch {}
          if (!found) { failed = now(); return data !== had; }
          data = found; asked = now(); failed = null;
          try { storage?.setItem(key, JSON.stringify({at: asked, body})); } catch {}
          return true;
        });
      return pending;
    }
    // What is known of a point, with how old it is ('fresh' or 'old'); null when there is nothing, or nothing recent enough.
    const at = id => { const p = enabled() && data?.points.get(id), a = p && age(p.updated, now()); return a ? {...p, age: a} : null; };
    return {load, at, pending: () => Boolean(pending)};
  }
  const DAYS_URL = '/api/v1/weather/days', HOURS_URL = '/api/v1/weather/hours';
  function forecast({fetch, enabled, storage = null, now = Date.now}) {
    const days = client({url: DAYS_URL, key: 'minitandem-weather-days-v2', read: readDays, fetch, enabled, storage, now});
    const hours = client({url: HOURS_URL, key: 'minitandem-weather-hours-v2', read: readHours, fetch, enabled, storage, now});
    return {enabled, now, loadDays: days.load, loadHours: hours.load,
      pending: () => days.pending() || hours.pending(),
      day: (id, date) => { const p = days.at(id), d = p?.days.get(date); return d ? {...d, updated: p.updated, age: p.age} : null; },
      hours: id => hours.at(id)};
  }

  window.MinitandemOutdoor = {ZONE, HOUR, VERSION, DAYS_URL, HOURS_URL, FRESH, STALE, ACCESS_PARTS, NO_POINT, local, moment, minutes, sun, accessValueProblem, accessProblem, accessOn, slug, townPoint, pointFor, points,
    kindOf, age, readDays, readHours, wetness, hoursOn, together, covering, glance, unfit, suitableUntil, plan, sunny, COLD, HOT, forecast};
})();
