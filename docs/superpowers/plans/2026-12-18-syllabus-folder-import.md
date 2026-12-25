# Syllabus Folder Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an admin pick a **folder** of PDFs in the Chapters & Topics Builder and get one chapter per file — titles read from inside each PDF — merging safely on re-import, while the existing single-PDF auto-split keeps working.

**Architecture:** Each PDF is uploaded one at a time through a new `analyze-file` endpoint that stores it, hashes it, reads a title from inside it and returns a ready-made `importKey`. The panel assembles those results into the **existing** `Analysis` shape with `detectedBy: 'folder'` and calls the **existing** `preview-merge`. The only change to the merge is that a chapter may now carry its own `file`, overriding the single shared one.

**Tech Stack:** Node ESM, Express 5, Mongoose 9, `pdfjs-dist` (already a dependency), React 19, `node --test`, `<input type="file" webkitdirectory>`.

**Spec:** `docs/superpowers/specs/2026-12-18-syllabus-folder-import-design.md`

## Global Constraints

- Backend is ESM (`"type": "module"`); all new modules use `import`/`export`.
- **Every pre-existing merge test must pass unmodified.** `syllabusImportMerge.js` carries the no-overwrite guarantee and has mutation-verified idempotency and topic-identity tests. If one fails, the change is wrong — do not edit the test.
- A folder chapter's resource has `pageStart: null`, `pageEnd: null`, and a title with **no** `(pages A–B)` suffix.
- `detectedBy` gains exactly one value: `'folder'`. Existing values stay `'outline' | 'toc' | 'ai' | 'none'`. Confidence values stay `'high' | 'medium' | 'low'`.
- A folder import reports `confidence: 'high'` — one file per chapter is not a guess.
- `titleSource` is exactly `'outline' | 'heading' | 'filename'`.
- Sub-folder recursion is **one level only**.
- A file that fails to parse is **skipped and reported**, never fatal to the batch.
- Uploads run **serially**, one file per request, through the existing upload config (`files: 1`). Do not raise it.
- All import endpoints stay admin-only (`...adminOnly`) and side-effect-free with respect to syllabus data.
- Backend tests: `cd edtech-backend && node --test tests/<file>` (suite is **273 pass / 0 fail**). Frontend: `cd edtech-frontend && node --test "src/**/*.test.js"` (**92 pass / 0 fail**). `npm run lint` clean, `npx vite build` succeeds. None may regress.

## Review Focus

Input classes the spec implies but does not give a task; each has its test assigned below.

1. **Non-PDF files in the folder** (`.DS_Store`, `Thumbs.db`, a stray `.docx`) — must be filtered client-side before upload and counted in a warning, never uploaded. *(Task 4)*
2. **A folder containing zero PDFs** — must report that plainly rather than producing an empty import the admin can Apply. *(Task 4)*
3. **Two PDFs whose extracted titles are identical** — must become two chapters, and must still pair one-to-one on re-import rather than fusing. *(Task 3)*
4. **A corrupt or password-protected file mid-batch** — skipped with its filename named, the remaining files still imported. *(Task 5)*
5. **A browser without `webkitdirectory`** — the folder option is hidden and the single-PDF path still offered, rather than a dead button. *(Task 5)*

---

### Task 1: Read a chapter title from inside a PDF

**Files:**
- Modify: `edtech-backend/utils/chapterStructure.js`
- Modify: `edtech-backend/services/pdfStructureService.js`
- Test: `edtech-backend/tests/chapterStructure.test.js`, `edtech-backend/tests/pdfStructureService.test.js`
- Modify: `edtech-backend/tests/fixtures/makePdfFixtures.js`

**Interfaces:**
- Consumes: private `extractPageText(pdf)`, `scanHeadings`, the `loadDocument` injection and `PdfReadError` already in `pdfStructureService.js`.
- Produces:
  - `cleanFilenameTitle(filename: string) -> string` from `chapterStructure.js` — drops the extension, strips a leading number plus separator, turns `-`/`_` into spaces, collapses whitespace, capitalises each word.
  - `readChapterTitle(buffer: Buffer, { loadDocument }) -> Promise<{ title: string, titleSource: 'outline'|'heading'|'', pageCount: number }>` from `pdfStructureService.js`.

**Decision (left open by the spec):** `readChapterTitle` lives in `pdfStructureService.js`, not a new module. It needs the private `extractPageText` plus the loader, timeout and destroy plumbing; exporting those to a sibling would widen the surface more than the ~40 lines cost. Note in the file header that this file now has two entry points.

