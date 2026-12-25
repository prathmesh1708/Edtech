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

/* ── Folder import: one PDF per chapter ───────────────────────────────────── */

const pdf = (relativePath) => {
  const file = new File([new Uint8Array([37, 80, 68, 70])], relativePath.split('/').pop(), {
    type: 'application/pdf'
  });
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
  return file;
};

const fileReply = (title, n) => ({
  data: {
    title,
    titleSource: 'outline',
    relativePath: `sci/${n}`,
    importKey: `key-${n}`,
    file: { url: `http://x/${n}`, filename: n, fileHash: `hash-${n}`, pageCount: 10 }
  }
});

describe('analyzeFile', () => {
  it('posts multipart with relativePath and ordinal', async () => {
    const http = fakeHttp(() => fileReply('Metals', '01.pdf'));
    const svc = createSyllabusImportService(http);

    await svc.analyzeFile(pdf('sci/01.pdf'), { relativePath: 'sci/01.pdf', ordinal: 2 });

    const [url, body] = http.calls[0];
    assert.equal(url, '/syllabus-import/analyze-file');
    assert.ok(body instanceof FormData);
    assert.equal(body.get('relativePath'), 'sci/01.pdf');
    assert.equal(body.get('ordinal'), '2');
  });

  it("surfaces the server's message on a 400", async () => {
    const http = fakeHttp(() => {
      throw { response: { data: { message: 'This PDF is password-protected. Remove the password and upload it again.' } } };
    });
    const svc = createSyllabusImportService(http);
    await assert.rejects(
      () => svc.analyzeFile(pdf('sci/01.pdf'), { relativePath: 'sci/01.pdf', ordinal: 0 }),
      /password-protected/
    );
  });
});

