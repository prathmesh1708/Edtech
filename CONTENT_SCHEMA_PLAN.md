# Content Schema Redesign — Analysis & Implementation Plan

Goal: one canonical place in MongoDB for subjects, chapters, topics and their
content (PDFs, videos, quizzes, links), so everything an admin adds is fetched
from the database and visible to students.

---

## 1. What exists today

Eight collections model overlapping concepts. Live document counts:

| Collection | Docs | Role today |
|---|---:|---|
| `Syllabus` | 13 | Subject + embedded chapters + embedded topics. Read by the public site. |
| `Subject` | 1 | A *second* subject list, admin-only. Barely used. |
| `Chapter` | 4 | A *third* chapter list, not linked to `Syllabus.chapters`. |
| `EducationalMaterial` | 3 | The only place holding PDFs / videos. |
| `StudyMaterial` | 0 | Correctly designed with refs — never used, dead. |
| `Board` | 5 | Board master list, not referenced by anything. |
| `GlobalSyllabus` | 4 | Academic-year wrapper, referenced only by `Board`. |
| `ContentApproval` | 3 | Review queue, duplicates material fields. |

### 1.1 The five real defects

**D1 — Everything is joined by free text, not references.**
`EducationalMaterial` locates itself with
`board: 'CBSE'`, `classId: 'Class 10'`, `subject: 'Mathematics'`,
`chapter: 'Chapter 1: Real Numbers'`. Renaming a chapter silently orphans its
material. There is no foreign key anywhere in the content path.

**D2 — The same value is stored in incompatible spellings.**
`Syllabus.board` holds `'cbse'`, `'mp'`, `'state'`; `Subject.board` holds
`'CBSE'`, `'MP Board'`; `Board.boardName` holds `'CBSE'`.
Class is `'10'` in `Syllabus`, `'Class 10'` in `Subject`/`Chapter`.
`normBoard()` / `normClass()` exist only to paper over this at read time, and
every new query has to remember to call them.

**D3 — Admin-uploaded content never reaches students.**
`EducationalMaterial` is written by the admin panel but no student page reads
it. `StudyMaterials.jsx` renders DIKSHA results only; `SubjectDetail` reads
`Syllabus.chapters`. The three uploaded materials are unreachable in the app.
This is the general form of the Class 1 topic problem.

**D4 — Two unlinked chapter stores.**
`Syllabus.chapters[]` (embedded, what students see) and the `Chapter`
collection (what `ChapterManagement.jsx` edits). Editing one does not affect
the other.

**D5 — Per-user state is stored globally.**
`topicSchema.completed` and `chapterSchema.progress` live on the shared
document. One student marking a topic complete changes it for every student.

---

## 2. Target schema

Five collections. Canonical keys, ObjectId refs, per-user progress split out.

### 2.1 `Board`
```js
{
  slug:      String,  // 'cbse' | 'icse' | 'ib' | 'state-mp'  — unique, canonical
  name:      String,  // 'CBSE', 'MP Board'                    — display only
  code:      String,  // 'MPBSE'
  type:      String,  // 'national' | 'state' | 'international'
  stateName: String,
  dikshaValue: String,// 'CBSE' | 'State (Madhya Pradesh)' | null
  status:    String,  // 'active' | 'inactive'
}
```
`slug` becomes the one board identity used by the API, the UI pills and the
DIKSHA mapper. `dikshaValue` replaces the hand-written `STATE_NAMES` table in
`dikshaMapper.js`.

Index: `{ slug: 1 }` unique.

### 2.2 `Subject`
```js
{
  board:       ObjectId -> Board,   // required
  classNumber: Number,              // 1..12, required  (never 'Class 10')
  slug:        String,              // 'mathematics'
  name:        String,              // 'Mathematics (MPBSE Ganit)'
  code:        String,              // 'MP-MATH-10'
  description: String,
  color:       String,
  icon:        String,
  order:       Number,
  price:       Number,
  quarterlyDiscount: Number,
  yearlyDiscount:    Number,
  status:      String,              // 'published' | 'draft'
  isDeleted:   Boolean,
}
```
Index: `{ board: 1, classNumber: 1, slug: 1 }` unique; `{ board: 1, classNumber: 1, status: 1 }`.

### 2.3 `Chapter`
```js
{
  subject:     ObjectId -> Subject, // required
  number:      Number,              // 1, 2, 3
  title:       String,
  description: String,
  learningObjectives: String,
  estimatedMinutes:   Number,
  topics: [{                        // embedded: always read with the chapter
    _id:   ObjectId,
    name:  String,
    order: Number,
  }],
  status:    String,
  isDeleted: Boolean,
}
```
Index: `{ subject: 1, number: 1 }` unique.

Topics stay embedded (small, always fetched together, never queried alone).
`completed` is **removed** — see `UserProgress`.

