// The calendar a visitor subscribes to: GET /api/v1/calendar.ics?ids=<card ids>&lang=en|de|fr (server.mjs). It keeps nothing: the address
// names the cards, the answer is built from the catalogue the service loaded at start. The entries are written by exports.js, the same code
// that writes a single downloaded session in the page, in the requested language with the card texts the place pages use (place-languages.mjs).
import {languageLayer} from './place-languages.mjs';

export const FEED_PATH = '/api/v1/calendar.ics';
// The page puts at most this many saved cards into one link (views.js); a longer list is refused, not cut.
export const MAX_FEED_IDS = 60;
export const FEED_LANGS = ['en', 'de', 'fr'];
// The form of a card id in a shared link (planning.js shareIds).
const ID = /^[a-z0-9-]{1,80}$/;

// The query of a request, or an error the caller can fix (its message starts with "Invalid", so server.mjs answers 400).
// No ids, or an empty ids, is an empty calendar. A language outside the three is English.
export function feedQuery(params) {
  const invalid = message => Error('Invalid calendar query: ' + message);
  const idValues = params.getAll('ids'), langValues = params.getAll('lang');
  if (idValues.length > 1 || langValues.length > 1) throw invalid('ids and lang may be given once');
  const ids = [...new Set((idValues[0] || '').split(',').filter(Boolean))];
  if (ids.some(id => !ID.test(id))) throw invalid('malformed id');
  if (ids.length > MAX_FEED_IDS) throw invalid(`at most ${MAX_FEED_IDS} ids`);
  return {ids, lang: FEED_LANGS.includes(langValues[0]) ? langValues[0] : 'en'};
}

// The date in Zurich, as the page counts days (catalogue.js swissNow).
export const zurichToday = (now = new Date()) => now.toLocaleDateString('en-CA', {timeZone: 'Europe/Zurich'});
const dayBefore = date => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// records: the catalogue of the service (editorial/quality.mjs loadCatalog). The cards of a language are put together once, on first use.
export function calendarFeeds(records) {
  const cards = new Map();
  const cardsIn = lang => {
    if (!cards.has(lang)) { const {shown} = languageLayer(lang).cards(records); cards.set(lang, new Map(records.map(card => [card.id, shown(card)]))); }
    return cards.get(lang);
  };
  // Sessions from yesterday on: one that ended last night is still there the morning after, older ones leave the calendar.
  return ({ids, lang, today = zurichToday()}) => languageLayer(lang).exports({byId: cardsIn(lang), today: () => today}).feedFile(ids, dayBefore(today)).text;
}
