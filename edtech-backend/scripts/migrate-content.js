/**
 * P2 of CONTENT_SCHEMA_PLAN.md — backfill the catalog schema from the legacy
 * collections. Idempotent: every write is an upsert keyed on natural identity,
 * so re-running converges instead of duplicating.
 *
 *   node scripts/migrate-content.js              # dry run, writes nothing
 *   node scripts/migrate-content.js --apply      # perform the writes
 *   node scripts/migrate-content.js --apply --with-diksha
 *
 * Always writes migration-report.json: counts in, counts out, and every row
 * that could not be matched. Unmatched rows are reported, never dropped and
 * never guessed at.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import Syllabus from '../models/Syllabus.js';
import LegacySubject from '../models/Subject.js';
import LegacyChapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';
import LegacyStudyMaterial from '../models/StudyMaterial.js';

import CatalogBoard from '../models/catalogBoard.js';
import CatalogSubject from '../models/catalogSubject.js';
import CatalogChapter from '../models/catalogChapter.js';
import ContentItem from '../models/contentItem.js';

import { normBoard, normClass, getBoardDisplayName } from '../controllers/syllabusController.js';

const APPLY = process.argv.includes('--apply');
const WITH_DIKSHA = process.argv.includes('--with-diksha');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const report = {
  mode: APPLY ? 'apply' : 'dry-run',
  startedAt: new Date().toISOString(),
  source: {},
  created: { boards: 0, subjects: 0, chapters: 0, content: 0 },
  matched: { subjects: 0, chapters: 0 },
  unmatched: [],
  notes: [],
};

const flag = (stage, reason, detail) => report.unmatched.push({ stage, reason, ...detail });

// ---- Board seed, mirroring the frontend BOARDS + STATE_BOARDS constants ----
const BOARD_SEED = [
  { slug: 'cbse', name: 'CBSE', code: 'CBSE', type: 'national' },
  { slug: 'icse', name: 'ICSE', code: 'CISCE', type: 'national' },
  { slug: 'ib', name: 'IB', code: 'IB', type: 'international' },
  ['state-up', 'UP Board', 'UPMSP', 'Uttar Pradesh'],
  ['state-mp', 'MP Board', 'MPBSE', 'Madhya Pradesh'],
  ['state-mh', 'Maharashtra Board', 'MSBSHSE', 'Maharashtra'],
  ['state-br', 'Bihar Board', 'BSEB', 'Bihar'],
  ['state-rj', 'Rajasthan Board', 'RBSE', 'Rajasthan'],
  ['state-gj', 'Gujarat Board', 'GSEB', 'Gujarat'],
  ['state-ka', 'Karnataka Board', 'KSEEB', 'Karnataka'],
  ['state-tn', 'Tamil Nadu Board', 'TNBSE', 'Tamil Nadu'],
  ['state-wb', 'West Bengal Board', 'WBBSE', 'West Bengal'],
  ['state-pb', 'Punjab Board', 'PSEB', 'Punjab'],
  ['state-ap', 'Andhra Pradesh Board', 'BSEAP', 'Andhra Pradesh'],
  ['state-ts', 'Telangana Board', 'BSETS', 'Telangana'],
  ['state-kl', 'Kerala Board', 'KBPE', 'Kerala'],
  ['state-od', 'Odisha Board', 'BSEODISHA', 'Odisha'],
  ['state-jh', 'Jharkhand Board', 'JAC', 'Jharkhand'],
  ['state-cg', 'Chhattisgarh Board', 'CGBSE', 'Chhattisgarh'],
  ['state-hr', 'Haryana Board', 'BSEH', 'Haryana'],
  ['state-uk', 'Uttarakhand Board', 'UBSE', 'Uttarakhand'],
  ['state-as', 'Assam Board', 'SEBA', 'Assam'],
].map((b) =>
  Array.isArray(b)
    ? { slug: b[0], name: b[1], code: b[2], type: 'state', stateName: b[3] }
    : b
);

const slugify = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'subject';

// Legacy materialType / StudyMaterial.type -> ContentItem.kind
const KIND_BY_TYPE = {
  'PDF Notes': 'pdf', Videos: 'video', Images: 'image', PPT: 'ppt',
  Documents: 'doc', Audio: 'audio', Assignments: 'assignment',
  Worksheets: 'worksheet', 'Sample Papers': 'sample_paper',
  'Previous Year Papers': 'previous_year', Quizzes: 'quiz',
  'External Links': 'link', pdf: 'pdf', video: 'video', text: 'doc',
  // Syllabus.chapters[].resources[].type uses its own short labels.
  PDF: 'pdf', Video: 'video', PPT: 'ppt', Audio: 'audio', Quiz: 'quiz',
  Image: 'image', Doc: 'doc', Link: 'link',
};

// Case-insensitive lookup: legacy rows spell the same type several ways.
const toKind = (raw) => {
  if (!raw) return 'link';
  if (KIND_BY_TYPE[raw]) return KIND_BY_TYPE[raw];
  const lower = String(raw).trim().toLowerCase();
  const hit = Object.keys(KIND_BY_TYPE).find((k) => k.toLowerCase() === lower);
  return hit ? KIND_BY_TYPE[hit] : 'link';
};

const STATUS_BY_LEGACY = {
  Published: 'published', Approved: 'approved', Draft: 'draft',
  'Pending Review': 'pending_review', Rejected: 'rejected',
};

const VISIBILITY_BY_LEGACY = {
  Public: 'public', Private: 'private', 'Student Only': 'student_only',
};

// '2.5 MB' -> bytes. Unparseable sizes become null rather than a wrong number.
const parseSize = (s) => {
  const m = String(s || '').match(/^([\d.]+)\s*(B|KB|MB|GB)$/i);
  if (!m) return null;
  const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[m[2].toLowerCase()];
  return Math.round(Number(m[1]) * mult);
};

// Only https survives: ContentItem.url validates it, and a stored http link
// would fail to save later and look like data loss.
const safeUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u).trim() : '');

const boardIdBySlug = new Map();

const upsertBoards = async () => {
  let dikshaBySlug = new Map();
  if (WITH_DIKSHA) {
    try {
      const { getFilterOptions } = await import('../services/dikshaService.js');
      const { toDikshaBoard } = await import('../utils/dikshaMapper.js');
      const facets = await getFilterOptions();
      const values = (facets.board || []).map((v) => v.name);
      for (const b of BOARD_SEED) dikshaBySlug.set(b.slug, toDikshaBoard(b.slug, values));
      report.notes.push(`DIKSHA board values resolved for ${dikshaBySlug.size} boards.`);
    } catch (err) {
      report.notes.push(`DIKSHA lookup skipped: ${err.message}`);
    }
  }

  for (const b of BOARD_SEED) {
    const doc = { ...b, dikshaValue: dikshaBySlug.get(b.slug) ?? null };
    if (!APPLY) {
      boardIdBySlug.set(b.slug, new mongoose.Types.ObjectId());
      report.created.boards += 1;
      continue;
    }
    const existing = await CatalogBoard.findOne({ slug: b.slug });
    const saved = await CatalogBoard.findOneAndUpdate(
      { slug: b.slug },
      { $set: doc },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!existing) report.created.boards += 1;
    boardIdBySlug.set(b.slug, saved._id);
  }
};

/** normBoard() code ('mp', 'cbse') -> catalog slug ('state-mp', 'cbse'). */
const slugForLegacyBoard = (raw) => {
  const nb = normBoard(raw);
  if (boardIdBySlug.has(nb)) return nb;
  if (boardIdBySlug.has(`state-${nb}`)) return `state-${nb}`;
  const name = getBoardDisplayName(raw);
  const hit = BOARD_SEED.find((b) => b.name.toLowerCase() === String(name).toLowerCase());
  return hit?.slug || null;
};

