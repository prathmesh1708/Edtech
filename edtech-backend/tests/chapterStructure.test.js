import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliseTitle,
  buildImportKey,
  buildMatchKey,
  computePageRanges,
  outlineToChapters,
  cleanFilenameTitle,
} from '../utils/chapterStructure.js';

test('normaliseTitle makes editions of the same chapter identical', () => {
  assert.equal(normaliseTitle('Chapter 4: Metals and Non-metals'), 'metals and non metals');
  assert.equal(normaliseTitle('Unit 4 - Metals & Non-metals'), 'metals and non metals');
  assert.equal(normaliseTitle('  Acids,  Bases   and Salts '), 'acids bases and salts');
});

test('buildImportKey is stable per (hash, title) and distinguishes files and duplicates', () => {
  assert.equal(buildImportKey('h1', 'Light'), buildImportKey('h1', 'Light'));
  assert.notEqual(buildImportKey('h1', 'Light'), buildImportKey('h2', 'Light'));
  assert.notEqual(buildImportKey('h1', 'Light', 0), buildImportKey('h1', 'Light', 1));
});

test('buildMatchKey ignores file and numbering prefix', () => {
  assert.equal(buildMatchKey('Chapter 4: Light'), buildMatchKey('Unit 4 - Light'));
});

const noInverted = (ranges) => ranges.every((r) => r.pageEnd >= r.pageStart);

test('computePageRanges derives inclusive ranges from next start', () => {
  const out = computePageRanges([{ pageStart: 1 }, { pageStart: 20 }, { pageStart: 60 }], 100);
  assert.deepEqual(out, [
    { pageStart: 1, pageEnd: 19 },
    { pageStart: 20, pageEnd: 59 },
    { pageStart: 60, pageEnd: 100 },
  ]);
  assert.ok(noInverted(out));
});

test('computePageRanges single chapter runs to the last page', () => {
  assert.deepEqual(computePageRanges([{ pageStart: 5 }], 100), [{ pageStart: 5, pageEnd: 100 }]);
});

test('computePageRanges sorts unsorted input without mutating it', () => {
  const input = [{ pageStart: 60 }, { pageStart: 1 }];
  const out = computePageRanges(input, 100);
  assert.deepEqual(out, [
    { pageStart: 1, pageEnd: 59 },
    { pageStart: 60, pageEnd: 100 },
  ]);
  assert.deepEqual(input, [{ pageStart: 60 }, { pageStart: 1 }]);
});

test('computePageRanges drops duplicate starts', () => {
  const out = computePageRanges([{ pageStart: 7 }, { pageStart: 7 }], 100);
  assert.equal(out.length, 1);
  assert.ok(noInverted(out));
});

test('computePageRanges survives malformed starts', () => {
  const out = computePageRanges(
    [{ pageStart: 0 }, { pageStart: NaN }, { pageStart: 500 }, { pageStart: 10 }],
    100
  );
  assert.deepEqual(out, [{ pageStart: 10, pageEnd: 100 }]);
  assert.ok(noInverted(out));
  assert.ok(out.every((r) => Number.isInteger(r.pageStart) && Number.isInteger(r.pageEnd)));
});

test('computePageRanges never yields an inverted range for messy input', () => {
  const out = computePageRanges(
    [{ pageStart: 50 }, { pageStart: '3' }, { pageStart: 50 }, { pageStart: 2.5 }, { pageStart: 100 }, { pageStart: 1 }],
    100
  );
  assert.deepEqual(out, [
    { pageStart: 1, pageEnd: 49 },
    { pageStart: 50, pageEnd: 99 },
    { pageStart: 100, pageEnd: 100 },
  ]);
  assert.ok(noInverted(out));
});

test('computePageRanges returns nothing for an invalid pageCount', () => {
  for (const bad of [NaN, 0, -5, undefined, 10.5]) {
    assert.deepEqual(computePageRanges([{ pageStart: 1 }, { pageStart: 5 }], bad), []);
  }
});

