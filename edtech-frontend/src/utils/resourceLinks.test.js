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
