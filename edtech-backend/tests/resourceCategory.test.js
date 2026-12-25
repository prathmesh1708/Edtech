// Chapter PDF / Question PDF rules, and the clean-up of data stored before they existed.
// Run with: node --test tests/resourceCategory.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isQuestionName, defaultCategory, categoryOf, categoryForImportedFile, chapterMatchName,
} from '../utils/resourceCategory.js';
import { isStarterChapter, liftQuestionTopics } from '../utils/chapterCleanup.js';
import { planQuestionPdfMigration } from '../utils/questionPdfMigration.js';
import { materialToResource } from '../utils/syllabusHelpers.js';

test('recognises question names and leaves ordinary chapter names alone', () => {
  for (const name of [
    'Important Questions and PYQs', 'light_pyq.pdf', 'PYQs2024.pdf', 'MCQ-set-1.pdf',
    'Previous Year Papers', 'Sample Paper 3', 'worksheet.pdf', 'Question Bank', 'महत्वपूर्ण प्रश्न',
  ]) assert.equal(isQuestionName(name), true, name);
  for (const name of [
    'Electric Charges and Fields', 'Wave Optics.pdf', 'Paper and Fibre', 'Unquestionable', 'Sequences', '', null,
  ]) assert.equal(isQuestionName(name), false, String(name));
});

test('a stored category wins over the name; only whole PDFs default to question', () => {
  assert.equal(categoryOf({ title: 'Important Questions', category: 'chapter' }), 'chapter');
  assert.equal(categoryOf({ title: 'Important Questions' }), 'question');
  assert.equal(defaultCategory({ title: 'Important Questions', type: 'PDF' }), 'question');
  assert.equal(defaultCategory({ title: 'Important Questions', type: 'video' }), 'chapter');
  assert.equal(defaultCategory({ title: 'Exercise Questions', type: 'pdf', pageStart: 9 }), 'chapter');
  assert.equal(defaultCategory(undefined), 'chapter');
});

test('an imported file is judged by its own name and inner folders, not the outer ones', () => {
  const at = (relativePath, title = '') => categoryForImportedFile({ relativePath, title });
  assert.equal(at('Questions/Light/Light.pdf'), 'chapter');
  assert.equal(at('Physics/Light/Questions/set-1.pdf'), 'question');
  assert.equal(at('Physics/light-pyq.pdf'), 'question');
  assert.equal(at('Physics/Light/b.pdf', 'Important Questions and PYQs'), 'question');
});

test('a question filename names the same chapter as the chapter file', () => {
  const same = [
    ['01 Electric Charges and Fields.pdf', 'Electric Charges and Fields - Important Questions and PYQs.pdf'],
    ['02-light.pdf', '02-light-questions.pdf'],
    ['Chapter 1.pdf', 'Chapter 1 Questions.pdf'],
    ['Light.pdf', 'Important Questions of Light.pdf'],
  ];
  for (const [chapter, questions] of same) assert.equal(chapterMatchName(questions), chapterMatchName(chapter));
  assert.equal(chapterMatchName('Important Questions and PYQs.pdf'), '');
});

test('question-type educational materials land in the question section', () => {
  assert.equal(materialToResource({ materialType: 'Previous Year Papers', fileUrl: 'u' }).category, 'question');
  assert.equal(materialToResource({ materialType: 'PDF Notes', fileUrl: 'u' }).category, 'chapter');
});

const starter = (extra = {}) => ({
  _id: 'starter', title: 'Chapter 1: Overview & Intro', description: 'Basic fundamentals and core topics',
  progress: 0, resources: [], topics: [{ name: 'Topic 1.1', resources: [] }], source: { kind: '' }, ...extra,
});
const imported = { kind: 'pdf-import', importKey: 'k' };
const pdf = (title, url, source = imported) => ({ _id: `r-${url}`, title, type: 'pdf', url, pageStart: null, source });
const withQuestionTopic = () => ({
  _id: 'ch', title: 'Light', source: imported,
  resources: [pdf('Light', 'light.pdf')],
  topics: [
    { _id: 't1', name: 'Reflection', resources: [], source: imported },
    { _id: 't2', name: 'Important Questions and PYQs', resources: [pdf('Important Questions and PYQs', 'q.pdf')], source: imported },
  ],
});

test('only an unused starter chapter counts as one', () => {
  assert.equal(isStarterChapter(starter()), true);
  for (const used of [
    { title: 'Chapter 1: My intro' }, { description: 'Edited' }, { progress: 10 }, { source: imported },
    { resources: [pdf('x', 'x.pdf')] }, { topics: [{ name: 'Real topic', resources: [] }] },
    { topics: [{ name: 'Topic 1.1', resources: [pdf('x', 'x.pdf')] }] },
  ]) assert.equal(isStarterChapter(starter(used)), false, JSON.stringify(used));
});

test('lifting moves only import-owned question files, and keeps their _id', () => {
  const lifted = liftQuestionTopics(withQuestionTopic());
  assert.deepEqual(lifted.topics.map((t) => t.name), ['Reflection']);
  assert.deepEqual(lifted.resources.map((r) => [r._id, r.category]), [['r-light.pdf', undefined], ['r-q.pdf', 'question']]);

  const untouched = [
    (ch) => { ch.topics[1].source = { kind: '' }; },
    (ch) => { ch.topics[1].resources.push(pdf('Mine', 'mine.pdf', { kind: '' })); },
    (ch) => { ch.topics[1].resources = []; },
    (ch) => { ch.topics[1].resources[0].url = 'light.pdf'; },
  ];
  for (const change of untouched) {
    const chapter = withQuestionTopic();
    change(chapter);
    assert.equal(liftQuestionTopics(chapter), chapter);
  }
});

test('the migration plan moves, labels and removes, then has nothing left to do', () => {
  const before = [starter(), withQuestionTopic()];
  const copy = structuredClone(before);
  const plan = planQuestionPdfMigration(before);
  assert.deepEqual(before, copy, 'the input is not modified');
  assert.deepEqual(plan.removed, ['Chapter 1: Overview & Intro']);
  assert.deepEqual(plan.moved, [{ chapter: 'Light', title: 'Important Questions and PYQs' }]);
  assert.deepEqual(plan.chapters[0].resources.map((r) => r.category), ['chapter', 'question']);
  assert.equal(planQuestionPdfMigration(plan.chapters), null);
});

test('the migration keeps a starter that is the only chapter or is still referenced', () => {
  assert.equal(planQuestionPdfMigration([starter()]), null);
  const plan = planQuestionPdfMigration([starter(), withQuestionTopic()], { keepChapterIds: new Set(['starter']) });
  assert.deepEqual(plan.removed, []);
  assert.equal(plan.chapters.length, 2);
});