describe('analyzeFolder', () => {
  it('uploads serially and assembles a folder analysis', async () => {
    let inFlight = 0;
    let overlapped = false;
    const http = fakeHttp(async (_u, body) => {
      inFlight += 1;
      if (inFlight > 1) overlapped = true;
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      const name = body.get('relativePath');
      return fileReply(`T ${name}`, name);
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([pdf('sci/02-b.pdf'), pdf('sci/01-a.pdf')]);

    assert.equal(overlapped, false, 'uploads must not overlap');
    assert.equal(analysis.detectedBy, 'folder');
    assert.equal(analysis.confidence, 'high');
    assert.equal(analysis.folderName, 'sci');
    assert.equal(analysis.chapters.length, 2);
    assert.deepEqual(analysis.chapters.map((c) => c.title), ['T sci/01-a.pdf', 'T sci/02-b.pdf']);
    assert.equal(analysis.chapters[0].pageStart, null);
    assert.equal(analysis.chapters[0].file.url, 'http://x/sci/01-a.pdf');
    assert.equal(analysis.pageCount, 20);
  });

  it('uploads sub-folder PDFs as topics carrying their own file', async () => {
    const http = fakeHttp(async (_u, body) => {
      const name = body.get('relativePath');
      return fileReply(`T ${name}`, name);
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([
      pdf('sci/03-metals/3.1-properties.pdf'),
      pdf('sci/03-metals/3.2-uses.pdf')
    ]);

    assert.equal(analysis.chapters.length, 1);
    // Ruling F2: a container chapter keeps its folder name verbatim and says so.
    assert.equal(analysis.chapters[0].title, '03-metals');
    assert.equal(analysis.chapters[0].titleSource, 'filename');
    assert.equal(analysis.chapters[0].file, null);
    assert.equal(analysis.chapters[0].topics.length, 2);
    assert.equal(analysis.chapters[0].topics[0].name, 'T sci/03-metals/3.1-properties.pdf');
    assert.ok(analysis.chapters[0].topics[0].file.url);
  });

  // REVIEW FOCUS 4: one bad file must not cost the admin the other fourteen.
  it('skips a failing file and keeps going', async () => {
    const http = fakeHttp(async (_u, body) => {
      const name = body.get('relativePath');
      if (name === 'sci/02-b.pdf') throw { response: { data: { message: 'This file could not be read as a PDF.' } } };
      return fileReply(`T ${name}`, name);
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([pdf('sci/01-a.pdf'), pdf('sci/02-b.pdf'), pdf('sci/03-c.pdf')]);

    assert.equal(analysis.chapters.length, 2);
    assert.ok(analysis.warnings.some((w) => w.includes('02-b.pdf')), 'the failed file is named');
  });

  // REVIEW FOCUS 1 + 2 at the service boundary.
  it('reports non-PDF files it skipped, and a folder with no PDFs at all', async () => {
    const svc = createSyllabusImportService(fakeHttp(() => fileReply('x', 'x')));
    const junk = new File([new Uint8Array([1])], '.DS_Store');
    Object.defineProperty(junk, 'webkitRelativePath', { value: 'sci/.DS_Store' });

    const analysis = await svc.analyzeFolder([junk]);

    assert.deepEqual(analysis.chapters, []);
    assert.ok(analysis.warnings.some((w) => /skipped/i.test(w)));
  });
});

describe('analyzeFolder topics inside a chapter PDF', () => {
  const withTopics = (name, topics) => ({
    data: {
      title: name.replace(/\.pdf$/, ''),
      titleSource: 'heading',
      topics,
      topicsSource: topics.length ? 'headings' : '',
      relativePath: `sci/${name}`,
      importKey: `key-${name}`,
      file: { url: `http://x/${name}`, filename: name, fileHash: `hash-${name}`, pageCount: 9 }
    }
  });

  it("uses a flat chapter PDF's own sections as its topics, pointing at that file", async () => {
    const http = fakeHttp(async (_u, body) => {
      const name = body.get('relativePath').split('/').pop();
      return withTopics(
        name,
        name === '01.pdf'
          ? [
              { name: '1.1 Alpha', pageStart: 2, pageEnd: 4 },
              { name: '1.2 Beta', pageStart: 5, pageEnd: 9 }
            ]
          : []
      );
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([pdf('sci/01.pdf'), pdf('sci/02.pdf')]);

    assert.deepEqual(analysis.chapters[0].topics, [
      { name: '1.1 Alpha', pageStart: 2, pageEnd: 4, file: analysis.chapters[0].file },
      { name: '1.2 Beta', pageStart: 5, pageEnd: 9, file: analysis.chapters[0].file }
    ]);
    // Each topic slices its OWN chapter's PDF, never a neighbour's.
    assert.equal(analysis.chapters[0].topics[0].file.url, 'http://x/01.pdf');
    assert.deepEqual(analysis.chapters[1].topics, []);
  });

  it('prefers sub-folder topic PDFs over sections read inside the chapter file', async () => {
    const http = fakeHttp(async (_u, body) => {
      const name = body.get('relativePath').split('/').pop();
      return withTopics(name, [{ name: 'Ignored inner section', pageStart: 1, pageEnd: 2 }]);
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([pdf('sci/Heat/Heat.pdf'), pdf('sci/Heat/Conduction.pdf')]);

    assert.deepEqual(analysis.chapters[0].topics.map((t) => t.name), ['Conduction']);
  });

  it('a container chapter with no PDF of its own still has no inner topics', async () => {
    const http = fakeHttp(async (_u, body) => {
      const name = body.get('relativePath').split('/').pop();
      return withTopics(name, [{ name: '1.1 Alpha', pageStart: 1, pageEnd: 2 }]);
    });
    const svc = createSyllabusImportService(http);

    const analysis = await svc.analyzeFolder([pdf('sci/Heat/Conduction.pdf')]);

    assert.equal(analysis.chapters[0].file, null);
    assert.deepEqual(analysis.chapters[0].topics.map((t) => t.name), ['Conduction']);
  });
});

describe('analyzeFolder question PDFs', () => {
  // Stands in for the server, which owns the naming rules.
  const serve = () => fakeHttp(async (_u, body) => {
    const path = body.get('relativePath');
    const name = path.split('/').pop().replace(/\.pdf$/, '');
    const isQuestion = /questions/i.test(name);
    return {
      data: {
        ...fileReply(name, path).data,
        category: isQuestion ? 'question' : 'chapter',
        matchName: name.replace(/ ?questions/i, '').toLowerCase()
      }
    };
  });
  const analyse = (...paths) => createSyllabusImportService(serve()).analyzeFolder(paths.map(pdf));
  const titles = (list) => list.map((q) => q.title);

  it("keeps a sub-folder's question PDF out of the topics", async () => {
    const { chapters } = await analyse('phy/Light/Light.pdf', 'phy/Light/Mirrors.pdf', 'phy/Light/Questions.pdf');
    assert.equal(chapters.length, 1);
    assert.equal(chapters[0].file.url, 'http://x/phy/Light/Light.pdf');
    assert.deepEqual(chapters[0].topics.map((t) => t.name), ['Mirrors']);
    assert.deepEqual(titles(chapters[0].questions), ['Questions']);
  });

  it('takes the one other PDF as the chapter PDF, whatever it is called', async () => {
    const { chapters } = await analyse('phy/Light/notes.pdf', 'phy/Light/Questions.pdf');
    assert.equal(chapters[0].title, 'Light');
    assert.equal(chapters[0].file.url, 'http://x/phy/Light/notes.pdf');
    assert.deepEqual(chapters[0].topics, []);
    assert.deepEqual(titles(chapters[0].questions), ['Questions']);
  });

  it('pairs question PDFs with chapters by name in a flat folder', async () => {
    const { chapters, warnings } = await analyse('phy/Heat Questions.pdf', 'phy/Heat.pdf', 'phy/Light.pdf');
    assert.deepEqual(titles(chapters), ['Heat', 'Light']);
    assert.deepEqual(chapters.map((c) => titles(c.questions)), [['Heat Questions'], []]);
    assert.deepEqual(warnings, []);
  });

  it('lists an unmatched question PDF as its own chapter and says so', async () => {
    const { chapters, warnings } = await analyse('phy/Heat.pdf', 'phy/Sound Questions.pdf');
    assert.deepEqual(titles(chapters), ['Heat', 'Sound Questions']);
    assert.ok(warnings.some((w) => w.includes('Sound Questions.pdf')));
  });
});
