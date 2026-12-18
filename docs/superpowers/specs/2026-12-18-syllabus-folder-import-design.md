# Syllabus folder import — design

Date: 2026-12-18
Status: approved in conversation (keep both modes; titles read from inside each PDF)
Builds on: `2026-12-17-syllabus-pdf-chapter-import-design.md` (merged to main as `f57a1f4`)

## Intent and why

The PDF chapter import assumes the admin has **one bound textbook** and splits it
into chapters by page range. That is not how this admin's content actually
arrives. They have a **folder of PDFs — one per chapter** — already split.

For them the detection tiers solve a problem they don't have, while the thing
they do need (turn these 15 files into 15 chapters) still has to be done by hand,
fifteen times.

So: the builder's **Import from PDF** button becomes **Import chapters**, and
accepts either a folder (one chapter per PDF inside it) or a single PDF (today's
behaviour, unchanged).

## Goals

1. Selecting a folder creates one chapter per PDF inside it, in the right order.
2. Each chapter's title is read from **inside** its PDF, falling back to the filename.
3. Each chapter links to its **own** file — no page ranges, because the splitting is already done.
4. A sub-folder's PDFs become that chapter's topics.
5. Re-importing a folder **merges**, under exactly the rules already built and tested:
   hand-made chapters, videos and topics are never touched; chapter `_id`s survive.
6. The single-PDF path keeps working, with its four-tier detection untouched.
7. The same review panel shows the result before anything is written.

## Non-goals

- Recursing more than one level deep. A folder of folders of folders is not supported.
- Non-PDF files in the folder. They are ignored, and the panel says how many were skipped.
- Reordering by anything but filename order (the admin reorders in the panel).
- Uploading a zip. The browser's own folder picker is the interface.
- Merging a folder import with a single-PDF import of the same subject into one
  coherent set. Each import merges against what is there; mixing modes is allowed
  but not specially reconciled.

## Anti-goals

- **Weakening the no-overwrite guarantee.** It is the reason the last build took
  two fix rounds on one module. Folder mode reuses that module and must not
  loosen it.
- **N silent uploads.** A folder is many files and many seconds. If the admin
  cannot see which file is uploading and cannot cancel, it will feel broken.
- **Guessed titles presented as certain.** A title read from a PDF's innards is a
  guess. It must be visibly editable and the panel must say where it came from.

## Constraints (verified in the merged code)

| Constraint | Where | Consequence |
|---|---|---|
| `applyImport` threads one shared `ctx.file` into every chapter, topic and resource | `syllabusImportMerge.js:67,86,90,130,189,207` | Needs a per-chapter `file` override — the one real change to the merge |
| Upload endpoint caps at **one file per request** | `uploadRoutes.js` `UPLOAD_LIMITS` (`files: 1`) | A folder is N sequential uploads; no backend upload change needed |
| `detectedBy` is a plain `String`, no enum | `models/Syllabus.js:38` | `'folder'` needs no migration |
| A resource with `pageStart: null` already means "the whole file" | Task 2 + `resourceLinks.js` | Folder chapters need no new student-side work at all |
| `scanHeadings`, `extractPageText` already exported and tested | `headingDetection.js:95` | Title extraction reuses them; no new heuristics module |
| `buildImportKey(fileHash, title, ordinal)` | `chapterStructure.js` | Each folder file has its own hash, so `ordinal` is 0 and the key can be built per file |
| `preview-merge` already merges against the form's chapters | `syllabusImportRoutes.js` | Folder mode inherits placeholder-subject support for free |

## Approaches considered

### A. One multipart request carrying the whole folder — *rejected*
Raise `files` to N and post every PDF at once.
- **Against:** a 20-file folder is easily 200 MB in one request; no per-file
  progress; one failure loses the whole batch; and it changes the shared upload
  config that the single-file path depends on.

### B. N sequential single-file uploads, assembled client-side — **chosen**
Each PDF goes through a new `analyze-file` endpoint, one at a time. The client
collects the results and assembles the analysis.
- **For:** reuses the upload path untouched; natural per-file progress and
  cancellation; one bad file is skipped, not fatal; each file's `importKey` is
  computed server-side from its own hash, so no key logic reaches the client.
- **Against:** N round trips; the client assembles the chapter list (but not the
  keys, which is what matters).

### C. Client-side PDF parsing — *rejected*
Read titles in the browser with pdfjs.
- **Against:** duplicates detection logic across the stack — the exact mistake
  corrected during the last build when the panel was re-implementing title
  normalisation.

**Decision: B.**

## The design

### 1. Title extraction — new, small, pure-ish

New export in `services/pdfStructureService.js`:
`readChapterTitle(buffer, { loadDocument }) -> Promise<{ title, pageCount }>`

