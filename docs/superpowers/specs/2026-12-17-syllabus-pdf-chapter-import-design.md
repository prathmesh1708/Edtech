# Syllabus PDF chapter import — design

Date: 2026-12-17
Status: approved (approach chosen: page-ranges)

## Intent and why

Admins building a subject in **Syllabus Management → Edit Subject & Syllabus →
Chapters & Topics Builder** today type every chapter title and description by
hand, add topics one by one, and attach a PDF per chapter individually. For a
real textbook — 15 chapters, 60 topics — that is an hour of clerical work per
subject, repeated for every board × class × subject combination.

Admins already *have* the whole-subject PDF: the textbook or the full syllabus
document. Everything the builder asks them to type is already inside that file.

So: let the admin upload the whole-subject PDF once, have the system read the
chapter structure out of it, and populate the builder automatically — chapters,
topics, and a per-chapter link that opens the shared PDF at that chapter's first
page.

The second, equally important half: **a later import must never destroy work.**
Admins will re-import — a corrected file, next year's edition, a second attempt
after a bad parse. Hand-written chapters, uploaded lecture videos, topic-level
attachments and student progress must all survive that.

## Goals

1. One upload of a whole-subject PDF produces a full chapter list with topics,
   without manual typing.
2. Every detected chapter links to the shared PDF, opening at its own first page.
3. The admin reviews and edits the detected structure **before** anything is
   written to the syllabus.
4. Re-importing merges. It never silently replaces or deletes.
5. Existing chapter and topic `_id`s are preserved across imports, so student
   progress and bookmarks keep pointing at the right thing.
6. Works offline-ish: a PDF with a proper bookmark outline must import correctly
   with no AI call and no network dependency beyond the upload itself.

## Non-goals

- Splitting the PDF into one physical file per chapter. Rejected in favour of
  page ranges (see Approaches).
- Extracting or storing the *body text* of chapters. We detect structure, not
  content. No full-text search, no per-chapter text storage.
- OCR of scanned/image-only PDFs. If a PDF has no extractable text layer, the
  import reports that it cannot read it and the admin builds chapters by hand.
- Importing anything other than PDF (no DOCX, no EPUB, no scanned images).
- Changing how the `Chapter` / `Subject` Mongo collections work. This feature
  lives entirely in the `Syllabus` document's embedded `chapters[]`.
- Auto-publishing. An import never changes the subject's `status`.

## Anti-goals

Things that would make this a failure even if it technically works:

- **Silent data loss.** An import that wipes a hand-added video, or drops a
  chapter the admin wrote, is worse than no feature. If the merge is ever in
  doubt, it must ask, not guess.
- **A black box.** If the admin cannot see what was detected, correct it, and
  cancel out of it before saving, they will not trust it and will not use it.
- **Mandatory AI.** If the feature only works when `GEMINI_API_KEY` is set and
  the quota is healthy, it is fragile. AI is tier 3, a fallback, never the
  primary path.
- **Blocking the server.** Parsing a 400-page PDF must not stall the Node event
  loop for other requests.

## Constraints (from the existing codebase)

| Constraint | Where | Consequence |
|---|---|---|
| Chapters/topics/resources are **embedded** in one `Syllabus` doc | `edtech-backend/models/Syllabus.js` | No join needed; but the doc grows, and the whole array is sent on every save |
| Saving is **whole-array replace** | `syllabusController.js:518` `updateSyllabus`, and `SyllabusManagement.jsx` `handleSubmit` sends `formData.chapters` entire | The merge must happen *before* the PUT, in the proposed structure, not by patching the DB |
| `normalizeResource` / `cleanResourcesForSave` **rebuild resources field-by-field** | `edtech-frontend/src/utils/resourceUtils.js` | Any new resource field is dropped on save unless both functions are extended. Non-negotiable fix. |
| Uploads: multipart, one file, PDF/video, random disk filename, served at `/uploads/<name>` | `edtech-backend/routes/uploadRoutes.js` | Reuse as-is. Default cap `MAX_UPLOAD_MB=200`. |
| Students open PDFs with `window.open(url)` and `<iframe src>` | `ChapterView.jsx:97`, `:379`, `Notes.jsx:406` | A `#page=N` URL fragment is honoured by every browser's built-in PDF viewer. No new viewer component needed. |
| Student resource lists are flattened by `collectSyllabusResources` | `edtech-frontend/src/utils/syllabusResourceUtils.js` | Imported resources must keep the canonical `{title,type,url,provider,duration}` shape or they vanish from Notes / Study Hub |
| Gemini is already wired with strict JSON-schema output | `edtech-backend/services/geminiService.js:139` `generateJson` | Tier-3 detection needs no new vendor, no new key |
| Backend has **no PDF library at all** | `edtech-backend/package.json` | One new dependency is required |
| Admin-only mutations via `...adminOnly` | `middleware/authMiddleware.js` | Import endpoints are admin-only, same as uploads |
| Backend is ESM (`"type": "module"`) | `package.json` | Imports must be ESM-compatible |

