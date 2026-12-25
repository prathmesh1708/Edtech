/**
 * Turn admin-curated syllabus rows into the flat video / download lists the
 * student Notes & Study Hub renders.
 *
 * A PDF an admin attaches in Syllabus Management lands in
 * `syllabus.chapters[].resources[]` (or `chapters[].topics[].resources[]`),
 * which is a different collection from the Educational Materials table. Notes
 * used to read only the latter, so chapter attachments were invisible there.
 * This helper bridges the two so both sources feed the same tabs.
 */

import { normalizeType, isSafeUrl, resolveUploadUrl } from './resourceUtils.js';

/**
 * Educational Material types that belong in the "Educational PDFs & Resources"
 * tab. 'PDF Notes' and 'Documents' are included: a plain PDF upload is exactly
 * what a student looks for under a tab named after PDFs.
 */
export const DOWNLOADABLE_MATERIAL_TYPES = [
  'PDF Notes',
  'Documents',
  'Assignments',
  'Worksheets',
  'Sample Papers',
  'Previous Year Papers',
  'Quizzes',
  'PPT',
  'Images',
  'Audio'
];

/** A syllabus row is readable by students unless it is a draft or a tombstone. */
const isStudentVisible = (row) =>
  !!row && row.isDeleted !== true && String(row.status || 'Published') !== 'Draft';

const titleCase = (name) => {
  const clean = String(name || '').trim();
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};

/**
 * Flatten the chapter and topic attachments of `syllabusRows` into
 * `{ downloads, videos }`, shaped like the Educational Material entries the
 * Notes cards already consume.
 */
export const collectSyllabusResources = (syllabusRows) => {
  const downloads = [];
  const videos = [];

  if (!Array.isArray(syllabusRows)) return { downloads, videos };

  syllabusRows.filter(isStudentVisible).forEach((row, rowIndex) => {
    const subjectName = titleCase(row.subjectName || row.subject);
    const scope = [
      row.board ? String(row.board).toUpperCase() : null,
      row.class ? `Class ${row.class}` : null
    ].filter(Boolean).join(' • ');

    const addResource = (raw, chapterTitle, topicName, keyParts) => {
      const url = resolveUploadUrl(raw?.url);
      if (!isSafeUrl(url)) return;

      const type = normalizeType(raw?.type);
      const id = `syl-${keyParts.join('-')}`;
      const title = String(raw?.title || '').trim()
        || (type === 'video' ? 'Lecture video' : 'Study PDF');
      const context = [chapterTitle, topicName].filter(Boolean).join(' › ');

      if (type === 'video') {
        videos.push({
          id,
          subjectName: subjectName || 'Tutorial',
          title,
          duration: String(raw?.duration || '').trim(),
          level: scope,
          thumbnail: '',
          videoUrl: url,
          views: scope,
          author: ''
        });
        return;
      }

      downloads.push({
        id,
        subjectName: subjectName || 'Study Material',
        title,
        fileUrl: url,
        description: [context, scope].filter(Boolean).join(' • '),
        fileSize: String(raw?.duration || '').trim(),
        fileType: 'PDF',
        downloadsCount: null
      });
    };

    (Array.isArray(row.chapters) ? row.chapters : []).forEach((chapter, chIndex) => {
      const chapterTitle = chapter?.title || chapter?.chapterName || '';
      const chapterKey = chapter?._id || `${rowIndex}c${chIndex}`;

      (Array.isArray(chapter?.resources) ? chapter.resources : []).forEach((raw, i) => {
        addResource(raw, chapterTitle, '', [chapterKey, 'r', raw?._id || i]);
      });

      (Array.isArray(chapter?.topics) ? chapter.topics : []).forEach((topic, tIndex) => {
        const topicKey = topic?._id || `${chapterKey}t${tIndex}`;
        (Array.isArray(topic?.resources) ? topic.resources : []).forEach((raw, i) => {
          addResource(raw, chapterTitle, topic?.name || '', [topicKey, 'r', raw?._id || i]);
        });
      });
    });
  });

  return { downloads, videos };
};

export default collectSyllabusResources;
