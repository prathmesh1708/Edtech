import Chapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';
import { normBoard, normClass } from './boardClass.js';

export const detectVideoProvider = (url = '') => {
  const s = String(url).trim().toLowerCase();
  if (s.includes('youtube.com') || s.includes('youtu.be')) return 'youtube';
  if (s.includes('vimeo.com')) return 'vimeo';
  return s ? 'external' : '';
};

const stripChapterPrefix = (title = '') =>
  String(title)
    .replace(/^\s*(chapter|ch|अध्याय)\s*\d+\s*[:.\-]?\s*/i, '')
    .trim()
    .toLowerCase();

/**
 * Find active chapters from the Chapter collection matching a board, class, and subject.
 */
export const findChaptersForSubject = async ({ board, classVal, subjectName, includeInactive = false }) => {
  const nb = normBoard(board);
  const nc = normClass(classVal);
  const targetSubj = String(subjectName || '').trim().toLowerCase();
  if (!targetSubj) return [];

  const filter = { isDeleted: false, ...(includeInactive ? {} : { status: 'Active' }) };
  const rows = await Chapter.find(filter)
    .sort({ orderIndex: 1, chapterNumber: 1, createdAt: 1 })
    .maxTimeMS(3000);

  return rows.filter((ch) => {
    if (String(ch.subject || '').trim().toLowerCase() !== targetSubj) return false;
    if (board && normBoard(ch.board) !== nb) return false;
    if (nc && normClass(ch.classId) !== nc) return false;
    return true;
  });
};

/**
 * Fetch active chapters for a board/class scope in one query, keyed by
 * `${normBoard}|${normClass}|${subjectName.toLowerCase()}`.
 */
export const findChaptersMapForScope = async ({ board, classVal, includeInactive = false } = {}) => {
  const nb = board ? normBoard(board) : null;
  const nc = classVal ? normClass(classVal) : null;
  const filter = { isDeleted: false, ...(includeInactive ? {} : { status: 'Active' }) };
  const rows = await Chapter.find(filter)
    .sort({ orderIndex: 1, chapterNumber: 1, createdAt: 1 })
    .maxTimeMS(3000);

  const map = new Map();
  for (const ch of rows) {
    const chBoard = normBoard(ch.board);
    const chClass = normClass(ch.classId);
    if (nb && chBoard !== nb) continue;
    if (nc && chClass !== nc) continue;
    const key = `${chBoard}|${chClass || ''}|${String(ch.subject || '').trim().toLowerCase()}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(ch);
  }
  return map;
};

/**
 * Format a standalone Chapter document into the shape expected by student & public views.
 */
export const formatExternalChapter = (ch) => ({
  _id: ch._id,
  title: ch.chapterNumber ? `Chapter ${ch.chapterNumber}: ${ch.chapterName}` : ch.chapterName,
  chapterName: ch.chapterName,
  chapterNumber: ch.chapterNumber,
  description: ch.description || '',
  learningObjectives: ch.learningObjectives || '',
  estimatedStudyTime: ch.estimatedStudyTime || '',
  progress: 0,
  topics: [],
  resources: [],
});

/**
 * Merge embedded Syllabus.chapters[] with standalone Chapter docs without duplicating
 * chapters that are already synced by _id or normalized title.
 */
export const mergeSyllabusAndExternalChapters = (embedded = [], external = []) => {
  const result = embedded.map((c) => (c.toObject ? c.toObject() : { ...c }));
  const byId = new Set(result.map((c) => String(c._id)));
  const byTitle = new Set(result.map((c) => stripChapterPrefix(c.title || c.chapterName)));

  for (const ch of external) {
    const idStr = String(ch._id);
    const normTitle = stripChapterPrefix(ch.chapterName);
    if (byId.has(idStr) || (normTitle && byTitle.has(normTitle))) continue;
    result.push(formatExternalChapter(ch));
    byId.add(idStr);
    if (normTitle) byTitle.add(normTitle);
  }
  return result;
};

/**
 * Fetch published/approved EducationalMaterial docs visible to the caller for a scope.
 */
export const findMaterialsForScope = async ({ board, classVal, subjectName, chapterTitle, user }) => {
  const isAdmin = user?.role === 'admin';
  const visible = isAdmin
    ? {}
    : {
        status: { $in: ['Published', 'Approved'] },
        visibility: { $in: user ? ['Public', 'Student Only'] : ['Public'] },
      };

  const rows = await EducationalMaterial.find({ isDeleted: false, ...visible })
    .sort({ createdAt: -1 })
    .maxTimeMS(3000);

  const nb = board ? normBoard(board) : null;
  const nc = classVal ? normClass(classVal) : null;
  const targetSubj = subjectName ? String(subjectName).trim().toLowerCase() : null;
  const targetChap = chapterTitle ? stripChapterPrefix(chapterTitle) : null;

  return rows.filter((m) => {
    const mBoard = String(m.board || '').trim().toLowerCase();
    if (nb && mBoard && mBoard !== 'all' && normBoard(m.board) !== nb) return false;

    const mClass = String(m.classId || '').trim().toLowerCase();
    if (nc && mClass && mClass !== 'all' && normClass(m.classId) !== nc) return false;

    const mSubj = String(m.subject || '').trim().toLowerCase();
    if (targetSubj && mSubj && mSubj !== 'all' && mSubj !== targetSubj) return false;

    if (targetChap) {
      const mChap = stripChapterPrefix(m.chapter || '');
      if (!mChap || (mChap !== targetChap && !mChap.includes(targetChap) && !targetChap.includes(mChap))) {
        return false;
      }
    }
    return true;
  });
};

const QUESTION_MATERIAL_TYPES = ['worksheets', 'sample papers', 'previous year papers', 'quizzes'];

export const materialToResource = (m) => {
  const mType = String(m.materialType || '').toLowerCase();
  const type = mType === 'videos' ? 'video' : mType === 'external links' ? 'link' : 'pdf';
  const url = m.fileUrl || '';
  return {
    _id: m._id,
    title: m.materialTitle,
    type,
    category: QUESTION_MATERIAL_TYPES.includes(mType) ? 'question' : 'chapter',
    url,
    provider: type === 'video' ? detectVideoProvider(url) : '',
    duration: m.fileSize || '',
    materialType: m.materialType,
    description: m.description || '',
    version: m.version || 'v1.0',
    source: 'educational_material',
  };
};
