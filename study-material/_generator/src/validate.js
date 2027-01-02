'use strict';
/*
 * Gate on content files: a chapter that fails here is never rendered.
 *
 * The counts are the product promise (60 questions per chapter, with a usable
 * spread of mark weights), and the title rule is a hard technical requirement:
 * the backend importer reads the chapter name out of the PDF, so a content file
 * whose name drifts from the syllabus would import as a second, duplicate chapter.
 */

const QUESTION_TOTAL = 60;
// Floors, not exact counts: a chapter with little numerical work may earn its
// 3-mark questions elsewhere, but every paper shape must still be represented.
const MIN_PER_MARK = { 1: 20, 2: 10, 3: 6, 4: 2, 5: 4 };
const MIN_PYQ = 5;

function validateChapter(ch, { expected } = {}) {
  const e = [];
  const need = (cond, msg) => { if (!cond) e.push(msg); };

  need(ch.name, 'name is missing');
  if (expected) {
    need(ch.name === expected.name, `name "${ch.name}" does not match the syllabus name "${expected.name}"`);
    need(ch.number === expected.number, `number ${ch.number} does not match the syllabus number ${expected.number}`);
  }
  need(ch.board && ch.classId && ch.subject, 'board, classId and subject are all required');
  need(typeof ch.summary === 'string' && ch.summary.length > 80, 'summary is missing or too short');
  need(Array.isArray(ch.sections) && ch.sections.length >= 3, 'at least 3 content sections are required');

  for (const [i, s] of (ch.sections || []).entries()) {
    const at = `section ${i + 1} (${s.heading || 'untitled'})`;
    if (s.type === 'table') {
      need(Array.isArray(s.headers) && s.headers.length, `${at}: table needs headers`);
      need(Array.isArray(s.rows) && s.rows.length, `${at}: table needs rows`);
      for (const [j, r] of (s.rows || []).entries()) {
        need(r.length === (s.headers || []).length, `${at}: row ${j + 1} has ${r.length} cells, expected ${(s.headers || []).length}`);
      }
    } else if (s.type === 'list') {
      need(Array.isArray(s.items) && s.items.length, `${at}: list needs items`);
    } else {
      need(s.text && String(s.text).length, `${at}: text is empty`);
    }
  }

  const qs = Array.isArray(ch.questions) ? ch.questions : [];
  need(qs.length === QUESTION_TOTAL, `expected ${QUESTION_TOTAL} questions, found ${qs.length}`);

  const byMark = {};
  for (const [i, q] of qs.entries()) {
    const at = `question ${i + 1}`;
    need(q.q && q.q.length > 5, `${at}: question text is missing`);
    need([1, 2, 3, 4, 5].includes(q.marks), `${at}: marks must be 1-5, found ${q.marks}`);
    const answer = Array.isArray(q.answer) ? q.answer.join(' ') : q.answer;
    need(answer && String(answer).trim().length > 1, `${at}: answer is empty`);
    if (q.options) {
      need(q.options.length === 4, `${at}: an MCQ needs exactly 4 options, found ${q.options.length}`);
      need(/^\([abcd]\)/.test(String(Array.isArray(q.answer) ? q.answer[0] : q.answer)),
        `${at}: an MCQ answer must start with the chosen option, e.g. "(c) ..."`);
    }
    if (q.pyq !== undefined) {
      // A citation, not a year. Class 9 has no CBSE board paper, so a chapter's
      // real sources are NCERT exercises, the NCERT Exemplar and - for Class 10
      // and 12 later - named board and sample papers. Anything vaguer than a
      // nameable document must not be printed as a source on the page.
      need(typeof q.pyq === 'string' && q.pyq.trim().length >= 6,
        `${at}: a source tag must name a real document, found "${q.pyq}"`);
    }
    byMark[q.marks] = (byMark[q.marks] || 0) + 1;
  }
  for (const [marks, min] of Object.entries(MIN_PER_MARK)) {
    need((byMark[marks] || 0) >= min, `only ${byMark[marks] || 0} questions worth ${marks} mark(s), at least ${min} are needed`);
  }
  const pyqs = qs.filter((q) => q.pyq).length;
  need(pyqs >= MIN_PYQ, `only ${pyqs} questions are tagged to a real paper, at least ${MIN_PYQ} are needed`);

  return e;
}

module.exports = { validateChapter, QUESTION_TOTAL };
