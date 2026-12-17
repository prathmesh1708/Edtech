import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTableOfContents,
  calibrateOffset,
  findFirstEntryPage,
  scanHeadings,
  headingsToChapters,
} from '../utils/headingDetection.js';

const line = (text, fontSize = 12, yRatio = 0.5) => ({ text, fontSize, yRatio });
const page = (n, ...lines) => ({ page: n, lines });
const tocPage = (n) =>
  page(
    n,
    line('Contents'),
    line('Chapter 1 Chemical Reactions .......... 1'),
    line('Chapter 2 Acids and Bases .......... 14'),
    line('Chapter 3 Metals .......... 27'),
    line('Chapter 4 Carbon Compounds .......... 40'),
    line('Chapter 5 Life Processes .......... 55'),
  );
const prose = (n) =>
  page(n, line('The quick brown fox jumps over the lazy dog.'), line('Nothing numbered here at all.'));

test('parseTableOfContents reads Title ..... N lines', () => {
  const entries = parseTableOfContents([prose(1), tocPage(2)]);
  assert.equal(entries.length, 5);
  assert.deepEqual(entries[0], { title: 'Chapter 1 Chemical Reactions', printedPage: 1 });
  assert.deepEqual(entries[4], { title: 'Chapter 5 Life Processes', printedPage: 55 });
});

test('parseTableOfContents returns [] for ordinary prose', () => {
  assert.deepEqual(parseTableOfContents([prose(1), prose(2)]), []);
});

test('parseTableOfContents only looks at the first 15 pages', () => {
  const pages = [...Array.from({ length: 39 }, (_, i) => prose(i + 1)), tocPage(40)];
  assert.deepEqual(parseTableOfContents(pages), []);
  const early = [prose(1), prose(2), tocPage(3), ...Array.from({ length: 36 }, (_, i) => prose(i + 4)), tocPage(40)];
  assert.equal(parseTableOfContents(early).length, 5);
});

test('parseTableOfContents continues over a TOC that spills onto the next page', () => {
  const second = page(3, line('Chapter 6 Heredity .......... 70'), line('Chapter 7 Light .......... 85'),
    line('Chapter 8 Electricity .......... 99'), line('Chapter 9 Magnetism .......... 110'),
    line('Chapter 10 Environment .......... 120'));
  assert.equal(parseTableOfContents([prose(1), tocPage(2), second, prose(4)]).length, 10);
});

test('parseTableOfContents leaves numbered sub-entries (1.1 ...) out of the chapter list', () => {
  const p = page(2, line('Chapter 1 A .......... 1'), line('1.1 Sub .......... 2'), line('Chapter 2 B .......... 9'),
    line('Chapter 3 C .......... 15'), line('Chapter 4 D .......... 20'), line('Chapter 5 E .......... 30'));
  assert.equal(parseTableOfContents([p]).length, 5);
});

test('calibrateOffset is the PDF page of the first title minus its printed page', () => {
  const entries = [{ title: 'Chapter 1 Chemical Reactions', printedPage: 1 }];
  const pages = [tocPage(2), prose(5), page(13, line('Chapter 1 Chemical Reactions', 24, 0.1))];
  assert.equal(calibrateOffset(entries, pages), 12);
});

test('calibrateOffset is 0 when the title appears nowhere', () => {
  const entries = [{ title: 'Chapter 1 Chemical Reactions', printedPage: 1 }];
  assert.equal(calibrateOffset(entries, [tocPage(2), prose(3)]), 0);
  assert.equal(calibrateOffset([], [prose(1)]), 0);
});

test('scanHeadings: "Chapter N" lines are level 1 at any size', () => {
  const pages = [prose(1), page(2, line('Chapter 4 Metals', 12, 0.9))];
  assert.deepEqual(scanHeadings(pages), [{ title: 'Chapter 4 Metals', page: 2, level: 1 }]);
});

test('scanHeadings: a top-decile line near the top of the page is level 1', () => {
  const body = Array.from({ length: 20 }, (_, i) => page(i + 1, line('body text', 12, 0.5)));
  body[4] = page(5, line('Metals and Non-metals', 24, 0.1), line('body text', 12, 0.5));
  assert.deepEqual(scanHeadings(body), [{ title: 'Metals and Non-metals', page: 5, level: 1 }]);
});

test('scanHeadings: a large line low on the page (footer) is not a chapter', () => {
  const body = Array.from({ length: 20 }, (_, i) => page(i + 1, line('body text', 12, 0.5)));
  body[4] = page(5, line('Publisher Name', 24, 0.8), line('body text', 12, 0.5));
  assert.deepEqual(scanHeadings(body), []);
});

test('scanHeadings: a uniform-size document does not make every top line a chapter', () => {
  const body = Array.from({ length: 10 }, (_, i) => page(i + 1, line('running text', 12, 0.1)));
  assert.deepEqual(scanHeadings(body), []);
});

test('scanHeadings: "4.2 Title" is level 2', () => {
  const pages = [page(3, line('4.2 Properties of Metals', 12, 0.4))];
  assert.deepEqual(scanHeadings(pages), [{ title: '4.2 Properties of Metals', page: 3, level: 2 }]);
});

test('scanHeadings: a repeated running header yields one heading, not one per page', () => {
  const pages = [3, 4, 5].map((n) => page(n, line('Chapter 4 Metals', 10, 0.05)));
  assert.equal(scanHeadings(pages).length, 1);
});

test('headingsToChapters attaches level-2 headings to the preceding level 1', () => {
  const chapters = headingsToChapters([
    { title: 'Chapter 1 A', page: 1, level: 1 },
    { title: '1.1 X', page: 2, level: 2 },
    { title: '1.2 Y', page: 5, level: 2 },
    { title: 'Chapter 2 B', page: 10, level: 1 },
  ]);
  assert.equal(chapters.length, 2);
  assert.deepEqual(chapters[0], {
    title: 'Chapter 1 A',
    pageStart: 1,
    topics: [{ name: '1.1 X', pageStart: 2 }, { name: '1.2 Y', pageStart: 5 }],
  });
  assert.deepEqual(chapters[1].topics, []);
});

test('headingsToChapters drops a level-2 heading that precedes any level 1', () => {
  const chapters = headingsToChapters([
    { title: '0.1 Orphan', page: 1, level: 2 },
    { title: 'Chapter 1 A', page: 2, level: 1 },
  ]);
  assert.equal(chapters.length, 1);
  assert.deepEqual(chapters[0].topics, []);
});

test('scanHeadings ignores contents lines, so a TOC too short to parse yields no chapters', () => {
  const shortToc = page(2, line('Contents'), line('Chapter 1 Metals .......... 1'), line('Chapter 2 Acids .......... 9'));
  assert.deepEqual(parseTableOfContents([shortToc]), []);
  const pages = [shortToc, page(4, line('Chapter 1 Metals', 24, 0.1)), page(12, line('Chapter 2 Acids', 24, 0.1))];
  const found = scanHeadings(pages);
  assert.deepEqual(found.map((h) => h.page), [4, 12]);
});

test('findFirstEntryPage is null when the title is split over two lines', () => {
  const entries = [{ title: 'Chapter 1 Chemical Reactions and Equations', printedPage: 1 }];
  const split = page(13, line('Chapter 1', 24, 0.1), line('Chemical Reactions', 24, 0.15), line('and Equations', 24, 0.2));
  assert.equal(findFirstEntryPage(entries, [split]), null);
  assert.equal(calibrateOffset(entries, [split]), 0);
});
