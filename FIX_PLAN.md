# Study Wisely — Syllabus & DIKSHA Defect Fix Plan

Scope: the five feedback-form items. Each root cause below was reproduced in code,
not inferred.

---

## Root causes (confirmed)

### RC-1 — Unanchored class regex matches Class 10/11/12 when Class 1 is requested
`edtech-backend/controllers/syllabusController.js` → `getSyllabuses()`

```js
{ class:   { $regex: nc, $options: 'i' } }   // nc = '1'
{ classId: { $regex: nc, $options: 'i' } }
```

`/1/` is a substring match, so Class 1 matches documents with class `1`, `10`, `11`, `12`.
Verified: `['1','10','11','12'].filter(d => /1/i.test(d))` returns all four.

Since every `DEFAULT_SYLLABUS_SEED` row is Class 10 (one is Class 12), a Class 1 request
returns **Class 10 Mathematics and Science** — feedback item 1 exactly.
The same unanchored regex is repeated in the `Subject` collection filter (`subjectFilter.$or`).

### RC-2 — Detail route falls back to Class 10 Mathematics for any unresolvable id
`getSyllabusById()` catch block:

```js
const seedMatch = DEFAULT_SYLLABUS_SEED.find(s => s._id === req.params.id)
                  || DEFAULT_SYLLABUS_SEED[0];   // = seed-math-10
```

When no DB rows exist, `getSyllabuses()` synthesises ids like `curated-cbse-1-0`.
Those are not valid ObjectIds, so `Syllabus.findById()` throws a CastError, the catch
runs, and **`DEFAULT_SYLLABUS_SEED[0]`** is returned — Class 10 Mathematics,
*Ch-1 Real Numbers* and *Ch-2 Polynomials*. That is feedback item 3.
Science resolves the same way via the Class 10 Science seed
(*Ch-1 Chemical Reactions and Equations*) — feedback item 2.

A CastError is a client error (400/404), never a reason to serve another subject's content.

### RC-3 — Class-10-only seed data presented as every class's curriculum
`DEFAULT_SYLLABUS_SEED` holds 14 rows: all Class 10 except one Class 12.
`seedIfEmpty()` inserts them for any empty DB, and the `getSyllabuses()` catch block
returns the whole seed array ignoring the requested board and class.

### RC-4 — Class context is discarded on navigation
`edtech-frontend/.../public/SyllabusDetail/SyllabusDetail.jsx`

```js
onClick={() => navigate(ROUTES.MY_SYLLABUS)}
```

Board, class and subject are dropped. `MySyllabus` then reads `selectedClass` from
`SyllabusContext`, which defaults to `'10'`. So a Class 1 card lands the user on Class 10
even when the API is correct. Reinforced by `|| '10'` defaults in
`SyllabusContext.jsx`, `resolveUserClass()` (StudyMaterials) and `normClass()`.

### RC-5 — CORRECTED: the license allowlist is not the cause

**The original claim in this plan was wrong.** It asserted that NCERT textbooks are
predominantly CC BY-NC-ND and therefore filtered out by
`ALLOWED_LICENSES = ['CC BY 4.0', 'CC BY-SA 4.0']`. Probing the live API on 2026-12-14
disproves it:

| Query | Result |
|---|---|
| All Live content | 920,879 items; **84% is CC BY 4.0** |
| Digital Textbooks, all boards | 11,633; 9,299 (80%) already allowed |
| **CBSE Class 10 Digital Textbooks** | **66 total — all 66 are CC BY / CC BY-SA** |

For CBSE Class 10 the license filter excludes **nothing**, and the titles returned are the
genuine NCERT books (*First Flight*, *Footprints without Feet*, *Contemporary India
Part-II*, *India & Contemporary World II*).

The real constraint is **coverage per class**, not licensing:

| CBSE grade | Items (allowed licenses) | Textbooks |
|---|---|---|
| Class 1 | 891 | **4** |
| Class 2 | 480 | **4** |
| Class 5 | 763 | 12 |
| Class 10 | 3,327 | 69 |