test('normaliseTitle keeps dotted sub-heading numbers', () => {
  assert.equal(normaliseTitle('Chapter 4.1 Foo'), '4.1 foo');
  assert.notEqual(normaliseTitle('Chapter 4.1 Foo'), normaliseTitle('Chapter 4.2 Foo'));
});

test('normaliseTitle never returns an empty key for a prefix-only title', () => {
  assert.equal(normaliseTitle('Unit 4'), 'unit 4');
  assert.notEqual(normaliseTitle('Unit 4'), normaliseTitle('Unit 5'));
});

test('normaliseTitle leaves words that merely start with a keyword', () => {
  assert.equal(normaliseTitle('Unit conversion'), 'unit conversion');
});

test('normaliseTitle strips the prefix across separator variants', () => {
  for (const t of ['Chapter 4. Foo', 'Chapter 4 – Foo', 'Chapter 4 — Foo', 'Chapter 4: Foo', 'Chapter 14 - Foo']) {
    assert.equal(normaliseTitle(t), 'foo');
  }
});

test('outlineToChapters maps top level to chapters and second level to topics', () => {
  const outline = [
    { title: 'Ch 1', dest: 1, items: [{ title: 'T1', dest: 2 }, { title: 'T2', dest: 4 }] },
    { title: 'Ch 2', dest: 10, items: [] },
  ];
  const out = outlineToChapters(outline, (d) => d);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    title: 'Ch 1',
    pageStart: 1,
    topics: [{ name: 'T1', pageStart: 2 }, { name: 'T2', pageStart: 4 }],
  });
  assert.deepEqual(out[1].topics, []);
});

test('outlineToChapters drops unresolvable nodes but keeps siblings and parents', () => {
  const resolve = (d) => (d === 'bad' ? null : d);
  const siblings = outlineToChapters(
    [{ title: 'A', dest: 'bad' }, { title: 'B', dest: 3 }],
    resolve
  );
  assert.deepEqual(siblings.map((c) => c.title), ['B']);
  const parent = outlineToChapters(
    [{ title: 'P', dest: 1, items: [{ title: 'x', dest: 'bad' }, { title: 'y', dest: 2 }] }],
    resolve
  );
  assert.deepEqual(parent[0].topics, [{ name: 'y', pageStart: 2 }]);
});

// A malformed outline reaches `parse()` unguarded, so a null entry here is a 500
// for the admin, and an empty bookmark title becomes a chapter whose `title` fails
// the schema's `required` the moment they press Save.
test('outlineToChapters survives null nodes and blank titles', () => {
  const out = outlineToChapters(
    [null, { title: '  Spaced  Out  ', dest: 1 }, { dest: 2, items: [null, { dest: 3 }] }, undefined],
    (d) => d
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'Spaced  Out');
  assert.equal(out[1].title, '');
  assert.deepEqual(out[1].topics, [{ name: '', pageStart: 3 }]);
});

test('cleanFilenameTitle turns a filename into a display title', () => {
  assert.equal(cleanFilenameTitle('01-chemical-reactions.pdf'), 'Chemical Reactions');
  assert.equal(cleanFilenameTitle('02_acids_bases_and_salts.pdf'), 'Acids Bases And Salts');
  assert.equal(cleanFilenameTitle('10 metals.pdf'), 'Metals');
  assert.equal(cleanFilenameTitle('metals.pdf'), 'Metals');
  assert.equal(cleanFilenameTitle('03.pdf'), '03');
  assert.equal(cleanFilenameTitle(''), '');
});

test('cleanFilenameTitle keeps section numbering out of the title', () => {
  // Topic PDFs are short extracts, the files least likely to carry an internal
  // title, so this fallback is exactly what a reader sees for them.
  assert.equal(cleanFilenameTitle('3.1-properties.pdf'), 'Properties');
  assert.equal(cleanFilenameTitle('3.1 Properties of Metals.pdf'), 'Properties Of Metals');
  assert.equal(cleanFilenameTitle('01.02-intro.pdf'), 'Intro');
  // unchanged behaviour
  assert.equal(cleanFilenameTitle('03.pdf'), '03');
  assert.equal(cleanFilenameTitle('10 metals.pdf'), 'Metals');
});
