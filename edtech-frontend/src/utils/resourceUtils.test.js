// Unit tests for study-resource helpers. Run with: npm test
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeType,
  detectProvider,
  toEmbedUrl,
  isSafeUrl,
  normalizeResource,
  normalizeResources,
  cleanResourcesForSave
} from './resourceUtils.js';

describe('normalizeType', () => {
  it('folds legacy uppercase types', () => {
    assert.equal(normalizeType('PDF'), 'pdf');
    assert.equal(normalizeType('Video'), 'video');
  });
  it('falls back to pdf for unknown or missing types', () => {
    assert.equal(normalizeType('audio'), 'pdf');
    assert.equal(normalizeType(undefined), 'pdf');
  });
});

describe('toEmbedUrl', () => {
  it('handles every common YouTube link shape', () => {
    const id = 'dQw4w9WgXcQ';
    for (const url of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/live/${id}`,
      `https://m.youtube.com/watch?list=PL123&v=${id}`
    ]) {
      assert.equal(toEmbedUrl(url), `https://www.youtube.com/embed/${id}`, url);
    }
  });

  it('carries a start timestamp into the player', () => {
    assert.equal(
      toEmbedUrl('https://youtu.be/dQw4w9WgXcQ?t=42'),
      'https://www.youtube.com/embed/dQw4w9WgXcQ?start=42'
    );
  });

  it('handles Vimeo', () => {
    assert.equal(toEmbedUrl('https://vimeo.com/76979871'), 'https://player.vimeo.com/video/76979871');
    assert.equal(toEmbedUrl('https://vimeo.com/video/76979871'), 'https://player.vimeo.com/video/76979871');
  });

  it('returns empty for links that cannot be embedded, so callers open a tab', () => {
    assert.equal(toEmbedUrl('https://example.com/lecture.mp4'), '');
    assert.equal(toEmbedUrl(''), '');
    assert.equal(toEmbedUrl(undefined), '');
  });
});

describe('isSafeUrl', () => {
  it('accepts http(s) and app-relative links', () => {
    assert.equal(isSafeUrl('https://cdn.example.com/a.pdf'), true);
    assert.equal(isSafeUrl('http://cdn.example.com/a.pdf'), true);
    assert.equal(isSafeUrl('/uploads/a.pdf'), true);
  });
  it('rejects script and data schemes an admin could paste', () => {
    assert.equal(isSafeUrl('javascript:alert(1)'), false);
    assert.equal(isSafeUrl('data:text/html,<script>'), false);
    assert.equal(isSafeUrl(''), false);
  });
});

describe('detectProvider', () => {
  it('names the player a link belongs to', () => {
    assert.equal(detectProvider('https://youtu.be/abc12345'), 'youtube');
    assert.equal(detectProvider('https://vimeo.com/123456'), 'vimeo');
    assert.equal(detectProvider('https://example.com/a.mp4'), 'external');
    assert.equal(detectProvider(''), '');
  });
});

describe('normalizeResource', () => {
  it('gives an untitled attachment a sensible label', () => {
    assert.equal(normalizeResource({ type: 'video', url: 'https://youtu.be/abc12345' }).title, 'Lecture video');
    assert.equal(normalizeResource({ type: 'pdf', url: 'https://x.test/a.pdf' }).title, 'Study PDF');
  });

  it('derives a missing provider from the url', () => {
    assert.equal(normalizeResource({ type: 'video', url: 'https://vimeo.com/1' }).provider, 'vimeo');
  });

  it('prefers the stored _id so React keys are stable', () => {
    assert.equal(normalizeResource({ _id: 'r1', title: 'X', url: 'https://x.test' }).id, 'r1');
    assert.equal(normalizeResource({ title: 'X', url: 'https://x.test' }, 3).id, 'res-3');
  });

  it('survives a null or non-array list', () => {
    assert.deepEqual(normalizeResources(null), []);
    assert.deepEqual(normalizeResources(undefined), []);
    assert.deepEqual(normalizeResources('nope'), []);
  });
});

describe('cleanResourcesForSave', () => {
  it('drops rows with no link, which would be dead chips for students', () => {
    const out = cleanResourcesForSave([
      { title: 'Real', type: 'video', url: 'https://youtu.be/abc12345' },
      { title: 'Empty row', type: 'pdf', url: '   ' },
      { title: 'No url', type: 'pdf' }
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].title, 'Real');
  });

  it('recomputes provider from the url rather than trusting the form', () => {
    const [r] = cleanResourcesForSave([
      { title: 'V', type: 'video', url: 'https://vimeo.com/99', provider: 'youtube' }
    ]);
    assert.equal(r.provider, 'vimeo');
  });

  it('leaves provider blank for PDFs', () => {
    const [r] = cleanResourcesForSave([{ title: 'P', type: 'pdf', url: 'https://x.test/a.pdf' }]);
    assert.equal(r.provider, '');
  });

  it('trims whitespace around urls and titles', () => {
    const [r] = cleanResourcesForSave([{ title: '  Notes  ', type: 'pdf', url: '  https://x.test/a.pdf  ' }]);
    assert.equal(r.title, 'Notes');
    assert.equal(r.url, 'https://x.test/a.pdf');
  });

  it('survives a null list', () => {
    assert.deepEqual(cleanResourcesForSave(null), []);
  });
});

describe('page range and import source', () => {
  const withRange = {
    title: 'Ch 3',
    type: 'pdf',
    url: 'http://x/a.pdf',
    pageStart: 41,
    pageEnd: 62,
    source: { kind: 'pdf-import', importKey: 'k1' }
  };

  it('normalizeResource keeps page range and import source', () => {
    const r = normalizeResource(withRange);
    assert.equal(r.pageStart, 41);
    assert.equal(r.pageEnd, 62);
    assert.equal(r.source.kind, 'pdf-import');
    assert.equal(r.source.importKey, 'k1');
  });

  it('normalizeResource defaults page range to null for a plain resource', () => {
    const r = normalizeResource({ title: 'Video', type: 'video', url: 'https://youtu.be/abc' });
    assert.equal(r.pageStart, null);
    assert.equal(r.pageEnd, null);
    assert.equal(r.source.kind, '');
    assert.equal(r.source.importKey, '');
  });

  it('normalizeResource nulls invalid page numbers', () => {
    for (const bad of [0, -3, 2.5, 'x', NaN, undefined]) {
      const r = normalizeResource({ ...withRange, pageStart: bad, pageEnd: bad });
      assert.equal(r.pageStart, null);
      assert.equal(r.pageEnd, null);
    }
  });

  it('cleanResourcesForSave round-trips page range and source', () => {
    const [r] = cleanResourcesForSave([normalizeResource(withRange)]);
    assert.equal(r.pageStart, 41);
    assert.equal(r.pageEnd, 62);
    assert.equal(r.source.kind, 'pdf-import');
    assert.equal(r.source.importKey, 'k1');
  });
});
