import test from 'node:test';
import assert from 'node:assert/strict';

import { naturalCompare, planFolderUpload } from './folderImport.js';

/** The shape a folder picker yields: only these two fields are used. */
const f = (webkitRelativePath) => ({
  name: webkitRelativePath.split('/').pop(),
  webkitRelativePath
});

test('naturalCompare orders digit runs numerically, so 10 follows 9', () => {
  const sorted = ['10 metals.pdf', '9 acids.pdf', '2 atoms.pdf'].sort(naturalCompare);
  assert.deepEqual(sorted, ['2 atoms.pdf', '9 acids.pdf', '10 metals.pdf']);
});

test('planFolderUpload turns a flat folder into ordered chapters', () => {
  const plan = planFolderUpload([f('sci/02-b.pdf'), f('sci/01-a.pdf')]);
  assert.equal(plan.folderName, 'sci');
  assert.equal(plan.chapters.length, 2);
  assert.deepEqual(plan.chapters.map((c) => c.relativePath), ['sci/01-a.pdf', 'sci/02-b.pdf']);
  assert.deepEqual(plan.chapters.map((c) => c.ordinal), [0, 1]);
  assert.deepEqual(plan.chapters[0].topics, []);
});

test('planFolderUpload turns one level of sub-folders into topics', () => {
  const plan = planFolderUpload([
    f('sci/03-metals/3.2-uses.pdf'),
    f('sci/03-metals/3.1-properties.pdf')
  ]);
  assert.equal(plan.chapters.length, 1);
  // Ruling F2: the folder name is used verbatim — no cleaning on the client.
  assert.equal(plan.chapters[0].name, '03-metals');
  assert.equal(plan.chapters[0].relativePath, null, 'a container chapter has no file of its own');
  assert.deepEqual(plan.chapters[0].topics.map((t) => t.relativePath), [
    'sci/03-metals/3.1-properties.pdf',
    'sci/03-metals/3.2-uses.pdf'
  ]);
});

test("planFolderUpload treats a PDF named like its folder as the chapter's own file", () => {
  const plan = planFolderUpload([
    f('sci/03-metals/03-metals.pdf'),
    f('sci/03-metals/3.1-properties.pdf')
  ]);
  assert.equal(plan.chapters.length, 1);
  assert.equal(plan.chapters[0].relativePath, 'sci/03-metals/03-metals.pdf');
  assert.equal(plan.chapters[0].topics.length, 1);
  assert.equal(plan.chapters[0].topics[0].relativePath, 'sci/03-metals/3.1-properties.pdf');
});

// REVIEW FOCUS 1: a real folder is full of things that are not chapters.
test('planFolderUpload skips non-PDF files and reports them', () => {
  const plan = planFolderUpload([
    f('sci/.DS_Store'),
    f('sci/01-a.pdf'),
    f('sci/Thumbs.db'),
    f('sci/notes.docx'),
    f('sci/02-b.pdf')
  ]);
  assert.equal(plan.chapters.length, 2);
  assert.deepEqual(plan.skipped.sort(), ['.DS_Store', 'Thumbs.db', 'notes.docx'].sort());
});

// REVIEW FOCUS 2: an empty result must be legible, not an importable nothing.
test('planFolderUpload reports a folder with no PDFs at all', () => {
  const plan = planFolderUpload([f('sci/.DS_Store')]);
  assert.deepEqual(plan.chapters, []);
  assert.deepEqual(plan.skipped, ['.DS_Store']);
  assert.equal(plan.folderName, 'sci');
});

test('planFolderUpload flattens deeper nesting to one level of topics', () => {
  const plan = planFolderUpload([f('sci/03/a/b.pdf')]);
  assert.equal(plan.chapters.length, 1);
  assert.equal(plan.chapters[0].name, '03');
  assert.equal(plan.chapters[0].topics.length, 1);
  assert.equal(plan.chapters[0].topics[0].relativePath, 'sci/03/a/b.pdf');
});

test('planFolderUpload is case-insensitive about the .pdf extension', () => {
  const plan = planFolderUpload([f('sci/01-A.PDF')]);
  assert.equal(plan.chapters.length, 1);
  assert.deepEqual(plan.skipped, []);
});

test('planFolderUpload handles an empty selection', () => {
  const plan = planFolderUpload([]);
  assert.deepEqual(plan.chapters, []);
  assert.deepEqual(plan.skipped, []);
  assert.equal(plan.folderName, '');
});

test('planFolderUpload orders loose PDFs and sub-folders together by their number', () => {
  // The bug: sorting compared a full path ('sci/01-a.pdf') against a bare folder
  // name ('02-metals'), so sub-folder chapters jumped the queue.
  const plan = planFolderUpload([
    f('sci/01-a.pdf'),
    f('sci/02-metals/2.1-x.pdf'),
    f('sci/03-c.pdf'),
    f('sci/04-air/04-air.pdf')
  ]);
  assert.deepEqual(plan.chapters.map((c) => c.name), ['01-a.pdf', '02-metals', '03-c.pdf', '04-air.pdf']);
  assert.deepEqual(plan.chapters.map((c) => c.ordinal), [0, 1, 2, 3]);
});
