/* School holidays and public holidays of canton Fribourg, copied by hand from the canton's own pages (fr.ch). Every date, the line it comes
   from and the date it was read are in docs/holidays-sources.md; a date that could not be confirmed there is left out. The week view and the
   day filters mark these days (catalogue.js holidaysOn, holidayMark), and only between coversFrom and coversUntil: outside that span nothing is
   known, and the interface says that holidays are not taken into account. maintain.mjs warns 60 days before coversUntil and fails after it.

   School: the canton has three school calendars. 'majority' holds for every commune except those of the Murten/Morat and Kerzers regions,
   which have calendars of their own; schoolCalendars names their communes as the canton lists them. A period is {from, to, key, calendars},
   both days included; a period of one day (from === to) is a day without school that is not a public holiday everywhere.
   Public holidays: the canton's list differs between its Catholic and its reformed part, and the reformed part is a list of communes
   (reformedPart). scope 'canton': on both lists; 'catholic': on the Catholic list only, so not in the reformed communes; 'reformed': on the
   reformed list only (in the Catholic part such a day is a working day on which many employers give the day off).
   aliases: the other spelling of a listed name ('Murten/Morat' is one commune; 'Ried b. Kerzers' is written 'Ried bei Kerzers' on the public
   holiday list), so that a card's town is matched exactly. A locality inside a listed commune that is not itself listed is not matched. */
window.MINITANDEM_HOLIDAYS = Object.freeze({
  checked: '2026-12-03',
  coversFrom: '2026-09-01',
  coversUntil: '2027-12-31',
  sources: Object.freeze({
    school: Object.freeze(['https://www.fr.ch/dfac/vacances-scolaires', 'https://www.fr.ch/de/bkad/schulferien']),
    schoolFiles: Object.freeze(['https://www.fr.ch/document/508696', 'https://www.fr.ch/document/508646', 'https://www.fr.ch/document/513541',
      'https://www.fr.ch/document/508701', 'https://www.fr.ch/document/508656', 'https://www.fr.ch/document/513546', 'https://www.fr.ch/document/574841']),
    publicHolidays: Object.freeze(['https://www.fr.ch/travail-et-entreprises/employes/jours-feries', 'https://www.fr.ch/de/arbeit-und-unternehmen/arbeitnehmer/feiertage',
      'https://www.fr.ch/document/545641', 'https://www.fr.ch/de/document/545641'])
  }),
  schoolCalendars: Object.freeze({
    murten: Object.freeze(['Mont-Vully', 'Murten/Morat', 'Galmiz', 'Courgevaux', 'Greng', 'Meyriez', 'Muntelier', 'Cressier', 'Gempenach']),
    kerzers: Object.freeze(['Kerzers', 'Fräschels', 'Ried b. Kerzers'])
  }),
  reformedPart: Object.freeze({
    communes: Object.freeze(['Courgevaux', 'Fräschels', 'Greng', 'Kerzers', 'Meyriez', 'Muntelier', 'Murten', 'Ried bei Kerzers', 'Ulmiz', 'Mont-Vully']),
    // "die Orte Flamatt und Sensebrügg der Gemeinde Wünnewil-Flamatt": two localities, not the whole commune.
    localities: Object.freeze(['Flamatt', 'Sensebrügg'])
  }),
  aliases: Object.freeze({'Murten/Morat': Object.freeze(['Murten', 'Morat']), 'Murten': Object.freeze(['Morat']), 'Ried b. Kerzers': Object.freeze(['Ried bei Kerzers'])}),
  school: Object.freeze([
    {from: '2026-10-12', to: '2026-10-23', key: 'autumn', calendars: ['majority', 'murten', 'kerzers']},
    {from: '2026-12-21', to: '2027-01-01', key: 'christmas', calendars: ['majority', 'murten', 'kerzers']},
    {from: '2027-02-08', to: '2027-02-12', key: 'carnival', calendars: ['majority', 'murten']},
    {from: '2027-02-22', to: '2027-02-26', key: 'carnival', calendars: ['kerzers']},
    {from: '2027-03-26', to: '2027-04-09', key: 'easter', calendars: ['majority', 'murten']},
    {from: '2027-03-26', to: '2027-04-16', key: 'easter', calendars: ['kerzers']},
    {from: '2027-05-07', to: '2027-05-07', key: 'ascensionBridge', calendars: ['majority', 'murten', 'kerzers']},
    {from: '2027-05-17', to: '2027-05-17', key: 'whitMonday', calendars: ['majority', 'murten', 'kerzers']},
    {from: '2027-05-28', to: '2027-05-28', key: 'afterCorpusChristi', calendars: ['kerzers']},
    {from: '2027-06-23', to: '2027-06-23', key: 'afterSolemnity', calendars: ['murten']},
    {from: '2027-07-12', to: '2027-08-25', key: 'summer', calendars: ['majority', 'murten']},
    {from: '2027-07-12', to: '2027-08-20', key: 'summer', calendars: ['kerzers']},
    {from: '2027-10-04', to: '2027-10-22', key: 'autumn', calendars: ['kerzers']},
    {from: '2027-10-18', to: '2027-10-29', key: 'autumn', calendars: ['majority', 'murten']},
    {from: '2027-12-20', to: '2027-12-31', key: 'christmas', calendars: ['majority', 'murten', 'kerzers']}
  ].map(p => Object.freeze({...p, calendars: Object.freeze(p.calendars)}))),
  publicHolidays: Object.freeze([
    {date: '2026-11-01', key: 'allSaints', scope: 'catholic'},
    {date: '2026-12-08', key: 'immaculateConception', scope: 'catholic'},
    {date: '2026-12-25', key: 'christmas', scope: 'canton'},
    {date: '2026-12-26', key: 'stStephen', scope: 'reformed'},
    {date: '2027-01-01', key: 'newYear', scope: 'canton'},
    {date: '2027-01-02', key: 'berchtold', scope: 'reformed'},
    {date: '2027-03-26', key: 'goodFriday', scope: 'canton'},
    {date: '2027-03-29', key: 'easterMonday', scope: 'reformed'},
    {date: '2027-05-06', key: 'ascension', scope: 'canton'},
    {date: '2027-05-17', key: 'whitMonday', scope: 'reformed'},
    {date: '2027-05-27', key: 'corpusChristi', scope: 'catholic'},
    {date: '2027-08-01', key: 'nationalDay', scope: 'canton'},
    {date: '2027-08-15', key: 'assumption', scope: 'catholic'},
    {date: '2027-11-01', key: 'allSaints', scope: 'catholic'},
    {date: '2027-12-08', key: 'immaculateConception', scope: 'catholic'},
    {date: '2027-12-25', key: 'christmas', scope: 'canton'},
    {date: '2027-12-26', key: 'stStephen', scope: 'reformed'}
  ].map(Object.freeze))
});