## Approaches considered

### A. Split the PDF into one file per chapter — *rejected*

Parse, then write out N new PDFs, upload each, attach each to its chapter.

- **For:** each chapter gets a real, self-contained, downloadable file. Works
  with today's resource schema untouched. Student downloads are small.
- **Against:** needs a PDF *writing* library (`pdf-lib`) on top of a reading one.
  Storage multiplies by ~2×. Re-import orphans every old split file and needs
  garbage collection. Correcting a wrong boundary means re-splitting and
  re-uploading. Page numbers in the student's view no longer match the printed
  book, which confuses students working from a physical copy.

### B. Keep one PDF, store page ranges — **chosen**

Upload the file once. Each chapter stores `pageStart`/`pageEnd` pointing into
that one file, and the student link carries `#page=<start>`.

- **For:** one source of truth — a corrected re-upload is a clean swap of a
  single URL. Page numbers match the real book. Boundary corrections are pure
  metadata, instant, no re-processing. Storage is 1×. No PDF writing library.
- **Against:** requires a schema change (`pageStart`, `pageEnd` on the resource)
  and touching the two normalise helpers. A student downloading "Chapter 3" gets
  the whole book. Deep-linking depends on the browser's PDF viewer honouring
  `#page=` — which all current desktop and mobile browsers do, but some
  third-party PDF apps ignore.

### C. Manual-only, no detection — *rejected*

Keep typing chapters by hand, just allow one PDF attached at subject level.

- Rejected: it does not solve the problem that was asked about. Listed only to
  note that it is the current state, and is the fallback the feature degrades to
  when a PDF has no readable text.

**Decision: B.** The deciding factors were the single source of truth on
re-import, and that page numbers stay aligned with the printed textbook.

## The design

### 1. Schema changes

**`edtech-backend/models/Syllabus.js` — `resourceSchema` gains:**

```js
pageStart: { type: Number, default: null },   // 1-based, inclusive
pageEnd:   { type: Number, default: null },   // 1-based, inclusive
source: {
  kind:      { type: String, default: '' },   // '' = hand-added, 'pdf-import'
  importKey: { type: String, default: '' }    // matches its chapter's importKey
}
```

Both page fields default `null`, so every existing resource is valid unchanged.
A resource with `pageStart` set is a *view into* a shared PDF; one without is a
standalone file, exactly as today.

`source` on the **resource** is what lets the merge tell "the PDF slice this
import owns" apart from "the lecture video the admin attached by hand". Only a
resource with `source.kind === 'pdf-import'` is ever refreshed or replaced.

**`chapterSchema` gains an import provenance block:**

```js
source: {
  kind:        { type: String, default: '' },   // '' = hand-made, 'pdf-import' = imported
  importKey:   { type: String, default: '' },   // stable fingerprint, see §4
  fileHash:    { type: String, default: '' },   // sha256 of the source PDF
  detectedBy:  { type: String, default: '' },   // 'outline' | 'toc' | 'ai'
  importedAt:  { type: Date,   default: null }
}
```

A chapter with `source.kind === ''` is hand-made and is **never** touched by an
import. This single field is what makes the no-overwrite guarantee enforceable
rather than aspirational.

`topicSchema` gets the same `source` sub-document, for the same reason at topic
level.

**Builder's note (my call):** `source` is a nested object rather than flat
fields, so future import kinds (DOCX, DIKSHA) slot in without another migration.

