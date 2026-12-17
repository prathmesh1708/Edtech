import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSource,
  matchKey,
  topicsToText,
  topicsFromText,
  rangeProblem,
  buildEditedAnalysis
} from './syllabusImportUtils.js';

describe('describeSource', () => {
  it('words each detection tier for the admin', () => {
    assert.match(describeSource('outline', 'high').label, /bookmarks/);
    assert.match(describeSource('toc', 'medium').label, /table of contents/);
    assert.match(describeSource('ai', 'low').label, /AI.*check carefully/);
    assert.match(describeSource('none', 'low').label, /No chapters were detected/);
  });
  it('flags low confidence as a warning and high as not', () => {
    assert.equal(describeSource('outline', 'low').caution, true);
    assert.equal(describeSource('outline', 'high').caution, false);
    assert.equal(describeSource('ai', 'high').caution, true); // AI is always to be checked
  });
});

describe('matchKey', () => {
  it('matches the server: prefix and punctuation differences collapse', () => {
    assert.equal(matchKey('Chapter 4: Metals and Non-metals'), matchKey('Unit 4 - Metals & Non-metals'));
  });
  it('keeps sub-heading numbers distinct', () => {
    assert.notEqual(matchKey('Chapter 4.1 Foo'), matchKey('Chapter 4.2 Foo'));
    assert.equal(matchKey('Chapter 4.1 Foo'), '4.1 foo');
  });
  it('keeps a prefix-only title non-empty', () => {
    assert.equal(matchKey('Unit 4'), 'unit 4');
  });
});

describe('topics text', () => {
  it('round-trips names and keeps page numbers for unchanged names', () => {
    const topics = [{ name: 'A', pageStart: 3 }, { name: 'B', pageStart: 5 }];
    assert.equal(topicsToText(topics), 'A\nB');
    assert.deepEqual(topicsFromText('A\n  B  \n\nC', topics), [
      { name: 'A', pageStart: 3 },
      { name: 'B', pageStart: 5 },
      { name: 'C', pageStart: null }
    ]);
  });
});

describe('rangeProblem', () => {
  it('accepts a valid range', () => assert.equal(rangeProblem(1, 10, 10), ''));
  it('rejects non-integers, inversions and out-of-range pages', () => {
    assert.ok(rangeProblem('', 5, 10));
    assert.ok(rangeProblem(1.5, 5, 10));
    assert.ok(rangeProblem(6, 5, 10));
    assert.ok(rangeProblem(0, 5, 10));
    assert.ok(rangeProblem(1, 11, 10));
  });
});

describe('buildEditedAnalysis', () => {
  const analysis = {
    pageCount: 100,
    detectedBy: 'outline',
    file: { url: 'u', fileHash: 'h' },
    chapters: [
      { title: 'One', pageStart: 1, pageEnd: 10, importKey: 'k1', topics: [{ name: 'a', pageStart: 1 }] },
      { title: 'Two', pageStart: 11, pageEnd: 20, importKey: 'k2', topics: [] }
    ]
  };
  it('drops unticked chapters and applies edits without mutating the input', () => {
    const out = buildEditedAnalysis(analysis, {
      k1: { title: 'Uno', pageStart: 2, pageEnd: 9, topicsText: 'a\nb' }
    }, new Set(['k2']));
    assert.equal(out.chapters.length, 1);
    assert.deepEqual(out.chapters[0], {
      title: 'Uno', pageStart: 2, pageEnd: 9, importKey: 'k1',
      topics: [{ name: 'a', pageStart: 1 }, { name: 'b', pageStart: null }]
    });
    assert.equal(out.file, analysis.file);
    assert.equal(analysis.chapters[0].title, 'One');
  });
  it('passes chapters through unchanged when there are no edits', () => {
    assert.deepEqual(buildEditedAnalysis(analysis, {}, new Set()).chapters, analysis.chapters);
  });
});
