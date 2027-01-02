/* Minitandem: page wiring. The logic lives in catalogue.js, childcare.js, store.js, sync.js, exports.js and planning.js, the markup in views.js
   and childcare-views.js, the words in the strings-*.js dictionaries. This file connects them to the page: state, events, dialogs, history and
   the language. */
(() => {
  'use strict';
  const W = window;
  const I = W.MinitandemI18n, t = I.t, P = W.MinitandemPlanning, X = W.MinitandemExchange, K = W.MinitandemCatalogue;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  /* ---------- storage, language, modules ---------- */
  // A browser that refuses its storage gets one in the page's memory instead; memoryOnly tells the store that nothing survives a reload.
  const memory = new Map();
  const storageOf = name => { try { const s = W[name]; s.getItem('minitandem-probe'); return s; } catch { return {memoryOnly: true, getItem: key => memory.get(name + key) ?? null, setItem: (key, value) => { memory.set(name + key, String(value)); }, removeItem: key => { memory.delete(name + key); }}; } };
  const local = storageOf('localStorage'), session = storageOf('sessionStorage');
  try { W.MinitandemMigration.run(local, session); } catch {}
  I.init();
  // A shared link may name its language (?lang=de): it applies to this visit, is not remembered, and leaves the address.
  { const params = new URLSearchParams(location.search), linkLang = params.get('lang');
    if (linkLang) { if (I.LANGS.includes(linkLang)) I.setLang(linkLang, {persist: false}); params.delete('lang'); const rest = params.toString(); try { history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch {} } }
  const ALL = W.ACTIVITIES;
  const C = K.create({activities: ALL, venues: W.ACTIVITY_VENUES || [], regions: W.CATALOG_REGIONS, towns: W.CATALOG_TOWNS || {}, coverage: W.CATALOG_COVERAGE, planning: P, t, holidays: W.MINITANDEM_HOLIDAYS || null, traits: W.MINITANDEM_TRAITS || {}});
  const F = W.MinitandemFormat.create({t, locale: I.locale});
  /* Card texts in German or French: data-de.js or data-fr.js, loaded from this site only when that language is chosen. A card is shown
     translated while its English still matches the translation; otherwise, and until the file is loaded, it is shown in English. */
  const CI = W.MinitandemCatalogueI18n;
  // failed: languages whose file could not be loaded; it is tried again when the browser is back online and on later renders (at most
  // every 20 seconds), and until then the cards are shown in English with a note that says so.
  const cardText = {lang: 'en', overlay: null, loading: '', failed: new Set(), triedAt: 0}, overlays = {};
  function cardLanguage(lang) {
    cardText.lang = CI.LANGS.includes(lang) ? lang : 'en';
    cardText.overlay = null;
    if (cardText.lang === 'en') return;
    const data = W.MINITANDEM_CARDS?.[lang];
    if (data) { overlays[lang] ||= CI.overlay(C.activities, data, W.MinitandemViews.PRACTICAL_ORDER); cardText.overlay = overlays[lang]; return; }
    if (cardText.loading === lang || cardText.failed.has(lang)) return;
    cardText.loading = lang; cardText.triedAt = Date.now();
    const script = document.createElement('script');
    script.src = `data-${lang}.js`;
    script.onload = () => { cardText.loading = ''; if (!W.MINITANDEM_CARDS?.[lang]) cardText.failed.add(lang); if (I.lang() === lang) { cardLanguage(lang); refreshCards(); } };
    script.onerror = () => { cardText.loading = ''; cardText.failed.add(lang); script.remove(); if (I.lang() === lang) refreshCards(); };
    document.head.append(script);
  }
  function retryCardText() {
    const lang = cardText.lang;
    if (!cardText.failed.has(lang) || Date.now() - cardText.triedAt < 20000) return;
    cardText.failed.delete(lang); cardLanguage(lang);
  }
  const shown = a => cardText.overlay ? cardText.overlay.card(a) : a;
  // Why a card is shown in English although another language is chosen: 'failed' (the language file could not be loaded) or 'stale'
  // (no current translation of this card); '' when it is shown in the chosen language or while its file is still loading.
  const inEnglish = a => cardText.lang === 'en' || cardText.loading === cardText.lang ? '' : cardText.failed.has(cardText.lang) ? 'failed' : cardText.overlay?.translated(a) ? '' : 'stale';
  C.setLocalText(a => cardText.overlay ? cardText.overlay.text(a) : '');
  /* The Daycare tab: its places and commune rules (data-childcare.js) are loaded from this site the first time the tab is opened, like the
     card texts of a language. Until then CH has no places; childcare.status is 'idle', 'loading', 'failed' or '' once they are there.
     Their German or French texts (data-childcare-de.js, -fr.js) come with the tab in that language; a text without a current translation,
     and every text until the file is there, is shown in English. */
  const CHM = W.MinitandemChildcare;
  const childcareTranslate = CHM.translator(() => W.MINITANDEM_CHILDCARE_TEXTS?.[I.lang()], CI.sha256);
  const childcareOf = data => CHM.create({data, K, clock: {today: C.today}, t, translate: childcareTranslate});
  let CH = childcareOf(W.CHILDCARE || null);
  const childcare = {status: W.CHILDCARE ? '' : 'idle', texts: {loading: '', failed: new Set()}};
  let sync = null;
  const store = W.MinitandemStore.create({storage: local, byId: C.byId, P, today: C.today, statusKeys: K.PERSONAL_KEYS, canonicalId: K.canonicalId, onSaved: () => sync?.queue(),
    applicationKeys: CHM.APPLICATION_KEYS});
  // near: the point distances are measured from, {kind: 'town', name, lat, lon} or {kind: 'geo', lat, lon}; nearStatus: '', 'locating'
  // or 'failed'. weekOpen: the days of the week view whose regular offers are unfolded.
  // The Daycare tab: cf its filters, cview its part ('list', 'map', 'mine'), cLimit the rows shown, placeId the place whose page is open,
  // pendingPlace a place asked for (by the address) before the places were loaded.
  const state = {view: 'catalog', venueId: '', sharedIds: [], f: K.defaultFilters(), limit: 24, openId: null, outingDate: '', opener: null, returnId: null,
    near: null, nearStatus: '', weekOpen: new Set(), cf: CHM.defaultFilters(), cview: 'list', cLimit: 24, placeId: null, returnPlace: null, pendingPlace: '',
    // The start screen: the day chosen in its strip ('' is the current day) and the pick a card was opened from (focus returns to it).
    todayDate: '', openDate: '',
    // The suggestions from the forecast (views.js outings) in place of the picks: '', 'sunny', 'dry' or 'indoor'; adviceTop: where the page was
    // before. stay, travel: minutes chosen on the page of a card. All of it is in memory only and is never sent.
    dayMeet: false, dayFree: false, dayRadius: 0, dayStrict: false, dayOpen: {},
    advice: '', adviceTop: 0, stay: null, travel: null, noticeOpen: '', returnPick: null,
    // The List's filters (filterScreen): the screen shown ('home' or one of SCREENS) and whether the choices that list nothing are unfolded.
    fscreen: 'home', fempty: false,
    // The phone's List: whether the search field is open, and the block of cards whose time cannot be told.
    searchOpen: false, unknownOpen: false};
  const V = W.MinitandemViews.create({t, C, P, X, F, store, state: () => state, shown, inEnglish, lang: I.lang, origin: location.origin, syncConnected: () => Boolean(sync?.config), advice: () => W.MINITANDEM_FEATURES?.advice === true});
  const CV = W.MinitandemChildcareViews.create({t, F, V, K, CH: () => CH, store, state: () => state, lang: I.lang});
  const EX = W.MinitandemExports.create({t, lang: I.lang, P, byId: C.byId, regions: W.CATALOG_REGIONS, today: C.today, format: F});
  const PAGE = 24;
  const SESSION_FILTERS = store.KEYS.filters;
  try { state.f = C.restoreFilters(JSON.parse(session.getItem(SESSION_FILTERS) || 'null')); } catch {}
  // A remembered town comes back; a position from the browser never does, so "nearest first" without a point falls back.
  { const name = store.loadNear(), centre = name && C.townCentre(name); if (centre) state.near = {kind: 'town', name, lat: centre.lat, lon: centre.lon}; }
  if (state.f.sort === 'near' && !state.near) state.f.sort = 'default';
  if (!state.near) state.f.radius = 0;
  const nextOuting = () => Object.values(store.personal.visits).filter(v => v.booking !== 'cancelled' && v.date >= C.today()).map(v => v.date).sort()[0] || C.today();
  state.outingDate = nextOuting();

  const els = {};
  for (const id of ['q', 'qClear', 'fbar', 'fpAge', 'fpAgeV', 'fpPlace', 'fpPlaceV', 'fpMore', 'count', 'countNote', 'themeNote', 'meetNote', 'whenNote', 'timeNote', 'timeDetail', 'barR', 'fcount', 'list', 'listhead', 'empty', 'endnav', 'endNote', 'toFilters', 'more', 'moreBtn', 'fchips', 'fchipList',
    'sheet', 'sheetBody', 'sheetDone', 'sheetNote', 'sheetClose', 'colBody', 'detail', 'utility', 'utilityTitle', 'utilityBody', 'panel', 'toast', 'viewTitle', 'viewTools', 'savedBox', 'mapBox', 'updates',
    'syncState', 'contentNote', 'importFile', 'searchOpen', 'searchClose', 'period', 'fsum', 'fsumEdit', 'fsumText', 'fquick', 'unconfirmed', 'filterNotes', 'planImportFile', 'results', 'tabSaved', 'nearNote', 'nearText', 'nearOpen', 'resetTop', 'weekBox', 'viewLead', 'viewGuides', 'viewParts', 'childcareBox', 'todayBox', 'colTitle'])
    els[id] = document.getElementById(id);
  const toast = W.MinitandemToast.create({node: els.toast, document});
  const wide = W.matchMedia('(min-width: 1000px)');
  const esc = V.esc;

  /* ---------- parsing the address hash ---------- */
  function readHash() {
    const raw = location.hash.slice(1), p = new URLSearchParams(raw);
    // An address that names a view opens it; one that names a card, a shared list, a venue or a place opens the list behind it, as it always
    // did. With nothing, the start screen. Any other fragment (#results, #top) names no view: null, the current view stays.
    const asks = ['activity', 'list', 'venue', 'place', 'show'].some(key => p.has(key));
    const view = K.VIEWS.includes(p.get('view')) ? p.get('view') : asks ? 'catalog' : raw ? null : 'today';
    // A place of the Daycare tab is checked by the form of its id here: the places may not be loaded yet.
    const place = p.get('place') || '';
    return {view, venueId: p.get('venue') || '', sharedIds: P.shareIds(p.get('list'), C.byId), activity: C.byId.has(p.get('activity')) ? p.get('activity') : null,
      place: /^[a-z0-9][a-z0-9-]{0,119}$/.test(place) ? place : null, cview: CHM.VIEW_KEYS.includes(p.get('show')) ? p.get('show') : 'list'};
  }
  function setHash(id = null, push = false) {
    const next = V.hashFor(id);
    if (location.hash === next) return;
    try { history[push ? 'pushState' : 'replaceState']({minitandemDetail: push && !!id}, '', next); } catch {}
  }
  const first = readHash();
  state.view = first.view || 'catalog'; state.venueId = first.venueId; state.sharedIds = first.sharedIds; state.cview = first.cview;

  /* ---------- language ---------- */
  function applyStatic() {
    for (const node of $$('[data-i18n]')) node.textContent = t(node.dataset.i18n);
    for (const [attr, target] of [['i18nLabel', 'aria-label'], ['i18nPlaceholder', 'placeholder'], ['i18nTitle', 'title']])
      for (const node of $$(`[data-${attr.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}]`)) node.setAttribute(target, t(node.dataset[attr]));
    for (const node of $$('[data-legal]')) node.href = '/' + node.dataset.legal + '/' + (I.lang() === 'de' ? '' : I.lang() + '/');
    // The case study is in German and English: French opens the English page, and its label says so.
    for (const node of $$('[data-project]')) {
      node.href = I.lang() === 'de' ? '/projekt/' : '/projekt/en/';
      if (I.lang() === 'de') node.removeAttribute('hreflang'); else node.setAttribute('hreflang', 'en');
    }
    for (const node of $$('[data-places]')) node.href = I.plainPage(I.lang());
    document.title = t('meta.title');
    $('meta[name="description"]')?.setAttribute('content', t('meta.description'));
    for (const b of $$('#langSeg button')) b.setAttribute('aria-pressed', String(b.dataset.lang === I.lang()));
  }
  // Markup that holds a select is parsed in an inert template and its nodes are moved in: under style-src 'self' WebKit reports a
  // refused style attribute for every select it creates through innerHTML or outerHTML on an element of the page.
  function parsed(html) { const template = document.createElement('template'); template.innerHTML = html; return template.content; }
  const setHtml = (target, html) => target.replaceChildren(parsed(html));
  // The filter panel of the view: the activities' or the Daycare tab's (the same age and distance controls in both).
  function buildPanel() {
    const kind = state.view === 'childcare' ? 'childcare' : 'activities';
    setHtml(els.panel, kind === 'childcare' ? CV.panel() : V.panel());
    els.panel.dataset.kind = kind;
    els.panel.hidden = false;
    placePanel();
  }
  function switchLanguage(lang) {
    if (lang === I.lang()) return;
    I.setLang(lang);
    cardText.failed.delete(lang); cardLanguage(lang); childcare.texts.failed.delete(lang);
    applyStatic(); buildPanel(); refreshCards();
  }
  // Everything that shows card text, again: after a language switch and when a language's card texts arrive.
  function refreshCards() {
    render();
    if (state.openId && els.detail.open) { const body = $('.d-body', els.detail), top = body?.scrollTop || 0; setHtml(els.detail, detailHtml(C.byId.get(state.openId))); const next = $('.d-body', els.detail); if (next) next.scrollTop = top; }
    if (state.placeId && els.detail.open && CH.byId.has(state.placeId)) { const top = $('.d-body', els.detail)?.scrollTop || 0; setHtml(els.detail, CV.detail(CH.byId.get(state.placeId))); const next = $('.d-body', els.detail); if (next) next.scrollTop = top; }
    if (els.utility.open && utilityRebuild) utilityRebuild();
  }

  /* ---------- rendering ---------- */
  let disposeMap = null, resultKey = '', lastItems = [], renderToken = 0, lastDays = [];
  const age = () => store.personal.age;
  // The time of day applies to the List and the Map; elsewhere it is neither counted nor shown as a filter that is on.
  const timed = () => Boolean(state.f.time) && K.TIME_VIEWS.includes(state.view);
  const viewFilters = () => timed() ? state.f : {...state.f, time: ''};
  const filterCount = () => C.activeCount(viewFilters(), age());
  const placeName = () => {
    const place = state.f.place;
    if (!place) return t('place.anywhere.short');
    return place.startsWith('d:') ? C.regions[place.slice(2)] : C.localityByKey.get(place.slice(2))?.name || '';
  };
  // The filters that are on, each with the words of its chip and how to remove it ('kind:value'). The search text has its own field.
  function activeFilters() {
    const f = state.f, a0 = age(), out = [];
    if (Number.isFinite(a0)) out.push({key: 'age', label: F.ageLabel(a0)});
    if (f.place) out.push({key: 'place', label: placeName()});
    if (f.indoor) out.push({key: 'indoor', label: t('filter.indoor')});
    for (const [kind, set, prefix] of [['cat', f.categories, 'category'], ['fmt', f.formats, 'format'], ['kind', f.kinds, 'kind'], ['animal', f.animals, 'animal'], ['lang', f.languages, 'langFilter'], ['day', f.days, 'weekday'], ['need', f.needs, 'needs']])
      for (const value of set) out.push({key: kind + ':' + value, label: t(prefix + '.' + value)});
    for (const [kind, prefix] of [['when', 'when'], ['price', 'priceFilter'], ['status', 'statusFilter'], ['preset', 'preset']]) if (f[kind]) out.push({key: kind, label: t(prefix + '.' + f[kind])});
    if (timed()) out.push({key: 'time', label: V.timeLabel(f.time)});
    if (f.parentMatch) out.push({key: 'adult', label: t('filter.withAdult')});
    if (f.radius && state.near) out.push({key: 'radius', label: t('near.radiusKm', {km: f.radius})});
    return out;
  }
  function removeFilter(key) {
    const f = state.f, [kind, ...rest] = key.split(':'), value = rest.join(':');
    const sets = {cat: f.categories, fmt: f.formats, kind: f.kinds, animal: f.animals, lang: f.languages, day: f.days, need: f.needs};
    if (kind === 'age') { setAge(null); return; }
    if (kind === 'cc') { CH.remove(state.cf, value); state.cLimit = PAGE; render(); return; }
    if (sets[kind]) sets[kind].delete(kind === 'day' ? Number(value) : value);
    else if (kind === 'query') { f.query = ''; els.q.value = ''; }
    else if (kind === 'place') f.place = '';
    else if (kind === 'indoor') f.indoor = false;
    else if (kind === 'adult') f.parentMatch = false;
    else if (kind === 'radius') f.radius = 0;
    else if (['when', 'time', 'price', 'status', 'preset'].includes(kind)) f[kind] = '';
    state.limit = PAGE; render();
  }
  const filterContext = () => ({age: age(), view: state.view, personal: store.personal, venueId: state.venueId, sharedIds: state.sharedIds, near: state.near});
  function items() { return C.filter(state.f, filterContext()); }
  const publicView = () => ['shared', 'venue'].includes(state.view);
  // The List on a phone or tablet has its own head: the count, the search behind a magnifier, one row of the filters that are on.
  const compactList = () => state.view === 'catalog' && !wide.matches;
  // The controls move with it, so that the reading and Tab order is the order shown; they move back on leaving. A focus inside moves along.
  function arrange() {
    const compact = compactList();
    if ((document.body.dataset.list === 'compact') === compact) return;
    const search = $('.search'), held = document.activeElement;
    if (compact) {
      document.body.dataset.list = 'compact';
      $('.bar').after(search); $('#resetTop').before(els.nearOpen); els.unconfirmed.after(els.filterNotes);
    } else {
      delete document.body.dataset.list;
      els.fbar.before(search); els.barR.append(els.nearOpen); els.timeNote.before(els.filterNotes);
    }
    if (held?.isConnected && held !== document.activeElement && held.getClientRects().length) held.focus({preventScroll: true});
  }
  function showSearch(open) {
    state.searchOpen = open; render();
    (open ? els.q : els.searchOpen).focus();
  }
  function render() {
    arrange();
    els.filterNotes.hidden = true;
    if (disposeMap) { disposeMap(); disposeMap = null; }
    renderToken++;
    try { session.setItem(SESSION_FILTERS, JSON.stringify(C.serializeFilters(state.f))); } catch {}
    if (state.view === 'childcare') { renderChildcare(); return; }
    if (state.view === 'today') { renderToday(); return; }
    els.todayBox.hidden = true; els.todayBox.innerHTML = ''; panelTitles(false);
    // Back from the Daycare tab: the activities' panel, search words and second pill.
    if (els.panel.dataset.kind !== 'activities') buildPanel();
    els.childcareBox.hidden = true; els.childcareBox.innerHTML = ''; els.viewLead.hidden = true; els.viewGuides.hidden = true; els.viewParts.hidden = true; els.viewParts.innerHTML = '';
    $('label[for="q"]').textContent = t('search.label'); els.q.placeholder = t('search.placeholder');
    // The List's row of three (styles.css) names the two fields in a word; its value takes the place of the word once one is chosen.
    const listRow = state.view === 'catalog';
    els.fpPlace.dataset.open = 'place'; $('small', els.fpPlace).textContent = t(listRow ? 'fhome.place' : 'pill.place'); $('small', els.fpAge).textContent = t(listRow ? 'fhome.age' : 'pill.age');
    const list = lastItems = items();
    const key = list.map(a => a.id).join('|');
    if (key !== resultKey) { state.limit = PAGE; resultKey = key; }
    const view = state.view, isMap = view === 'map', isWeek = view === 'week';
    // The week view counts the filtered cards that have something on one of the seven days.
    const days = isWeek ? C.week(list, state.f, {age: age(), near: state.near}) : null, cards = isWeek ? C.weekCards(days) : list;
    const n = cards.length, a0 = age(), af = filterCount(), total = C.activities.filter(a => !C.isArchive(a)).length;
    document.body.dataset.view = view;
    // tabs and titles
    markTab(view);
    const heading = {saved: t('view.saved'), map: t('view.map'), week: t('view.week'), shared: t('view.shared'), archive: t('view.archive'), venue: C.venues.find(v => v.id === state.venueId)?.name || t('view.venue')}[view];
    els.viewTitle.textContent = heading || ''; els.viewTitle.hidden = !heading || view === 'map';
    // search, pills, count bar
    els.q.value !== state.f.query && (els.q.value = state.f.query);
    els.qClear.hidden = !state.f.query;
    const plansOnly = view === 'saved' && !store.personal.favorites.length && Object.keys(store.personal.visits).length > 0;
    const compact = compactList();
    $('.search').hidden = publicView() || plansOnly || compact && !state.searchOpen; els.fbar.hidden = publicView() || plansOnly || compact;
    els.searchOpen.hidden = !compact || state.searchOpen;
    els.fpAgeV.textContent = F.ageLabel(a0); els.fpPlaceV.textContent = placeName();
    els.fpAge.classList.toggle('on', Number.isFinite(a0)); els.fpPlace.classList.toggle('on', !!state.f.place); els.fpMore.classList.toggle('on', af > 0);
    els.fpMore.setAttribute('aria-label', af ? t('filters.buttonActive', {n: af}) : t('filters.button'));
    // The number on Filters: the conditions that the age and place beside it do not already show (the label says all of them).
    const beyond = activeFilters().filter(f => !['age', 'place'].includes(f.key)).length;
    els.fpMore.dataset.n = beyond ? String(beyond) : '';
    els.count.innerHTML = compact ? `<b>${n}</b> <span>${esc(t('count.label', {n}))}</span>`
      : (n === total && !C.anyFilter(viewFilters(), a0) && view === 'catalog') || view !== 'catalog' ? `<b>${n}</b> ${esc(t('count.label', {n}))}` : `<b>${n}</b> ${esc(t('count.of', {n: total, total}))}`;
    // Under a time of day the days it is looked for on, unless a chip already names them.
    const period = !compact || !timed() ? '' : state.f.when === 'upcoming' ? t('daytime.periodDated') : state.f.when ? '' : t('daytime.periodDefault');
    els.period.textContent = period; els.period.hidden = !period;
    // The count bar holds the count and the way to distances (until a point is set). Below it, in the page flow: how many filters are on,
    // each of them as a chip that removes it, the rainy-day switch while it is off, and Reset.
    if (plansOnly) els.count.textContent = '';
    // Under a time of day the phone's List keeps only the summary above its results: the quick conditions, "Near me" and Reset are in the
    // sheet the summary opens.
    const tidy = compact && timed();
    els.barR.hidden = publicView() || plansOnly || compact; els.nearOpen.hidden = !!state.near || isMap || tidy;
    els.fchips.hidden = publicView() || plansOnly; els.resetTop.hidden = tidy || !C.anyFilter(viewFilters(), a0);
    els.fcount.textContent = af ? t('filters.active', {n: af}) : ''; els.fcount.hidden = !af;
    // While the phone's search is closed its words are one more chip of the summary, so that no choice is out of sight.
    const query = compact && !state.searchOpen ? state.f.query.trim() : '';
    const chosen = [...(query ? [{key: 'query', label: t('empty.search', {q: query})}] : []), ...activeFilters()];
    // The phone's summary reads time first, booking second, then the rest in their usual order.
    const rank = filter => filter.key === 'time' ? 0 : filter.key === 'preset' ? 1 : 2;
    if (compact) chosen.sort((x, y) => rank(x) - rank(y));
    els.fchipList.innerHTML = V.filterChips(chosen, []);
    els.fquick.innerHTML = tidy ? '' : V.filterChips([], view === 'catalog' ? C.quickFilters(state.f) : state.f.indoor ? [] : ['indoor']);
    els.fsum.classList.toggle('bare', !chosen.length); els.fsumText.hidden = Boolean(chosen.length);
    els.fsumEdit.setAttribute('aria-label', chosen.length ? t('filters.edit') : t('filters.button'));
    // Nothing for today, this weekend or the next 7 days, but something without the day: the sheet's button takes off the day alone and says
    // how many that lists; the other filters stay. Without the day there is nothing either: the button says so as before.
    const dropDay = view === 'catalog' && !n ? C.withoutDay(state.f, filterContext()) : 0;
    els.sheetDone.dataset.undo = dropDay ? 'when' : '';
    els.sheetDone.textContent = dropDay ? t('filters.dropDay', {when: t('when.' + state.f.when), n: dropDay}) : n ? t('filters.show', {n}) : t('filters.none');
    els.sheetNote.hidden = !dropDay; els.sheetNote.textContent = dropDay ? t('filters.dayNone') : '';
    if (Number.isFinite(a0) && n && !publicView()) {
      // Two counts in one sentence: n, the one the word "card" follows, chooses between "1 card" and "2 cards".
      const s = C.ageSummary(cards, a0);
      els.countNote.textContent = t('note.age', {age: F.ageBare(a0), fits: s.fits, unknown: s.unknown, n: s.fits}); els.countNote.hidden = false;
    } else els.countNote.hidden = true;
    // Said only when some of the cards listed here are shown in English although another language is chosen.
    retryCardText();
    const english = cards.filter(inEnglish).length;
    els.contentNote.hidden = !english;
    els.contentNote.textContent = !english ? '' : cardText.failed.has(cardText.lang) ? t('cards.notLoaded') : t('cards.english', {n: english});
    els.nearNote.hidden = !state.near || isMap || !n;
    // With a distance limit the line also says how many cards it leaves out because their distance is unknown.
    const unknownLeftOut = state.near && state.f.radius ? C.filter({...state.f, radius: 0}, {age: a0, view, personal: store.personal, venueId: state.venueId, sharedIds: state.sharedIds}).filter(a => !C.distanceOf(a, state.near)).length : 0;
    els.nearText.textContent = !state.near ? '' : (state.near.kind === 'town' ? t('near.listFromTown', {town: state.near.name}) : t('near.listFromLocation')) +
      (unknownLeftOut ? ' ' + t('near.radiusUnknown', {n: unknownLeftOut}) : '');
    // Today, this weekend, the next 7 days: weekly hours count, and the line says which holidays the rows mark: canton Fribourg's school and
    // public holidays while the days lie inside data-holidays.js, else that holidays are not taken into account.
    // The search is the name of a kind of place or of a topic: the word was looked for in the texts, the filter knows what is one.
    const theme = view === 'catalog' ? themeOffer() : null;
    els.themeNote.hidden = !theme; els.themeNote.innerHTML = theme ? V.themeNote(theme) : '';
    // Meet-ups of families alone are listed: what that word promises, and those left out because nothing is said about booking.
    const meet = view === 'catalog' && state.f.formats.size === 1 && state.f.formats.has('meet');
    els.meetNote.hidden = !meet; els.meetNote.innerHTML = meet ? V.meetNote(state.f.preset === 'walkin' ? C.filter({...state.f, preset: 'bookask'}, filterContext()).length : 0) : '';
    els.whenNote.hidden = !(K.DAY_WHEN.includes(state.f.when) || timed()) || !n;
    els.whenNote.textContent = els.whenNote.hidden ? '' : t(C.holidaysKnown((timed() ? C.timeDates(state.f) : C.whenDates(state.f.when)) || []) ? 'note.whenRegularKnown' : 'note.whenRegular');
    // With a time of day, also with no result: one line says which days and how many are left out for want of a time; how it counts is
    // explained in "About these results".
    const unknownTime = timed() ? C.timeUnknown(state.f, filterContext()) : 0;
    els.timeNote.hidden = els.timeDetail.hidden = !timed();
    // The phone's List says the days under the count and lists the unconfirmed times below the results instead of this line.
    if (compact) els.timeNote.hidden = true;
    els.timeNote.innerHTML = timed() ? V.timeNote(state.f, unknownTime) : '';
    els.timeDetail.innerHTML = timed() ? V.timeDetail(unknownTime) : '';
    els.filterNotes.hidden = els.countNote.hidden && els.whenNote.hidden && els.timeDetail.hidden;
    // body of the results
    // By date on the phone only, and only in the orders that are not about distance, name or town.
    const grouped = compact && timed() && ['default', 'date'].includes(state.f.sort);
    const shown = (grouped ? V.timedOrder(list) : list).slice(0, state.limit);
    els.listhead.hidden = isMap || isWeek || !n;
    els.list.innerHTML = isMap || isWeek ? '' : grouped ? V.groupedRows(shown) : V.rows(shown);
    const unsure = compact && unknownTime ? C.timeUnknownCards(state.f, filterContext()) : [];
    els.unconfirmed.hidden = !unsure.length;
    els.unconfirmed.innerHTML = unsure.length ? V.unconfirmed(unsure, state.unknownOpen) : '';
    els.list.hidden = isMap || isWeek || !n;
    els.mapBox.hidden = !isMap; els.mapBox.innerHTML = isMap ? V.mapBox(list) : '';
    lastDays = days || [];
    els.weekBox.hidden = !isWeek || !n; els.weekBox.innerHTML = isWeek && n ? V.week(days) : '';
    const emptyKind = view === 'saved' && !store.personal.favorites.length ? 'saved' : view === 'catalog' && Number.isFinite(a0) && !state.f.includeUnknownAge ? 'unknown' : '';
    const ways = !n && ['catalog', 'map'].includes(view) ? waysOut() : [];
    els.empty.hidden = !!n || plansOnly;
    els.empty.innerHTML = els.empty.hidden ? '' : K.DAY_WHEN.includes(state.f.when) && view !== 'saved' ? V.empty('when', whenAlternative(), ways) : V.empty(emptyKind, null, ways);
    if (isMap && !n) els.mapBox.hidden = true;
    const more = !isMap && !isWeek && shown.length < n;
    els.more.hidden = !more; els.moreBtn.textContent = more ? t('list.more', {shown: shown.length, total: n}) : '';
    els.endnav.hidden = isMap || !n || publicView();
    // The line under the list counts what this view lists (a search, Saved, the archive), never the whole catalogue.
    els.endNote.textContent = af ? t('end.filtered', {shown: shown.length, total: n, n: af}) : t('end.all', {shown: shown.length, n}); els.endNote.hidden = isWeek;
    // saved overview, tools, updates banner
    setHtml(els.viewTools, V.viewTools(view, store.personal.favorites.length > 0, n)); els.viewTools.hidden = !els.viewTools.innerHTML;
    const overview = view === 'saved' ? V.saved() : null;
    els.savedBox.innerHTML = overview ? overview.html : ''; els.savedBox.hidden = !overview;
    const changed = pendingChangeCount();
    els.updates.hidden = !changed || view === 'saved'; els.updates.innerHTML = changed ? `<button type="button" class="linkbtn" data-action="open-updates">${esc(t('saved.banner', {n: changed}))}</button>` : '';
    syncPanel();
    if (isMap && n) mountMap(list);
  }
  // The menu: the current view's item is pressed; the week view is reached from Today, so Today is the current item there.
  function markTab(view) {
    const current = view === 'week' ? 'today' : view;
    for (const b of $$('[data-view].tab')) { const on = b.dataset.view === current; b.setAttribute('aria-pressed', String(on)); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    const planned = Object.values(store.personal.visits).filter(v => v.booking !== 'cancelled').map(v => v.activity);
    const savedCount = new Set([...store.personal.favorites, ...planned].filter(id => C.byId.has(id))).size;
    els.tabSaved.querySelector('.tabn').textContent = String(savedCount);
    els.tabSaved.toggleAttribute('data-none', !savedCount);
  }
  // On Today the filter panel shows only the age and the point distances are measured from (styles.css), and its titles say so.
  // In the List the title is that of the filter screen shown (filterScreen).
  function panelTitles(today) {
    const title = today ? t('today.panelTitle') : state.view === 'catalog' ? screenTitle(state.fscreen) : t('filters.title');
    $('#sheetTitle').textContent = title; els.colTitle.textContent = title;
  }
  /* ---------- Today, the start screen ---------- */
  // The forecast comes from the service only where the build turns it on (features.js weather); otherwise no request is made.
  const weather = W.MinitandemOutdoor.forecast({fetch: typeof W.fetch === 'function' ? (...args) => W.fetch(...args) : null, enabled: () => W.MINITANDEM_FEATURES?.weather === true,
    storage: session, now: () => Date.now()});
  // The chosen day, kept inside the seven days from the current one.
  function todayDate() {
    const start = C.today();
    if (!state.todayDate || state.todayDate < start || state.todayDate > K.addDays(start, 6)) state.todayDate = start;
    return state.todayDate;
  }
  let dayPlaces = [];
  function renderToday() {
    if (els.panel.dataset.kind !== 'activities') buildPanel();
    document.body.dataset.view = 'today';
    markTab('today'); panelTitles(true);
    retryCardText();
    els.viewTitle.hidden = true; els.childcareBox.hidden = true; els.childcareBox.innerHTML = '';
    for (const el of [els.viewLead, els.viewGuides, els.viewParts, $('.search'), els.fbar, els.barR, els.fchips, els.countNote, els.themeNote, els.meetNote, els.whenNote, els.timeNote, els.contentNote, els.nearNote,
      els.listhead, els.list, els.mapBox, els.weekBox, els.empty, els.more, els.endnav, els.viewTools, els.savedBox, els.updates, els.searchOpen, els.period, els.unconfirmed]) el.hidden = true;
    for (const el of [els.viewParts, els.list, els.mapBox, els.weekBox, els.savedBox, els.viewTools, els.updates, els.empty, els.unconfirmed]) el.innerHTML = '';
    els.count.textContent = '';
    els.sheetDone.textContent = t('today.sheetDone'); els.sheetDone.dataset.undo = ''; els.sheetNote.hidden = true;
    askWeather();
    dayPlaces = [];
    els.todayBox.innerHTML = todayHtml(places => { dayPlaces = places; }); els.todayBox.hidden = false;
    if ($('#todayBox .day-map[open]')) mountMap(dayPlaces);
    askWeather(els.todayBox);
    syncPanel();
  }
  const todayHtml = onPlaces => V.today({onPlaces, date: todayDate(), weather, noticeOpen: state.noticeOpen === todayDate(), advice: state.advice});
  const detailHtml = a => V.detail(a, {date: state.openDate, weather});
  // Asks for the days, and for the hours where something on the screen wants them (data-hours). Nothing says which place: both answers hold
  // all of them. Without the flag nothing is asked.
  function askWeather(box = null) {
    if (!weather.enabled()) return;
    const wanted = !box ? [weather.loadDays()] : box.querySelector('[data-hours]') ? [weather.loadHours()] : [];
    for (const asked of wanted) asked.then(paintWeather);
  }
  // The forecast has arrived, or is known not to: only what shows it is replaced (data-wx), for the day, the card, the town and the language on
  // the screen now, never for those it was asked for. The chosen day, the focus, an open note and the place on the page stay as they are.
  function paintWeather() {
    if (state.openId && els.detail.open) paintIn(els.detail, detailHtml(C.byId.get(state.openId)));
    if (state.view === 'today' && !els.todayBox.hidden) paintIn(els.todayBox, todayHtml());
  }
  function paintIn(box, html) {
    const next = document.createElement('template'); next.innerHTML = html;
    for (const el of $$('[data-wx]', box)) { const now = next.content.querySelector(`[data-wx="${CSS.escape(el.dataset.wx)}"]`);
      // The room kept for the suggestions goes once the forecast is there.
      if (now && el.dataset.wx === 'chips') el.className = now.className;
      if (!now || now.innerHTML === el.innerHTML) continue;
      // A focus inside what is replaced goes to the same card or button in the new content.
      const f = el.contains(document.activeElement) ? document.activeElement : null, again = f && (f.dataset.id ? `[data-id="${CSS.escape(f.dataset.id)}"]` : f.dataset.advice !== undefined ? `[data-advice="${CSS.escape(f.dataset.advice)}"]` : f.id ? '#' + CSS.escape(f.id) : '');
      el.innerHTML = now.innerHTML;
      if (again) el.querySelector(again)?.focus({preventScroll: true});
    }
  }
  // The suggestions in place of the picks, and back: the ordinary list as it was, at the place where it was left. date: from the page of a card.
  function showAdvice(mode, date) {
    const from = state.advice, fromCard = els.detail.open;
    if (mode === from && !fromCard) mode = '';
    if (!from && mode) state.adviceTop = fromCard ? 0 : W.scrollY;
    state.advice = mode; if (date) state.todayDate = date;
    if (fromCard) { els.detail.close(); switchView('today'); } else render();
    // After the dialog has given the focus back (restoreFocus).
    setTimeout(() => {
      if (mode) { $('#adviceTitle')?.focus({preventScroll: true}); $('#adviceTitle')?.scrollIntoView({block: 'nearest'}); }
      else { W.scrollTo(0, state.adviceTop); $(`#todayBox [data-advice="${CSS.escape(from)}"]`)?.focus({preventScroll: true}); }
    }, 0);
  }
  // A day of the strip, or a block's heading: the screen for that day. From the strip the focus stays on the day; from a block it goes to the heading.
  function chooseDay(date, fromStrip) {
    state.todayDate = date; state.mapDate = ''; render();
    if (fromStrip) $(`#todayBox .t-days [data-pick-day="${CSS.escape(date)}"]`)?.focus();
    else { W.scrollTo(0, 0); $('#todayTitle')?.focus({preventScroll: true}); }
  }
  // "N more for today": the week view at that day's heading.
  function weekAt(date) {
    switchView('week');
    const h = document.getElementById('wd-' + date);
    if (h) { h.scrollIntoView({block: 'start'}); h.focus({preventScroll: true}); }
  }
  // The child's age from Today: the age group of the panel, in the sheet on a phone, in the left column on a wide screen.
  function openAge() {
    if (!wide.matches) { openSheet('age'); return; }
    els.colBody.closest('.col').scrollTop = 0; $('#age', els.panel)?.focus();
  }

  // The filter a search word stands for: it takes the place of the search and of what is chosen in its own group (instead), every other
  // condition stays, and n is what the list then holds. Null when it is the choice already or would list nothing.
  function themeOffer() {
    const key = K.themeOf(state.f.query); if (!key) return null;
    const [kind, value] = key.split(':'), name = kind === 'kind' ? 'kinds' : 'animals', chosen = [...state.f[name]]; if (chosen.length === 1 && chosen[0] === value) return null;
    const n = C.filter({...state.f, query: '', [name]: new Set([value])}, filterContext()).length;
    return n ? {key, n, name, value, label: t(key.replace(':', '.')), instead: chosen.filter(v => v !== value).map(v => t(kind + '.' + v))} : null;
  }
  // Nothing found: for each condition that is on, what the list has without that one alone, the most first. Nothing is taken off unasked.
  function waysOut() {
    const f = state.f, without = key => {
      const [kind, ...rest] = key.split(':'), value = rest.join(':'), sets = {cat: 'categories', fmt: 'formats', kind: 'kinds', animal: 'animals', lang: 'languages', day: 'days', need: 'needs'};
      if (kind === 'age') return C.filter(f, {...filterContext(), age: null}).length;
      const change = sets[kind] ? {[sets[kind]]: new Set([...f[sets[kind]]].filter(v => String(v) !== value))}
        : {query: {query: ''}, place: {place: ''}, indoor: {indoor: false}, adult: {parentMatch: false}, radius: {radius: 0}}[kind] || {[kind]: ''};
      return C.filter({...f, ...change}, filterContext()).length;
    };
    return [...(f.query.trim() ? [{key: 'query', label: t('empty.search', {q: f.query.trim()})}] : []), ...activeFilters()].map(way => ({...way, n: without(way.key)})).filter(way => way.n).sort((a, b) => b.n - a.n).slice(0, 3);
  }
  // Nothing found for "today", "this weekend" or "next 7 days": what the same day filter finds without the other filters (with the child's
  // age if that still finds something, else without it), so that the visitor is offered a way on instead of a dead end.
  function whenAlternative() {
    const only = {...K.defaultFilters(), when: state.f.when}, context = {view: 'catalog', near: state.near};
    const withAge = Number.isFinite(age()) ? C.filter(only, {...context, age: age()}).length : 0;
    return withAge ? {n: withAge, when: state.f.when, keepsAge: true} : {n: C.filter(only, {...context, age: null}).length, when: state.f.when, keepsAge: false};
  }
  function pendingChangeCount() { return store.personal.favorites.filter(id => C.byId.has(id) && P.changes(C.byId.get(id), store.personal.tracked[id]).length).length; }

  /* ---------- map (Leaflet is loaded only when the map is opened) ---------- */
  let mapLibs = null;
  function loadMapLibs() {
    if (W.L && W.L.markerClusterGroup) return Promise.resolve();
    mapLibs ||= new Promise((resolve, reject) => {
      for (const href of ['assets/leaflet.css', 'assets/MarkerCluster.css']) { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; document.head.append(link); }
      const load = src => new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.append(s); });
      load('assets/leaflet.js').then(() => load('assets/leaflet.markercluster.js')).then(resolve, error => { mapLibs = null; reject(error); });
    });
    return mapLibs;
  }
  function mountMap(list) {
    const token = renderToken;
    loadMapLibs().then(() => { if (token === renderToken && $('#places-map')) disposeMap = W.MinitandemMap.mount($('#places-map'), list.map(state.view === 'map' ? V.mapItem : V.shown), t); })
      .catch(() => { const note = $('#map-error'); if (note) note.hidden = false; });
  }

  // From the count above the map to the list of cards without a point, and back. Nothing is drawn again, so filters and the map stay.
  function mapJump(button, toList) {
    const shell = button.closest('.map-shell'), list = $('.map-missing', shell);
    if (toList) list.open = true;
    const target = toList ? $('summary', list) : $('.map-jump', shell);
    target.focus({preventScroll: true});
    (toList ? target : shell).scrollIntoView({block: 'start', behavior: W.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  }

  /* ---------- the Daycare tab ---------- */
  function loadChildcare() {
    if (CH.loaded || childcare.status === 'loading' || childcare.status === 'failed') return;
    childcare.status = 'loading';
    const script = document.createElement('script');
    script.src = 'data-childcare.js';
    script.onload = () => {
      if (W.CHILDCARE) { CH = childcareOf(W.CHILDCARE); childcare.status = ''; } else childcare.status = 'failed';
      if (state.view === 'childcare') { buildPanel(); render(); openPendingPlace(); }
    };
    script.onerror = () => { childcare.status = 'failed'; script.remove(); if (state.view === 'childcare') render(); };
    document.head.append(script);
  }
  // The tab's texts in the interface language: loaded once per language; a file that fails is tried again after a language switch.
  function loadChildcareTexts(lang) {
    const texts = childcare.texts;
    if (lang === 'en' || W.MINITANDEM_CHILDCARE_TEXTS?.[lang] || texts.loading === lang || texts.failed.has(lang)) return;
    texts.loading = lang;
    const script = document.createElement('script');
    script.src = `data-childcare-${lang}.js`;
    const done = () => { texts.loading = ''; if (state.view === 'childcare' && I.lang() === lang) refreshCards(); };
    script.onload = () => { if (!W.MINITANDEM_CHILDCARE_TEXTS?.[lang]) texts.failed.add(lang); done(); };
    script.onerror = () => { texts.failed.add(lang); script.remove(); done(); };
    document.head.append(script);
  }
  // The chips of the filters that are on: the child's age and the distance limit (shared with the activity list), then the tab's own.
  function childcareChips() {
    const a0 = age(), out = [];
    if (Number.isFinite(a0)) out.push({key: 'age', label: F.ageLabel(a0)});
    if (state.f.radius && state.near) out.push({key: 'radius', label: t('near.radiusKm', {km: state.f.radius})});
    return out.concat(CH.active(state.cf).map(f => ({key: 'cc:' + f.key, label: CV.filterLabel(f)})));
  }
  let childcareKey = '', childcareGuides = '';
  // The tab in the same frame as the lists: title, search, the two pills (age, and where distances are measured from), count, filter chips,
  // then its own box with the list, the map or the family's applications.
  function renderChildcare() {
    loadChildcare(); loadChildcareTexts(I.lang());
    if (els.panel.dataset.kind !== 'childcare') buildPanel();
    const a0 = age(), view = state.cview, status = CH.loaded ? '' : childcare.status === 'failed' ? 'failed' : 'loading';
    const list = CH.filter(state.cf, {age: a0, near: state.near, radius: state.f.radius}), n = list.length, total = CH.places.length;
    const key = list.map(p => p.id).join('|');
    if (key !== childcareKey) { state.cLimit = PAGE; childcareKey = key; }
    const chips = childcareChips(), af = chips.length, mine = view === 'mine', filtering = !status && !mine;
    document.body.dataset.view = 'childcare';
    markTab('childcare'); els.todayBox.hidden = true; els.todayBox.innerHTML = ''; panelTitles(false);
    els.viewTitle.textContent = t('view.childcare'); els.viewTitle.hidden = false;
    els.viewLead.textContent = CH.loaded ? t('childcare.lead', {date: F.dateLabel(CH.checkedOn())}) : ''; els.viewLead.hidden = !CH.loaded;
    // The guides under the introduction: written again only when their words change (a language switch), so an open list stays open.
    const guides = CV.guides(); if (guides !== childcareGuides) { els.viewGuides.innerHTML = guides; childcareGuides = guides; } els.viewGuides.hidden = !CH.loaded;
    els.viewParts.innerHTML = CH.loaded ? CV.parts(view) : ''; els.viewParts.hidden = !CH.loaded;
    $('label[for="q"]').textContent = t('childcare.search.label'); els.q.placeholder = t('childcare.search.placeholder');
    if (els.q.value !== state.cf.query) els.q.value = state.cf.query;
    els.qClear.hidden = !state.cf.query; $('.search').hidden = !filtering; els.fbar.hidden = !filtering;
    els.fpAgeV.textContent = F.ageLabel(a0); els.fpAge.classList.toggle('on', Number.isFinite(a0));
    els.fpPlace.dataset.open = 'near'; $('small', els.fpPlace).textContent = t('childcare.pill.near'); $('small', els.fpAge).textContent = t('pill.age'); els.fpMore.dataset.n = '';
    els.fpPlaceV.textContent = !state.near ? t('childcare.nearNone') : state.near.kind === 'town' ? state.near.name : t('childcare.nearLocation');
    els.fpPlace.classList.toggle('on', Boolean(state.near));
    els.fpMore.classList.toggle('on', af > 0); els.fpMore.setAttribute('aria-label', af ? t('filters.buttonActive', {n: af}) : t('filters.button'));
    const applications = Object.keys(store.childcare.applications).filter(id => CH.byId.has(id)).length;
    els.count.innerHTML = status ? '' : mine ? `<b>${applications}</b> ${esc(t('childcare.mine.count', {n: applications}))}`
      : n === total && !CH.anyFilter(state.cf) && !af ? `<b>${n}</b> ${esc(t('childcare.count', {n}))}` : `<b>${n}</b> ${esc(t('childcare.countOf', {n: total, total}))}`;
    els.barR.hidden = !filtering; els.nearOpen.hidden = Boolean(state.near) || view === 'map';
    // The line of chips shows only while a filter is on: this tab has no rainy-day switch to offer.
    els.fchips.hidden = !filtering || !(af || CH.anyFilter(state.cf)); els.resetTop.hidden = !(af || CH.anyFilter(state.cf));
    els.fcount.textContent = af ? t('filters.active', {n: af}) : ''; els.fcount.hidden = !af;
    els.fchipList.innerHTML = CV.filterChips(chips); els.fquick.innerHTML = '';
    els.sheetDone.textContent = n ? t('childcare.filters.show', {n}) : t('childcare.filters.none'); els.sheetDone.dataset.undo = ''; els.sheetNote.hidden = true;
    els.countNote.hidden = true; els.themeNote.hidden = true; els.meetNote.hidden = true; els.whenNote.hidden = true; els.timeNote.hidden = true;
    // In German or French: said once at the top while some texts of the places are English (all of them until translations exist).
    const covered = status || I.lang() === 'en' ? null : CH.coverage();
    els.contentNote.hidden = !covered || covered.translated === covered.total;
    els.contentNote.textContent = els.contentNote.hidden ? '' : t(covered.translated ? 'childcare.englishSome' : 'childcare.english');
    els.nearNote.hidden = !state.near || !filtering || !n;
    els.nearText.textContent = !state.near ? '' : state.near.kind === 'town' ? t('near.listFromTown', {town: state.near.name}) : t('near.listFromLocation');
    for (const el of [els.listhead, els.list, els.mapBox, els.weekBox, els.empty, els.more, els.viewTools, els.savedBox, els.updates, els.searchOpen, els.period, els.unconfirmed]) el.hidden = true;
    for (const el of [els.list, els.mapBox, els.weekBox, els.savedBox, els.viewTools, els.updates, els.unconfirmed]) el.innerHTML = '';
    els.endnav.hidden = view !== 'list' || !n || Boolean(status); els.endNote.hidden = false; els.endNote.textContent = t('childcare.end', {shown: Math.min(state.cLimit, n), n});
    els.childcareBox.hidden = false; setHtml(els.childcareBox, CV.box(list, {view, limit: state.cLimit, status}));
    syncPanel();
    if (view === 'map' && n && !status) mountChildcareMap(list);
  }
  function mountChildcareMap(list) {
    const token = renderToken, words = (key, params) => t(key === 'map.cluster' ? 'childcare.map.cluster' : key, params);
    loadMapLibs().then(() => { if (token === renderToken && $('#places-map')) disposeMap = W.MinitandemMap.mount($('#places-map'), list.map(CH.mapItem), words, {openKey: 'place'}); })
      .catch(() => { const note = $('#map-error'); if (note) note.hidden = false; });
  }
  // A place's page in the card dialog. Asked for by the address before the places are loaded, it opens once they are.
  function openPlace(id, push = true) {
    if (!CH.loaded) { state.pendingPlace = id; return; }
    const p = CH.byId.get(id); if (!p) return;
    if (!els.detail.open) { state.opener = document.activeElement; state.returnPlace = id; state.returnId = null; }
    if (push) setHash(id, !state.placeId && !state.openId);
    state.placeId = id; state.openId = null;
    setHtml(els.detail, CV.detail(p));
    if (!els.detail.open) els.detail.showModal();
    $('.d-body', els.detail).scrollTop = 0;
  }
  function openPendingPlace() { const id = state.pendingPlace; state.pendingPlace = ''; if (id && state.view === 'childcare') openPlace(id, false); }
  // My application at the open place: a status, two dates and a note, saved in this browser at each change (store.js).
  function setApplication(id, patch) {
    const applications = store.childcare.applications, next = {...(applications[id] || CHM.emptyApplication()), ...patch};
    if (CHM.isEmptyApplication(next)) delete applications[id]; else applications[id] = next;
    const saved = store.saveChildcare();
    const hint = $('#cc-renewal'); if (hint) hint.textContent = CV.renewal(id);
    return saved;
  }
  function chooseCommune(select) {
    store.childcare.commune = select.value;
    if (!store.saveChildcare()) toast(t('storage.failed'));
    const rules = $('#cc-rules'); if (rules) rules.innerHTML = CV.rules();
    const hint = $('#cc-renewal'); if (hint && state.placeId) hint.textContent = CV.renewal(state.placeId);
    const id = select.id; render(); if (id === 'cc-commune-mine') $('#cc-commune-mine')?.focus();
  }

  /* ---------- filter panel ---------- */
  function syncPanel() {
    const f = state.f, a0 = age(), panel = els.panel;
    const ageIn = $('#age', panel); if (!ageIn) return;
    if (document.activeElement !== ageIn) ageIn.value = P.ageYear(a0) ?? '';
    for (const b of $$('.chip.age', panel)) b.setAttribute('aria-pressed', String(P.ageYear(a0) === Number(b.dataset.age)));
    // Under 3 years the completed months can be said as well; without them the whole year counts.
    const months = $('#ageMonths', panel), year = P.ageYear(a0), offered = year !== null && year < P.MONTHS_UNTIL_AGE;
    $('#ageMonthsRow', panel).hidden = !offered;
    if (offered && months.dataset.year !== String(year)) {
      months.innerHTML = `<option value="">${esc(t('filter.ageMonthsAny'))}</option>` + Array.from({length: 12}, (_, i) => year * 12 + i).map(n => `<option value="${n}">${esc(F.ageExact(n))}</option>`).join('');
      months.dataset.year = String(year);
    }
    if (offered) months.value = String(P.ageMonths(a0) ?? '');
    const town = $('#nearTown', panel), note = $('#nearState', panel);
    if (document.activeElement !== town) town.value = state.near?.kind === 'town' ? state.near.name : '';
    note.textContent = state.nearStatus === 'locating' ? t('near.locating') : state.nearStatus === 'failed' ? t('near.failed')
      : !state.near ? '' : state.near.kind === 'town' ? t('near.fromTown', {town: state.near.name}) : t('near.fromLocation');
    note.classList.toggle('err', state.nearStatus === 'failed');
    $('#nearGeo', panel).disabled = state.nearStatus === 'locating';
    $('#nearClear', panel).hidden = !state.near;
    const radius = $('#nearRadius', panel); radius.disabled = !state.near; radius.value = String(state.near ? (state.view === 'today' ? state.dayRadius : state.f.radius) : 0);
    if (panel.dataset.kind === 'childcare') {
      const cf = state.cf, sets = {type: cf.types, subsidy: cf.subsidy, lang: cf.languages, approach: cf.approaches};
      for (const b of $$('.chip[data-ckind]', panel)) b.setAttribute('aria-pressed', String(Boolean(sets[b.dataset.ckind]?.has(b.dataset.val))));
      $('#ccOpens', panel).value = cf.opensBy; $('#ccCloses', panel).value = cf.closesAfter;
      return;
    }
    $('#unkRow', panel).hidden = !Number.isFinite(a0);
    $('#unk', panel).setAttribute('aria-checked', String(state.view === 'today' ? !state.dayStrict : f.includeUnknownAge));
    $('#place', panel).value = f.place;
    const sets = {cat: f.categories, fmt: f.formats, kind: f.kinds, animal: f.animals, lang: f.languages, day: f.days, need: f.needs};
    const counts = ['catalog', 'map'].includes(state.view) ? C.facetCounts(f, filterContext(), lastItems) : null;
    for (const b of $$('.chip[data-kind]', panel)) {
      const kind = b.dataset.kind, val = b.dataset.val;
      let on = false;
      if (sets[kind]) on = sets[kind].has(kind === 'day' ? Number(val) : val);
      else if (kind === 'when') on = f.when === val;
      else if (kind === 'preset') on = f.preset === val;
      else if (kind === 'price') on = f.price === val;
      else if (kind === 'status') on = f.status === val;
      else if (kind === 'indoor') on = f.indoor;
      b.setAttribute('aria-pressed', String(on));
      // In the list and on the map the numbers follow the other conditions; elsewhere they are those of the whole catalogue, as the panel was built.
      const group = {cat: 'category', fmt: 'format', kind: 'kind', animal: 'animal'}[kind], num = group ? $('.num', b) : null;
      if (num) { num.dataset.total ??= num.textContent; num.textContent = counts ? counts[group][val] : num.dataset.total; }
    }
    const own = f.time.startsWith('from:'), from = $('#timeFrom', panel);
    $('#timeRow', panel).hidden = !K.TIME_VIEWS.includes(state.view);
    $('#timeSel', panel).value = own ? 'from' : f.time;
    $('#timeFromRow', panel).hidden = !own;
    // No hidden time of one's own is kept once it is off; a field being typed in is left alone.
    if (!own || document.activeElement !== from) from.value = own ? f.time.slice(5) : '';
    $('#adult', panel).setAttribute('aria-checked', String(f.parentMatch));
    $('#sort option[value="near"]', panel).disabled = !state.near;
    $('#sort', panel).value = f.sort;
    syncScreens(counts);
  }
  /* ---------- the screens of the List's filters ---------- */
  // In the List the panel opens on a first screen (views.js filterHome) that leads to the groups, a few at a time; the other views show all
  // the groups as before. A screen only shows and hides groups of the one panel: every choice is the same filter, wherever it is made.
  const SCREENS = {age: ['g-age'], place: ['g-place', 'g-near'], things: ['g-kind', 'g-animal', 'g-cat', 'g-fmt'], language: ['g-lang'],
    extra: ['g-when', 'g-days', 'g-book', 'g-cond', 'g-adult', 'g-price', 'g-status', 'g-sort']};
  const THINGS = {cat: 'category', fmt: 'format', kind: 'kind', animal: 'animal'};
  // The phone's sheet only: the desktop column has room for every group at once and keeps them all in view.
  const screened = () => state.view === 'catalog' && els.panel.dataset.kind === 'activities' && !wide.matches;
  function screenTitle(screen) {
    return screen === 'age' ? t('filter.age') : screen === 'place' ? t('fscreen.place') : screen === 'things' ? t('fscreen.things')
      : screen === 'language' ? t('filter.language') : screen === 'extra' ? t('fscreen.extra') : t('filters.title');
  }
  // A filter that is on and the screen where it is changed; the first screen shows its own buttons pressed, so they are not repeated in a line.
  const screenOf = key => { const kind = key.split(':')[0]; return kind === 'age' ? 'age' : kind === 'place' || kind === 'radius' ? 'place' : THINGS[kind] ? 'things' : kind === 'lang' ? 'language' : 'extra'; };
  const onHome = key => key === 'time' || key === 'fmt:meet' ||key === 'indoor' || (key === 'preset' && state.f.preset === 'walkin') || (key === 'price' && state.f.price === 'free') || (key === 'when' && K.DAY_WHEN.includes(state.f.when));
  function homePressed(kind, val) {
    const f = state.f;
    return kind === 'when' ? f.when === val : kind === 'fmt' ? f.formats.has(val) : kind === 'preset' ? f.preset === val : kind === 'price' ? f.price === val : kind === 'indoor' ? f.indoor : false;
  }
  function syncScreens(counts) {
    const panel = els.panel, home = $('#fhome', panel); if (!home) return;
    const on = screened(), screen = on && SCREENS[state.fscreen] ? state.fscreen : 'home';
    if (!on) state.fempty = false;
    // Read before anything here is moved or hidden: once its control is hidden, the focus may no longer be there to read.
    const held = panel.contains(document.activeElement) ? document.activeElement : null;
    // The one time control: under the day buttons of the phone's first screen, else at the end of the "When" group.
    const time = $('#timeRow', panel), dayNote = $('#fDayNote', home), whenGroup = $('#g-when', panel);
    if (on && time.previousElementSibling !== dayNote) dayNote.after(time);
    else if (!on && time.parentElement !== whenGroup) whenGroup.append(time);
    // The way back and the first screen come first in the panel, before the distances, so that the reading and Tab order is the order shown.
    const back = $('#fBack', panel);
    if (panel.firstElementChild !== back) { panel.prepend(home); panel.prepend(back); }
    home.hidden = !on || screen !== 'home';
    back.hidden = !on || screen === 'home';
    for (const h of $$('.ask', panel)) h.hidden = on;
    for (const g of $$('.group', panel)) if (g.parentElement === panel) g.hidden = on && !(SCREENS[screen] || []).includes(g.id);
    // What is chosen behind each way on, in the words of its chips; nothing chosen leaves the line empty (Plus de filtres keeps its hint).
    const sums = {age: [], place: [], things: [], language: [], extra: []};
    for (const filter of activeFilters()) if (!onHome(filter.key)) sums[screenOf(filter.key)].push(filter.label);
    if (state.near?.kind === 'town' && !state.f.place) sums.place.push(state.near.name);
    if (state.f.sort !== 'default') sums.extra.push(t('sort.' + state.f.sort));
    for (const small of $$('[data-sum]', home)) small.textContent = sums[small.dataset.sum].join(' · ');
    for (const b of $$('[data-fkind]', home)) b.setAttribute('aria-pressed', String(homePressed(b.dataset.fkind, b.dataset.fval)));
    $('#fDayNote', home).hidden = !K.DAY_WHEN.includes(state.f.when);
    $('#fNear', home).hidden = !(compactList() && timed() && !state.near);
    // A choice with a button on the first screen is not offered twice. A day, booking or price that is on stays among its alternatives,
    // which would replace it; "indoors" has none. The meet-ups chip stays with its numbers.
    for (const b of $$('[data-fkind]', home)) {
      const {fkind, fval} = b.dataset, chip = fkind !== 'fmt' && $(`.chip[data-kind="${fkind}"][data-val="${fval}"]`, panel);
      if (!chip) continue;
      chip.hidden = on && (fkind === 'indoor' || chip.getAttribute('aria-pressed') !== 'true');
    }
    // Activities and places: a choice that lists nothing with the other filters is folded away, unless it is chosen; one button unfolds them.
    let zeros = 0;
    for (const id of SCREENS.things) {
      const g = $('#' + id, panel); if (!g) continue;
      for (const b of $$('.chip[data-kind]', g)) {
        const zero = Boolean(counts) && $('.num', b)?.textContent.trim() === '0' && b.getAttribute('aria-pressed') !== 'true';
        if (zero) zeros++;
        b.hidden = on && screen === 'things' && zero && !state.fempty;
      }
      if (on && screen === 'things' && !$$('.chip[data-kind]', g).some(b => !b.hidden)) g.hidden = true;
    }
    const row = $('#fEmptyRow', panel), toggle = $('#fEmpty', panel);
    row.hidden = !on || screen !== 'things' || !zeros;
    toggle.setAttribute('aria-expanded', String(state.fempty));
    toggle.textContent = state.fempty ? t('fscreen.emptyHide') : t('fscreen.emptyShow', {n: zeros});
    // Only a focused control that is now hidden, itself or with its group, hands the focus on, once everything is shown or hidden: to the
    // first button left beside it, else to the way back (on the first screen, its first link).
    if (on && held?.closest('[hidden]')) {
      const beside = held.closest('.chips'), next = beside && $$('button', beside).find(b => !b.closest('[hidden]'));
      (next || (back.hidden ? $('[data-fscreen]', home) : back)).focus({preventScroll: true});
    }
  }
  // Moves to a screen; the focus goes to the way back, or from it to the way on that was taken. The scroll starts at the top of the screen.
  function filterScreen(screen) {
    const from = state.fscreen;
    state.fscreen = SCREENS[screen] ? screen : 'home'; state.fempty = false;
    panelTitles(false); syncPanel();
    els.sheetBody.scrollTop = 0;
    if (state.fscreen === 'home') $(`[data-fscreen="${from}"]`, els.panel)?.focus({preventScroll: true});
    else $('#fBack', els.panel).focus({preventScroll: true});
  }
  // Native dialog cancellation covers Escape even when the focus is in the header or footer.
  // The second Escape closes the sheet normally, including with a fixed clock.
  els.sheet.addEventListener('cancel', e => {
    if (!screened() || state.fscreen === 'home') return;
    e.preventDefault(); filterScreen('home');
  });
  function togglePanelValue(kind, val) {
    const f = state.f, toggle = (set, v) => set.has(v) ? set.delete(v) : set.add(v);
    if (kind === 'cat') toggle(f.categories, val); else if (kind === 'fmt') toggle(f.formats, val); else if (kind === 'kind') toggle(f.kinds, val); else if (kind === 'animal') toggle(f.animals, val); else if (kind === 'lang') toggle(f.languages, val);
    else if (kind === 'day') toggle(f.days, Number(val)); else if (kind === 'need') toggle(f.needs, val);
    else if (kind === 'when') f.when = f.when === val ? '' : val;
    else if (kind === 'preset') f.preset = f.preset === val ? '' : val;
    else if (kind === 'price') f.price = f.price === val ? '' : val;
    else if (kind === 'status') f.status = f.status === val ? '' : val;
    else if (kind === 'indoor') f.indoor = !f.indoor;
    state.limit = PAGE; render();
  }
  // The quick conditions of the list; a button that is no longer offered changes nothing.
  function quickFilter(key) {
    const f = state.f; if (!C.quickFilters(f).includes(key)) return;
    if (key === 'indoor') f.indoor = true; else if (key === 'fmt:meet') f.formats.add('meet'); else f.preset = 'walkin';
    state.limit = PAGE; render(); $(`[data-remove="${key === 'preset:walkin' ? 'preset' : key}"]`, els.fchips)?.focus({preventScroll: true});
  }
  function setTime(value) {
    state.f.time = value; state.limit = PAGE; render();
  }
  function setAge(n) {
    if (n === store.personal.age) return;
    store.personal.age = n;
    if (!store.persist()) toast(t('storage.failed'));
    state.limit = PAGE; render();
  }
  function wirePanel() {
    const panel = els.panel;
    panel.addEventListener('input', e => {
      if (e.target.id !== 'age') return;
      const hint = $('#ageHint', panel), v = e.target.value.trim();
      if (v === '') { hint.textContent = hint.dataset.text; hint.classList.remove('err'); setAge(null); }
      else if (/^[0-6]$/.test(v)) { hint.textContent = hint.dataset.text; hint.classList.remove('err'); setAge(Number(v)); }
      else { hint.textContent = t('filter.ageError'); hint.classList.add('err'); }
    });
    panel.addEventListener('change', e => {
      if (e.target.id === 'age') { const hint = $('#ageHint', panel); hint.textContent = hint.dataset.text; hint.classList.remove('err'); syncPanel(); }
      else if (e.target.id === 'ageMonths') setAge(e.target.value === '' ? P.ageYear(age()) : P.ageOfMonths(Number(e.target.value)));
      else if (e.target.id === 'place') { state.f.place = e.target.value; if (state.f.place && state.f.radius) { state.f.radius = 0; toast(t('near.radiusCleared')); } state.limit = PAGE; render(); }
      // A start time of one's own begins at 15:00; a clock field left empty gets the time in use back (focusout, below).
      else if (e.target.id === 'timeSel') setTime(e.target.value === 'from' ? 'from:' + ($('#timeFrom', panel).value || '15:00') : e.target.value);
      else if (e.target.id === 'timeFrom') { if (K.timeWindow('from:' + e.target.value)) setTime('from:' + e.target.value); }
      else if (e.target.id === 'nearRadius') setRadius(Number(e.target.value));
      else if (e.target.id === 'sort') { state.f.sort = e.target.value; render(); }
      else if (e.target.id === 'nearTown') chooseTown(e.target.value);
      else if (e.target.id === 'ccOpens' || e.target.id === 'ccCloses') { CH.toggle(state.cf, e.target.id === 'ccOpens' ? 'opens' : 'closes', e.target.value); state.cLimit = PAGE; render(); }
    });
    // The clock field never stays empty or half typed while another time filters.
    panel.addEventListener('focusout', e => {
      if (e.target.id === 'timeFrom' && state.f.time.startsWith('from:')) e.target.value = state.f.time.slice(5);
    });
    panel.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.fscreen) filterScreen(b.dataset.fscreen);
      else if (b.id === 'fBack') filterScreen('home');
      else if (b.id === 'fNear') { filterScreen('place'); $('#nearGeo', panel).focus(); }
      else if (b.dataset.fkind) togglePanelValue(b.dataset.fkind, b.dataset.fval);
      else if (b.id === 'fEmpty') { state.fempty = !state.fempty; syncPanel(); }
      else if (b.dataset.age !== undefined) { const n = Number(b.dataset.age); $('#ageHint', panel).classList.remove('err'); setAge(P.ageYear(age()) === n ? null : n); }
      else if (b.dataset.kind) togglePanelValue(b.dataset.kind, b.dataset.val);
      else if (b.dataset.ckind) { CH.toggle(state.cf, b.dataset.ckind, b.dataset.val); state.cLimit = PAGE; render(); }
      else if (b.id === 'unk') { if (state.view === 'today') state.dayStrict = !state.dayStrict; else state.f.includeUnknownAge = !state.f.includeUnknownAge; render(); }
      else if (b.id === 'adult') { state.f.parentMatch = !state.f.parentMatch; render(); }
      else if (b.id === 'nearGeo') locate();
      else if (b.id === 'nearClear') { store.saveNear(''); setNear(null); $('#nearGeo', panel).focus(); }
    });
  }
  /* ---------- distances from a point the visitor sets ---------- */
  // A chosen town is remembered in this browser. The browser's location is asked for once per press, coarse, and kept only in this
  // page's memory: it is never stored, never put in the address and never sent anywhere. Setting a point sorts nearest first.
  // A distance limit and a district or town do not stack silently: setting a limit removes the district or town (and says so); choosing
  // a district or town removes the limit. The limit shows as a chip that removes it.
  function setRadius(km) {
    if (state.view === 'today') { state.dayRadius = K.RADIUS_KEYS.includes(km) && state.near ? km : 0; render(); return; }
    state.f.radius = K.RADIUS_KEYS.includes(km) && state.near ? km : 0;
    if (state.f.radius && state.f.place) { state.f.place = ''; toast(t('near.placeCleared')); }
    state.limit = PAGE; render();
  }
  function setNear(near) {
    state.near = near; state.nearStatus = ''; if (!near) state.dayRadius = 0;
    if (near) state.f.sort = 'near'; else { if (state.f.sort === 'near') state.f.sort = 'default'; state.f.radius = 0; }
    state.limit = PAGE; render();
  }
  function chooseTown(name) {
    const centre = name ? C.townCentre(name) : null;
    store.saveNear(centre ? name : '');
    if (centre) setNear({kind: 'town', name, lat: centre.lat, lon: centre.lon});
    else if (state.near?.kind === 'town') setNear(null);
  }
  function locate() {
    const failed = () => { state.nearStatus = 'failed'; syncPanel(); $('#nearTown', els.panel)?.focus(); };
    if (!navigator.geolocation) { failed(); return; }
    state.nearStatus = 'locating'; syncPanel();
    // A position or a refusal that arrives after a town was chosen (or the distances were turned off) meanwhile is ignored.
    navigator.geolocation.getCurrentPosition(position => { if (state.nearStatus !== 'locating') return; store.saveNear(''); setNear({kind: 'geo', lat: position.coords.latitude, lon: position.coords.longitude}); },
      () => { if (state.nearStatus === 'locating') failed(); }, {enableHighAccuracy: false, timeout: 20000, maximumAge: 600000});
  }
  function placePanel() {
    if (wide.matches) { if (els.sheet.open) els.sheet.close(); els.colBody.appendChild(els.panel); }
    else els.sheetBody.appendChild(els.panel);
  }
  // Moving between the sheet and the column changes whether the List's filters are shown in screens; each width starts on the first one.
  function widthChanged() {
    placePanel();
    state.fscreen = 'home'; state.fempty = false;
    if (state.view === 'catalog' && els.panel.dataset.kind === 'activities') { panelTitles(false); syncPanel(); }
    // The List's head differs between the widths.
    if (state.view === 'catalog') render();
  }
  function openSheet(which) {
    if (wide.matches) return;
    // In the List the age and the place open on their own screen, Filters and the rest on the first one.
    if (screened()) { state.fscreen = which === 'age' ? 'age' : which === 'place' || which === 'near' ? 'place' : 'home'; state.fempty = false; panelTitles(false); syncPanel(); }
    els.sheet.showModal();
    const body = els.sheetBody, g = {age: $('#g-age'), place: $('#g-place'), near: $('#g-near')}[which] || null;
    body.scrollTop = 0;
    if (g && (!screened() || which === 'place')) body.scrollTop = g.getBoundingClientRect().top - body.getBoundingClientRect().top - 20;
  }
  // "Near me" and "Change": the distance controls at the top of the filters, in the sheet on a phone, in the left column on a wide screen.
  function openNear() {
    if (!wide.matches) { openSheet('near'); return; }
    els.colBody.closest('.col').scrollTop = 0;
    $('#nearGeo', els.panel).focus();
  }
  function toFilters() {
    const reduce = W.matchMedia('(prefers-reduced-motion: reduce)').matches, compact = compactList();
    W.scrollTo({top: Math.max(0, $(compact ? '.bar' : '.search').getBoundingClientRect().top + W.pageYOffset - 12), behavior: reduce ? 'auto' : 'smooth'});
    (compact ? els.fsumEdit : els.fpAge).focus({preventScroll: true});
  }
  // Reset in the Daycare tab clears its own filters and the distance limit; in the lists, every filter. Both forget the child's age.
  function reset() {
    if (state.view === 'childcare') { state.cf = CHM.defaultFilters(); state.f.radius = 0; state.cLimit = PAGE; } else state.f = K.defaultFilters();
    state.limit = PAGE;
    store.personal.age = null; if (!store.persist()) toast(t('storage.failed'));
    els.q.value = ''; render();
  }

  /* ---------- card page ---------- */
  // date: the day of the row or pick it is opened from, for the forecast; '' (a direct link, the map) is the card's next session or today.
  function openDetail(id, push = true, date = '') {
    const a = C.byId.get(id); if (!a) return;
    if (!els.detail.open) { state.opener = document.activeElement; state.returnId = id; state.returnPlace = null; state.returnPick = null; }
    if (push) setHash(id, !state.openId);
    if (state.openId !== id) state.travel = null;
    state.openId = id; state.placeId = null; state.openDate = date;
    askWeather();
    setHtml(els.detail, detailHtml(a));
    askWeather(els.detail);
    if (!els.detail.open) els.detail.showModal();
    $('.d-body', els.detail).scrollTop = 0;
  }
  // One step back per close: Chromium can send the dialog two cancel events for one Escape (seen with a date field in focus), and a second
  // step back would leave the view as well.
  let goingBack = false;
  function closeDetail() {
    if (history.state?.minitandemDetail) { if (!goingBack) { goingBack = true; history.back(); } return; }
    state.openId = null; state.placeId = null; setHash(); els.detail.close();
  }
  els.detail.addEventListener('cancel', e => { e.preventDefault(); closeDetail(); });
  // The focus goes back to the row the card or place was opened from.
  let closedAt = 0;
  function restoreFocus() {
    const restored = (state.returnPick && state.view === 'today' && $(`#todayBox [data-pick="${CSS.escape(state.returnPick)}"]`)) ||
      (state.returnId && $(`#list [data-id="${CSS.escape(state.returnId)}"], #unconfirmed [data-id="${CSS.escape(state.returnId)}"]`)) ||
      (state.returnPlace && $$(`#childcareBox [data-place="${CSS.escape(state.returnPlace)}"]`).find(el => el.getClientRects().length));
    (restored || (state.opener?.isConnected ? state.opener : els.results)).focus({preventScroll: true});
  }
  els.detail.addEventListener('close', () => {
    state.openId = null; state.placeId = null; render(); closedAt = Date.now();
    // After whatever closed the dialog has finished: Chromium fires 'close' inside dialog.close(), so the hashchange handler that
    // called it renders the list again afterwards and would drop the focus from the row it replaces.
    queueMicrotask(restoreFocus);
  });

  /* ---------- dialogs ---------- */
  let utilityRebuild = null;
  function utility(dialog, rebuild = null) {
    utilityRebuild = rebuild;
    els.utilityTitle.textContent = dialog.title; setHtml(els.utilityBody, dialog.body);
    if (!els.utility.open) els.utility.showModal();
    $('.sheet-body', els.utility).scrollTop = 0;
  }
  els.utility.addEventListener('close', () => { utilityRebuild = null; });
  for (const dialog of [els.detail, els.utility, els.sheet]) dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { if (dialog === els.detail) closeDetail(); else dialog.close(); }
  });
  function download(file) {
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file.text], {type: file.type}));
    const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function copy(text, done = t('toast.copied')) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { utility(V.copyFallback(text)); $('.copy-fallback')?.select(); }
  }
  const errorText = error => error?.code && t('error.' + error.code) !== 'error.' + error.code ? t('error.' + error.code) : (error?.message || t('error.generic'));

  /* ---------- records: favourites, notes, visits ---------- */
  function toggleSave(id) {
    const focused = document.activeElement?.dataset.save === id;
    const p = store.personal;
    if (p.favorites.includes(id)) p.favorites = p.favorites.filter(x => x !== id);
    else { p.favorites.push(id); p.tracked[id] = P.snapshot(C.byId.get(id), C.today()); }
    if (!store.persist()) toast(t('storage.failed'));
    render();
    if (state.openId === id) $('#detail-save').innerHTML = V.saveButton(C.byId.get(id));
    if (focused) (document.querySelector(`${state.openId ? '#detail-save' : '#list'} [data-save="${CSS.escape(id)}"]`) || els.results).focus({preventScroll: true});
  }
  let editingVisit = null;
  function editVisit(activity, id = null, eventIndex = null, quick = false, weekly = null) {
    const a = C.byId.get(activity); if (!a) return;
    const event = Number.isInteger(eventIndex) ? a.events[eventIndex] : null;
    if (eventIndex !== null && (!event || !C.inFuture(event) || C.isArchive(a))) { toast(t('visit.changed')); return; }
    const plan = event ? P.sessionPlan(a, event) : weekly ? {activity, date: weekly.planDay, time: weekly.planTime} : {activity};
    if ((event || weekly) && !id) id = P.plannedVisitId(store.personal.visits, plan);
    if (!id && Object.keys(store.personal.visits).length >= P.maxVisits) { toast(t('visit.limit')); return; }
    const key = id || 'v-' + crypto.randomUUID();
    const draft = store.personal.visits[key] || P.validateVisits({[key]: plan}, C.byId)[key];
    if (quick && !id && event && draft.time && draft.eventVenue && P.visitPlace(a, event.date).open !== 'byDate') {
      store.personal.visits[key] = draft;
      finishVisit(activity, draft);
      return;
    }
    editingVisit = {id: key, activity, baseline: structuredClone(draft), isNew: !store.personal.visits[key]};
    utility(V.visitForm(a, draft, !!id), () => editVisit(activity, id, eventIndex, false, weekly));
  }
  function saveVisit(form) {
    if (!editingVisit) return;
    const {id, activity, baseline} = editingVisit;
    const values = Object.fromEntries(new FormData(form));
    if ((values.date && !P.validDate(values.date)) || (values.time && !P.validTime(values.time))) { toast(t('visit.invalid')); return; }
    for (let i = 0; i < 20; i++) values['pack' + i] = values.bring.split('\n')[i] === baseline.bring.split('\n')[i] && values['pack' + i] === 'on';
    const moved = values.date !== baseline.date || values.time !== baseline.time;
    const draft = P.validateVisits({[id]: {...baseline, ...values, activity}}, C.byId);
    // Choosing another date explicitly replaces the old session. Editing a note never does.
    if (moved && typeof baseline.eventVenue === 'string') {
      const card = C.byId.get(activity), matches = card.events.filter(e => e.date === values.date && (e.start || '') === values.time);
      Object.assign(draft[id], matches.length === 1 ? P.sessionPlan(card, matches[0]) : {eventVenue: null, eventEnd: ''});
    }
    const p = store.personal;
    if (draft[id].booking !== 'cancelled' && P.plannedVisitId(p.visits, draft[id], id)) { toast(t('visit.duplicate')); return; }
    p.visits = P.mergeVisits(p.visits, draft, editingVisit.isNew ? {} : {[id]: baseline});
    if (editingVisit.isNew && !p.favorites.includes(activity)) { p.favorites.push(activity); p.tracked[activity] = P.snapshot(C.byId.get(activity), C.today()); }
    finishVisit(activity, p.visits[id]);
  }
  function finishVisit(activity, visit) {
    const saved = store.persist();
    state.outingDate = visit.date && visit.booking !== 'cancelled' ? visit.date : nextOuting();
    editingVisit = null;
    if (els.utility.open) els.utility.close();
    if (state.view === 'today') {
      // Keep the expanded lists, scroll position and keyboard focus on the same session.
      markTab('today');
      for (const button of $$('.plan-event', els.todayBox)) {
        if (button.dataset.plan !== activity) continue;
        const item = button.parentElement, focused = button === document.activeElement;
        button.outerHTML = button.dataset.planDay ? V.weeklyPlanButton(C.byId.get(activity), button.dataset.planDay, button.dataset.planTime) : V.planEventButton(C.byId.get(activity), Number(button.dataset.planEvent));
        if (focused) item.querySelector('.plan-event')?.focus({preventScroll: true});
      }
    } else render();
    if (state.openId === activity) { const box = $('#detail .visit-plans'); if (box) box.outerHTML = V.visitPlans(C.byId.get(activity)); }
    toast(t(saved ? 'visit.saved' : 'visit.savedMemory'));
  }
  function chosenPlan() {
    const ids = $$('[name="plan-visit"]:checked').map(el => el.value);
    return X.plan({type: 'vmeste-plan', version: 1, visits: Object.fromEntries(ids.filter(id => store.personal.visits[id]).map(id => [id, store.personal.visits[id]]))}, C.byId);
  }
  function exportPlan(calendar) {
    try { const plan = chosenPlan(); download(calendar ? EX.planFile(plan) : EX.planJson(plan)); toast(t('plan.prepared')); } catch (error) { toast(errorText(error)); }
  }
  function updateFamilyPrice() {
    const input = $('#family-adults'), total = $('#family-total');
    if (!state.openId || !input || !total) return;
    const ages = $$('#family-children .family-child-age').map(field => field.value.trim() === '' ? NaN : Number(field.value));
    const result = P.familyPrice(C.byId.get(state.openId), ages, Number(input.value));
    total.textContent = result ? 'CHF ' + F.amount(result.total) : t('cost.invalid');
    $('#family-breakdown').textContent = result ? t('cost.breakdown', {adults: F.amount(result.adultTotal), children: result.childTotals.map(F.amount).join(' + ')}) : '';
  }

  /* ---------- optional family service ---------- */
  const syncLabel = code => {
    els.syncState.hidden = !code; els.syncState.textContent = code ? t('sync.' + code) : '';
  };
  let syncLast = '';
  sync = W.MinitandemSync.create({store, onStatus: code => { syncLast = code; syncLabel(code); },
    onConflict: remote => utility(V.conflict(remote), () => utility(V.conflict(remote))),
    onApplied: () => { render(); if (state.openId) setHtml(els.detail, detailHtml(C.byId.get(state.openId))); },
    onCorrectionsSent: n => toast(t('sync.correctionsSent', {n}))});
  function submitReport(form) {
    const a = C.byId.get(form.dataset.id), message = $('#report-text').value.trim();
    if (!message) { $('#report-text').setCustomValidity(t('report.required')); $('#report-text').reportValidity(); return; }
    try {
      const report = X.report({type: 'vmeste-correction', version: 1, activity: a.id, topic: $('#report-topic').value, message, source: $('#report-source').value.trim(), date: C.today()}, C.byId);
      if (sync.config) {
        const queue = store.pendingCorrections();
        if (queue.length >= 20) throw Object.assign(Error('Queue full'), {code: 'report.queueFull'});
        queue.push(report); store.setPendingCorrections(queue); els.utility.close(); toast(t('report.queued')); sync.flushCorrections();
      } else { download(EX.correctionFile(report)); toast(t('report.prepared')); }
    } catch (error) { toast(errorText(error)); }
  }

  /* ---------- events ---------- */
  function switchView(view) {
    if (state.view === view) return;
    state.view = view; state.limit = PAGE; state.fscreen = 'home'; state.fempty = false; state.searchOpen = state.unknownOpen = false; setHash(null, true); render(); W.scrollTo(0, 0);
  }
  const actions = {
    'copy-link': () => copy(location.href),
    'when-only': () => { const alt = whenAlternative(); state.f = {...K.defaultFilters(), when: state.f.when, sort: state.f.sort}; state.limit = PAGE; if (!alt.keepsAge && Number.isFinite(age())) setAge(null); else render(); },
    // The phone's share sheet with the card's name, next date (or its schedule), price and a link that opens it in this language.
    'share-card': async () => {
      const a = V.shown(C.byId.get(state.openId)); if (!a) return;
      const upcoming = C.upcoming(a), url = location.origin + location.pathname + (I.lang() === 'en' ? '' : '?lang=' + I.lang()) + V.hashFor(a.id, 'catalog');
      const text = [a.name, upcoming.length ? F.nextText(a, upcoming, []) : V.hoursLine(a), F.priceShort(a)].filter(Boolean).join('\n');
      if (navigator.share) { try { await navigator.share({title: a.name, text, url}); return; } catch (error) { if (error?.name === 'AbortError') return; } }
      await copy(text + '\n' + url, t('share.cardCopied'));
    },
    'copy-questions': () => { const a = V.shown(C.byId.get(state.openId)); copy([a.name, t('card.toConfirm') + F.colon(), ...(a.research?.remaining || []).map(q => '- ' + q)].join('\n\n')); },
    'report-change': () => { const a = C.byId.get(state.openId); if (a) utility(V.report(a, !!sync.config)); },
    'more': () => { const firstNew = state.limit; state.limit += PAGE; render(); $$('#list .row')[firstNew]?.focus(); },
    'open-updates': () => { switchView('saved'); $('#saved-changes')?.focus(); },
    'backup-export': () => { download(EX.backupFile(store.personal, store.childcare)); toast(t('toast.backupExported')); },
    'cc-more': () => { const firstNew = state.cLimit; state.cLimit += PAGE; render(); $$('#childcareBox .row')[firstNew]?.focus(); },
    'cc-retry': () => { childcare.status = 'idle'; render(); },
    'backup-import': () => els.importFile.click(),
    'csv': () => { download(EX.csvFile(lastItems.length ? lastItems : items(), a => C.statusOf(a, age()))); toast(t('toast.csvExported')); },
    'offline-addresses': () => { const list = store.personal.favorites.map(id => C.byId.get(id)).filter(Boolean); if (list.length) { download(EX.addressesFile(list)); toast(t('toast.addressesExported')); } },
    'share-list': () => utility(V.shareList(), () => utility(V.shareList())),
    'share-send': () => sendShare(true), 'share-copy': () => sendShare(false),
    // The calendar subscription (views.js calendarDialog): the Saved view's list, or the one card that is open.
    'calendar-subscribe': () => { feedFor = {ids: V.calendarIds(), saved: true}; utility(V.calendarDialog(feedFor.ids)); },
    'calendar-card': () => { const a = C.byId.get(state.openId); if (!a) return; feedFor = {ids: [a.id], saved: false}; utility(V.calendarDialog(feedFor.ids, false)); },
    // The link itself goes on to the calendar; the list it named is remembered, so the Saved view can say when it has changed since.
    'calendar-opened': () => subscribed(),
    'calendar-copy': () => { const url = $('[data-action="calendar-copy"]')?.dataset.feed; if (!url) return; subscribed(); copy(url); },
    'save-shared': () => { const p = store.personal; for (const id of state.sharedIds) if (!p.favorites.includes(id)) { p.favorites.push(id); p.tracked[id] = P.snapshot(C.byId.get(id), C.today()); } const saved = store.persist(); render(); toast(t(saved ? 'shared.saved' : 'shared.savedMemory')); },
    'plan-exchange': () => utility(V.planExchange()),
    'plan-import': () => els.planImportFile.click(),
    'plan-download': () => exportPlan(false), 'plan-calendar': () => exportPlan(true),
    'pilot-summary': () => utility(V.pilot()),
    'pilot-download': () => { download(EX.pilotFile(X.metrics(store.personal.visits))); toast(t('toast.pilotExported')); },
    'sync-now': () => sync.retry(),
    'sync-disconnect': () => { sync.disconnect(); els.utility.close(); toast(t('sync.disconnected')); },
    'sync-use-remote': () => sync.takeRemote().then(r => { if (r === 'applied') els.utility.close(); }).catch(error => toast(syncError(error))),
    'sync-use-local': () => sync.keepLocal().then(r => { if (r === 'applied') els.utility.close(); }).catch(error => toast(syncError(error))),
    'theme-only': () => { const theme = themeOffer(); if (!theme) return; state.f = {...state.f, query: '', [theme.name]: new Set([theme.value])}; els.q.value = ''; state.limit = PAGE; render(); $(`[data-remove="${theme.key}"]`, els.fchips)?.focus({preventScroll: true}); },
    'meet-ask': () => { state.f.preset = 'bookask'; state.limit = PAGE; render(); $('[data-remove="preset"]', els.fchips)?.focus({preventScroll: true}); },
    'clear-time': () => { setTime(''); els.results.focus({preventScroll: true}); },
    'include-unknown': () =>{ state.f.includeUnknownAge = true; render(); },
    'add-child': () => {
      const host = $('#family-children'); if (!host || host.children.length >= 6) return;
      host.insertAdjacentHTML('beforeend', `<label class="costl">${esc(t('cost.childAge'))}<input class="field short family-child-age" type="number" min="0" max="15" step="0.5" value=""></label>`);
      host.lastElementChild.querySelector('input').focus(); updateFamilyPrice();
    }
  };
  let feedFor = null;
  function subscribed() {
    if (!feedFor?.saved) return;
    store.saveCalendar(feedFor.ids);
    // The list now matches the subscription: the note goes; the buttons stay, so the focus can return to the one that opened the dialog.
    els.viewTools.querySelector('.feed-changed')?.remove();
  }
  const syncError = error => error.status === 401 ? t('sync.badKey') : t('sync.offline');
  async function sendShare(native) {
    const ids = $$('[name="share-place"]:checked').map(el => el.value);
    if (!ids.length || ids.length > 50) { toast(t('share.choose')); return; }
    const url = P.shareURL(location.href, ids, C.byId);
    if (native && navigator.share) { try { await navigator.share({title: t('share.shareTitle'), url}); } catch (error) { if (error.name !== 'AbortError') await copy(url); } }
    else await copy(url);
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('button, a');
    if (!el) return;
    const d = el.dataset;
    if (d.lang) { switchLanguage(d.lang); return; }
    if (d.mapMissing !== undefined || d.mapBack !== undefined) { mapJump(el, d.mapMissing !== undefined); return; }
    // The name at the top starts over: the start screen on the current day, no filters.
    if (el.id === 'brand') { e.preventDefault(); state.f = K.defaultFilters(); state.view = 'today'; state.todayDate = ''; state.dayMeet = state.dayFree = state.dayStrict = false; state.dayRadius = 0; state.mapDate = ''; state.dayOpen = {}; setHash(null, true); render(); W.scrollTo(0, 0); return; }
    if (P.validDate(d.visitDay)) {
      state.outingDate = d.visitDay; render(); $(`[data-visit-day="${d.visitDay}"]`)?.focus({preventScroll: true}); return;
    }
    if (['places', 'next'].includes(d.jump)) {
      const target = document.getElementById('day-' + d.jump);
      target?.focus({preventScroll: true}); target?.scrollIntoView({block: 'start'}); return;
    }
    if (d.dayRestore !== undefined) {
      state.dayFree = false; state.dayOpen = {}; render();
      $('#day-places')?.focus(); return;
    }
    if (['dayMeet', 'dayFree', 'dayStrict'].includes(d.dayFilter)) {
      state[d.dayFilter] = !state[d.dayFilter]; state.dayOpen = {}; render();
      $('#todayBox [data-day-filter="' + d.dayFilter + '"]')?.focus({preventScroll: true}); return;
    }
    if (d.dayMore) {
      const key = d.dayMore, expanded = state.dayOpen[key] === todayDate();
      const before = $$('#rows-' + key + ' .pick').length;
      state.dayOpen[key] = expanded ? '' : todayDate(); render();
      (expanded ? $('#day-' + key) : $$('#rows-' + key + ' .pick')[before])?.focus(); return;
    }
    if (d.pickDay) { chooseDay(d.pickDay, Boolean(el.closest('.t-days'))); return; }
    if (d.weekDay) { weekAt(d.weekDay); return; }
    if (d.advice !== undefined) { showAdvice(d.advice, d.adviceDate || ''); return; }
    if (d.today === 'age') { openAge(); return; }
    if (d.today === 'near') { openNear(); return; }
    if (el.hasAttribute('data-reset')) {
      // A reset from the results starts the List over. Inside a group keep the open controls in reach.
      if (el === els.resetTop && screened()) { state.fscreen = 'home'; state.fempty = false; }
      reset();
      if (el === els.resetTop && state.view === 'catalog') (wide.matches ? els.q : els.fsumEdit).focus({preventScroll: true});
      return;
    }
    // A place of the Daycare tab (a row, a map popup, the list of applications); a row opened in a new tab keeps its link.
    if (d.place) { if (el.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return; e.preventDefault(); if (els.utility.open) els.utility.close(); openPlace(d.place); return; }
    if (d.cview) { state.cview = CHM.VIEW_KEYS.includes(d.cview) ? d.cview : 'list'; state.cLimit = PAGE; setHash(null, true); render(); $(`[data-cview="${state.cview}"]`)?.focus(); return; }
    if (d.view) { if (els.utility.open) els.utility.close(); if (els.detail.open) els.detail.close(); switchView(d.view); return; }
    if (d.venue && C.venues.some(v => v.id === d.venue)) { state.venueId = d.venue; state.view = 'venue'; setHash(null, true); if (els.detail.open) els.detail.close(); render(); W.scrollTo(0, 0); return; }
    if (d.plan) { editVisit(d.plan, null, el.hasAttribute('data-plan-event') ? Number(d.planEvent) : null, el.classList.contains('plan-event'), d.planDay ? d : null); return; }
    if (d.cancelVisit !== undefined && editingVisit && !editingVisit.isNew) {
      const visit = store.personal.visits[editingVisit.id];
      if (visit) { visit.booking = 'cancelled'; finishVisit(visit.activity, visit); }
      return;
    }
    if (d.editVisit && store.personal.visits[d.editVisit]) { editVisit(store.personal.visits[d.editVisit].activity, d.editVisit); return; }
    if (d.ack && C.byId.has(d.ack)) { store.personal.tracked[d.ack] = P.snapshot(C.byId.get(d.ack), C.today()); store.persist(); render(); $('#saved-changes')?.focus(); return; }
    if (d.ics) { download(EX.eventFile(d.ics, Number(d.event))); return; }
    if (d.open) { if (els.utility.open) els.utility.close(); openDetail(d.open, true, el.closest('.day-map') ? todayDate() : el.closest('.outing-item') ? state.outingDate : ''); return; }
    if (d.save) { toggleSave(d.save); return; }
    if (el.hasAttribute('data-close')) { closeDetail(); return; }
    if (el.hasAttribute('data-close-utility')) { els.utility.close(); return; }
    // The focus stays on the condition: from its quick button to the chip that removes it, and back where the list offers it again.
    if (d.remove !== undefined) {
      const key = d.remove === 'preset' ? 'preset:' + state.f.preset : d.remove; removeFilter(d.remove);
      const back = state.view === 'catalog' && $(`[data-quick="${key}"]`, els.fchips);
      // The first of these that is on the screen: a button of the other layout cannot take the focus.
      ([back, ...$$('#fchipList button', els.fchips), els.fsumEdit, ...$$('button', els.fchips)].find(node => node && node.getClientRects().length) || els.results).focus({preventScroll: true}); return;
    }
    if (d.quick) { quickFilter(d.quick); return; }
    if (d.jump) { const h = document.getElementById('wd-' + d.jump); if (h) { h.scrollIntoView({block: 'start', behavior: W.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); h.focus({preventScroll: true}); } return; }
    if (d.action && actions[d.action]) { actions[d.action](); return; }
    if (el.id === 'openAbout') { utility(V.about(), () => utility(V.about())); return; }
    if (el.id === 'openData') { utility(dataDialog(), () => utility(dataDialog())); return; }
  });
  const dataDialog = () => V.data(sync.config, store.personal.favorites.length > 0, store.storageAvailable);
  els.unconfirmed.addEventListener('toggle', e => {
    const box = e.target, body = $('.list', box); if (!box.isConnected || !body) return;
    state.unknownOpen = box.open;
    if (box.open && !body.innerHTML) body.innerHTML = V.unconfirmedRows(C.timeUnknownCards(state.f, filterContext()));
  }, true);
  for (const box of [els.list, els.weekBox, els.unconfirmed]) box.addEventListener('click', e => {
    const a = e.target.closest('a.row'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault(); openDetail(a.dataset.id, true, a.closest('.wday')?.querySelector('h3')?.id.slice(3) || '');
  });
  // A pick of the start screen opens the card like a row; closing it returns the focus to the same pick.
  els.todayBox.addEventListener('click', e => {
    const a = e.target.closest('a[data-id]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault(); const opening = !els.detail.open; openDetail(a.dataset.id, true, a.dataset.date || ''); if (opening) state.returnPick = a.dataset.pick || null;
  });
  // The map is opt-in. It uses the same complete set as the places section,
  // without taking the catalogue's hidden filters or plotting town centres.
  els.todayBox.addEventListener('toggle', e => {
    const box = e.target;
    if (!box.isConnected || !box.dataset.placeMap) return;
    state.mapDate = box.open ? box.dataset.placeMap : '';
    if (box.open && !box.querySelector('.map-shell')) {
      box.insertAdjacentHTML('beforeend', V.mapBox(dayPlaces)); mountMap(dayPlaces);
    } else if (!box.open) {
      if (disposeMap) { disposeMap(); disposeMap = null; }
      box.querySelector('.map-shell')?.remove();
    }
  }, true);
  // The note on holidays stays open while its day is chosen (another language, a saved card), and is closed on another day.
  els.todayBox.addEventListener('toggle', e => { const day = e.target.dataset?.notice; if (day && e.target.isConnected) state.noticeOpen = e.target.open ? day : ''; }, true);
  // A phone's menu bar covers the bottom of the screen: an element that gets the focus under it is scrolled above it (WCAG 2.4.11), where
  // the browser's own scroll-padding (styles.css) has not done so already. Only focus the visitor can see moving (the keyboard): a tap that
  // focuses a whole section (Safari focuses the nearest focusable box, not the button) must not scroll the page under the finger. The top
  // of the element never leaves the screen for it.
  document.addEventListener('focusin', e => {
    const el = e.target, bar = $('.tabs');
    if (wide.matches || !(el instanceof Element) || el.closest('dialog, .tabs') || !bar || getComputedStyle(bar).position !== 'fixed') return;
    let visible = true; try { visible = el.matches(':focus-visible'); } catch {}
    if (!visible) return;
    const top = bar.getBoundingClientRect().top, box = el.getBoundingClientRect();
    if (box.bottom > top - 4) W.scrollBy(0, Math.max(0, Math.min(box.bottom - top + 12, box.top - 8)));
  });
  // A folded list of the week view (a day's regular groups or its places) is built when it is opened and dropped when it is closed;
  // the week view is rebuilt on every change and keeps what is unfolded.
  els.weekBox.addEventListener('toggle', e => {
    const box = e.target, day = box.dataset?.day, kind = box.dataset?.kind; if (!day || !kind) return;
    const key = day + '|' + kind, body = $('.wfold-body', box);
    if (box.open) { state.weekOpen.add(key); const d = lastDays.find(x => x.date === day); if (d && body && !body.innerHTML) body.innerHTML = V.weekGroup(d, kind); }
    else { state.weekOpen.delete(key); if (body) body.innerHTML = ''; }
  }, true);
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset?.planChoice) { state[el.dataset.planChoice === 'stay' ? 'stay' : 'travel'] = Number(el.value) || null; paintWeather(); return; }
    if (el.id === 'outing-date' && P.validDate(el.value)) { state.outingDate = el.value; render(); }
    else if (el.id === 'plan-status') { state.f.planStatus = el.value; render(); }
    else if (el.id === 'family-adults' || el.matches?.('.family-child-age')) updateFamilyPrice();
    else if (el.id === 'personal-status' && state.openId) { store.personal.statuses[state.openId] = el.value; store.persist(); render(); }
    else if (el.id === 'detail-origin') { store.personal.origin = store.cleanOrigin(el.value); el.value = store.personal.origin; toast(t(store.persist() ? 'data.startSaved' : 'storage.failed')); }
    else if (el.matches?.('[data-commune-select]')) chooseCommune(el);
    else if (['cc-status', 'cc-registered', 'cc-renew'].includes(el.id) && state.placeId) {
      const field = {'cc-status': 'status', 'cc-registered': 'registered', 'cc-renew': 'renewBy'}[el.id];
      if (field !== 'status' && el.value && !P.validDate(el.value)) { toast(t('childcare.mine.invalidDate')); return; }
      if (!setApplication(state.placeId, {[field]: el.value})) toast(t('storage.failed'));
      render();
    }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.id === 'personal-note' && state.openId) { store.personal.notes[state.openId] = el.value; const saved = store.persist(); $('#note-state').textContent = t(saved ? 'mine.saved' : 'mine.notSaved'); }
    else if (el.id === 'cc-note' && state.placeId) { const saved = setApplication(state.placeId, {note: el.value.slice(0, 2000)}); $('#cc-note-state').textContent = t(saved ? 'childcare.mine.saved' : 'mine.notSaved'); }
    else if (el.id === 'family-adults' || el.matches?.('.family-child-age')) updateFamilyPrice();
    else if (el.id === 'report-text') el.setCustomValidity('');
  });
  document.addEventListener('submit', e => {
    const form = e.target;
    if (form.id === 'visit-form') { e.preventDefault(); saveVisit(form); }
    else if (form.id === 'change-report') { e.preventDefault(); submitReport(form); }
    else if (form.id === 'sync-form') {
      e.preventDefault();
      try { sync.connect($('#sync-url').value, $('#sync-key').value); els.utility.close(); } catch (error) { toast(errorText(error)); }
    }
  });
  // The place of the visit form belongs to the date and time it opened with; for others only what holds on any day is said.
  els.utility.addEventListener('input', e => {
    const line = $('#visit-place');
    if (!line || !editingVisit || !['date', 'time'].includes(e.target.name)) return;
    const {date, time} = editingVisit.baseline, fields = e.target.form.elements;
    line.textContent = fields.date.value === date && fields.time.value === time ? line.dataset.opened : line.dataset.any;
  });
  els.panel.addEventListener('submit', e => e.preventDefault());
  // The search field serves the Daycare tab too, with its own words.
  els.q.addEventListener('input', e => { if (state.view === 'childcare') { state.cf.query = e.target.value; state.cLimit = PAGE; } else { state.f.query = e.target.value; state.limit = PAGE; } render(); });
  els.qClear.addEventListener('click', () => { els.q.value = ''; if (state.view === 'childcare') state.cf.query = ''; else state.f.query = ''; state.limit = PAGE; render(); els.q.focus(); });
  els.searchOpen.addEventListener('click', () => showSearch(true));
  els.searchClose.addEventListener('click', () => showSearch(false));
  els.q.addEventListener('keydown', e => { if (e.key === 'Escape' && compactList()) { e.preventDefault(); showSearch(false); } });
  // WebKit does not focus a pressed button: focused here, so that closing the sheet returns to it.
  // The slider picture opens the same sheet for a tap; for the keyboard and a screen reader the pencil is the one button.
  for (const b of [els.fsumEdit, $('#fsumIco')]) b.addEventListener('click', () => { els.fsumEdit.focus({preventScroll: true}); openSheet('more'); });
  els.moreBtn.addEventListener('click', actions.more);
  els.toFilters.addEventListener('click', toFilters);
  for (const b of [els.nearOpen, $('#nearChange')]) b.addEventListener('click', openNear);
  $('#nearOff').addEventListener('click', () => { store.saveNear(''); setNear(null); (els.nearOpen.hidden ? els.results : els.nearOpen).focus({preventScroll: true}); });
  for (const b of $$('.fp')) b.addEventListener('click', () => openSheet(b.dataset.open));
  els.sheetClose.addEventListener('click', () => els.sheet.close());
  els.sheetDone.addEventListener('click', () => { if (els.sheetDone.dataset.undo === 'when' && state.view === 'catalog') removeFilter('when'); els.sheet.close(); W.scrollTo({top: 0}); });
  if (wide.addEventListener) wide.addEventListener('change', widthChanged); else wide.addListener(widthChanged);

  /* ---------- importing files ---------- */
  els.importFile.addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      if (file.size > 10e6) throw Object.assign(Error('File too large'), {code: 'file.tooLarge'});
      const raw = JSON.parse(await file.text());
      const imported = store.validateBackup(raw, store.personal.origin);
      // The Daycare applications travel beside the family record in the same file; an older file has none.
      const childcareFile = raw?.childcare === undefined ? null : store.validateChildcare(raw.childcare);
      if (new Set([...Object.keys(store.personal.visits), ...Object.keys(imported.visits)]).size > P.maxVisits) throw P.fail('visits.merge', 'More than 200 visits after merging.');
      utility(V.importConfirm(imported, childcareFile));
      $('#confirm-import').addEventListener('click', () => {
        const p = store.personal;
        store.personal = {...p, favorites: [...new Set([...p.favorites, ...imported.favorites])], notes: {...p.notes, ...imported.notes}, statuses: {...p.statuses, ...imported.statuses}, visits: {...p.visits, ...imported.visits}, tracked: {...p.tracked, ...imported.tracked}, age: imported.age, origin: imported.origin};
        const saved = store.persist(imported), savedChildcare = childcareFile ? store.saveChildcare(childcareFile) : true;
        els.utility.close(); render(); toast(t(saved && savedChildcare ? 'import.done' : 'import.memory'));
      });
    } catch (error) { toast(error instanceof SyntaxError ? t('import.unreadable') : errorText(error)); }
  });
  els.planImportFile.addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      if (file.size > 250000) throw Object.assign(Error('File too large'), {code: 'file.planTooLarge'});
      const preview = X.planSummary(JSON.parse(await file.text()), C.byId, store.personal.visits);
      utility(V.planImportConfirm(preview));
      $('#confirm-plan-import').addEventListener('click', () => {
        try {
          const {clean} = X.planSummary(preview.clean, C.byId, store.personal.visits), p = store.personal;
          for (const [id, v] of Object.entries(clean.visits)) { p.visits[id] = {...(p.visits[id] || P.validateVisits({[id]: v}, C.byId)[id]), ...v}; if (!p.favorites.includes(v.activity)) p.favorites.push(v.activity); }
          const saved = store.persist(); els.utility.close(); state.view = 'saved'; setHash(null, true); render(); toast(t(saved ? 'planImport.done' : 'planImport.memory'));
        } catch (error) { toast(errorText(error)); }
      });
    } catch (error) { toast(error instanceof SyntaxError ? t('planImport.unreadable') : errorText(error)); }
  });

  /* ---------- history, other tabs, start ---------- */
  W.addEventListener('hashchange', () => {
    goingBack = false;
    const h = readHash();
    if (h.view && h.view !== state.view) state.searchOpen = state.unknownOpen = false;
    state.view = h.view || state.view; state.venueId = h.venueId; state.sharedIds = h.sharedIds; state.cview = h.cview;
    if (h.place && h.view === 'childcare') openPlace(h.place, false); else if (h.activity) openDetail(h.activity, false); else if (els.detail.open) els.detail.close();
    render();
    // A dialog Chromium closed itself just before this step back (a second Escape it does not let the page cancel) lost the focus to this render.
    if (!els.detail.open && Date.now() - closedAt < 1000 && document.activeElement === document.body) restoreFocus();
  });
  W.addEventListener('storage', e => {
    // Daycare applications changed in another tab: the lists follow; an open place's application too, unless it is being edited here.
    if (e.key === store.KEYS.childcare && store.storageAvailable) {
      try { store.reloadChildcare(); } catch { toast(t('storage.otherTab')); return; }
      render();
      const box = $('#cc-mine');
      if (box && state.placeId && CH.byId.has(state.placeId) && !box.contains(document.activeElement)) box.replaceWith(parsed(CV.applicationBox(CH.byId.get(state.placeId))));
      const rules = $('#cc-rules'), select = $('#cc-commune');
      if (rules && select && document.activeElement !== select) { select.value = store.childcare.commune; rules.innerHTML = CV.rules(); }
      return;
    }
    if (e.key !== store.KEYS.family || !store.storageAvailable) return;
    try {
      const id = state.openId, noteBefore = id ? store.personal.notes[id] : undefined;
      store.reload(); render();
      if (!id) return;
      const a = C.byId.get(id), note = $('#personal-note');
      updateFamilyPrice();
      const fit = $('#detail-age-fit'); if (fit) fit.outerHTML = V.ageFitNote(a) || '<span id="detail-age-fit"></span>';
      $('#detail-save').innerHTML = V.saveButton(a);
      const plans = $('#detail .visit-plans'); if (plans) plans.outerHTML = V.visitPlans(a);
      if (note && store.personal.notes[id] !== noteBefore && document.activeElement !== note) { note.value = store.personal.notes[id] || ''; toast(t('mine.updatedElsewhere')); }
      const sel = $('#personal-status'); if (sel) sel.value = store.personal.statuses[id] || '';
    } catch { toast(t('storage.otherTab')); }
  });
  W.addEventListener('online', () => { sync.now(); if (cardText.failed.has(cardText.lang)) { cardText.triedAt = 0; retryCardText(); } });
  // Back on a page left open overnight: the start screen moves to the new day (its seven days are counted from today).
  let shownDay = C.today(), shownMinute = Math.floor(Date.now() / 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    sync.now();
    const minute = Math.floor(Date.now() / 60000);
    if (C.today() !== shownDay || minute !== shownMinute) {
      shownDay = C.today(); shownMinute = minute;
      if (['today', 'catalog', 'week'].includes(state.view) && !document.querySelector('dialog[open]')) render();
    }
    freshWeather();
  });
  // A page left open: what has become too old disappears, and a newer forecast is asked for, only while the page is looked at.
  function freshWeather() {
    if (document.hidden || !weather.enabled() || !document.querySelector('[data-wx]')) return;
    paintWeather(); askWeather(); askWeather(els.detail.open ? els.detail : els.todayBox);
  }
  setInterval(freshWeather, 10 * 60000);

  cardLanguage(I.lang());
  // The variant of the category icons (category-icons.js, VARIANT) for styles.css.
  document.body.dataset.icons = W.MinitandemCategoryIcons?.VARIANT || 'E';
  applyStatic(); buildPanel(); wirePanel();
  if (store.storageAvailable && store.personal.favorites.some(id => !store.personal.tracked[id])) store.persist();
  // The footer stays out of the page until the list is there (styles.css), so the list never pushes it down.
  try { render(); } finally { document.body.classList.add('ready'); }
  if (first.activity) openDetail(first.activity, false);
  else if (first.place && state.view === 'childcare') openPlace(first.place, false);
  if (!store.storageAvailable) setTimeout(() => toast(t('storage.unavailable')), 100);
  sync.init();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) W.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
})();