- [ ] **Step 1: Write the failing tests**

```js
// chapterStructure.test.js — cleanFilenameTitle
//   '01-chemical-reactions.pdf'        -> 'Chemical Reactions'
//   '02_acids_bases_and_salts.pdf'     -> 'Acids Bases And Salts'
//   '10 metals.pdf'                    -> 'Metals'
//   'metals.pdf'                       -> 'Metals'        (no leading number)
//   '03.pdf'                           -> '03'            (number only: keep it,
//                                                          never return '')
//   ''                                 -> ''

// pdfStructureService.test.js — readChapterTitle
//   'prefers the first top-level bookmark'
//     withOutline() -> title is its first bookmark, titleSource 'outline',
//     pageCount 40
//   'falls back to the largest heading on page 1'
//     a new fixture withHeadingNoOutline() (a 3-page PDF whose page 1 carries
//     one large line 'Metals and Non-metals' and body text beneath)
//     -> title 'Metals and Non-metals', titleSource 'heading'
//   'returns an empty title for a PDF with no text and no outline'
//     empty() -> title '', titleSource '', pageCount 1
//   'rejects a password-protected file with PdfReadError reason password'
//     stub loadDocument rejecting { name: 'PasswordException' }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd edtech-backend && node --test tests/chapterStructure.test.js tests/pdfStructureService.test.js`
Expected: FAIL — `cleanFilenameTitle` and `readChapterTitle` are not exported.

- [ ] **Step 3: Add `withHeadingNoOutline()` to `tests/fixtures/makePdfFixtures.js`**

Build it with `pdf-lib` like the existing fixtures: 3 pages, page 1 drawing one line at a clearly larger font size near the top plus smaller body text below, no outline.

- [ ] **Step 4: Implement `cleanFilenameTitle` in `chapterStructure.js`**

Reuse nothing from `normaliseTitle` — that one is for *matching* and lowercases; this one is for *display*.

- [ ] **Step 5: Implement `readChapterTitle` in `pdfStructureService.js`**

Load via the injected `loadDocument`, mapping failures to `PdfReadError` exactly as `detectStructure` does, and destroy the document in `finally`. Try `getOutline()`'s first top-level entry; else run `scanHeadings` over `extractPageText` and take the first level-1 heading on page 1; else `''`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd edtech-backend && node --test tests/chapterStructure.test.js tests/pdfStructureService.test.js`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add edtech-backend/utils/chapterStructure.js edtech-backend/services/pdfStructureService.js edtech-backend/tests/
git commit -m "syllabus import: read a chapter title from inside a PDF"
```

---

### Task 2: `analyze-file` endpoint

**Files:**
- Modify: `edtech-backend/routes/syllabusImportRoutes.js`
- Test: `edtech-backend/tests/syllabusImport.test.js`

**Interfaces:**
- Consumes: `readChapterTitle`, `cleanFilenameTitle`, `buildImportKey` (Task 1 and existing), the `pdfOnlyUpload` multer instance, `PdfReadError`, `...adminOnly`.
- Produces: `POST /api/syllabus-import/analyze-file` — multipart field `file`, plus form fields `relativePath` and `ordinal`. Returns:

```json
{ "file": { "url": "…", "filename": "01-chemical-reactions.pdf",
            "fileHash": "9f2c…", "pageCount": 18 },
  "title": "Chemical Reactions",
  "titleSource": "outline",
  "relativePath": "class10-science/01-chemical-reactions.pdf",
  "importKey": "3ab1…" }
```

`title` is never empty: when `readChapterTitle` yields `''`, fall back to `cleanFilenameTitle(filename)` and report `titleSource: 'filename'`. `importKey` is `buildImportKey(fileHash, title, 0)` — ordinal is always 0 because each file has its own hash.

The existing router factory takes `{ detect }`; widen it to `{ detect, readTitle }` so this route is testable without real PDFs, defaulting to the real `readChapterTitle`.

- [ ] **Step 1: Write the failing test**

```js
// 'analyze-file stores the PDF and returns a title read from inside it'
//   POST withOutline() as admin -> 200
//   assert body.title is the first bookmark, body.titleSource 'outline',
//   body.file.pageCount 40, body.file.fileHash 64 hex chars,
//   body.importKey non-empty, body.relativePath echoed back

// 'analyze-file falls back to the filename when the PDF yields no title'
//   POST empty() named '04-revision-notes.pdf'
//   -> title 'Revision Notes', titleSource 'filename'

