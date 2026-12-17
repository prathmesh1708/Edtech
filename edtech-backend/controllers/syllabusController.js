import mongoose from 'mongoose';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import { escapeRegex, exactText } from '../utils/regex.js';
import {
  normBoard,
  getBoardDisplayName,
  getBoardRegex,
  normClass,
  classMatchRegex,
  classFilterClause,
  boardClassClauses,
} from '../utils/boardClass.js';
import {
  findChaptersForSubject,
  findChaptersMapForScope,
  formatExternalChapter,
  mergeSyllabusAndExternalChapters,
  findMaterialsForScope,
  materialToResource,
} from '../utils/syllabusHelpers.js';

export {
  normBoard,
  getBoardDisplayName,
  getBoardRegex,
  normClass,
  classMatchRegex,
  classFilterClause,
  boardClassClauses,
};

// A subject lives in two collections: Syllabus (what students read) and Subject (the
// Subject Management table). The twin of a row is the row with the same name, board and
// class in the other collection. Matching all three keeps an edit to Class 10 Mathematics
// away from Class 9 Mathematics.

/** Syllabus rows that mirror a Subject Management row. */
export const syllabusRowsFor = async ({ subjectName, board, classId }) => {
  const nb = normBoard(board);
  const nc = normClass(classId);
  const rows = await Syllabus.find({ subjectName: exactText(subjectName) }).maxTimeMS(3000);
  return rows.filter((row) => normBoard(row.board) === nb && normClass(row.class) === nc);
};

/** Subject Management rows that mirror a Syllabus row. */
export const subjectRowsFor = async ({ subjectName, board, class: classVal }) => {
  const nb = normBoard(board);
  const nc = normClass(classVal);
  const subjects = await Subject.find({ isDeleted: false, subjectName: exactText(subjectName) }).maxTimeMS(3000);
  return subjects.filter((sub) => normBoard(sub.board) === nb && normClass(sub.classId) === nc);
};

/**
 * Placeholder curriculum for a board + class that has no curated rows yet.
 *
 * The generated `_id` encodes board, class and index (`curated-<board>-<class>-<i>`) so
 * that `getSyllabusById` can rebuild exactly this subject instead of falling through to
 * an unrelated one.
 */
export const buildDefaultSubjects = (nb, nc, boardDisplayName) => {
  let defaultSubjects;
  if (nb === 'mp') {
    defaultSubjects = [
      { name: 'Mathematics (MPBSE Ganit)', code: `MP-MATH-${nc}`, color: '#4F6EF7', desc: `MP Board Class ${nc} Mathematics curriculum` },
      { name: 'Science (MPBSE Vigyan)', code: `MP-SCI-${nc}`, color: '#22C55E', desc: `MP Board Class ${nc} Science fundamentals` },
      { name: 'Social Science (MPBSE Samajik Vigyan)', code: `MP-SST-${nc}`, color: '#F59E0B', desc: 'MP Board History, Geography, Civics and Economics' },
      { name: 'Hindi (MPBSE Hindi Vishesh)', code: `MP-HIN-${nc}`, color: '#8B5CF6', desc: 'MP Board Hindi Vyakaran, Gadya evam Kavya' },
      { name: 'English (MPBSE English General)', code: `MP-ENG-${nc}`, color: '#EC4899', desc: 'MP Board English Literature and Grammar' }
    ];
  } else if (nb === 'up') {
    defaultSubjects = [
      { name: 'Mathematics (UPMSP Ganit)', code: `UP-MATH-${nc}`, color: '#4F6EF7', desc: `UP Board Class ${nc} Mathematics curriculum` },
      { name: 'Science (UPMSP Vigyan)', code: `UP-SCI-${nc}`, color: '#22C55E', desc: `UP Board Class ${nc} Science fundamentals` },
      { name: 'Social Science (UPMSP Samajik Vigyan)', code: `UP-SST-${nc}`, color: '#F59E0B', desc: 'UP Board Social Science curriculum' },
      { name: 'Hindi (UPMSP Hindi)', code: `UP-HIN-${nc}`, color: '#8B5CF6', desc: 'UP Board Hindi Sahitya evam Vyakaran' },
      { name: 'English (UPMSP English)', code: `UP-ENG-${nc}`, color: '#EC4899', desc: 'UP Board English Literature and Grammar' }
    ];
  } else {
    defaultSubjects = [
      { name: 'Mathematics', code: `MATH-${nc}`, color: '#4F6EF7', desc: 'Numbers, Algebra, Geometry, and Mensuration' },
      { name: 'Science', code: `SCI-${nc}`, color: '#22C55E', desc: 'Physics, Chemistry, and Biology fundamentals' },
      { name: 'English', code: `ENG-${nc}`, color: '#EC4899', desc: 'Grammar, Literature, and Reading Comprehension' },
      { name: 'Social Studies', code: `SST-${nc}`, color: '#F59E0B', desc: 'History, Geography, and Civics' },
      { name: 'Hindi', code: `HIN-${nc}`, color: '#8B5CF6', desc: 'Hindi Vyakaran and Sahitya' }
    ];
  }

  return defaultSubjects.map((d, i) => ({
    _id: `curated-${nb}-${nc}-${i}`,
    board: boardDisplayName,
    class: nc,
    subjectName: d.name,
    subjectCode: d.code,
    description: `Official ${boardDisplayName} Class ${nc} ${d.name} syllabus. ${d.desc}.`,
    color: d.color,
    icon: 'BookOpen',
    status: 'Published',
    isPlaceholder: true,
    chapters: [
      { title: `Chapter 1: ${d.name} Overview & Foundations`, description: 'Core topics and fundamental concepts', progress: 0 },
      { title: `Chapter 2: Advanced ${d.name} Practice`, description: 'Exemplar exercises and practice questions', progress: 0 }
    ],
    adminCurated: true
  }));
};

