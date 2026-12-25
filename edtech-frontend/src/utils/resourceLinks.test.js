import test from 'node:test';
import assert from 'node:assert/strict';
import { resourceOpenUrl, resourceDownloadUrl, collectChapterDownloads } from './resourceLinks.js';
import { resolveUploadUrl } from './resourceUtils.js';

test('appends #page=N for a resource with a page range', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/book.pdf', pageStart: 41 }), 'http://x/book.pdf#page=41');
});

test('leaves a standalone file untouched, no # appended', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/a.pdf' }), 'http://x/a.pdf');
});

test('replaces an existing #page= fragment instead of stacking', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/book.pdf#page=9', pageStart: 41 }), 'http://x/book.pdf#page=41');
});

test('replaces any other fragment', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/book.pdf#section-2', pageStart: 41 }), 'http://x/book.pdf#page=41');
});

test('returns empty string for an unsafe url', () => {
  assert.equal(resourceOpenUrl({ url: 'javascript:alert(1)' }), '');
  assert.equal(resourceOpenUrl({ url: 'javascript:alert(1)', pageStart: 3 }), '');
});

test('keeps a bare # untouched when there is no page range', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/a.pdf#' }), 'http://x/a.pdf#');
});

test('keeps the query string and replaces only the fragment', () => {
  assert.equal(resourceOpenUrl({ url: 'http://x/a.pdf?q=a#b', pageStart: 5 }), 'http://x/a.pdf?q=a#page=5');
});

test('falls back to the plain url for an invalid pageStart', () => {
  for (const pageStart of [0, -3, '', null, undefined, 2.5, '41&zoom=x']) {
    assert.equal(resourceOpenUrl({ url: 'http://x/a.pdf', pageStart }), 'http://x/a.pdf');
  }
});

test('returns empty string for a null or undefined resource', () => {
  assert.equal(resourceOpenUrl(null), '');
  assert.equal(resourceOpenUrl(undefined), '');
});

const STORED = '1797684210914-910ba4d98dc7f6a4.pdf';
const API = 'https://studywisely.in/api';

test('rebuilds any stored form of an upload URL on the API address', () => {
  for (const stored of [
    `http://studywisely.in/uploads/${STORED}`,
    `http://localhost:5002/uploads/${STORED}`,
    `https://studywisely.in/api/uploads/${STORED}`,
    `/uploads/${STORED}`
  ]) {
    assert.equal(resolveUploadUrl(stored, API), `${API}/uploads/${STORED}`);
  }
});

test('leaves links that are not our uploads alone', () => {
  for (const url of ['https://school.org/uploads/notes.pdf', 'https://x.org/wp/uploads/' + STORED, 'https://youtu.be/abc']) {
    assert.equal(resolveUploadUrl(url, API), url);
  }
});

test('offers a download link only for our own uploads', () => {
  assert.equal(
    resourceDownloadUrl({ url: `https://h/api/uploads/${STORED}#page=3` }),
    `https://h/api/uploads/${STORED}?download=1`
  );
  assert.equal(resourceDownloadUrl({ url: 'https://school.org/a.pdf' }), '');
  assert.equal(resourceDownloadUrl({ url: 'javascript:alert(1)' }), '');
});

test('lists chapter files then topic files, each once, without videos, links or empty rows', () => {
  const book = `http://h/uploads/${STORED}`;
  const files = collectChapterDownloads({
    resources: [
      { title: 'Chapter 3', type: 'PDF', url: book },
      { title: 'Lecture', type: 'video', url: 'https://youtu.be/abc' },
      { title: 'Website', type: 'link', url: 'https://x.org' },
      { title: 'Empty', type: 'pdf', url: '' }
    ],
    topics: [
      { name: 'Let us sing', resources: [{ title: 'Slice', type: 'pdf', url: book, pageStart: 2, pageEnd: 3 }] },
      { name: 'A Farm', resources: [{ title: 'Worksheet', type: 'pdf', url: 'https://x.org/w.pdf' }] },
      { name: 'Let us do' }
    ]
  });
  assert.deepEqual(files.map((f) => [f.title, f.topicName]), [['Chapter 3', ''], ['Worksheet', 'A Farm']]);
  assert.deepEqual(collectChapterDownloads(null), []);
});

test('says which section each file belongs to, and keeps a file added to both fields in both', () => {
  const files = collectChapterDownloads({
    resources: [
      { title: 'Light', type: 'pdf', category: 'chapter', url: 'https://x.org/light.pdf' },
      { title: 'PYQs', type: 'pdf', category: 'question', url: 'https://x.org/pyq.pdf' },
      { title: 'Light again', type: 'pdf', category: 'question', url: 'https://x.org/light.pdf' },
      { title: 'PYQs repeated', type: 'pdf', category: 'question', url: 'https://x.org/pyq.pdf' },
      { title: 'No category', type: 'pdf', url: 'https://x.org/old.pdf' }
    ],
    topics: [{ name: 'T', resources: [
      { title: 'Slice', type: 'pdf', category: 'question', url: 'https://x.org/light.pdf', pageStart: 3 },
      { title: 'Topic questions', type: 'pdf', category: 'question', url: 'https://x.org/t.pdf' }
    ] }]
  });
  assert.deepEqual(files.map((f) => [f.category, f.title]), [
    ['chapter', 'Light'], ['question', 'PYQs'], ['question', 'Light again'],
    ['chapter', 'No category'], ['question', 'Topic questions']
  ]);
});