// 'analyze-file returns the same importKey for the same bytes and title'
//   upload the same fixture twice -> equal importKey, differing file.url

// 'analyze-file writes nothing to the syllabus collection'
//   seed a syllabus, call it, assert the stored document is unchanged

// 'analyze-file rejects a non-admin with 403 and no token with 401'
// REVIEW FOCUS 4: 'analyze-file maps a password-protected file to 400'
//   injected readTitle rejecting PdfReadError('password')
//   -> 400, message matches /password/i, NOT 500
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd edtech-backend && node --test tests/syllabusImport.test.js`
Expected: FAIL — 404, the route does not exist.

- [ ] **Step 3: Implement the route in `syllabusImportRoutes.js`**

Mirror `analyze`'s structure: run `pdfOnlyUpload.single('file')`, read the stored bytes, `sha256`, call `readTitle`, build the response. Reuse the existing `PdfReadError` → 400 message mapping rather than writing a second copy; unlink the stored file when the read fails, as `analyze` does.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd edtech-backend && npm test`
Expected: PASS — whole suite, nothing earlier regressed.

- [ ] **Step 5: Commit**

```bash
git add edtech-backend/routes/syllabusImportRoutes.js edtech-backend/tests/syllabusImport.test.js
git commit -m "syllabus import: analyze-file endpoint for one chapter per PDF"
```

---

### Task 3: Per-chapter file in the merge

**Files:**
- Modify: `edtech-backend/utils/syllabusImportMerge.js`
- Test: `edtech-backend/tests/syllabusImportMerge.test.js`

This touches the module that carries the no-overwrite guarantee. The change is deliberately one expression repeated at each site, and **every existing test must pass untouched**.

**Interfaces:**
- Consumes: the existing `applyImport(existingChapters, analysis, { file, removeMissingKeys, now })`.
- Produces: an incoming chapter **or topic** may carry `file: { url, filename, fileHash, pageCount }`. Where the helpers currently read `ctx.file`, they read `incoming.file ?? ctx.file`. A chapter or topic with no `file` behaves exactly as today.
- Also produces: a topic that carries its own `file` gains **one resource** built the same way a chapter's is. This is a deliberate departure from the single-PDF design, which gave topics no resources because they would all have pointed at the same file; in folder mode each topic genuinely has its own PDF, and a student needs to open it.

- [ ] **Step 1: Write the failing tests**

```js
// 'a chapter carrying its own file uses it, not the shared one'
//   analysis.file = SHARED; one incoming chapter with file: OWN
//   assert the built resource url === OWN.url and source.fileHash === OWN.fileHash

// 'a chapter without its own file still uses the shared one'
//   the existing single-PDF behaviour, asserted explicitly

// 'a folder chapter's resource has no page range and no page suffix'
//   incoming { title: 'Metals', file: {…pageCount: 22}, pageStart: null }
//   assert resource.title === 'Metals'   (no '(pages …)')
//   assert resource.pageStart === null && resource.pageEnd === null
//   assert resource.duration === '22 pages'

// 'changing one file re-stamps only that chapter'
//   apply, then re-apply with one chapter's file.fileHash changed
//   assert only that chapter's source.fileHash and importedAt changed

// REVIEW FOCUS 3: 'two chapters with identical titles stay two chapters'
//   two incoming chapters both titled 'Exercises', each with its own file
//   assert 2 chapters out, distinct importKeys, and that re-applying the same
//   analysis pairs them one-to-one (still 2 chapters, no duplicates)

// 'a topic carrying its own file gets one resource pointing at it'
//   incoming chapter with topics [{ name: 'Properties', file: TOPIC_PDF }]
//   assert the merged topic has exactly 1 resource, url TOPIC_PDF.url,
//   type 'pdf', pageStart null, source.kind 'pdf-import'

// 'a topic with no file still gets no resource'
//   the single-PDF behaviour, asserted explicitly so it cannot regress

// 'a hand-added topic resource survives a folder re-import'
//   an existing import-owned topic holding a hand-added video plus its
//   pdf-import resource; re-apply; assert the video survives at its index
//   and only the pdf-import resource is refreshed
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd edtech-backend && node --test tests/syllabusImportMerge.test.js`
Expected: FAIL — the per-chapter file is ignored; the shared url is used.

- [ ] **Step 3: Thread `incoming.file ?? ctx.file` through the helpers**