/** Rebuilds a synthesized subject from a `curated-<board>-<class>-<index>` id. */
export const resolveCuratedId = (id) => {
  const m = /^curated-(.+)-(\d{1,2})-(\d+)$/.exec(String(id || ''));
  if (!m) return null;
  const [, nb, nc, idx] = m;
  if (Number(nc) < 1 || Number(nc) > 12) return null;
  return buildDefaultSubjects(nb, nc, getBoardDisplayName(nb))[Number(idx)] || null;
};

/**
 * @desc    Get all syllabus items (filtered by board, class, status)
 * @route   GET /api/syllabus
 * @access  Public
 */
export const getSyllabuses = async (req, res) => {
  const { board, class: classVal, status, search, stateBoard } = req.query;
  const isAdmin = req.user?.role === 'admin';

  try {
    const queryBoard = stateBoard || board;
    const nb = normBoard(queryBoard);
    const nc = normClass(classVal);
    const boardRegex = getBoardRegex(queryBoard);
    const boardDisplayName = getBoardDisplayName(queryBoard);

    // Scope clauses on their own, before the admin's status and search filters are added,
    // so the tombstone lookup below is never narrowed by what the admin is searching for:
    // a deleted subject must stay deleted whatever the current filter says.
    const scopeClauses = boardClassClauses(queryBoard, classVal);
    const clauses = [...scopeClauses, { isDeleted: { $ne: true } }];
    if (isAdmin && status && status !== 'All') {
      clauses.push({ status: { $regex: new RegExp(`^(${escapeRegex(status)}|Published|Active)$`, 'i') } });
    }
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      clauses.push({ $or: [{ subjectName: re }, { subjectCode: re }, { description: re }] });
    }
    const filter = { $and: clauses };

    // 1. Fetch from Syllabus collection, plus the tombstones for this board and class.
    const [rows, deletedRows] = await Promise.all([
      Syllabus.find(filter).sort({ createdAt: -1 }).maxTimeMS(3000),
      Syllabus.find({ $and: [...scopeClauses, { isDeleted: true }] })
        .select('subjectName')
        .maxTimeMS(3000),
    ]);

    // "Draft (Hidden)" is hidden from students and visitors under that name, so neither
    // its Subject Management twin nor a built-in placeholder can show it again.
    const hiddenNames = new Set();
    const syllabuses = isAdmin ? rows : rows.filter((row) => {
      if (row.status !== 'Draft') return true;
      hiddenNames.add(String(row.subjectName).trim().toLowerCase());
      return false;
    });

    // A deleted subject is gone for everyone, the admin included, so its name blocks both
    // the Subject Management twin and the generated placeholder below. A subject the admin
    // creates anew under that name is a stored row and still shows: only what this board
    // and class would otherwise conjure up by itself stays suppressed.
    const deletedNames = new Set(
      deletedRows.map((row) => String(row.subjectName).trim().toLowerCase())
    );

    // 2. Fetch from Subject collection (created by Admin)
    const subjectFilter = { isDeleted: false };
    if (queryBoard) {
      subjectFilter.board = { $regex: boardRegex };
    }
    if (classVal && nc) {
      subjectFilter.$or = classFilterClause(nc);
    }
    if (!isAdmin) subjectFilter.status = { $ne: 'Inactive' };
    const [adminSubjects, chaptersMap] = await Promise.all([
      Subject.find(subjectFilter).sort({ createdAt: -1 }).maxTimeMS(3000),
      findChaptersMapForScope({ board: queryBoard, classVal, includeInactive: isAdmin }),
    ]);

    const subjectPricingByKey = new Map();
    adminSubjects.forEach((sub) => {
      const pKey = `${normBoard(sub.board)}|${normClass(sub.classId) || ''}|${String(sub.subjectName).trim().toLowerCase()}`;
      if (!subjectPricingByKey.has(pKey)) {
        subjectPricingByKey.set(pKey, {
          price: sub.price ?? 0,
          quarterlyDiscount: sub.quarterlyDiscount ?? 10,
          yearlyDiscount: sub.yearlyDiscount ?? 20,
        });
      }
    });

    // Merge and deduplicate by subject name
    const subjectMap = new Map();

    syllabuses.forEach(s => {
      const key = String(s.subjectName).trim().toLowerCase();
      const scopeKey = `${normBoard(s.board)}|${normClass(s.class) || ''}|${key}`;
      if (!subjectMap.has(key)) {
        const pricing = subjectPricingByKey.get(scopeKey) || {};
        const externalChapters = chaptersMap.get(scopeKey) || [];
        const mergedChapters = mergeSyllabusAndExternalChapters(s.chapters || [], externalChapters);
        subjectMap.set(key, {
          _id: s._id,
          board: s.board,
          class: s.class,
          subjectName: s.subjectName,
          subjectCode: s.subjectCode || '',
          description: s.description || `Official ${s.subjectName} syllabus curated for ${boardDisplayName}.`,
          color: s.color || '#4F6EF7',
          icon: s.icon || 'BookOpen',
          status: s.status || 'Published',
          price: pricing.price ?? 0,
          quarterlyDiscount: pricing.quarterlyDiscount ?? 10,
          yearlyDiscount: pricing.yearlyDiscount ?? 20,
          chapters: mergedChapters,
          adminCurated: true
        });
      }
    });

    adminSubjects.forEach(sub => {
      const key = String(sub.subjectName).trim().toLowerCase();
      const scopeKey = `${normBoard(sub.board)}|${normClass(sub.classId) || ''}|${key}`;
      if (!subjectMap.has(key) && !hiddenNames.has(key) && !deletedNames.has(key)) {
        const externalChapters = chaptersMap.get(scopeKey) || [];
        subjectMap.set(key, {
          _id: sub._id,
          board: sub.board || boardDisplayName,
          class: sub.classId || nc,
          subjectName: sub.subjectName,
          subjectCode: sub.subjectCode || '',
          description: sub.description || `Official ${sub.subjectName} syllabus set by Admin.`,
          color: sub.color || '#4F6EF7',
          icon: 'BookOpen',
          status: sub.status === 'Inactive' ? 'Draft' : 'Published',
          price: sub.price ?? 0,
          quarterlyDiscount: sub.quarterlyDiscount ?? 10,
          yearlyDiscount: sub.yearlyDiscount ?? 20,
          chapters: externalChapters.length > 0
            ? externalChapters.map(formatExternalChapter)
            : [{ title: `Chapter 1: ${sub.subjectName} Core Fundamentals`, description: 'Key concepts and topics', progress: 0 }],
          adminCurated: true
        });
      }
    });

    let results = Array.from(subjectMap.values());

    // Fill the rest of the curriculum with placeholders for this exact board + class.
    // Stored rows always win (they are added to subjectMap first), so persisting one
    // subject no longer makes the other curated subjects for that class disappear.
    // Only ever for a class the caller actually asked for, so Class 1 can never be
    // answered with another class's subjects.
    if (nc) {
      buildDefaultSubjects(nb, nc, boardDisplayName).forEach((ph) => {
        const key = String(ph.subjectName).trim().toLowerCase();
        if (!subjectMap.has(key) && !hiddenNames.has(key) && !deletedNames.has(key)) {
          subjectMap.set(key, ph);
        }
      });
      results = Array.from(subjectMap.values());
    }

    res.json(results);
  } catch (error) {
    console.warn('MongoDB query failed in getSyllabuses, returning scoped fallback data:', error.message);
    // With the database unreachable there are no stored rows to return. Send the
    // generated curriculum outline for the requested board and class, and nothing
    // at all when the request did not name a class.
    const nb = normBoard(stateBoard || board);
    const nc = normClass(classVal);
    const fallback = nc
      ? buildDefaultSubjects(nb, nc, getBoardDisplayName(stateBoard || board))
      : [];
    res.json(fallback);
  }
};

