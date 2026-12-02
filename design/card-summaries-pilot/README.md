# Step 2 pilot: short fields for cards (2 December 2026)

Not on the site. Preview built in a separate worktree; data in `editorial/workflow-state/card-summaries-pilot/summaries.json` (private: it holds organiser contacts).

## What was done

- 12 cards of different kinds: swimming, horses, toy library, outdoor pool, café, Christmas stories, parent-and-child gym, forest trail, playgroup, library, museum, music.
- For each card, short fields written only from its approved English text (`editorial/workflow-state/card-summaries-pilot/source-cards.json`):
  - kind of activity;
  - usual time;
  - price and a note on it;
  - age;
  - one line on what to do first;
  - the action (book / go / ask / season);
  - 2–4 points «Good to know»;
  - the open questions, without repeats.
- Checks:
  1. Code: every number in the short fields appears in the card. 0 mismatches.
  2. Independent checker against the card text: 17 findings in 11 cards. 4 distortions (price, age, «free play», an end time), 1 safety omission (no staff supervision at the café), 12 lost questions. All fixed. Then one more fix found on the screen: the course price had become «not published».
- On the card page, the long text is not removed but collapsed into «Full card text», so nothing is lost.

## Result on a phone (393 px)

| | before | after |
|---|---|---|
| 12 cards, total page height | 37,117 px | 23,763 px (36% shorter) |
| words per card (average) | 422 | 233 |
| text blocks in «Good to know», «Practical facts» and «What was checked» | 6–18 | 2–4 |

The page height still includes the always-present parts: my plans, notes, contacts, the collapsed blocks.

## What the full version needs (not done)

1. A place for the fields in the card data and a schema check: an empty field = «not published».
2. Writing the fields in the editorial queue: the editor writes them along with the card, the reviewer checks them against the card text, the way this pilot's checker did. Without this, the fields would go out of date on the next update of the card.
3. German and French translation of the fields (adds about a third of the strings per card).
4. 291 cards: by the queue's measure, about 2–3 days of runs on top of the usual work.

## Sources

- Card text: `editorial/workflow-state/card-summaries-pilot/source-cards.json` (exported from the release data of 2 December 2026).
- Checker findings: in the chat of 2 December 2026, all reflected in `summaries.json` (field `checked`).