The sites are `buildImportResource`, `updateChapter`, `createChapter` and `mergeTopics` (the `ctx.file` references around lines 67, 86, 90, 130, 148, 189, 192, 207, 210). Suppress the `(pages A–B)` suffix and the page fields when the incoming chapter has no `pageStart`.

- [ ] **Step 4: Run the whole merge suite to verify nothing regressed**

Run: `cd edtech-backend && node --test tests/syllabusImportMerge.test.js`
Expected: PASS, **including every pre-existing test unmodified**. If an existing test needed changing, stop and report — the change is wrong.

- [ ] **Step 5: Commit**

```bash
git add edtech-backend/utils/syllabusImportMerge.js edtech-backend/tests/syllabusImportMerge.test.js
git commit -m "syllabus import: let a chapter carry its own file"
```

---

### Task 4: Pure folder planning on the client

**Files:**
- Create: `edtech-frontend/src/utils/folderImport.js`
- Test: `edtech-frontend/src/utils/folderImport.test.js`

No DOM, no network — plain functions over the `{ name, webkitRelativePath }` shape a folder picker yields, so the ordering and grouping rules are testable without a browser.

**Interfaces:**
- Produces:
  - `planFolderUpload(files) -> { folderName, chapters, skipped }` where `chapters` is `[{ relativePath, name, ordinal, topics: [{ relativePath, name }] }]` in natural-sorted order, and `skipped` is the names of non-PDF files.
  - `naturalCompare(a: string, b: string) -> number` — digit runs compared numerically, so `10` sorts after `9`.

- [ ] **Step 1: Write the failing tests**

```js
// naturalCompare
//   ['10 metals.pdf','9 acids.pdf','2 atoms.pdf'] sorts to 2, 9, 10

// planFolderUpload — flat folder
//   files at 'sci/01-a.pdf','sci/02-b.pdf' -> folderName 'sci', 2 chapters,
//   ordinals 0 and 1, no topics

// planFolderUpload — one level of sub-folders becomes topics
//   'sci/03-metals/3.1-properties.pdf' and 'sci/03-metals/3.2-uses.pdf'
//   -> one chapter named from the FOLDER ('03-metals'), 2 topics

// planFolderUpload — a PDF named like its folder is the chapter's own file
//   'sci/03-metals/03-metals.pdf' + 'sci/03-metals/3.1-x.pdf'
//   -> chapter relativePath is the matching file, 1 topic

// REVIEW FOCUS 1: 'non-PDF files are skipped and reported'
//   '.DS_Store', 'Thumbs.db', 'notes.docx' alongside 2 PDFs
//   -> 2 chapters, skipped has the 3 names, and none of them is a chapter

// REVIEW FOCUS 2: 'a folder with no PDFs yields no chapters'
//   only '.DS_Store' -> chapters [], skipped ['.DS_Store'], folderName still set

// planFolderUpload — deeper nesting is flattened to one level
//   'sci/03/a/b.pdf' -> treated as a topic of chapter '03', not a third level
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd edtech-frontend && node --test src/utils/folderImport.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement both functions in `src/utils/folderImport.js`**

`folderName` is the first segment of any `webkitRelativePath`. Treat a file as a PDF by extension, case-insensitively.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd edtech-frontend && node --test src/utils/folderImport.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add edtech-frontend/src/utils/folderImport.js edtech-frontend/src/utils/folderImport.test.js
git commit -m "admin: plan a folder of PDFs into ordered chapters and topics"
```

---

### Task 5: Folder upload in the panel

**Files:**
- Modify: `edtech-frontend/src/models/services/syllabusImportService.js`
- Modify: `edtech-frontend/src/views/pages/admin/SyllabusManagement/ImportFromPdfPanel.jsx`
- Modify: `edtech-frontend/src/views/pages/admin/SyllabusManagement/SyllabusManagement.jsx`
- Test: `edtech-frontend/src/models/services/syllabusImportService.test.js`

**Interfaces:**
- Consumes: `planFolderUpload` (Task 4), `POST /api/syllabus-import/analyze-file` (Task 2), the existing `previewMerge`.
- Produces:
  - `analyzeFile(file, { relativePath, ordinal }, onProgress) -> Promise<FileAnalysis>` in the service.
  - `analyzeFolder(fileList, { onFileDone, onError, signal }) -> Promise<Analysis>` — uploads serially, assembles the `detectedBy: 'folder'` analysis.

