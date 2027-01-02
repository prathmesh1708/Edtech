# Class 9 Study Material — generation plan

Goal: for every CBSE Class 9 chapter, two branded Study Wisely PDFs
(1 = notes/summary/important topics, 2 = 60 important questions + PYQs),
laid out so the existing admin **folder import** ingests them unchanged.

## 1. Why this layout (from the codebase)

- `edtech-frontend/src/utils/folderImport.js` — one picked folder per subject;
  a sub-folder = one chapter; the PDF named exactly like its folder is the
  chapter's own document, every other PDF in it is a topic/question file.
- `edtech-backend/utils/resourceCategory.js` — `categoryForImportedFile()` reads
  the segments *below* the chapter folder, so a filename containing
  "Questions / PYQs / Important Questions" is filed as `category: 'question'`.
- `edtech-backend/routes/syllabusImportRoutes.js` `POST /analyze-file` — reads the
  title out of the PDF itself (falls back to `cleanFilenameTitle`), so the H1 on
  page 1 must be the clean chapter name.
- `edtech-backend/utils/syllabusImportMerge.js` — re-import is non-destructive and
  idempotent; chapter PDF and question PDFs are separate slots (guarantee 10).
- Student side renders exactly two cards, Chapter and Questions
  (commit 51e506d), matching the two-PDF design.

So the generated tree is:

```
study-material/out/CBSE/Class 9/Science/
  01 Matter in Our Surroundings/
    01 Matter in Our Surroundings.pdf          -> chapter PDF
    01 Matter in Our Surroundings - Important Questions and PYQs.pdf  -> question PDF
  02 Is Matter Around Us Pure/
    ...
```

Admin flow afterwards: Syllabus Management → Import from PDF → pick the subject
folder → review → Apply → Save. No backend change required.

## 2. Pipeline (`study-material/_generator`)

Already has `puppeteer-core`. Add:

| file | role |
|---|---|
| `syllabus/class9.json` | source of truth: subjects → chapters (number, name, unit, marks) |
| `content/<subject>/<nn>-<slug>.json` | per-chapter content: summary, important topics, tables, formulas, mistakes, 60 questions |
| `templates/chapter.hbs`, `templates/questions.hbs` | HTML matching the Study Wisely sample (navy headings, watermark, header/footer, "© Study Wisely · www.studywisely.in", page x of y) |
| `src/render.js` | content JSON + template → HTML → `page.pdf()` via puppeteer-core |
| `src/build.js` | walks the syllabus, writes the folder tree above |
| `src/validate.js` | schema + count checks before any render |

`validate.js` gates the build: exactly 60 questions, the 1/2/3/4/5-mark split,
every MCQ has 4 options and one answer, every answer non-empty, PYQ-tagged items
carry a year, title matches the chapter name.

## 3. Question mix per chapter (60)

1 mark ×26 (MCQ, one-liners, 5 assertion–reason) · 2 marks ×14 ·
3 marks ×10 · 4 marks ×3 case studies · 5 marks ×7.
6–8 marked "Based on CBSE …" with the same disclaimer block the sample uses.

## 4. Scope and sourcing

CBSE Class 9 (2026-27), 5 subjects, ~66 chapters → ~132 PDFs, ~4000 questions:

- Science 12 · Maths 12 (NCERT 2026-27) · Social Science 20 (History 5,
  Geography 6, Civics 5, Economics 4) · English 18 (Beehive 8 + Moments 10) ·
  Hindi (Kshitij + Kritika).

Sourcing: the NCERT syllabus and CBSE sample/board papers (cbse.gov.in,
cbseacademic.nic.in) set *what* is asked; question text is reworded and all
answers written fresh — no verbatim copying from coaching sites, so the
"content is Study Wisely's" claim on each page holds up.

## 5. Phasing

1. Pipeline + templates + validator, proven on Science ch. 1 (2 PDFs, imported
   end-to-end in the admin panel).
2. Science (12 chapters) → import → confirm both cards on the student chapter page.
3. Maths, then Social Science, then English, then Hindi.
4. Optional: `scripts/import-folder.js` to POST the tree straight to
   `/api/syllabus-import/analyze-file` + `preview-merge` for bulk runs.

## 6. Checks before each subject ships

- `node src/validate.js <subject>` clean.
- Import dry run shows every chapter as NEW, no "no single chapter matches" warning.
- Spot-check 3 chapters' answers against NCERT.
