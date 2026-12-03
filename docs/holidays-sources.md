# School and public holidays of canton Fribourg: sources

The data in `data-holidays.js` comes only from the canton's own site, fr.ch. All pages and files below were read on **3 December 2026**. Commercial holiday sites and encyclopaedias were not used as evidence.

Quotes are verbatim. The school holiday pages are tables: a table row is quoted cell by cell, the cells separated by ` | `. The PDFs are quoted from their text layer, with the space between columns written as ` | `. The ICS calendar files are quoted as lines (an ICS `DTEND` of a whole-day event is the day after the last day).

## Sources

| What | URL | Language |
| --- | --- | --- |
| School holidays, compulsory school, 2026/27 to 2029/30 | https://www.fr.ch/dfac/vacances-scolaires | French |
| The same page in German | https://www.fr.ch/de/bkad/schulferien | German |
| ICS, majority calendar 2026/27 | https://www.fr.ch/document/508696 | French |
| ICS, Murten/Morat calendar 2026/27 | https://www.fr.ch/document/508646 | French |
| ICS, Kerzers calendar 2026/27 | https://www.fr.ch/document/513541 | German |
| ICS, majority calendar 2027/28 | https://www.fr.ch/document/508701 | French |
| ICS, Murten/Morat calendar 2027/28 | https://www.fr.ch/document/508656 | French |
| ICS, Kerzers calendar 2027/28 | https://www.fr.ch/document/513546 | German |
| PDF, Kerzers calendar 2026/27 (bilingual) | https://www.fr.ch/document/574841 | French and German |
| Public holidays (2026 list on the page) | https://www.fr.ch/travail-et-entreprises/employes/jours-feries | French |
| The same page in German | https://www.fr.ch/de/arbeit-und-unternehmen/arbeitnehmer/feiertage | German |
| PDF, public holidays 2027 | https://www.fr.ch/document/545641 | French |
| PDF, public holidays 2027 | https://www.fr.ch/de/document/545641 | German |

