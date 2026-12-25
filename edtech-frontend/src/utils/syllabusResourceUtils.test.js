import test from 'node:test';
import assert from 'node:assert/strict';

import {
  collectSyllabusResources,
  DOWNLOADABLE_MATERIAL_TYPES
} from './syllabusResourceUtils.js';

const syllabus = [
  {
    _id: 'sys-1',
    board: 'cbse',
    class: '10',
    subjectName: 'testttttt',
    color: '#4F6EF7',
    status: 'Published',
    chapters: [
      {
        _id: 'ch-1',
        title: 'Chapter 1:testttt overview',
        topics: [
          {
            _id: 't-1',
            name: 'Topic 1.1',
            resources: [
              { _id: 'r-topic', title: 'Topic Worksheet', type: 'pdf', url: 'http://x/t.pdf' }
            ]
          }
        ],
        resources: [
          {
            _id: 'r-1',
            title: 'Invoice-INV-20261207-4327',
            type: 'pdf',
            url: 'http://localhost:5002/uploads/1797489676359-e412676aea444b24.pdf'
          },
          { _id: 'r-2', title: 'Full Chapter Video', type: 'Video', url: 'https://youtu.be/abc12345' }
        ]
      }
    ]
  }
];

test('collects chapter PDF resources as downloads', () => {
  const { downloads } = collectSyllabusResources(syllabus);
  const titles = downloads.map(d => d.title);
  assert.ok(titles.includes('Invoice-INV-20261207-4327'));
});

test('collects topic-level PDF resources too', () => {
  const { downloads } = collectSyllabusResources(syllabus);
  assert.ok(downloads.map(d => d.title).includes('Topic Worksheet'));
});

test('routes video resources to videos, not downloads', () => {
  const { videos, downloads } = collectSyllabusResources(syllabus);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].title, 'Full Chapter Video');
  assert.ok(!downloads.map(d => d.title).includes('Full Chapter Video'));
});

test('download entries carry the fields the Notes card renders', () => {
  const { downloads } = collectSyllabusResources(syllabus);
  const pdf = downloads.find(d => d.title === 'Invoice-INV-20261207-4327');
  assert.equal(typeof pdf.id, 'string');
  assert.equal(pdf.fileUrl, 'http://localhost:5002/uploads/1797489676359-e412676aea444b24.pdf');
  assert.equal(pdf.subjectName, 'Testttttt');
  assert.equal(pdf.fileType, 'PDF');
  assert.match(pdf.description, /Chapter 1:testttt overview/);
});

test('ids are unique across chapters and topics', () => {
  const { downloads, videos } = collectSyllabusResources(syllabus);
  const ids = [...downloads, ...videos].map(x => x.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('drops resources with no usable url', () => {
  const { downloads } = collectSyllabusResources([
    {
      subjectName: 'Mathematics',
      chapters: [{ title: 'C1', resources: [{ title: 'Placeholder', type: 'pdf', url: '#' }] }]
    }
  ]);
  assert.equal(downloads.length, 0);
});

test('skips Draft syllabus rows and deleted rows', () => {
  const { downloads } = collectSyllabusResources([
    {
      subjectName: 'Mathematics',
      status: 'Draft',
      chapters: [{ title: 'C1', resources: [{ title: 'Hidden', type: 'pdf', url: 'http://x/h.pdf' }] }]
    },
    {
      subjectName: 'Physics',
      isDeleted: true,
      chapters: [{ title: 'C1', resources: [{ title: 'Gone', type: 'pdf', url: 'http://x/g.pdf' }] }]
    }
  ]);
  assert.equal(downloads.length, 0);
});

test('tolerates missing or malformed input', () => {
  assert.deepEqual(collectSyllabusResources(null), { downloads: [], videos: [] });
  assert.deepEqual(collectSyllabusResources([{}]), { downloads: [], videos: [] });
});

test('downloadable material types include plain PDF and document uploads', () => {
  assert.ok(DOWNLOADABLE_MATERIAL_TYPES.includes('PDF Notes'));
  assert.ok(DOWNLOADABLE_MATERIAL_TYPES.includes('Documents'));
  assert.ok(DOWNLOADABLE_MATERIAL_TYPES.includes('Worksheets'));
});

test('assignments stay reachable in the downloads tab', () => {
  assert.ok(DOWNLOADABLE_MATERIAL_TYPES.includes('Assignments'));
});