const subjectCache = new Map(); // `${slug}|${class}|${subjectSlug}` -> _id

const upsertSubject = async (src) => {
  const boardSlug = slugForLegacyBoard(src.board);
  const classNumber = Number(normClass(src.class ?? src.classId));
  if (!boardSlug || !Number.isInteger(classNumber) || classNumber < 1 || classNumber > 12) {
    flag('subject', 'unresolved board or class', {
      legacyId: String(src._id), subjectName: src.subjectName,
      board: src.board, class: src.class ?? src.classId,
    });
    return null;
  }
  const subjectSlug = slugify(src.subjectName);
  const key = `${boardSlug}|${classNumber}|${subjectSlug}`;
  if (subjectCache.has(key)) {
    report.matched.subjects += 1;
    return subjectCache.get(key);
  }

  const doc = {
    board: boardIdBySlug.get(boardSlug),
    classNumber,
    slug: subjectSlug,
    name: src.subjectName,
    code: src.subjectCode || '',
    description: src.description || '',
    color: src.color || '#4F6EF7',
    icon: src.icon || 'BookOpen',
    status: String(src.status).toLowerCase() === 'draft' || src.status === 'Inactive' ? 'draft' : 'published',
    legacyId: String(src._id),
    price: src.price ?? 0,
  };

  if (!APPLY) {
    const fake = new mongoose.Types.ObjectId();
    subjectCache.set(key, fake);
    report.created.subjects += 1;
    return fake;
  }
  const existing = await CatalogSubject.findOne({ board: doc.board, classNumber, slug: subjectSlug });
  const saved = await CatalogSubject.findOneAndUpdate(
    { board: doc.board, classNumber, slug: subjectSlug },
    { $set: doc },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  if (existing) report.matched.subjects += 1;
  else report.created.subjects += 1;
  subjectCache.set(key, saved._id);
  return saved._id;
};

/**
 * A legacy Chapter / EducationalMaterial names its subject by text ('Physics')
 * for a board + class that has no subject row. The triple is unambiguous, so
 * the subject is created as a draft rather than discarding the content that
 * hangs off it. Reported either way, so the gap stays visible.
 */
const ensureSubjectFor = async ({ board, classId, subjectName, origin, legacyId }) => {
  const boardSlug = slugForLegacyBoard(board);
  const classNumber = Number(normClass(classId));
  if (!boardSlug || !Number.isInteger(classNumber)) return null;

  const key = `${boardSlug}|${classNumber}|${slugify(subjectName)}`;
  if (subjectCache.has(key)) return subjectCache.get(key);

  flag(origin, 'subject did not exist - created as draft', {
    legacyId, subjectName, board, class: classId, createdSubject: key,
  });
  report.created.autoSubjects = (report.created.autoSubjects || 0) + 1;
  return upsertSubject({
    _id: `auto-${boardSlug}-${classNumber}-${slugify(subjectName)}`,
    board, class: classId, subjectName, subjectCode: '',
    description: `Auto-created during migration from ${origin} data.`,
    status: 'Draft',
  });
};

const upsertChapter = async (subjectId, { number, title, description, learningObjectives, topics }) => {
  const doc = {
    subject: subjectId,
    number,
    title: title || `Chapter ${number}`,
    description: description || '',
    learningObjectives: learningObjectives || '',
    topics: (topics || [])
      .map((t, i) => ({ name: typeof t === 'string' ? t : t?.name, order: i }))
      .filter((t) => t.name && String(t.name).trim())
      .map((t) => ({ name: String(t.name).trim(), order: t.order })),
  };
  if (!APPLY) {
    report.created.chapters += 1;
    return new mongoose.Types.ObjectId();
  }
  const existing = await CatalogChapter.findOne({ subject: subjectId, number });
  const saved = await CatalogChapter.findOneAndUpdate(
    { subject: subjectId, number },
    { $set: doc },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  if (existing) report.matched.chapters += 1;
  else report.created.chapters += 1;
  return saved._id;
};

const upsertContent = async (doc) => {
  if (!APPLY) {
    report.created.content += 1;
    return;
  }
  const key = doc.legacyId ? { legacyId: doc.legacyId } : { subject: doc.subject, title: doc.title, kind: doc.kind };
  // Never write an explicit null: the unique index on externalId is partial on
  // string, and a null would also defeat the dedup it exists for.
  if (doc.externalId === null || doc.externalId === undefined) delete doc.externalId;
  await ContentItem.findOneAndUpdate(key, { $set: doc }, { upsert: true, setDefaultsOnInsert: true });
  report.created.content += 1;
};

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`\n== migrate-content (${report.mode}) ==\n`);

  const [syllabuses, legacySubjects, legacyChapters, materials, studyMaterials] = await Promise.all([
    Syllabus.find().lean(),
    LegacySubject.find({ isDeleted: { $ne: true } }).lean(),
    LegacyChapter.find({ isDeleted: { $ne: true } }).lean(),
    EducationalMaterial.find({ isDeleted: { $ne: true } }).lean(),
    LegacyStudyMaterial.find().lean(),
  ]);
  report.source = {
    Syllabus: syllabuses.length, Subject: legacySubjects.length,
    Chapter: legacyChapters.length, EducationalMaterial: materials.length,
    StudyMaterial: studyMaterials.length,
  };
  console.log('source rows:', report.source);

  // --- 1. boards -------------------------------------------------------
  await upsertBoards();

  // --- 2. Syllabus -> Subject + Chapter + ContentItem(resources) --------
  // Skip synthesized placeholders: they are generated at read time and carry no
  // admin-entered content, so importing them would bake fake rows into the DB.
  const chapterIdBySubjectTitle = new Map();
  for (const s of syllabuses) {
    if (String(s._id).startsWith('curated-')) {
      report.notes.push(`skipped synthesized placeholder ${s._id}`);
      continue;
    }
    const subjectId = await upsertSubject(s);
    if (!subjectId) continue;

    const chapters = Array.isArray(s.chapters) ? s.chapters : [];
    for (let i = 0; i < chapters.length; i += 1) {
      const ch = chapters[i];
      const chapterId = await upsertChapter(subjectId, {
        number: i + 1,
        title: ch.title,
        description: ch.description,
        topics: ch.topics,
      });
      chapterIdBySubjectTitle.set(`${subjectId}|${String(ch.title).trim().toLowerCase()}`, chapterId);

      for (const [ri, r] of (ch.resources || []).entries()) {
        await upsertContent({
          subject: subjectId,
          chapter: chapterId,
          title: r.title || 'Resource',
          kind: toKind(r.type),
          url: safeUrl(r.url),
          order: ri,
          source: 'upload',
          status: 'published',
          visibility: 'public',
          legacyId: `syllabus-res-${s._id}-${i}-${ri}`,
        });
      }
    }
  }

  // --- 3. legacy Subject rows not already covered -----------------------
  for (const sub of legacySubjects) {
    await upsertSubject({
      _id: sub._id, board: sub.board, class: sub.classId,
      subjectName: sub.subjectName, subjectCode: sub.subjectCode,
      description: sub.description, color: sub.color, status: sub.status,
      price: sub.price,
    });
  }

  // --- 4. legacy Chapter rows: join by normalized (board, class, subject) -
  for (const ch of legacyChapters) {
    const boardSlug = slugForLegacyBoard(ch.board);
    const classNumber = Number(normClass(ch.classId));
    const key = `${boardSlug}|${classNumber}|${slugify(ch.subject)}`;
    let subjectId = subjectCache.get(key);
    if (!subjectId) {
      subjectId = await ensureSubjectFor({
        board: ch.board, classId: ch.classId, subjectName: ch.subject,
        origin: 'chapter', legacyId: String(ch._id),
      });
    }
    if (!subjectId) {
      flag('chapter', 'unresolved board or class - skipped', {
        legacyId: String(ch._id), chapterName: ch.chapterName,
        board: ch.board, class: ch.classId, subject: ch.subject, lookedFor: key,
      });
      continue;
    }
    const chapterId = await upsertChapter(subjectId, {
      number: ch.chapterNumber || ch.orderIndex || 1,
      title: ch.chapterName,
      description: ch.description,
      learningObjectives: ch.learningObjectives,
      topics: [],
    });
    chapterIdBySubjectTitle.set(`${subjectId}|${String(ch.chapterName).trim().toLowerCase()}`, chapterId);
  }

  // --- 5. EducationalMaterial -> ContentItem ----------------------------
  // An unresolved chapter title does NOT drop the material: it is attached at
  // subject level and reported, so nothing uploaded is ever lost.
  for (const m of materials) {
    const boardSlug = slugForLegacyBoard(m.board);
    const classNumber = Number(normClass(m.classId));
    let subjectId = subjectCache.get(`${boardSlug}|${classNumber}|${slugify(m.subject)}`);
    if (!subjectId) {
      subjectId = await ensureSubjectFor({
        board: m.board, classId: m.classId, subjectName: m.subject,
        origin: 'material', legacyId: String(m._id),
      });
    }
    if (!subjectId) {
      flag('material', 'unresolved board or class - skipped', {
        legacyId: String(m._id), title: m.materialTitle,
        board: m.board, class: m.classId, subject: m.subject,
      });
      continue;
    }
    const chapterId = chapterIdBySubjectTitle.get(`${subjectId}|${String(m.chapter).trim().toLowerCase()}`) || null;
    if (m.chapter && !chapterId) {
      flag('material', 'chapter not found - attached at subject level', {
        legacyId: String(m._id), title: m.materialTitle, chapter: m.chapter,
      });
    }
    const url = safeUrl(m.fileUrl);
    if (m.fileUrl && !url) {
      flag('material', 'non-https url dropped', { legacyId: String(m._id), url: m.fileUrl });
    }
    await upsertContent({
      subject: subjectId,
      chapter: chapterId,
      title: m.materialTitle,
      description: m.description || '',
      kind: toKind(m.materialType),
      url,
      fileSize: parseSize(m.fileSize),
      language: m.language || 'English',
      tags: m.tags || [],
      source: /youtube\.com|youtu\.be/i.test(m.fileUrl || '') ? 'youtube' : 'upload',
      status: STATUS_BY_LEGACY[m.status] || 'draft',
      visibility: VISIBILITY_BY_LEGACY[m.visibility] || 'public',
      version: Number(String(m.version || 'v1').replace(/[^\d.]/g, '')) || 1,
      legacyId: String(m._id),
    });
  }

  // --- 6. StudyMaterial (ref-based, currently empty) --------------------
  for (const sm of studyMaterials) {
    flag('studyMaterial', 'needs chapter ref mapping', { legacyId: String(sm._id), title: sm.title });
  }

  report.finishedAt = new Date().toISOString();
  const out = path.join(__dirname, '..', 'migration-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));

  console.log('\ncreated:', report.created);
  console.log('matched existing:', report.matched);
  console.log('unmatched rows:', report.unmatched.length);
  for (const u of report.unmatched) console.log('  !', u.stage, '-', u.reason, '-', u.title || u.subjectName || u.chapterName || u.legacyId);
  console.log(`\nreport: ${out}`);
  if (!APPLY) console.log('\nDRY RUN — nothing was written. Re-run with --apply.\n');

  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('migration failed:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
