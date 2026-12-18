import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSyllabusImportService } from './syllabusImportService.js';

const fakeHttp = (impl) => {
  const calls = [];
  return { calls, post: async (...args) => { calls.push(args); return impl(...args); } };
};

describe('analyzePdf', () => {
  it('posts multipart to /syllabus-import/analyze with the file in field "file"', async () => {
    const http = fakeHttp(() => ({ data: { pageCount: 3, chapters: [] } }));
    const svc = createSyllabusImportService(http);
    const file = new File([new Uint8Array([37, 80, 68, 70])], 'book.pdf', { type: 'application/pdf' });

    const result = await svc.analyzePdf(file);

    const [url, body, config] = http.calls[0];
    assert.equal(url, '/syllabus-import/analyze');
    assert.ok(body instanceof FormData);
    assert.equal(body.get('file').name, 'book.pdf');
    assert.equal(config.headers['Content-Type'], 'multipart/form-data');
    assert.equal(result.pageCount, 3);
  });

  it('reports upload progress as a whole percentage', async () => {
    const http = fakeHttp((_u, _b, config) => {
      config.onUploadProgress({ loaded: 1, total: 3 });
      return { data: {} };
    });
    const seen = [];
    await createSyllabusImportService(http).analyzePdf(new File(['x'], 'a.pdf'), (p) => seen.push(p));
    assert.deepEqual(seen, [33]);
  });

  it('rejects with the server message on a 400, not a generic one', async () => {
    const message = 'This PDF is password-protected. Remove the password and upload it again.';
    const http = fakeHttp(() => {
      const err = new Error('Request failed with status code 400');
      err.response = { status: 400, data: { message } };
      throw err;
    });
    await assert.rejects(
      createSyllabusImportService(http).analyzePdf(new File(['x'], 'a.pdf')),
      (e) => e.message === message
    );
  });

  it('falls back to the transport message when the server sent none', async () => {
    const http = fakeHttp(() => { throw new Error('Network Error'); });
    await assert.rejects(
      createSyllabusImportService(http).analyzePdf(new File(['x'], 'a.pdf')),
      /Network Error/
    );
  });
});

describe('previewMerge', () => {
  it('posts syllabusId, analysis and removeMissingKeys as JSON and returns the data', async () => {
    const reply = { classification: { newChapters: [] }, merged: [{ title: 'A' }] };
    const http = fakeHttp(() => ({ data: reply }));
    const analysis = { chapters: [], file: { url: 'u', fileHash: 'h' } };

    const out = await createSyllabusImportService(http).previewMerge('sys-1', analysis, ['k1']);

    const [url, body] = http.calls[0];
    assert.equal(url, '/syllabus-import/preview-merge');
    assert.deepEqual(body, { syllabusId: 'sys-1', analysis, removeMissingKeys: ['k1'] });
    assert.deepEqual(out, reply);
  });

  it('sends removeMissingKeys through untouched, as the importKeys the panel chose', async () => {
    const http = fakeHttp(() => ({ data: {} }));
    await createSyllabusImportService(http).previewMerge('sys-1', {}, ['imp-key-1', 'imp-key-2']);
    assert.deepEqual(http.calls[0][1].removeMissingKeys, ['imp-key-1', 'imp-key-2']);
  });

  it('defaults removeMissingKeys to an empty list', async () => {
    const http = fakeHttp(() => ({ data: {} }));
    await createSyllabusImportService(http).previewMerge('sys-1', {});
    assert.deepEqual(http.calls[0][1].removeMissingKeys, []);
  });

  it('forwards the form chapters as the merge base when given', async () => {
    const http = fakeHttp(() => ({ data: {} }));
    const chapters = [{ title: 'Typed by hand', topics: [] }];
    await createSyllabusImportService(http).previewMerge('sys-1', {}, [], chapters);
    assert.deepEqual(http.calls[0][1].chapters, chapters);
  });

  // An empty form still has to win over the stored document, so [] is sent, not dropped.
  it('forwards an empty chapters array rather than omitting it', async () => {
    const http = fakeHttp(() => ({ data: {} }));
    await createSyllabusImportService(http).previewMerge('sys-1', {}, [], []);
    assert.deepEqual(http.calls[0][1].chapters, []);
  });

  it('omits chapters entirely when none are given', async () => {
    const http = fakeHttp(() => ({ data: {} }));
    await createSyllabusImportService(http).previewMerge('sys-1', {});
    assert.ok(!('chapters' in http.calls[0][1]));
  });

  it('surfaces the server message on failure', async () => {
    const http = fakeHttp(() => {
      const err = new Error('x');
      err.response = { data: { message: 'Syllabus not found.' } };
      throw err;
    });
    await assert.rejects(createSyllabusImportService(http).previewMerge('nope', {}), /Syllabus not found\./);
  });
});
