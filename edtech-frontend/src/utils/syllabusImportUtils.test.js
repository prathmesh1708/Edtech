import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSource,
  topicsToText,
  topicsFromText,
  rangeProblem,
  buildEditedAnalysis,
  movableFiles,
  applyChapterEdit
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

describe('topics text', () => {
  it('round-trips names and keeps page numbers for unchanged names', () => {
    // pageEnd rides along with pageStart: a topic detected inside a chapter PDF
    // is a page range in that file, and renaming a neighbour must not flatten it.
    const topics = [{ name: 'A', pageStart: 3, pageEnd: 4 }, { name: 'B', pageStart: 5 }];
    assert.equal(topicsToText(topics), 'A\nB');
    assert.deepEqual(topicsFromText('A\n  B  \n\nC', topics), [
      { name: 'A', pageStart: 3, pageEnd: 4 },
      { name: 'B', pageStart: 5, pageEnd: null },
      { name: 'C', pageStart: null, pageEnd: null }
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
      topics: [{ name: 'a', pageStart: 1, pageEnd: null }, { name: 'b', pageStart: null, pageEnd: null }]
    });
    assert.equal(out.file, analysis.file);
    assert.equal(analysis.chapters[0].title, 'One');
  });
  it('passes chapters through unchanged when there are no edits', () => {
    assert.deepEqual(buildEditedAnalysis(analysis, {}, new Set()).chapters, analysis.chapters);
  });
});

describe('moving a file between topic and question PDF', () => {
  const file = (n) => ({ url: `http://x/${n}.pdf`, fileHash: `h-${n}`, filename: `${n}.pdf` });
  const chapter = {
    title: 'Light', importKey: 'k', pageStart: null, pageEnd: null, file: file('light'),
    topics: [
      { name: 'Inner section', pageStart: 2, pageEnd: 4, file: file('light') },
      { name: 'Extra set', file: file('extra') }
    ],
    questions: [{ title: 'PYQs', file: file('pyq') }]
  };

  it('offers only files that are not the chapter PDF', () => {
    assert.deepEqual(movableFiles(chapter).map((f) => [f.name, f.role]), [['Extra set', 'topic'], ['PYQs', 'question']]);
  });

  it('moves both ways, keeps the files, and leaves the input alone', () => {
    const before = structuredClone(chapter);
    const out = applyChapterEdit(chapter, {
      topicsText: 'Inner section\nExtra set',
      roles: { 'http://x/extra.pdf': 'question', 'http://x/pyq.pdf': 'topic' }
    });
    assert.deepEqual(out.topics.map((t) => [t.name, t.file.url]), [
      ['Inner section', 'http://x/light.pdf'], ['PYQs', 'http://x/pyq.pdf']
    ]);
    assert.deepEqual(out.questions, [{ title: 'Extra set', file: file('extra') }]);
    assert.deepEqual(chapter, before);
  });

  it('changes nothing when the picked role is the detected one', () => {
    const out = applyChapterEdit(chapter, { roles: { 'http://x/pyq.pdf': 'question' } });
    assert.deepEqual(out.questions, chapter.questions);
    assert.equal(out.topics, chapter.topics);
  });
});

describe('describeSource for a folder import', () => {
  it('names the folder and how many files it read', () => {
    const s = describeSource('folder', 'high', { folderName: 'class10-science', fileCount: 15 });
    assert.match(s.label, /15 files/);
    assert.match(s.label, /class10-science/);
    assert.equal(s.caution, false);
  });

  it('stays cautious when no files were read', () => {
    const s = describeSource('folder', 'high', { folderName: 'sci', fileCount: 0 });
    assert.equal(s.caution, true);
  });
});

describe('rangeProblem with no page range', () => {
  it('accepts a chapter that is a whole file rather than a slice', () => {
    // A folder-imported chapter has no page range: the file IS the chapter.
    assert.equal(rangeProblem(null, null, 40), '');
    assert.equal(rangeProblem(undefined, undefined, 40), '');
  });

  it('still rejects a half-filled range', () => {
    assert.notEqual(rangeProblem(null, 12, 40), '');
    assert.notEqual(rangeProblem(3, null, 40), '');
  });
});

describe('topicsFromText preserves what the admin cannot retype', () => {
  it("keeps each topic's file when the topic list is edited", () => {
    // Folder-imported topics each carry their own PDF. Editing one topic's name
    // must not drop every topic's file — the admin cannot type a file back.
    const originals = [
      { name: 'Properties', file: { url: 'http://x/p.pdf', fileHash: 'h-p' } },
      { name: 'Uses', file: { url: 'http://x/u.pdf', fileHash: 'h-u' } }
    ];
    const edited = topicsFromText('Properties of metals\nUses', originals);
    assert.equal(edited.length, 2);
    assert.equal(edited[1].file.url, 'http://x/u.pdf', 'an untouched topic keeps its PDF');
  });
});
