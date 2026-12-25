// Run with: node --test src/utils/syllabusChapterForm.test.js
//
// The subject of these tests is a trap, not a feature: both functions rebuild a
// chapter field by field, so any field they do not name is dropped. When the field
// is `source`, the drop is invisible — the syllabus saves, the page renders, the
// whole suite stays green — and every imported chapter quietly becomes hand-made,
// so the next import of the same PDF appends duplicates instead of updating them.
// This feature has already lost a field this way twice.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { toFormChapter, cleanChaptersForSave } from './syllabusChapterForm.js';

const chapterSource = {
  kind: 'pdf-import',
  importKey: 'a'.repeat(40),
  fileHash: 'b'.repeat(64),
  detectedBy: 'outline',
  importedAt: '2026-12-17T10:00:00.000Z'
};
const topicSource = { ...chapterSource, importKey: 'c'.repeat(40) };

// A chapter as the merge returns it / as the API stores it.
const importedChapter = () => ({
  _id: 'ch-1',
  title: 'Metals and Non-metals',
  description: 'Detected from the textbook.',
  progress: 55,
  resources: [{
    title: 'Metals and Non-metals (pages 41–62)',
    type: 'pdf',
    url: 'http://localhost:5000/uploads/book.pdf',
    provider: '',
    duration: '22 pages',
    pageStart: 41,
    pageEnd: 62,
    source: { kind: 'pdf-import', importKey: 'a'.repeat(40) }
  }],
  topics: [{
    _id: 't-1',
    name: 'Properties of Metals',
    completed: true,
    resources: [],
    source: topicSource
  }],
  source: chapterSource
});

const handMadeChapter = () => ({
  _id: 'ch-hand',
  title: 'Revision Strategy',
  description: '',
  progress: 0,
  resources: [{ title: 'Kickoff', type: 'video', url: 'https://youtu.be/abc', provider: 'youtube', duration: '12:30' }],
  topics: [{ _id: 't-h', name: 'How to revise', completed: false, resources: [] }]
});

describe('toFormChapter', () => {
  it('carries a chapter and a topic source into the form', () => {
    const form = toFormChapter(importedChapter());
    assert.deepEqual(form.source, chapterSource);
    assert.deepEqual(form.topics[0].source, topicSource);
  });

  it('keeps the chapter and topic _id, so student progress keeps pointing at them', () => {
    const form = toFormChapter(importedChapter());
    assert.equal(form._id, 'ch-1');
    assert.equal(form.topics[0]._id, 't-1');
    assert.equal(form.topics[0].completed, true);
  });

  it('keeps the page range and source of the import-owned resource', () => {
    const [resource] = toFormChapter(importedChapter()).resources;
    assert.equal(resource.pageStart, 41);
    assert.equal(resource.pageEnd, 62);
    assert.equal(resource.source.kind, 'pdf-import');
  });

  it('adds no source to a hand-made chapter or topic', () => {
    const form = toFormChapter(handMadeChapter());
    assert.ok(!('source' in form));
    assert.ok(!('source' in form.topics[0]));
  });

  it('invents no topic for a chapter without any, and accepts string topics', () => {
    assert.deepEqual(toFormChapter({ title: 'X', topics: [] }).topics, []);
    assert.deepEqual(toFormChapter({ title: 'X' }).topics, []);
    assert.deepEqual(toFormChapter({ title: 'X', topics: ['Only a name'] }).topics, [{ name: 'Only a name', resources: [] }]);
  });
});

describe('cleanChaptersForSave', () => {
  it('carries a chapter and a topic source into the save payload', () => {
    const [saved] = cleanChaptersForSave([importedChapter()]);
    assert.deepEqual(saved.source, chapterSource);
    assert.deepEqual(saved.topics[0].source, topicSource);
  });

  it('keeps the page range and source of the import-owned resource', () => {
    const [resource] = cleanChaptersForSave([importedChapter()])[0].resources;
    assert.equal(resource.pageStart, 41);
    assert.equal(resource.pageEnd, 62);
    assert.equal(resource.source.kind, 'pdf-import');
  });

  it('adds no source to a hand-made chapter or topic', () => {
    const [saved] = cleanChaptersForSave([handMadeChapter()]);
    assert.ok(!('source' in saved));
    assert.ok(!('source' in saved.topics[0]));
  });

  it('trims, supplies a fallback title, and drops blank topic names without inventing one', () => {
    const [saved] = cleanChaptersForSave([{ title: '  ', topics: [{ name: '  ' }, { name: ' Kept ' }] }]);
    assert.equal(saved.title, 'Chapter 1: Overview');
    assert.deepEqual(saved.topics.map((t) => t.name), ['Kept']);
    assert.deepEqual(cleanChaptersForSave([{ title: 'X', topics: [] }])[0].topics, []);
  });
});

// The whole point: provenance has to survive the loop the admin actually drives —
// open the subject, press Save without touching anything.
describe('open-then-save round trip', () => {
  it('leaves an imported chapter, its topic and its page range import-owned', () => {
    const stored = importedChapter();
    const [saved] = cleanChaptersForSave([toFormChapter(stored)]);

    assert.deepEqual(saved.source, chapterSource);
    assert.deepEqual(saved.topics[0].source, topicSource);
    assert.equal(saved._id, 'ch-1');
    assert.equal(saved.topics[0]._id, 't-1');
    assert.equal(saved.resources[0].source.kind, 'pdf-import');
    assert.equal(saved.resources[0].pageStart, 41);
    assert.equal(saved.resources[0].pageEnd, 62);
    // Nothing the admin did not touch has changed.
    assert.equal(saved.title, stored.title);
    assert.equal(saved.description, stored.description);
    assert.equal(saved.progress, 55);
  });

  it('keeps each file in its own PDF field, at chapter and topic level', () => {
    const file = (title, category) => ({ title, type: 'pdf', url: `/${title}.pdf`, category });
    const [saved] = cleanChaptersForSave([toFormChapter({
      title: 'Light',
      resources: [file('a', 'chapter'), file('b', 'question')],
      topics: [{ name: 'T', resources: [file('c', 'question')] }]
    })]);
    assert.deepEqual(saved.resources.map((r) => r.category), ['chapter', 'question']);
    assert.equal(saved.topics[0].resources[0].category, 'question');
  });

  it('leaves a hand-made chapter hand-made, so the import still may not touch it', () => {
    const [saved] = cleanChaptersForSave([toFormChapter(handMadeChapter())]);
    assert.ok(!('source' in saved));
    assert.ok(!('source' in saved.topics[0]));
    assert.equal(saved.resources[0].source.kind, '');
  });
});