`analyzeFolder` uploads **every** PDF the plan names — chapter files *and* sub-folder topic files — and attaches each result to the right place, so a chapter comes out as `{ title, importKey, pageStart: null, pageEnd: null, file, topics: [{ name, file }] }`.

A topic's `name` is the `title` that `analyze-file` returned for **that topic's own PDF**. Since every topic file is uploaded through that endpoint anyway, its title and filename fallback are already computed server-side — **do not clean or derive any title on the client.** The last build had to delete a client-side copy of the server's title normalisation after it drifted; there must be no second one.

- [ ] **Step 1: Write the failing service tests**

```js
// 'analyzeFile posts multipart with relativePath and ordinal'
// 'analyzeFile surfaces the server message on a 400'
//   a 400 { message: 'This PDF is password-protected…' } rejects with that text

// 'analyzeFolder uploads serially and assembles a folder analysis'
//   stub 3 successful responses
//   assert detectedBy 'folder', confidence 'high', 3 chapters in ordinal order,
//   each carrying its own file, pageCount is the sum, folderName set
//   assert the requests were issued one at a time, not concurrently

// 'analyzeFolder uploads sub-folder PDFs as topics carrying their own file'
//   a plan with one chapter holding 2 topic files
//   assert 1 chapter with 2 topics, each topic's name is the `title` the
//   server returned for that topic's own PDF, each carrying its own file

// REVIEW FOCUS 4: 'analyzeFolder skips a failing file and keeps going'
//   file 2 of 3 rejects with a 400
//   assert 2 chapters, and warnings names the failed file
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd edtech-frontend && node --test src/models/services/syllabusImportService.test.js`
Expected: FAIL — `analyzeFile` / `analyzeFolder` are not exported.

- [ ] **Step 3: Implement `analyzeFile` and `analyzeFolder` in the service**

Follow the existing `analyzePdf` for the axios instance, auth header and progress callback. `analyzeFolder` awaits each upload in turn, collecting successes and pushing one warning per failure.

- [ ] **Step 4: Change the button and add the two-choice prompt in `SyllabusManagement.jsx`**

**Import from PDF** becomes **Import chapters**. Clicking opens a small prompt offering *Choose a folder* (one PDF per chapter) and *Choose a PDF* (one book, split into chapters). Two hidden inputs: the folder one carries `webkitdirectory multiple`, the file one is as today.

**REVIEW FOCUS 5:** feature-detect with `'webkitdirectory' in document.createElement('input')`; when false, hide the folder choice and go straight to the single-PDF picker rather than rendering a dead option.

- [ ] **Step 5: Show per-file progress and the folder source label in `ImportFromPdfPanel.jsx`**

While `analyzeFolder` runs, show `Reading 4 of 15 — 03-metals.pdf` with a Cancel that aborts the queue. Add the source label for `detectedBy: 'folder'`: "Read from 15 files in class10-science". On each chapter row whose `titleSource === 'filename'`, add a short note that the title came from the filename rather than the document.

- [ ] **Step 6: Run the frontend suite, lint and build**

Run: `cd edtech-frontend && node --test "src/**/*.test.js" && npm run lint && npx vite build`
Expected: PASS, no new lint warnings, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add edtech-frontend/src/models/services/ edtech-frontend/src/views/pages/admin/SyllabusManagement/
git commit -m "admin: import a folder of chapter PDFs"
```

---

### Task 6: Full-suite check

**Files:** none — verification only.

- [ ] **Step 1: Run the backend suite**

Run: `cd edtech-backend && npm test`
Expected: PASS, 0 fail, no skips. Count is at least 273 plus the tests added above.

- [ ] **Step 2: Run the frontend suite, lint and build**

Run: `cd edtech-frontend && node --test "src/**/*.test.js" && npm run lint && npx vite build`
Expected: PASS with no new lint findings.

- [ ] **Step 3: Confirm the single-PDF path still works end to end**

The whole point of keeping both modes. In the running app: import a single whole-subject PDF as before, confirm chapters still arrive with page ranges and the review panel still reads "Read from the PDF's bookmarks".

- [ ] **Step 4: Confirm the folder path and the no-overwrite guarantee**

Import a folder of chapter PDFs, Save, hand-add a chapter and attach a video to an imported chapter, Save, then re-import the **same folder**. Confirm the hand-made chapter and the video both survive and the hand-made chapter appears under YOUR OWN CHAPTERS.

- [ ] **Step 5: Commit any fixes**

```bash
git commit -am "syllabus folder import: suite fixes"
```