DIKSHA is thin for primary classes. A Class 1 student sees almost nothing not because of
the license gate but because DIKSHA holds only 4 Class 1 CBSE textbooks. Widening
`ALLOWED_LICENSES` would add very little and would import the NonCommercial problem for a
paid app. **Recommendation: leave `ALLOWED_LICENSES` as it is** and set expectations in the
UI for primary classes instead.

The "NCERT vs app books differ" report is therefore most likely a symptom of RC-1/RC-2
(wrong class served) rather than of licensing — worth re-testing against the Phase 1 fix
before any further work here.

### RC-6 — DIKSHA filter UX failure modes
- `useDikshaFilters` and the result list are two independent requests. A subject chip is
  rendered from the facet call, but the search can legitimately return 0 rows for it once
  `strictGradeFilter` (`se_gradeLevels { ne: ... }`) and the license filter are applied.
  The chip looks "not working".
- `DikshaFilters` is rendered only when `filters.available && !filters.error`; on a facet
  error or cold-cache timeout the whole filter bar silently disappears.
- `subject`/`type` reset on scope change but a now-invalid chip can stay selected.

### RC-7 — Config and docs drift
`services/dikshaService.js` hardcodes `https://diksha.gov.in` as the default base URL,
including inside the `catch`. `DIKSHA_INTEGRATION.md` states an unset
`DIKSHA_API_BASE_URL` yields 503. `edtech-backend/.env` sets no DIKSHA vars.

---

## Phases

### Phase 1 — Stop serving the wrong class (backend, highest priority) — DONE
Covers feedback items 1, 2, 3.

1. **Anchor the class match.** Replace both regexes with an exact, normalized match:
   `{ class: { $in: [nc, Number(nc), `Class ${nc}`] } }` (and the same for `classId`).
   Apply to the `Syllabus` filter and the `Subject` filter.
2. **Add a regression test** asserting a Class 1 query returns no Class 10/11/12 document.
3. **Fix `getSyllabusById`.** Remove the `|| DEFAULT_SYLLABUS_SEED[0]` fallback.
   Validate with `mongoose.Types.ObjectId.isValid()` first; invalid id → 400,
   not found → 404. Never substitute a different subject.
4. **Make synthesized ids addressable.** Encode board/class/subject in the
   `curated-*` id and resolve it deterministically in `getSyllabusById`, so a generated
   card opens its own chapters instead of hitting the error path.
5. **Scope the list catch block.** On DB failure, filter the seed by the requested
   board and class and return `[]` when nothing matches — never the whole Class 10 set.

### Phase 2 — Preserve class context (frontend) — DONE
Covers feedback items 1 and 5.

6. Change `SyllabusDetail`'s card click to carry context:
   `navigate(generateRoute(ROUTES.SUBJECT_DETAIL, { subjectId: subj.id }))`,
   and set board/class in `SyllabusContext` before navigating.
7. Remove silent `'10'` defaults. `SyllabusContext.selectedClass` starts `null`;
   pages render a class prompt rather than guessing. `normClass()` returns `null`
   for unparseable input and callers handle it.
8. Have `fetchSubjects()` carry `class` through to every fallback branch, and label
   fallback subjects with the real class so a mismatch is visible, not hidden.
9. Show the active board + class in the `MySyllabus` and `SubjectDetail` headers so a
   wrong scope is obvious at a glance.

### Phase 3 — DIKSHA content correctness
Covers feedback item 4. **Blocked on a licensing decision — do not ship step 10 without it.**

10. **Re-test the NCERT comparison against the Phase 1 fix first.** The wrong-class bug
    alone explains mismatched books. Only if a mismatch persists on a correct class is
    there anything further to fix here.
11. Set expectations for thin grades: when a class has few items (Classes 1-5), say so
    explicitly rather than rendering a near-empty grid that reads as a broken filter.
12. Still worth asking NCERT (`diksha17@ncert.nic.in`) about programmatic-access
    permission and a rate limit — see "Access and cost" below. That request is not blocked
    on, and does not block, any code change.

### Phase 4 — DIKSHA filter reliability
Covers "filter not working".

13. Derive subject and type chips from the **same** scoped query as the results, or mark
    each chip with its facet count and disable zero-count chips.