### 2. Dependency

Add **`pdfjs-dist`** to `edtech-backend`. Chosen over `pdf-parse` (no outline
access, no per-page structure) and `pdf-lib` (writes but does not extract text).
`pdfjs-dist` gives all three things the detector needs from one library:

- `getOutline()` — the PDF's own bookmark tree
- `getDestination()` / `getPageIndex()` — resolve a bookmark to a page number
- `getTextContent()` per page — text items with font size and position, which is
  what heading detection keys off

It is pure JS, ESM-native, and runs in Node with no native build step.

### 3. Detection: three tiers, best first

New service `edtech-backend/services/pdfStructureService.js`.

**Tier 1 — PDF outline (bookmarks).** If `getOutline()` returns a tree, resolve
each top-level entry to a page number; those are the chapters. Second-level
entries under each become that chapter's topics. Ignore outline entries that
resolve before the first content page (cover, copyright). Most published
textbooks and most exported syllabus documents have this, and it is exact.
`detectedBy: 'outline'`.

**Tier 2 — table of contents + heading scan.** No outline. Two passes:

- *TOC pass:* scan the first ~15 pages for a page whose text is dominated by
  lines ending in a number (`Chapter 4 ..... 57`). Parse title/page pairs. These
  are *printed* page numbers, which usually differ from PDF page indices by a
  front-matter offset — calibrate the offset by finding the PDF page whose text
  actually starts with the first chapter's title, then apply that offset to all.
- *Heading pass:* if no TOC, walk every page's text items and flag lines that
  look like chapter openers — `/^(chapter|unit|lesson)\s+\d+/i`, or a line whose
  font size is in the top decile for the document and which sits in the upper
  third of a page. Sub-headings (`4.1`, `4.2`) within a chapter's page span
  become topics.

Confidence is reported low when the two passes disagree. `detectedBy: 'toc'`.

**Tier 3 — Gemini.** Only when tiers 1 and 2 find fewer than 2 chapters, and
only when `isGeminiConfigured()`. Send the first page of text from each PDF page
(truncated — first ~200 chars per page, plus the full text of the first 20
pages) with the page index attached, and ask `generateJson` for a strict schema:

```
{ chapters: [ { title, startPage, topics: [ { name, startPage } ] } ] }
```

The page numbers come back as PDF page indices because that is how they were
labelled going in. `detectedBy: 'ai'`.

**Tier 4 — give up gracefully.** No text layer at all (scanned PDF), or nothing
detected: return `chapters: []` with a clear reason (`"This PDF has no
extractable text — it is probably a scan. Add chapters manually and attach the
PDF to each."`). The admin keeps the attached PDF and builds by hand.

**Page ranges.** Whatever the tier, each chapter's `pageEnd` is
`nextChapter.pageStart - 1`, and the last chapter's is the document's page count.
Chapters are sorted by `pageStart` and any with a duplicate or out-of-order start
is dropped before ranges are computed.

**Event loop.** Parsing runs with `await` between pages and yields every 25
pages, so a 400-page book does not block other requests. A hard cap
(`PDF_IMPORT_MAX_PAGES`, default 1500) and a parse timeout
(`PDF_IMPORT_TIMEOUT_MS`, default 60000) bound the worst case.

### 4. The import key — how re-import stays safe

Each imported chapter gets:

```
importKey = sha1(fileHash + ':' + normalisedTitle)
```

where `normalisedTitle` is the title lowercased, punctuation stripped, whitespace
collapsed, and any leading `chapter 4:` / `unit 4 -` prefix removed. Keyed on
*title*, not index, so inserting a new chapter 3 into next year's edition does
not re-key chapters 4 onward.

A second, looser key — `normalisedTitle` alone, without the file hash — is used
to match chapters **across** different source files, which is what makes a
new-edition re-import align with last year's chapters instead of duplicating
them.

### 4b. What one imported chapter actually becomes

For a detected chapter *"Metals and Non-metals", pages 41–62*, the import
produces exactly this:

```js
{
  title: 'Metals and Non-metals',
  description: '',                 // left blank; the admin writes it
  progress: 0,
  topics: [ { name: 'Properties of Metals', completed: false,
              resources: [], source: { kind: 'pdf-import', importKey: '…' } } ],
  resources: [ {
    title:    'Metals and Non-metals (pages 41–62)',
    type:     'pdf',
    url:      'http://…/uploads/1766…-ab12.pdf',   // the ONE shared file
    provider: '',
    duration: '22 pages',          // the existing free-form display hint
    pageStart: 41,
    pageEnd:   62,
    source: { kind: 'pdf-import', importKey: '3ab1…' }
  } ],
  source: { kind: 'pdf-import', importKey: '3ab1…', fileHash: '9f2c…',
            detectedBy: 'outline', importedAt: '2026-12-17T…' }
}
```

Every chapter from one import carries the **same `url`** — that is the point of
page-ranges. `duration` reuses the existing free-form hint field (the schema
comment already gives `'8 pages'` as an example), so no student-side code needs
to learn a new field to show something sensible.

Topics get no resource of their own. A topic's `pageStart` is detected and shown
in the review panel, but a per-topic PDF slice would mean one resource per topic
pointing at the same file, which clutters the student's download list for no
gain. Topic page positions are used only to compute chapter boundaries and to
order topics. **(My call — the alternative is a topic-level resource too, which
is a one-line change later if it turns out admins want it.)**

**Re-uploading a corrected file** updates `url` on every `pdf-import` resource
in one pass, because they all share it. That is the single-source-of-truth win
over splitting.

### 5. The merge — four outcomes, never a replace

When the admin applies a reviewed import, the frontend computes a merged
`chapters[]` array against what is already in the form. Every existing chapter
falls into exactly one bucket:

| Existing chapter | Import contains a match? | Outcome |
|---|---|---|
| `source.kind === ''` (hand-made) | — | **Untouched.** Always. Not even offered. |
| imported, same title | yes | **Update in place:** keep `_id`, keep all `resources` except the one whose `source.importKey` matches (its page range and URL are refreshed), keep hand-added topics, update description if it was blank |
| imported | no match in new file | **Flagged "no longer in this PDF".** Kept by default; admin may tick to remove |
| — | import has a chapter with no existing match | **New chapter,** appended in page order |

Rules that hold in every bucket:

- An existing chapter's `_id` is **never** regenerated. Student progress keyed on
  chapter `_id` survives.
- A resource the admin added by hand (a lecture video, a topic PDF) has no
  `source.importKey`, so it is never the one that gets refreshed, and never
  removed.
- Topics present in the existing chapter but not in the import are kept.
- Nothing is deleted without an explicit tick in the review screen.

### 6. API

Two new endpoints in a new `edtech-backend/routes/syllabusImportRoutes.js`,
mounted at `/api/syllabus-import`, both `...adminOnly`.

**`POST /api/syllabus-import/analyze`** — multipart, field `file`, PDF only.

1. Store the file via the existing upload path (same disk folder, same random
   naming, same size cap) so the URL is permanent. **My call:** the multer
   config in `uploadRoutes.js` is exported and reused here rather than copied,
   with the filter pinned to `application/pdf` — one place decides where
   uploads land and how big they may be.
2. Compute `sha256` of the bytes → `fileHash`.
3. Run the detector.
4. Respond — **writes nothing to any syllabus**:

```json
{
  "file": { "url": "http://…/uploads/1766…-ab12.pdf",
            "filename": "class10-science.pdf",
            "pageCount": 312, "fileHash": "9f2c…" },
  "detectedBy": "outline",
  "confidence": "high",
  "warnings": [],
  "chapters": [
    { "title": "Chemical Reactions and Equations",
      "pageStart": 1, "pageEnd": 18,
      "importKey": "3ab1…",
      "topics": [ { "name": "Chemical Equations", "pageStart": 2 } ] }
  ]
}
```

Analyze is **idempotent and side-effect-free** with respect to syllabus data.
Running it ten times changes nothing until the admin applies the result.

**`POST /api/syllabus-import/preview-merge`** — body `{ syllabusId, analysis }`.
Returns the four-bucket classification above so the review screen can show it.
Also side-effect-free.