Best-first, mirroring the existing tier discipline:
1. The PDF outline's **first top-level bookmark**, if the document has one.
2. Otherwise the **largest-font line in the top third of page 1**, via the
   existing `scanHeadings` over `extractPageText` — a level-1 heading if one is found.
3. Otherwise `''`, and the caller falls back to the cleaned filename.

A title that is only a chapter prefix (`Chapter 4`) is kept as-is; `normaliseTitle`
already guarantees a non-empty key for those.

**My call:** the filename fallback cleans the same way the rejected naming option
described — strip a leading number and separator, turn `-`/`_` into spaces,
collapse whitespace. The leading number is still used for ordering even when the
title comes from inside the PDF, because filenames are the only reliable order signal.

### 2. `POST /api/syllabus-import/analyze-file`

Admin-only, multipart field `file`, PDF only — same multer config as `analyze`.

Body also carries `relativePath` (the browser's `webkitRelativePath`) and `ordinal`.

Stores the file, hashes it, calls `readChapterTitle`, and returns:

```json
{ "file": { "url": "…", "filename": "01-chemical-reactions.pdf",
            "fileHash": "9f2c…", "pageCount": 18 },
  "title": "Chemical Reactions",
  "titleSource": "outline" | "heading" | "filename",
  "relativePath": "class10-science/01-chemical-reactions.pdf",
  "importKey": "3ab1…" }
```

Side-effect-free with respect to syllabus data, like `analyze`. The same four
`PdfReadError` reasons map to the same admin-facing sentences; **a file that fails
is reported and skipped, not fatal to the batch.**

### 3. Assembling the analysis — client side

The panel uploads each PDF in filename order, showing `Reading 4 of 15 — 03-metals.pdf`,
with a Cancel that stops the queue. It then assembles the existing `Analysis` shape:

```js
{ detectedBy: 'folder', confidence: 'high', pageCount: <sum>,
  warnings: [ '2 files were skipped (not PDFs).' ],
  folderName: 'class10-science',
  chapters: [ { title, importKey, pageStart: null, pageEnd: null,
                file: { url, filename, fileHash, pageCount },
                topics: [ { name, file: {…} } ] } ] }
```

`confidence` is `'high'` — one file per chapter is not a guess. The *title* may be
a guess, which is what `titleSource` is for.

Then `preview-merge` as today. No new merge endpoint.

### 4. The one merge change

`applyImport` and its helpers read `ctx.file`. They become `incoming.file ?? ctx.file`,
so a chapter carrying its own file wins and a single-PDF import is unchanged.

Consequences, all already supported:
- A folder chapter's resource gets `pageStart`/`pageEnd` `null` and
  `title: '<Chapter title>'` (no `(pages A–B)` suffix, which would be a lie).
- `duration` reads `'<n> pages'` from that file's own page count.
- `source.fileHash` is that chapter's own hash, so re-importing a folder where
  only one chapter changed re-stamps only that chapter.

**This is the only change to the module that carries the no-overwrite guarantee.**
Every existing merge test must pass unmodified, and the mutation-verified
idempotency and topic-identity tests are the gate.

### 5. Sub-folders become topics

One level only. `chapter-3/3.1-properties.pdf` becomes a topic named from that
PDF by the same rules, carrying its own file as a topic resource. A chapter folder
containing a PDF named like the folder itself is treated as the chapter's own file.

### 6. The button

**Import from PDF** → **Import chapters**, opening a two-choice prompt:
*Choose a folder* (one PDF per chapter) or *Choose a PDF* (one book, split into
chapters). Folder selection uses `<input type="file" webkitdirectory multiple>`,
which every current desktop browser supports. On a browser without it, the folder
option is hidden and the single-PDF path is offered alone.

The review panel gains one source label: `'folder'` → "Read from 15 files in
class10-science", plus a per-row note when `titleSource === 'filename'` so the
admin knows which titles were guessed from a filename rather than read from the document.

## What's left to the builder

- Exact copy for the two-choice prompt and the progress line.
- Whether the per-file queue runs strictly serially or two at a time (serial is
  specified; two is acceptable if progress stays legible).
- Whether `readChapterTitle` lives in `pdfStructureService.js` or its own module —
  that file is ~370 lines and was already flagged as growing.

## Testing

- `readChapterTitle`: outline-first, heading fallback, empty fallback, a scanned
  PDF with no text, a password-protected file.
- `analyze-file`: returns a stable `importKey` for the same bytes; skips and reports
  a non-PDF; writes nothing to the syllabus collection.
- Merge: a chapter carrying its own `file` uses it; a chapter without one falls back
  to `ctx.file`; **every pre-existing merge test passes unmodified**.
- Folder re-import: changing one file's contents re-stamps only that chapter.
- A hand-made chapter and a hand-added video survive a folder re-import.