The PDF of the majority calendar 2026/27 (https://www.fr.ch/document/574836) has no readable text layer; its dates were taken from the web page and the ICS file instead.

## What the pages say about who each calendar is for

School holidays are not the same in the whole canton. There are three calendars, by commune, not by school language:

- French page: "Calendrier majoritaire : calendrier valable pour toutes les communes du canton, sauf celles de la région de Morat/Murten et de Kerzers."
- "Calendrier de la région de Murten/Morat : Communes de Mont-Vully, Murten/Morat, Galmiz, Courgevaux, Greng, Meyriez, Muntelier, Cressier, Gempenach"
- "Calendrier de la région de Kerzers : Communes de Kerzers, Fräschels, Ried b. Kerzers et communes bernoises Gurbrü, Wileroltigen, Golaten, Ferenbalm"
- German page: "Allgemeiner Kalender: Dieser Kalender gilt für alle Gemeinden des Kantons mit Ausnahme der Gemeinden der Region Murten/Morat und Kerzers."
- "Kalender für die Region Murten/Morat: Gemeinden Mont-Vully, Murten/Morat, Galmiz, Courgevaux, Greng, Meyriez, Muntelier, Cressier, Gempenach"
- "Kalender für die Region Kerzers: Gemeinden Kerzers, Fräschels, Ried b. Kerzers und die Berner Gemeinden Gurbrü, Wileroltigen, Golaten, Ferenbalm"

So the French- and German-speaking schools of the majority calendar have the same dates; the two regions of the See/Lac district named above have calendars of their own (the Murten/Morat region includes French-speaking communes such as Mont-Vully and Courgevaux).

Each school circle also has free days of its own that the canton does not list: "En plus des jours de congé officiels mentionnés dans les calendriers, les cercles scolaires disposent d'un jour de congé supplémentaire par année (deux jours pour la région de Murten/Morat) qu'ils peuvent accorder librement." These are not in the data.

Public holidays differ between the Catholic and the reformed part of the canton, and the reformed part is a list of communes:

- French page: "Les jours fériés sont identiques au dimanche et leur liste varie selon que l'on se trouve dans la partie catholique ou réformée du canton."
- "* Courgevaux, Fräschels, Greng, Kerzers, Meyriez, Muntelier, Murten, Ried bei Kerzers, Ulmiz, Mont-Vully, die Orte Flamatt und Sensebrügg der Gemeinde Wünnewil-Flamatt"
- German page: "Der Kanton Freiburg zählt neun Feiertage. Dabei bestehen Unterschiede zwischen dem katholischen und dem reformierten Kantonsteil (Art. 20a ArG )."
- The 2027 PDFs repeat the same list of communes, ending "… die Orte Flamatt und Sensebrügg der Gemeinde Wünnewil-Flamatt."
- Days on the reformed list only are working days in the Catholic part: "Les jours "chômés" les plus courants dans le canton de Fribourg sont : le lendemain du Nouvel An (2 janvier), le lundi de Pâques, le lundi de Pentecôte et  le lendemain de Noël (26 décembre). Ces jours sont "chômés" dans la partie catholique du canton, mais ils sont fériés dans la partie réformée."

In the data, `scope: 'catholic'` means on the Catholic list only (so not a public holiday in the communes above), `'reformed'` on the reformed list only, `'canton'` on both.

## School holiday periods in the data

Both days are included. "All three" means the majority, Murten/Morat and Kerzers calendars.

| From | To | Key | Calendars | Verbatim source lines |
| --- | --- | --- | --- | --- |
| 2026-10-12 | 2026-10-23 | autumn | all three | FR page, each of the three 2026/27 tables: "Vacances d’automne \| 12 octobre 2026 \| 23 octobre 2026 (inclus)"; DE page: "Herbstferien \| 12. Oktober 2026 \| 23. Oktober 2026 (inklusive)"; ICS 508696: `DTSTART;VALUE=DATE:20261012`, `DTEND;VALUE=DATE:20261024`, "Vacances d'automne" |
| 2026-12-21 | 2027-01-01 | christmas | all three | FR page, each of the three tables: "Vacances de Noël \| 21 décembre 2026 \| 1 janvier 2027 (inclus)"; DE page: "Weihnachtsferien \| 21. Dezember 2026 \| 1. Januar 2027 (inklusive)"; ICS 508696, 508646 and 513541: `20261221` to `20270102`; Kerzers PDF: "21.12-01.01 \| Vacances de Noël \| Weihnachtsferien" |
| 2027-02-08 | 2027-02-12 | carnival | majority, Murten/Morat | FR page, majority and Morat/Murten tables: "Vacances de carnaval \| 8 février 2027 \| 12 février 2027 (inclus)"; DE page: "Fasnachtsferien \| 8. Februar 2027 \| 12. Februar 2027 (inklusive)" |
| 2027-02-22 | 2027-02-26 | carnival | Kerzers | FR page, Kerzers table: "Vacances de carnaval \| 22 février 2027 \| 26 février 2027 (inclus)"; DE page: "Fasnachtsferien \| 22. Februar 2027 \| 26. Februar 2027 (inklusive)"; Kerzers PDF: "22.02-26.02 \| Vacances de carnaval \| Fasnachtsferien" |
| 2027-03-26 | 2027-04-09 | easter | majority, Murten/Morat | FR page, majority and Morat/Murten tables: "Vacances de Pâques \| 26 mars 2027 \| 9 avril 2027 (inclus)"; DE page: "Osterferien \| 26. März 2027 \| 9. April 2027 (inklusive)" |
| 2027-03-26 | 2027-04-16 | easter | Kerzers | FR page, Kerzers table: "Vacances de Pâques \| 26 mars 2027 \| 16 avril 2027 (inclus)"; DE page: "Osterferien \| 26. März 2027 \| 16. April 2027 (inklusive)"; Kerzers PDF: "26.03-16.04 \| Vacances de Pâques \| Osterferien" |
| 2027-05-07 | 2027-05-07 | ascensionBridge | all three | FR page, each table of "Jours fériés scolaires 2026/2027": "Pont de l’Ascension \| 7 mai 2027 \| Vendredi"; DE page: "Brücke Auffahrt \| 7. Mai 2027 \| Freitag" |
| 2027-05-17 | 2027-05-17 | whitMonday | all three | FR page, each table: "Lundi de Pentecôte \| 17 mai 2027 \| Lundi"; DE page: "Pfingstmontag \| 17. Mai 2027 \| Montag" |
| 2027-05-28 | 2027-05-28 | afterCorpusChristi | Kerzers | FR page, Kerzers table: "Jour après la Fête-Dieu \| 28 mai 2027 \| Vendredi"; DE page: "Tag nach Fronleichnam \| 28. Mai 2027 \| Freitag" |
| 2027-06-23 | 2027-06-23 | afterSolemnity | Murten/Morat | FR page, Morat/Murten table: "Jour après la Solennité \| 23 juin 2027 \| Mercredi"; DE page: "Tag nach der Solennität \| 23. Juni 2027 \| Mittwoch" |
| 2027-07-12 | 2027-08-25 | summer | majority, Murten/Morat | FR page: "Dernier jour de classe \| 9 juillet 2027 \| 9 juillet 2027" and, for 2027/28, "Début de l'année scolaire : Je 26. aout 2027" (Murten/Morat: "Début de l'année scolaire : Je 26. août 2027"); DE page: "Beginn des Schuljahres: Donnerstag, 26. August 2027"; ICS 508696, 508646, 508701 and 508656: `DTSTART;VALUE=DATE:20270712`, `DTEND;VALUE=DATE:20270826`, "Vacances d'été" |
| 2027-07-12 | 2027-08-20 | summer | Kerzers | FR page, Kerzers table: "Dernier jour de classe \| 9 juillet 2027 \| 9 juillet 2027"; FR page, Kerzers 2027/28: "Début de l'année scolaire : Lu 23. août 2027"; DE page: "Beginn des Schuljahres: Montag, 23. August 2027"; ICS 513541: `DTSTART;VALUE=DATE:20270712`, `DTEND;VALUE=DATE:20270821`, "Sommerferien" |
| 2027-10-04 | 2027-10-22 | autumn | Kerzers | FR page, Kerzers 2027/28: "Vacances d'automne : du Lu 4. octobre au Ven 22. octobre 2027 (inclus)"; DE page: "Herbstferien: von Montag, 4. Oktober, bis und mit Freitag, 22. Oktober 2027"; ICS 513546: `20271004` to `20271023` |
| 2027-10-18 | 2027-10-29 | autumn | majority, Murten/Morat | FR page, majority and Morat/Murten 2027/28: "Vacances d'automne : du Lu 18. octobre au Ven 29. octobre 2027 (inclus)"; DE page: "Herbstferien: von Montag, 18. Oktober, bis und mit Freitag, 29. Oktober 2027"; ICS 508701 and 508656: `20271018` to `20271030` |
| 2027-12-20 | 2027-12-31 | christmas | all three | FR page, each 2027/28 calendar: "Vacances Noël : du Lu 20. décembre 2027 au Ven 31. décembre 2027 (inclus)"; DE page: "Weihnachtsferien: von Montag, 20. Dezember 2027, bis und mit Freitag, 31. Dezember 2027" (Kerzers: "… 20. Dezember 2027 bis und mit Freitag, 31. Dezember 2027"); ICS 508701, 508656 and 513546: `20271220` to `20280101` |

The school days off that are also public holidays (All Saints, Immaculate Conception, Ascension, Corpus Christi) are not repeated as school periods: the public holiday line covers them.

## Public holidays in the data

The 2026 dates are from the public holiday page (its 2026 list), the 2027 dates from the 2027 PDFs.

| Date | Key | Scope | Verbatim source lines |
| --- | --- | --- | --- |
| 2026-11-01 | allSaints | catholic | FR page, "Partie catholique du canton": "Toussaint - 1er novembre (dimanche)"; DE page, "Katholische Gemeinden des Kantons": "Allerheiligen 1. November (Sonntag)"; not on the reformed list |
| 2026-12-08 | immaculateConception | catholic | FR page: "Immaculée Conception - 8 décembre (mardi)"; DE page: "Maria Empfängnis 8. Dezember (Dienstag)"; not on the reformed list |
| 2026-12-25 | christmas | canton | FR page, both lists: "Noël - 25 décembre (vendredi)"; DE page, both lists: "Weihnachtstag 25. Dezember (Freitag)" |
| 2026-12-26 | stStephen | reformed | FR page, "Partie réformée* du canton": "Saint Étienne - 26 décembre (samedi)"; DE page, "Feiertage - Reformierte Gemeinden des Kantons*": "Stephanstag 26. Dezember (Samstag)" |
| 2027-01-01 | newYear | canton | FR PDF, both lists: "Nouvel-An \| 1er janvier \| vendredi"; DE PDF, both lists: "Neujahrstag \| 1. Januar \| Freitag" |
| 2027-01-02 | berchtold | reformed | FR PDF, "Partie réformée du canton : *": "Lendemain de Nouvel An \| 2 janvier \| samedi"; DE PDF, "Reformierte Gemeinden des Kantons *": "Berchtoldstag \| 2. Januar \| Samstag" |
| 2027-03-26 | goodFriday | canton | FR PDF, both lists: "Vendredi-Saint \| 26 mars \| vendredi"; DE PDF: "Karfreitag \| 26. März \| Freitag" |
| 2027-03-29 | easterMonday | reformed | FR PDF, reformed list: "Lundi de Pâques \| 29 mars \| lundi"; DE PDF: "Ostermontag \| 29. März \| Montag" |
| 2027-05-06 | ascension | canton | FR PDF, both lists: "Ascension \| 6 mai \| jeudi"; DE PDF: "Auffahrt / Christi Himmelfahrt \| 6. Mai \| Donnerstag" |
| 2027-05-17 | whitMonday | reformed | FR PDF, reformed list: "Lundi de Pentecôte \| 17 mai \| lundi"; DE PDF: "Pfingstmontag \| 17. Mai \| Montag" |
| 2027-05-27 | corpusChristi | catholic | FR PDF, "Partie catholique du canton :": "Fête-Dieu \| 27 mai \| jeudi"; DE PDF, "Katholische Gemeinden des Kantons": "Fronleichnam \| 27. Mai \| Donnerstag" |
| 2027-08-01 | nationalDay | canton | FR PDF, both lists: "Fête Nationale \| 1er août \| dimanche"; DE PDF: "Bundesfeier \| 1. August \| Sonntag" |
| 2027-08-15 | assumption | catholic | FR PDF, Catholic list: "Assomption \| 15 août \| dimanche"; DE PDF: "Maria Himmelfahrt \| 15. August \| Sonntag" |
| 2027-11-01 | allSaints | catholic | FR PDF, Catholic list: "Toussaint \| 1er novembre \| lundi"; DE PDF: "Allerheiligen \| 1. November \| Montag" |
| 2027-12-08 | immaculateConception | catholic | FR PDF, Catholic list: "Immaculée Conception \| 8 décembre \| mercredi"; DE PDF: "Maria Empfängnis \| 8. Dezember \| Mittwoch" |
| 2027-12-25 | christmas | canton | FR PDF, both lists: "Noël \| 25 décembre \| samedi"; DE PDF: "Weihnachtstag \| 25. Dezember \| Samstag" |
| 2027-12-26 | stStephen | reformed | FR PDF, reformed list: "Saint Etienne \| 26 décembre \| dimanche"; DE PDF: "Stephanstag \| 26. Dezember \| Sonntag" |

The 2026 list on the page has no public holiday between "Assomption - 15 août (samedi)" and "Toussaint - 1er novembre (dimanche)", so the data starts on 1 September 2026 (`coversFrom`) with nothing missing. It ends on 31 December 2027 (`coversUntil`), the end of the 2027 public holiday list.

## Names in the interface

German and French names are written as the canton's pages write them (for example "Maria Empfängnis", "Brücke Auffahrt", "Tag nach der Solennität", "Immaculée Conception", "Saint Étienne", "Pont de l’Ascension"). The canton publishes no English pages; the English names are ordinary English equivalents.

## Not confirmed, not in the data

- Kerzers, Easter 2028: the French page says "Vacances de Pâques : du Ven 10. avril au Ven 21. avril 2028 (inclus)" and the German page "Osterferien: von Freitag, 10. April bis und mit Freitag, 21. April 2028", but 10 April 2028 is a Monday; the ICS file 513546 has `20280410`. Weekday and date disagree. After `coversUntil` in any case.
- Murten/Morat, day after the Solennité 2028: the French page says "Jour après la Solennité : Ven 23. juin 2028", the German page "Tag nach der Solennität: Dienstag, 23. Juni 2028" (23 June 2028 is a Friday). The two pages disagree on the weekday. After `coversUntil`.
- Murten/Morat, Whit Monday 2029: "Lundi de Pentecôte : Lu 21. juin 2029" in the Morat/Murten table, while the majority and Kerzers tables have "Lu 21. mai 2029". After `coversUntil`.
- The free days each school circle sets itself ("jours joker"): the canton does not publish their dates.
- The weekends before and after a school holiday period: the pages give the first and last weekday off ("21 décembre 2026 … 1 janvier 2027 (inclus)"), so a note says "until Fri 1 Jan", not "until Sun 3 Jan".
- Summer holidays 2026 and the school year 2025/26: before `coversFrom`, not read.
- Public holidays of 2028 and later (PDFs 545651 and 599626 exist on the page) and the school periods of 2028: outside the requested span (December 2026 to the end of 2027), not read.
- Localities inside a listed commune (for example Sugiez, Nant or Môtier in Mont-Vully, or Salvenach in Murten): the lists name communes, so a card whose town is such a locality is not matched to its commune and counts as the general case (majority school calendar, Catholic list). The only localities the public holiday list names, Flamatt and Sensebrügg, are matched.