14. Render `DikshaFilters` even when the facet call fails, falling back to the static
    `TYPE_GROUPS` list plus a retry control.
15. Drop a selected subject/type automatically when it is absent from the new scope's facets.
16. Surface `reason: 'BOARD_NOT_ON_DIKSHA' | 'GRADE_NOT_ON_DIKSHA'` distinctly from an
    empty result, so "not covered" never reads as "filter broken".

### Phase 5 — Real curriculum data
Covers feedback item 5 (home page and syllabus need updating).

17. Replace `DEFAULT_SYLLABUS_SEED` with a per-class dataset for Classes 1–12
    (`edtech-backend/scripts/seed-syllabus.js` reading a reviewed JSON of NCERT chapter
    lists), and make `seedIfEmpty` idempotent per board+class rather than
    "insert everything if the collection is empty".
18. Keep hardcoded chapter titles out of controller code entirely.
19. Audit the home page against the corrected syllabus source once 17 lands.

### Phase 6 — Config hygiene
20. Honour `DIKSHA_API_BASE_URL`: remove the hardcoded fallback from both the happy path
    and the `catch`, return `DIKSHA_NOT_CONFIGURED` when unset, and document the value in
    `.env.example`. Reconcile `DIKSHA_INTEGRATION.md` with the shipped behaviour.
21. Set `app.set('trust proxy', 1)` if the API runs behind nginx, so the DIKSHA rate
    limiter does not key every user into one bucket.

---

## Sequencing

Phases 1 and 2 fix the reported wrong-content bugs and are independent of the licensing
question — they should ship first. Phase 4 is small and self-contained. Phase 3 step 10
and Phase 5 are the substantive content work; step 10 needs NCERT's answer, and Phase 5
needs reviewed curriculum data, which is a data-entry task more than a coding one.

## Verification

- Unit tests on `normClass` and the class filter: Class 1 must never match Class 10/11/12.
- An integration test per class 1–12 asserting every returned row's `class` equals the request.
- A test that `getSyllabusById` with a malformed id returns 4xx and never another subject.
- Manual pass: Class 1 → Mathematics → chapters belong to Class 1, on CBSE and MP Board.

---

## Status

**Phases 1 and 2 are implemented and tested** (2026-12-14).
`tests/syllabus.test.js` adds 13 tests; the backend suite is 100/101.
The one failure, `missing DIKSHA_API_BASE_URL -> 503`, **pre-dates these changes** and is
RC-7 / Phase 6: `dikshaService.js` hardcodes `https://diksha.gov.in` so an unset base URL
times out (504) instead of reporting "not configured" (503).

### Found during implementation

**RC-8 — admin edits overwrite every class's row.**
`controllers/syllabusManagementController.js:299`

```js
await Syllabus.updateMany({ subjectName: item.subjectName }, { board: nb, class: nc, ... });
```

The filter is subject name alone, so editing CBSE Class 10 Mathematics rewrites the board
and class of *every* Mathematics row for every board and class. Not fixed — it is an
admin write path, outside the Phase 1/2 read-path scope, but it will keep corrupting
curriculum data and should be scoped to `{ subjectName, board, class }` next.

**Correction to the original plan:** step 3 proposed gating the detail route with
`mongoose.Types.ObjectId.isValid()`. That is wrong for this schema — `Syllabus._id` is a
free-form `String` (`sys-...`), so the gate rejected every legitimate document. A test
caught it. The shipped fix queries `Syllabus` with any id and gates only the `Subject`
lookup, whose `_id` really is an ObjectId.

---

## Access and cost (verified 2026-12-14)

- **No API key, no registration, no payment.** The three endpoints used answer anonymous
  requests. DIKSHA is NCERT/Government of India and has no commercial tier or pricing.
- **No developer portal exists**, so there is nothing to purchase or sign up for.
- **The open question is permission, not money.** DIKSHA's Terms of Use do not explicitly
  grant third-party programmatic access. Written confirmation should be requested from
  `diksha17@ncert.nic.in`. Until then the integration runs on an undocumented public API
  that could change or start refusing traffic without notice.
- **Per-content licensing still binds**, and matters because Study Wisely is paid: NC
  (NonCommercial) licensed items should stay excluded.