/**
 * @desc    Get single syllabus by ID
 * @route   GET /api/syllabus/:id
 * @access  Public
 */
export const getSyllabusById = async (req, res) => {
  const { id } = req.params;
  const isAdmin = req.user?.role === 'admin';
  try {
    // Stored rows win over anything synthesized. A curated placeholder that an admin
    // has edited is saved under its own 'curated-...' id, so checking the database
    // first is what makes those edits (chapters, topics) visible to students; the
    // synthesized version below is only for ids that were never saved.
    // Syllabus._id is a free-form String ('sys-...'), so any id is queryable here.
    let syllabus = await Syllabus.findById(id).maxTimeMS(3000);

    // A tombstone is a record of a deletion, not a subject. Were it returned, a deleted
    // built-in would still open from a stale link or a bookmark, with no chapters.
    if (syllabus?.isDeleted) {
      return res.status(404).json({ message: `No syllabus found for id '${id}'.` });
    }

    if (!syllabus) {
      // A synthesized id carries its own board + class; rebuild that exact subject.
      const curated = resolveCuratedId(id);
      if (curated) {
        const [extCh, mats] = await Promise.all([
          findChaptersForSubject({ board: curated.board, classVal: curated.class, subjectName: curated.subjectName, includeInactive: isAdmin }),
          findMaterialsForScope({ board: curated.board, classVal: curated.class, subjectName: curated.subjectName, user: req.user }),
        ]);
        if (extCh.length > 0) {
          curated.chapters = mergeSyllabusAndExternalChapters(curated.chapters, extCh);
        }
        curated.materials = mats.map(materialToResource);
        return res.json(curated);
      }
    }

    if (syllabus && !isAdmin && syllabus.status === 'Draft') {
      return res.status(404).json({ message: `No syllabus found for id '${id}'.` });
    }

    // Check Subject model if not found. Its _id IS an ObjectId, so gate the lookup:
    // an unparseable id would otherwise throw a CastError into the catch block.
    if (!syllabus && mongoose.Types.ObjectId.isValid(id)) {
      const subjectDoc = await Subject.findOne({
        _id: id,
        isDeleted: false,
        ...(!isAdmin && { status: { $ne: 'Inactive' } }),
      }).maxTimeMS(3000);
      if (subjectDoc) {
        const subName = subjectDoc.subjectName || 'Subject';
        const subClass = normClass(subjectDoc.classId) ?? subjectDoc.classId ?? null;
        const [extChapters, mats] = await Promise.all([
          findChaptersForSubject({ board: subjectDoc.board, classVal: subClass, subjectName: subName, includeInactive: isAdmin }),
          findMaterialsForScope({ board: subjectDoc.board, classVal: subClass, subjectName: subName, user: req.user }),
        ]);
        const chaptersList = extChapters.length > 0
          ? extChapters.map(formatExternalChapter)
          : [
              {
                _id: `ch-sub-${subjectDoc._id}-1`,
                title: `Chapter 1: ${subName} Core Fundamentals`,
                description: 'Key concepts, definition of terms, and foundational theorems',
                progress: 40,
                topics: [
                  { name: 'Core Concepts & Terminology', completed: true },
                  { name: 'Fundamental Rules & Definitions', completed: false }
                ],
                resources: [
                  { title: `${subName} Core Study Guide (PDF)`, type: 'PDF', url: '#' }
                ]
              },
              {
                _id: `ch-sub-${subjectDoc._id}-2`,
                title: `Chapter 2: Advanced ${subName} Practice & Applications`,
                description: 'Exemplar problems, step-by-step solutions, and exam preparation',
                progress: 0,
                topics: [
                  { name: 'Advanced Problem Solving', completed: false }
                ],
                resources: []
              }
            ];
        syllabus = {
          _id: subjectDoc._id,
          board: subjectDoc.board || 'CBSE',
          class: subClass,
          subjectName: subName,
          subjectCode: subjectDoc.subjectCode || '',
          description: subjectDoc.description || `Official ${subName} syllabus set by Admin.`,
          color: subjectDoc.color || '#4F6EF7',
          icon: 'BookOpen',
          status: subjectDoc.status === 'Inactive' ? 'Draft' : 'Published',
          price: subjectDoc.price ?? 0,
          quarterlyDiscount: subjectDoc.quarterlyDiscount ?? 10,
          yearlyDiscount: subjectDoc.yearlyDiscount ?? 20,
          chapters: chaptersList,
          materials: mats.map(materialToResource),
        };
        return res.json(syllabus);
      }
    }

    // The id is a valid ObjectId but matches nothing in either collection.
    if (!syllabus) {
      return res.status(404).json({ message: `No syllabus found for id '${id}'.` });
    }

    const sObj = syllabus.toObject ? syllabus.toObject() : syllabus;
    const [twins, extChapters, mats] = await Promise.all([
      subjectRowsFor(sObj),
      findChaptersForSubject({ board: sObj.board, classVal: sObj.class, subjectName: sObj.subjectName, includeInactive: isAdmin }),
      findMaterialsForScope({ board: sObj.board, classVal: sObj.class, subjectName: sObj.subjectName, user: req.user }),
    ]);
    if (twins[0]) {
      sObj.price = twins[0].price ?? 0;
      sObj.quarterlyDiscount = twins[0].quarterlyDiscount ?? 10;
      sObj.yearlyDiscount = twins[0].yearlyDiscount ?? 20;
    }
    sObj.chapters = mergeSyllabusAndExternalChapters(sObj.chapters || [], extChapters);
    sObj.materials = mats.map(materialToResource);

    // Ensure chapters is never empty
    if (!sObj.chapters || sObj.chapters.length === 0) {
      const subName = sObj.subjectName || 'Subject';
      sObj.chapters = [
        {
          _id: `ch-${sObj._id}-1`,
          title: `Chapter 1: ${subName} Core Fundamentals`,
          description: 'Key concepts, rules, and foundational topics',
          progress: 30,
          topics: [{ name: 'Introduction & Core Topics', completed: false }]
        },
        {
          _id: `ch-${sObj._id}-2`,
          title: `Chapter 2: Advanced ${subName} Practice`,
          description: 'Exemplar exercises and step-by-step problem solving',
          progress: 0,
          topics: [{ name: 'Advanced Exercises', completed: false }]
        }
      ];
    }

    res.json(sObj);
  } catch (error) {
    console.warn('MongoDB query failed in getSyllabusById:', error.message);
    // No fallback row here: returning some other subject's chapters for an
    // unresolved id is worse than telling the caller to retry.
    res.status(503).json({ message: 'Syllabus is temporarily unavailable. Please retry.' });
  }
};

