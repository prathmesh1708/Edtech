import test from 'node:test';
import assert from 'node:assert/strict';
import { resourceOpenUrl } from './resourceLinks.js';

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