### 2.4 `ContentItem` — the unified PDF / video / quiz store
Replaces `EducationalMaterial`, `StudyMaterial` and the `resources[]` embedded
in `Syllabus.chapters`.
```js
{
  subject: ObjectId -> Subject,   // required — the main query axis
  chapter: ObjectId -> Chapter,   // optional: subject-level content allowed
  topicId: ObjectId,              // optional: points into chapter.topics

  title:       String,
  description: String,
  kind:        String,  // 'pdf'|'video'|'image'|'ppt'|'doc'|'audio'
                        // |'assignment'|'worksheet'|'sample_paper'
                        // |'previous_year'|'quiz'|'link'
  url:         String,  // https only, validated
  fileSize:    Number,  // bytes, not '2.5 MB'
  durationSec: Number,  // videos
  language:    String,
  tags:        [String],
  order:       Number,

  source:      String,  // 'upload' | 'diksha' | 'youtube' | 'external'
  externalId:  String,  // DIKSHA do_… id, for dedup
  license:     String,
  attribution: { creator: String, organisation: String },

  status:     String,   // 'draft'|'pending_review'|'approved'|'published'|'rejected'
  visibility: String,   // 'public'|'student_only'|'private'
  version:    Number,
  versionHistory: [{ version, url, updatedBy, updatedAt, notes }],

  createdBy: ObjectId -> Admin,
  isDeleted: Boolean,
}
```
Indexes:
`{ subject: 1, status: 1, visibility: 1 }`,
`{ chapter: 1, order: 1 }`,
`{ externalId: 1 }` sparse unique,
`{ title: 'text', tags: 'text' }`.

One collection answers every student query:
*all content for a subject*, *for a chapter*, *videos only*, *search*.

### 2.5 `UserProgress` — per-user, split out of the content
```js
{
  user:    ObjectId -> User,
  subject: ObjectId -> Subject,
  chapter: ObjectId -> Chapter,
  topicId: ObjectId,
  contentItem: ObjectId -> ContentItem,
  state:       String,  // 'not_started' | 'in_progress' | 'completed'
  percent:     Number,
  lastPositionSec: Number,  // video resume
  completedAt: Date,
}
```
Index: `{ user: 1, subject: 1 }`, `{ user: 1, chapter: 1 }`,
`{ user: 1, contentItem: 1 }` unique.

Fixes D5: chapter progress becomes a computed aggregate per user.

### 2.6 Dropped
- `StudyMaterial` → folded into `ContentItem`.
- `EducationalMaterial` → migrated into `ContentItem`.
- `GlobalSyllabus` → keep as an academic-year label only, or drop.
- `ContentApproval` → replaced by `ContentItem.status` + a small
  `ContentReview` log `{ contentItem, reviewer, status, remarks, at }`.

---

## 3. API surface

Public / student:
```
GET /api/catalog/boards
GET /api/catalog/subjects?board=cbse&class=1
GET /api/catalog/subjects/:subjectId
GET /api/catalog/subjects/:subjectId/chapters
GET /api/catalog/chapters/:chapterId            -> chapter + topics + content
GET /api/catalog/content?subject=&chapter=&kind=&q=&page=&limit=
GET /api/catalog/content/:id
```
Admin (`...adminOnly`): full CRUD on boards, subjects, chapters, content, plus
`PATCH /api/admin/content/:id/status` for review.

Rules:
- Resolve `board` slug + `classNumber` **once** at the edge, then query by
  ObjectId. `normBoard`/`normClass` survive only as request parsers.
- Student endpoints always filter `status: 'published'`, `isDeleted: false`,
  and `visibility != 'private'`.
- **No synthesized placeholders.** An empty class returns `[]` and the UI says
  so. The `curated-*` ids are what made saved edits disappear.

---

## 4. Migration

**P1 — Add models and indexes.** New files beside the old ones. Nothing reads
them yet. No behaviour change.

**P2 — Backfill script** (`scripts/migrate-content.js`, idempotent, dry-run first):
1. Upsert `Board` from the frontend `BOARDS` + `STATE_BOARDS` constants, filling
   `dikshaValue` from the live DIKSHA facet list.
2. For each `Syllabus` doc: `normBoard`/`normClass` → `Subject`; each embedded
   chapter → `Chapter` + topics; each `resources[]` entry → `ContentItem`.
3. For each `Subject` (old) not already matched by `(board, class, name)` →
   `Subject`.
4. For each `Chapter` (old): match `(board, class, subject)` by normalized
   string → attach to its `Subject`; log unmatched rows instead of guessing.
5. For each `EducationalMaterial` → `ContentItem`, resolving `chapter` by
   title; unresolved ones land as subject-level content, never dropped.
6. Write `migration-report.json`: counts in, counts out, every unmatched row.

**P3 — Read path.** Point `SubjectDetail`, `ChapterView`, `StudyMaterials` and
`Courses` at `/api/catalog/*`. Students see uploaded PDFs and videos for the
first time (fixes D3). Keep DIKSHA as a clearly separate section.

**P4 — Write path.** Admin pages write to the new endpoints. Delete the
duplicate chapter editor so there is one place to edit a chapter (fixes D4).

**P5 — Progress.** Introduce `UserProgress`; chapter progress becomes a
per-user aggregate (fixes D5).

**P6 — Retire.** Drop the old collections once the report is clean and the UI
has run on the new path. Keep a database dump first.

---

## 5. Risks

- **Step P2.4 is the lossy one.** Old `Chapter` rows join by free text; some
  will not match. They are logged, never silently dropped.
- **Removing placeholders changes what the site shows.** Classes with no real
  content will go from five fake subjects to an honest empty state. Decide
  whether to seed real content for those classes before P3, or ship the empty
  state deliberately.
- `Syllabus._id` is a `String` (`sys-…`, `curated-…`); new `_id`s are
  ObjectIds. Keep `legacyId: String` indexed on `Subject` so old bookmarks and
  URLs still resolve.
- Do P1+P2 behind the existing API first; P3 is the only step users notice.

---

## 6. Suggested order

1. P1 models + indexes
2. P2 migration script with dry-run + report
3. Review the report, fix unmatched rows
4. P3 read endpoints + frontend switch
5. P4 admin write path
6. P5 progress
7. P6 retire old collections