/**
 * @desc    Create new syllabus item
 * @route   POST /api/syllabus
 * @access  Private/Admin
 */
export const createSyllabus = async (req, res, next) => {
  const {
    board,
    class: classVal,
    subjectName,
    subjectCode,
    description,
    color,
    icon,
    status,
    chapters
  } = req.body;

  if (!board || !classVal || !subjectName) {
    return res.status(400).json({ message: 'Board, Class, and Subject Name are required.' });
  }

  const normalizedB = normBoard(board);
  const normalizedC = normClass(classVal);
  if (!normalizedC) {
    return res.status(400).json({ message: `Invalid class '${classVal}'. Expected a class from 1 to 12.` });
  }
  const name = String(subjectName).trim();

  try {
    // Nothing is reported as saved unless it is (this used to answer 201 from memory
    // when the database refused the row).
    const savedSyllabus = await Syllabus.create({
      board: normalizedB,
      class: normalizedC,
      subjectName: name,
      subjectCode: subjectCode || '',
      description: description || '',
      color: color || '#4F6EF7',
      icon: icon || 'BookOpen',
      status: status || 'Published',
      chapters: chapters || [
        {
          title: `Chapter 1: ${name} Fundamentals`,
          description: `Introductory concepts and topics for ${name}`,
          progress: 0,
          topics: [{ name: 'Overview & Basics', completed: false }]
        }
      ],
      createdBy: req.user ? req.user._id : null
    });

    // Sync to Subject Model for SubjectManagement module, unless it already lists it
    try {
      if ((await subjectRowsFor(savedSyllabus)).length === 0) {
        await Subject.create({
          subjectName: name,
          subjectCode: subjectCode || `SUB-${Date.now().toString().slice(-4)}`,
          board: board,
          classId: `Class ${normalizedC}`,
          description: description || '',
          color: color || '#4F6EF7',
          status: status === 'Draft' ? 'Inactive' : 'Active'
        });
      }
    } catch (e) {
      console.warn('Subject sync notice:', e.message);
    }

    res.status(201).json(savedSyllabus);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update syllabus item
 * @route   PUT /api/syllabus/:id
 * @access  Private/Admin
 */
export const updateSyllabus = async (req, res, next) => {
  const {
    board,
    class: classVal,
    subjectName,
    subjectCode,
    description,
    color,
    icon,
    status,
    chapters
  } = req.body;
  const { id } = req.params;

  try {
    let syllabus = await Syllabus.findById(id).maxTimeMS(3000);
    let twins = [];

    if (syllabus) {
      twins = await subjectRowsFor(syllabus);
    } else {
      // Not stored yet: a built-in placeholder ('curated-<board>-<class>-<n>') or a subject
      // that so far exists only in Subject Management. Saving stores it under the same id,
      // so from then on the stored row is what students see.
      const subjectDoc = mongoose.isValidObjectId(id)
        ? await Subject.findOne({ _id: id, isDeleted: false }).maxTimeMS(3000)
        : null;
      const base = resolveCuratedId(id) || (subjectDoc && {
        board: subjectDoc.board,
        class: subjectDoc.classId,
        subjectName: subjectDoc.subjectName,
        subjectCode: subjectDoc.subjectCode,
        description: subjectDoc.description,
        color: subjectDoc.color,
        status: subjectDoc.status === 'Inactive' ? 'Draft' : 'Published',
        chapters: []
      });
      if (!base) {
        return res.status(404).json({ message: `No syllabus found for id '${id}'.` });
      }
      if (subjectDoc) twins = [subjectDoc];
      syllabus = new Syllabus({
        _id: id,
        board: normBoard(base.board),
        class: normClass(base.class),
        subjectName: base.subjectName,
        subjectCode: base.subjectCode || '',
        description: base.description || '',
        color: base.color || '#4F6EF7',
        icon: base.icon || 'BookOpen',
        status: base.status || 'Published',
        chapters: base.chapters || []
      });
    }

    if (board !== undefined) syllabus.board = normBoard(board);
    if (classVal !== undefined) syllabus.class = normClass(classVal);
    if (subjectName !== undefined) syllabus.subjectName = String(subjectName).trim();
    if (subjectCode !== undefined) syllabus.subjectCode = subjectCode;
    if (description !== undefined) syllabus.description = description;
    if (color !== undefined) syllabus.color = color;
    if (icon !== undefined) syllabus.icon = icon;
    if (status !== undefined) syllabus.status = status;
    if (chapters !== undefined) {
      syllabus.chapters = chapters;
      syllabus.markModified('chapters');
    }

    const saved = await syllabus.save();

    // Keep the Subject Management twin in step, so a rename does not leave the old name
    // listed next to the new one and a Draft is not shown again through its twin.
    try {
      await Promise.all(twins.map((twin) => {
        twin.set({
          subjectName: saved.subjectName,
          ...(saved.subjectCode && { subjectCode: saved.subjectCode }),
          description: saved.description,
          color: saved.color,
          status: saved.status === 'Draft' ? 'Inactive' : 'Active'
        });
        if (normBoard(twin.board) !== saved.board) twin.board = getBoardDisplayName(saved.board);
        if (normClass(twin.classId) !== saved.class) twin.classId = `Class ${saved.class}`;
        return twin.save();
      }));
    } catch (e) {
      console.warn('Subject sync notice:', e.message);
    }

    res.json(saved.toObject());
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete syllabus item
 * @route   DELETE /api/syllabus/:id
 * @access  Private/Admin
 */
export const deleteSyllabus = async (req, res, next) => {
  const { id } = req.params;
  try {
    // A built-in subject is generated for its board and class, not stored, so there is no
    // row to remove and removing one would not stop the next request conjuring it up
    // again. The delete is recorded as a tombstone under the same generated id: every read
    // excludes it, and its name stops this subject being generated for this board and
    // class. An admin who had edited this built-in has a stored row at this id, so the
    // tombstone replaces it and those edits go with it. This is permanent by design.
    const curated = resolveCuratedId(id);
    if (curated) {
      const twins = await subjectRowsFor({
        subjectName: curated.subjectName,
        board: curated.board,
        class: curated.class,
      });
      await Syllabus.findByIdAndUpdate(
        id,
        {
          board: curated.board,
          class: curated.class,
          subjectName: curated.subjectName,
          subjectCode: curated.subjectCode || '',
          description: '',
          chapters: [],
          // Belt and braces: should any read ever miss the isDeleted filter, a deleted
          // subject is still hidden from students rather than shown back empty.
          status: 'Draft',
          isDeleted: true,
        },
        { upsert: true, runValidators: true, setDefaultsOnInsert: true }
      );
      // Its Subject Management twin goes too, or the list would show the subject again.
      await Subject.updateMany({ _id: { $in: twins.map((t) => t._id) } }, { isDeleted: true });
      return res.json({ message: 'Syllabus item removed successfully', id });
    }

    const syllabus = await Syllabus.findById(id).maxTimeMS(3000);
    if (syllabus) {
      const twins = await subjectRowsFor(syllabus);
      await syllabus.deleteOne();
      // Its Subject Management twin goes too, or the list would show the subject again.
      await Subject.updateMany({ _id: { $in: twins.map((t) => t._id) } }, { isDeleted: true });
      return res.json({ message: 'Syllabus item removed successfully', id });
    }

    // Listed from Subject Management only (no stored syllabus yet).
    if (mongoose.isValidObjectId(id)) {
      const subjectDoc = await Subject.findOne({ _id: id, isDeleted: false });
      if (subjectDoc) {
        subjectDoc.isDeleted = true;
        await subjectDoc.save();
        return res.json({ message: 'Syllabus item removed successfully', id });
      }
    }

    res.status(404).json({ message: `No syllabus found for id '${id}'.` });
  } catch (error) {
    next(error);
  }
};
