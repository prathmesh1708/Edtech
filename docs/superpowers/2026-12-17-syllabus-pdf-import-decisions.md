# Syllabus PDF chapter import — decisions taken during implementation

Branch: `syllabus-pdf-chapter-import`
Spec: `specs/2026-12-17-syllabus-pdf-chapter-import-design.md`
Plan: `plans/2026-12-17-syllabus-pdf-chapter-import.md`

Every decision below was made on the user's behalf while executing the plan,
without stopping to ask. They are recorded so they can be checked and reversed.
Each says what it costs if it was wrong.

---

## Plan defects found during execution (4)

The plan was written before the code existed. Four of its statements were wrong,
and each was caught by an implementer or reviewer rather than followed into damage.

1. **Task 2 named a file to "create" that already existed** with 18 tests.
   The implementer overwrote it, caught itself, restored from git. Verified: the
   final diff on that file is 43 insertions / 0 deletions, nothing lost. The other
   nine "create" targets were then checked and none collided.

2. **Task 9: the plan never extended the field-by-field-rebuild fix to chapters.**
   `openEditModal`/`handleSubmit` stripped the `source` marker on every Save, which
   would have demoted every imported chapter to hand-made the first time an admin
   saved — after which the merge classifies it `untouched`, never refreshes it and
   never matches it again. **The second import would have silently done nothing.**
   The plan caught this trap for *resources* in Task 2 and stopped there.

3. **Task 10 named a file that is not in git.** `syllabusResourceUtils.js` is the
   user's uncommitted, untracked work. See "Reduced scope" below.

4. **No task read the surrounding controller or middleware the new endpoints
   inherit.** Both top findings of the final review lived exactly there: the
   placeholder-subject 404 and the 100 KB body limit. A plan for a feature mounted
   into an existing app needs one task that reads the write path and parser config
   it inherits.

---

## Rulings

### Pre-flight (before any code)

- **F1 — the password-protected PDF fixture is impossible.** `pdf-lib` cannot
  create encrypted PDFs. Test the error *mapping* through an injected loader
  instead. The corrupt-bytes test still uses real bytes through the real loader.
  *Cost if wrong:* we would not catch a change in pdfjs's real exception shape.
- **F2 — `detectStructure` takes its full options object from the start**
  (`{ fileHash, loadDocument, ai }`), so Task 6 does not force a signature change.
  *Cost if wrong:* none; unused options are inert.
- **F3 — Task 5 also edits the fixtures file**, which its Files list omitted.
- **F4 — `analyze` returns one flat object** (`{ ...analysis, file }`) so the client
  can post the whole response back and `analysis.file` is valid.

### Detection

- **A parse timeout gets its own reason (`'timeout'`), not `'too-large'`.** The
  reason becomes the sentence an admin reads; "too many pages" is a lie when a
  40-page file was merely slow, and sends them to split a file that was never the problem.
- **The AI tier gets its own time budget** (`PDF_IMPORT_AI_TIMEOUT_MS`, default 45s),
  separate from the PDF parse. Gemini aborts at 90s but the PDF race fired at 60s, so
  **the race always won** and a slow AI call reliably hard-failed instead of degrading
  to the manual builder — the opposite of what the tier exists for.
- **A PDF with no text skips the AI tier entirely** (improvement on the plan, which
  specified a blank fixture). Sending an empty payload would burn a paid call to be told nothing.
- **Extra heuristics accepted as in-scope** (TOC spill, `N.M` sub-entry exclusion,
  1.2×-median font floor, running-header dedup). The plan explicitly delegated these:
  *"the design fixes the strategy, not the constants."*

### The merge (the no-overwrite guarantee)

- **`importedAt` re-stamps only when the row's `fileHash` changes.** A per-apply
  stamp would break idempotency by milliseconds, and idempotency is the stronger guarantee.
- **On update, the existing chapter's title wins** — it may be the admin's tidied wording.
- **A detected chapter colliding with a hand-made title is dropped, and now reported.**
  Dropping is right (updating breaks the guarantee, appending duplicates in the student
  view) but it was *silent* — the admin's chapter just never got its pages, with nothing
  saying why. It now surfaces as its own category in the panel.
- **Matching pairs on `source.importKey` before title** (final review). Otherwise an
  admin who renames an imported chapter gets a duplicate on re-import — caused by the
  (correct) title-wins rule above.
- **Unknown `source.kind` values fall on the safe side.** `isHandMade` was deleted
  outright; only the strict `isImported` remains.

### API and integration

- **`preview-merge` merges against the form's chapters, sent in the request**
  (final review, fixes two findings at once). Previously it looked up the stored
  document and 404'd — but most subjects in a fresh install are synthesized
  placeholders that only become rows on first save, so importing into them failed
  *after* a large upload and parse, orphaning the file, with an undiscoverable
  workaround. Merging against the form also preserves unsaved edits and matches spec §5.
  *Cost if wrong:* the server trusts an admin-supplied array it only ever hands back;
  the stored-document path is kept as a fallback.
- **JSON body limit raised to 5 MB for `/api/syllabus` and `/api/syllabus-import`.**
  A 60-chapter textbook exceeded the inherited 100 KB default and failed opaquely
  *after* a successful parse.
- **Syllabus `_id` is a custom string**, so `isValidObjectId` is correctly not used.
- **The import router is a factory** so tests can force password/too-large/timeout
  mapping without real malformed PDFs.

### Scope reductions

- **Task 10 reduced: no deep links in Notes / Study Hub yet.**
  `syllabusResourceUtils.js` is the user's untracked work and is not on this branch.
  Copying it in would bake unfinished work into this feature's PR, and its only
  consumer (`Notes.jsx`) is also uncommitted. **Consequence:** chapter PDFs deep-link
  correctly in `ChapterView` (the main student path); the Notes / Study Hub downloads
  list will not show page ranges until that file is committed and wired. One import
  and two small edits.
- **The plan's second `ChapterView` call site does not exist.** The `<iframe>` it named
  is a video embed; a `#page=` fragment there is meaningless.
- **Orphaned uploads are never reaped.** A cancelled import leaves its PDF on disk
  (unreadable files are deleted immediately). A retention policy and scheduled job are
  separate work the spec never covered. Fixing the placeholder-404 removed the main
  source of orphans, so this stays a scheduled follow-up.

---

## Known limitations (accepted, not defects)

- A **new edition** of a textbook whose chapter you also **renamed** matches on neither
  key, so it appends and is flagged. Non-destructive and visible in the panel.
- A **brand-new, never-saved subject** cannot import — there is nothing to import into
  yet. The button says so. Placeholder subjects, which was the real bug, now work.
- The review panel's classification is a **snapshot**; editing the form mid-review can
  make the preview *understate* what Apply does. Verified it can only under-remove,
  never over-remove.
- Malformed `chapters` elements in a hand-crafted admin request return **500 where 400
  belongs**. Admin-authenticated, side-effect-free, never corrupts the merge.
- `/api/syllabus` now buffers up to 5 MB before auth, following the existing `/api/ai`
  10 MB precedent.
- A chapter heading split across two lines yields the title `Chapter 4` with no name.
  Renameable in the review panel.

---

## Outstanding

- **The in-browser verification has never been run by anyone.** It was deliberately
  not claimed. See the handover notes for what it must cover.