Applying the merge reuses the **existing** `PUT /api/syllabus/:id`. No new write
path, no second way to save a syllabus — which keeps the import from drifting
away from how the builder already saves.

### 7. The admin experience

In the Chapters & Topics Builder header, next to **+ Add Chapter**, a new
**⬆ Import from PDF** button.

```
 Chapters & Topics Builder      ⬆ Import from PDF    + Add Chapter
```

Clicking it opens a file picker, then a review panel that replaces the chapter
list until resolved:

```
┌──────────────────────────────────────────────────────────┐
│  Import from PDF                                      ✕  │
│  class10-science.pdf · 312 pages                         │
│  Read from the PDF's bookmarks · high confidence         │
├──────────────────────────────────────────────────────────┤
│  14 chapters found. Nothing is saved until you click     │
│  Apply, and your existing chapters are listed below.     │
│                                                          │
│  NEW                                                     │
│  ☑ 1. Chemical Reactions and Equations    p.1–18   ⋮     │
│       └ 3 topics                                         │
│  ☑ 2. Acids, Bases and Salts              p.19–40  ⋮     │
│                                                          │
│  UPDATES EXISTING                                        │
│  ☑ 3. Metals and Non-metals               p.41–62  ⋮     │
│       keeps 1 video, 2 topic PDFs you added              │
│                                                          │
│  NOT IN THIS PDF — kept unless you untick                │
│  ☐ Periodic Classification      (remove this chapter)    │
│                                                          │
│  YOUR OWN CHAPTERS — never changed by import             │
│    Revision & Sample Papers                              │
│                                                          │
│                        [ Cancel ]   [ Apply 14 chapters ]│
└──────────────────────────────────────────────────────────┘
```

Each row's **⋮** opens inline edit: rename, change page range, merge into the
chapter above, split, or edit the topic list. The admin can fix a bad boundary
before anything is applied.

**Apply** writes the merged array into the form's `formData.chapters` **in
memory only**. The subject is saved only when the admin clicks the form's
existing Save button. So the modal's Cancel still discards everything — one
escape hatch, the one they already know.

### 8. Student side

`collectSyllabusResources` and `normalizeResource` carry `pageStart`/`pageEnd`
through. When building a link for a resource that has a `pageStart`, append
`#page=<pageStart>` to the URL. The chapter's downloads tile shows
`"Pages 41–62"` where it currently shows file size, so a student knows they are
opening a section of a larger book rather than a 300-page download.

`isSafeUrl` already permits the fragment. `cleanResourcesForSave` must preserve
the two new fields — this is the dropped-field trap noted in Constraints.

## What's left to the builder

- Exact heading-detection heuristics in tier 2 (font-size thresholds, regex
  set). Tune against real textbook PDFs; the design fixes the strategy, not the
  constants.
- Whether tier-2 TOC offset calibration searches forward from page 1 or anchors
  on the last TOC entry. Either is acceptable.
- Component split for the review panel — one new component or several.
- Whether `preview-merge` runs on the server or is computed client-side from the
  analyze response. Server-side is specified above for testability; client-side
  is acceptable if it keeps the merge logic in one pure, unit-tested module.
- Naming of the new env vars, within the existing `UPPER_SNAKE` convention.

## Testing

Backend (`node --test`, existing harness):

- `pdfStructureService` against fixture PDFs: one with an outline, one with a
  TOC only, one with neither, one scanned (no text layer), one single-chapter,
  one with duplicate chapter titles.
- Page-range computation: last chapter ends at page count; out-of-order starts
  dropped; single chapter spans the whole document.
- `importKey` stability: same title with different `chapter N:` prefixes keys
  the same; different titles key differently.

Merge logic (pure module, unit tested — this is the part that must not fail):

- Hand-made chapter survives an import untouched.
- Hand-added video on an imported chapter survives a re-import.
- Chapter `_id` is preserved across re-import.
- A chapter missing from the new file is kept unless ticked.
- Inserting a new chapter mid-book does not re-key the ones after it.
- Re-importing the identical file twice produces an identical array (idempotent).

Frontend:

- `cleanResourcesForSave` round-trips `pageStart`/`pageEnd`.
- `collectSyllabusResources` appends `#page=` only when `pageStart` is set.
