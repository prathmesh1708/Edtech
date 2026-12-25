import GlobalSyllabus from '../models/GlobalSyllabus.js';
import Board from '../models/Board.js';
import Subject from '../models/Subject.js';
import Chapter from '../models/Chapter.js';
import EducationalMaterial from '../models/EducationalMaterial.js';
import ContentApproval from '../models/ContentApproval.js';
import mongoose from 'mongoose';
import Syllabus from '../models/Syllabus.js';
import { normBoard, normClass, syllabusRowsFor } from './syllabusController.js';
import { findMaterialsForScope, materialToResource } from '../utils/syllabusHelpers.js';
import { hasSubjectAccess } from '../utils/entitlements.js';

const formatChapterHeading = (ch) => {
  const name = String(ch.chapterName || '').trim();
  if (/^\s*(chapter|ch|अध्याय)\s*\d+/i.test(name)) return name;
  return ch.chapterNumber ? `Chapter ${ch.chapterNumber}: ${name}` : name;
};

const removeChapterFromSyllabus = async (chapterId) => {
  await Syllabus.updateMany(
    { 'chapters._id': chapterId },
    { $pull: { chapters: { _id: chapterId } } }
  );
};

const syncChapterToSyllabus = async (chapterDoc) => {
  const oldSyl = await Syllabus.findOne({ 'chapters._id': chapterDoc._id }).maxTimeMS(3000);
  const existingSub = oldSyl?.chapters?.id(chapterDoc._id);
  const preservedTopics = existingSub?.topics ? existingSub.topics.map((t) => t.toObject()) : [];
  const preservedResources = existingSub?.resources ? existingSub.resources.map((r) => r.toObject()) : [];
  const preservedProgress = existingSub?.progress ?? 0;

  if (chapterDoc.isDeleted || chapterDoc.status !== 'Active') {
    await removeChapterFromSyllabus(chapterDoc._id);
    return;
  }

  const targets = await syllabusRowsFor({
    subjectName: chapterDoc.subject,
    board: chapterDoc.board,
    classId: chapterDoc.classId,
  });

  if (targets.length === 0) {
    if (oldSyl) await removeChapterFromSyllabus(chapterDoc._id);
    return;
  }

  const target = targets[0];
  if (oldSyl && String(oldSyl._id) !== String(target._id)) {
    await removeChapterFromSyllabus(chapterDoc._id);
  }

  const nextTitle = formatChapterHeading(chapterDoc);
  const inTarget = target.chapters.id(chapterDoc._id);
  if (inTarget) {
    inTarget.title = nextTitle;
    inTarget.description = chapterDoc.description || '';
  } else {
    target.chapters.push({
      _id: chapterDoc._id,
      title: nextTitle,
      description: chapterDoc.description || '',
      progress: preservedProgress,
      topics: preservedTopics,
      resources: preservedResources,
    });
  }
  await target.save();
};

// ==========================================
// 1. GLOBAL SYLLABUS MANAGEMENT CONTROLLER
// ==========================================
export const getGlobalSyllabuses = async (req, res, next) => {
  try {
    const list = await GlobalSyllabus.find({ isDeleted: false }).sort({ createdAt: -1 });

    res.json(list);
  } catch (err) {
    next(err);
  }
};

export const createGlobalSyllabus = async (req, res, next) => {
  try {
    const { name, academicYear, description, status, effectiveDate } = req.body;
    if (!name) {
      res.status(400);
      throw new Error('Syllabus Name is required');
    }
    const item = await GlobalSyllabus.create({
      name,
      academicYear: academicYear || '2025-2026',
      description: description || '',
      status: status || 'Published',
      effectiveDate: effectiveDate || new Date()
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

export const updateGlobalSyllabus = async (req, res, next) => {
  try {
    const item = await GlobalSyllabus.findById(req.params.id);
    if (!item || item.isDeleted) {
      res.status(404);
      throw new Error('Syllabus record not found');
    }
    const { name, academicYear, description, status, effectiveDate } = req.body;
    if (name) item.name = name;
    if (academicYear) item.academicYear = academicYear;
    if (description !== undefined) item.description = description;
    if (status) item.status = status;
    if (effectiveDate) item.effectiveDate = effectiveDate;

    const updated = await item.save();
    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deleteGlobalSyllabus = async (req, res, next) => {
  try {
    const item = await GlobalSyllabus.findById(req.params.id);
    if (!item) {
      res.status(404);
      throw new Error('Syllabus record not found');
    }
    item.isDeleted = true;
    await item.save();
    res.json({ message: 'Syllabus archived successfully', id: req.params.id });
  } catch (err) {
    next(err);
  }
};


// ==========================================
// 2. BOARD-WISE SYLLABUS MANAGEMENT CONTROLLER
// ==========================================
// Canonical board ordering so CBSE, ICSE, IB, Cambridge always lead National/International,
// followed by State Boards in their standard order.
const BOARD_TYPE_RANK = { National: 0, International: 1, 'State Board': 2 };
const CANONICAL_BOARD_ORDER = [
  'cbse', 'icse', 'ib', 'cambridge',
  'up board', 'mp board', 'maharashtra board', 'bihar board', 'rajasthan board',
  'gujarat board', 'karnataka board', 'tamil nadu board', 'west bengal board', 'punjab board',
  'andhra pradesh board', 'telangana board', 'kerala board', 'odisha board',
  'jharkhand board', 'chhattisgarh board', 'haryana board', 'uttarakhand board', 'assam board',
];

const boardSortRank = (doc) => {
  const typeRank = BOARD_TYPE_RANK[doc.boardType] ?? 1;
  const idx = CANONICAL_BOARD_ORDER.indexOf(String(doc.boardName || '').trim().toLowerCase());
  return [typeRank, idx === -1 ? 999 : idx, String(doc.boardName || '').toLowerCase()];
};

const boardMatchQuery = (boardName, stateCode) => {
  const candidates = new Set();
  if (boardName) {
    const trimmed = String(boardName).trim();
    candidates.add(trimmed);
    candidates.add(normBoard(trimmed));
  }
  if (stateCode) candidates.add(`state-${String(stateCode).trim().toLowerCase()}`);
  const exactRegexes = Array.from(candidates)
    .filter(Boolean)
    .map((val) => new RegExp(`^\\s*${val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'));
  return { $or: exactRegexes.map((re) => ({ board: re })) };
};

export const getBoards = async (req, res, next) => {
  try {
    const [boards, subjectRows, syllabusRows] = await Promise.all([
      Board.find({ isDeleted: false }).lean(),
      Subject.find({ isDeleted: false }).select('board').lean(),
      Syllabus.find({ isDeleted: { $ne: true } }).select('board').lean(),
    ]);

    const countByNorm = new Map();
    const bump = (raw) => {
      const key = normBoard(raw);
      countByNorm.set(key, (countByNorm.get(key) || 0) + 1);
    };
    for (const s of subjectRows) bump(s.board);
    for (const s of syllabusRows) bump(s.board);

    const enriched = boards
      .sort((a, b) => {
        const ra = boardSortRank(a);
        const rb = boardSortRank(b);
        if (ra[0] !== rb[0]) return ra[0] - rb[0];
        if (ra[1] !== rb[1]) return ra[1] - rb[1];
        return ra[2].localeCompare(rb[2]);
      })
      .map((b) => {
        const key = b.stateCode && b.boardType === 'State Board'
          ? normBoard(`state-${b.stateCode}`)
          : normBoard(b.boardName);
        return {
          ...b,
          subjectCount: countByNorm.get(key) || 0,
        };
      });

    res.json(enriched);
  } catch (err) {
    next(err);
  }
};

export const createBoard = async (req, res, next) => {
  try {
    const { boardName, code, boardType, stateName, stateCode, description, logoUrl, status, assignedSyllabus } = req.body;
    if (!boardName) {
      res.status(400);
      throw new Error('Board Name is required');
    }
    const trimmedName = boardName.trim();
    const existing = await Board.findOne({
      boardName: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });
    if (existing) {
      if (!existing.isDeleted) {
        return res.status(400).json({ message: `Board "${trimmedName}" already exists.` });
      }
      existing.set({
        boardName: trimmedName,
        code: code ? code.trim() : '',
        boardType: boardType || 'National',
        stateName: stateName ? stateName.trim() : '',
        stateCode: stateCode ? stateCode.trim() : '',
        description: description || '',
        logoUrl: logoUrl || '',
        status: status || 'Active',
        assignedSyllabus: assignedSyllabus || null,
        isDeleted: false,
      });
      await existing.save();
      return res.status(201).json(existing);
    }

    const item = await Board.create({
      boardName: trimmedName,
      code: code ? code.trim() : '',
      boardType: boardType || 'National',
      stateName: stateName ? stateName.trim() : '',
      stateCode: stateCode ? stateCode.trim() : '',
      description: description || '',
      logoUrl: logoUrl || '',
      status: status || 'Active',
      assignedSyllabus: assignedSyllabus || null
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

export const updateBoard = async (req, res, next) => {
  try {
    const item = await Board.findById(req.params.id);
    if (!item || item.isDeleted) {
      res.status(404);
      throw new Error('Board not found');
    }
    const prevName = item.boardName;
    const prevStateCode = item.stateCode;
    const { boardName, code, boardType, stateName, stateCode, description, logoUrl, status, assignedSyllabus } = req.body;

    if (boardName !== undefined) {
      const nextName = String(boardName).trim();
      if (!nextName) {
        return res.status(400).json({ message: 'Board Name cannot be empty.' });
      }
      if (nextName.toLowerCase() !== prevName.toLowerCase()) {
        const dup = await Board.findOne({
          _id: { $ne: item._id },
          boardName: { $regex: new RegExp(`^${nextName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        });
        if (dup) {
          return res.status(400).json({ message: `Board "${nextName}" already exists.` });
        }
      }
      item.boardName = nextName;
    }
    if (code !== undefined) item.code = code.trim();
    if (boardType !== undefined) item.boardType = boardType;
    if (stateName !== undefined) item.stateName = stateName.trim();
    if (stateCode !== undefined) item.stateCode = stateCode.trim();
    if (description !== undefined) item.description = description;
    if (logoUrl !== undefined) item.logoUrl = logoUrl;
    if (status) item.status = status;
    if (assignedSyllabus !== undefined) item.assignedSyllabus = assignedSyllabus;

    const updated = await item.save();

    // Cascade board rename across Subject, Chapter, EducationalMaterial, and Syllabus
    // so linked records are never orphaned under the old name.
    if (updated.boardName !== prevName) {
      const match = boardMatchQuery(prevName, prevStateCode);
      const nextSlug = normBoard(updated.boardName);
      await Promise.all([
        Subject.updateMany(match, { $set: { board: updated.boardName } }),
        Chapter.updateMany(match, { $set: { board: updated.boardName } }),
        EducationalMaterial.updateMany(match, { $set: { board: updated.boardName } }),
        Syllabus.updateMany(match, { $set: { board: nextSlug } }),
      ]);
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deleteBoard = async (req, res, next) => {
  try {
    const item = await Board.findById(req.params.id);
    if (!item) {
      res.status(404);
      throw new Error('Board not found');
    }
    const match = boardMatchQuery(item.boardName, item.stateCode);
    const affectedSubjects = await Subject.countDocuments({ isDeleted: false, ...match });
    item.isDeleted = true;
    await item.save();
    res.json({ message: 'Board removed successfully', id: req.params.id, affectedSubjects });
  } catch (err) {
    next(err);
  }
};


// ==========================================
// 3. SUBJECT MANAGEMENT CONTROLLER
// ==========================================
export const getSubjects = async (req, res, next) => {
  try {
    const list = await Subject.find({ isDeleted: false }).sort({ createdAt: -1 });

    res.json(list);
  } catch (err) {
    next(err);
  }
};

export const createSubject = async (req, res, next) => {
  try {
    const { subjectName, subjectCode, board, classId, description, color, status, price, quarterlyDiscount, yearlyDiscount } = req.body;
    if (!subjectName || !subjectCode) {
      res.status(400);
      throw new Error('Subject Name and Code are required');
    }
    const item = await Subject.create({
      subjectName: subjectName.trim(),
      subjectCode: subjectCode.trim(),
      board: board || 'CBSE',
      classId: classId || 'Class 10',
      description: description || '',
      color: color || '#1A73E8',
      price: price !== undefined && price !== '' ? Number(price) : 0,
      quarterlyDiscount: quarterlyDiscount !== undefined && quarterlyDiscount !== '' ? Number(quarterlyDiscount) : 10,
      yearlyDiscount: yearlyDiscount !== undefined && yearlyDiscount !== '' ? Number(yearlyDiscount) : 20,
      status: status || 'Active'
    });

    // Also sync/create a document in Syllabus collection for Student & Admin Syllabus Views,
    // unless that board + class already has this subject (it would shadow its chapters).
    try {
      if ((await syllabusRowsFor(item)).length === 0) await Syllabus.create({
        board: normBoard(item.board),
        class: normClass(item.classId),
        subjectName: item.subjectName,
        subjectCode: item.subjectCode,
        description: item.description,
        color: item.color,
        status: item.status === 'Inactive' ? 'Draft' : 'Published',
        chapters: []
      });
    } catch (e) {
      console.warn('Sync to Syllabus collection warning:', e.message);
    }

    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

export const updateSubject = async (req, res, next) => {
  try {
    const item = await Subject.findById(req.params.id);
    if (!item || item.isDeleted) {
      res.status(404);
      throw new Error('Subject not found');
    }
    // The student-facing rows for this subject, found by its name, board and class
    // before the edit so a rename or a move carries them along.
    const mirrors = await syllabusRowsFor(item);

    const { subjectName, subjectCode, board, classId, description, color, status, price, quarterlyDiscount, yearlyDiscount } = req.body;
    if (subjectName) item.subjectName = String(subjectName).trim();
    if (subjectCode) item.subjectCode = String(subjectCode).trim();
    if (board) item.board = board;
    if (classId) item.classId = classId;
    if (description !== undefined) item.description = description;
    if (color) item.color = color;
    if (price !== undefined && price !== '') item.price = Number(price);
    if (quarterlyDiscount !== undefined && quarterlyDiscount !== '') item.quarterlyDiscount = Number(quarterlyDiscount);
    if (yearlyDiscount !== undefined && yearlyDiscount !== '') item.yearlyDiscount = Number(yearlyDiscount);
    if (status) item.status = status;

    const updated = await item.save();

    // Sync updates to this subject's own Syllabus rows (never same-named subjects of
    // other boards or classes). If no mirror exists yet, create one so StudentDashboard
    // and SubjectDetail reflect edits made to pre-seeded Subject rows.
    try {
      if (mirrors.length > 0) {
        await Promise.all(mirrors.map((row) => {
          row.set({
            board: normBoard(item.board),
            class: normClass(item.classId) ?? row.class,
            subjectName: item.subjectName,
            subjectCode: item.subjectCode,
            description: item.description,
            color: item.color,
            status: item.status === 'Inactive' ? 'Draft' : 'Published'
          });
          return row.save();
        }));
      } else {
        await Syllabus.create({
          board: normBoard(item.board),
          class: normClass(item.classId) || '10',
          subjectName: item.subjectName,
          subjectCode: item.subjectCode,
          description: item.description,
          color: item.color,
          status: item.status === 'Inactive' ? 'Draft' : 'Published',
          chapters: []
        });
      }
    } catch (e) {
      console.warn('Sync update warning:', e.message);
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deleteSubject = async (req, res, next) => {
  try {
    const item = await Subject.findById(req.params.id);
    if (!item) {
      res.status(404);
      throw new Error('Subject not found');
    }
    const mirrors = await syllabusRowsFor(item);
    item.isDeleted = true;
    await item.save();

    try {
      await Syllabus.deleteMany({ _id: { $in: mirrors.map((row) => row._id) } });
    } catch (e) {
      console.warn('Sync delete warning:', e.message);
    }

    res.json({ message: 'Subject deleted successfully', id: req.params.id });
  } catch (err) {
    next(err);
  }
};


// ==========================================
// 4. CHAPTER MANAGEMENT CONTROLLER
// ==========================================
export const getChapters = async (req, res, next) => {
  try {
    const list = await Chapter.find({ isDeleted: false }).sort({ orderIndex: 1, createdAt: -1 });

    res.json(list);
  } catch (err) {
    next(err);
  }
};

export const getChapterById = async (req, res, next) => {
  try {
    const { id } = req.params;
    // Chapter ids are ObjectIds; anything else (placeholder ids like 'ch-def-x-1') is not one.
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    const isAdmin = req.user?.role === 'admin';
    const chapter = await Chapter.findOne({ _id: id, isDeleted: false });
    if (chapter) {
      if (!isAdmin && chapter.status === 'Inactive') {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      const allowed = await hasSubjectAccess(req.user, {
        subjectName: chapter.subject,
        board: chapter.board,
        classVal: chapter.classId,
      });
      if (!allowed) {
        return res.status(403).json({
          message: 'An active subscription covering this subject is required to access this chapter.',
          code: 'SUBSCRIPTION_REQUIRED',
          subjectName: chapter.subject,
        });
      }
      const [linkedSyl, mats] = await Promise.all([
        Syllabus.findOne({ 'chapters._id': id, ...(!isAdmin && { status: { $ne: 'Draft' } }) }),
        findMaterialsForScope({
          board: chapter.board,
          classVal: chapter.classId,
          subjectName: chapter.subject,
          chapterTitle: chapter.chapterName,
          user: req.user,
        }),
      ]);
      const linkedCh = linkedSyl?.chapters?.id(id);
      const baseResources = linkedCh?.resources ? linkedCh.resources.map((r) => r.toObject()) : [];
      const seenUrls = new Set(baseResources.map((r) => r.url).filter(Boolean));
      const extraResources = mats.map(materialToResource).filter((r) => !r.url || !seenUrls.has(r.url));

      return res.json({
        ...chapter.toObject(),
        topics: (linkedCh?.topics || []).map((t) => ({
          _id: t._id,
          name: t.name,
          completed: t.completed,
          resources: t.resources || [],
        })),
        resources: [...baseResources, ...extraResources],
      });
    }

    // Students never reach a Draft subject's chapters. `$ne` rather than 'Published' so
    // rows saved before `status` existed (no such field) still count as published.
    const syllabusItem = await Syllabus.findOne({ 'chapters._id': id, ...(!isAdmin && { status: { $ne: 'Draft' } }) });
    if (syllabusItem) {
      const allowed = await hasSubjectAccess(req.user, {
        id: syllabusItem._id,
        subjectName: syllabusItem.subjectName,
        subjectCode: syllabusItem.subjectCode,
        board: syllabusItem.board,
        classVal: syllabusItem.class,
      });
      if (!allowed) {
        return res.status(403).json({
          message: 'An active subscription covering this subject is required to access this chapter.',
          code: 'SUBSCRIPTION_REQUIRED',
          subjectName: syllabusItem.subjectName,
        });
      }
      const ch = syllabusItem.chapters.id(id);
      const mats = await findMaterialsForScope({
        board: syllabusItem.board,
        classVal: syllabusItem.class,
        subjectName: syllabusItem.subjectName,
        chapterTitle: ch.title,
        user: req.user,
      });
      const baseResources = ch.resources || [];
      const seenUrls = new Set(baseResources.map((r) => r.url).filter(Boolean));
      const extraResources = mats.map(materialToResource).filter((r) => !r.url || !seenUrls.has(r.url));

      return res.json({
        id: ch._id,
        chapterName: ch.title,
        description: ch.description || '',
        subject: syllabusItem.subjectName,
        board: syllabusItem.board,
        classId: syllabusItem.class,
        // Topics carry their own resources[]; the chapter-level array holds
        // material that belongs to no single topic (syllabus PDF, one-shot video).
        topics: (ch.topics || []).map((t) => ({
          _id: t._id,
          name: t.name,
          completed: t.completed,
          resources: t.resources || []
        })),
        resources: [...baseResources, ...extraResources]
      });
    }

    // Unknown id: say so. (This used to return the first chapter in the database, so a
    // student opening a missing chapter was shown unrelated content.)
    res.status(404).json({ message: 'Chapter not found' });
  } catch (err) {
    next(err);
  }
};

export const createChapter = async (req, res, next) => {
  try {
    const { chapterName, chapterNumber, subject, board, classId, description, learningObjectives, estimatedStudyTime, orderIndex, status } = req.body;
    if (!chapterName) {
      res.status(400);
      throw new Error('Chapter Name is required');
    }
    const item = await Chapter.create({
      chapterName,
      chapterNumber: chapterNumber || 1,
      subject: subject || 'Mathematics',
      board: board || 'CBSE',
      classId: classId || 'Class 10',
      description: description || '',
      learningObjectives: learningObjectives || '',
      estimatedStudyTime: estimatedStudyTime || '4 Hours',
      orderIndex: orderIndex || 1,
      status: status || 'Active'
    });
    try {
      await syncChapterToSyllabus(item);
    } catch (e) {
      console.warn('Chapter sync create warning:', e.message);
    }
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

export const updateChapter = async (req, res, next) => {
  try {
    const item = await Chapter.findById(req.params.id);
    if (!item || item.isDeleted) {
      res.status(404);
      throw new Error('Chapter not found');
    }
    const { chapterName, chapterNumber, subject, board, classId, description, learningObjectives, estimatedStudyTime, orderIndex, status } = req.body;
    if (chapterName) item.chapterName = chapterName.trim();
    if (chapterNumber !== undefined) item.chapterNumber = parseInt(chapterNumber) || 1;
    if (subject) item.subject = subject;
    if (board) item.board = board;
    if (classId) item.classId = classId;
    if (description !== undefined) item.description = description;
    if (learningObjectives !== undefined) item.learningObjectives = learningObjectives;
    if (estimatedStudyTime) item.estimatedStudyTime = estimatedStudyTime;
    if (orderIndex !== undefined) item.orderIndex = parseInt(orderIndex) || 1;
    if (status) item.status = status;

    const saved = await item.save();
    try {
      await syncChapterToSyllabus(saved);
    } catch (e) {
      console.warn('Chapter sync update warning:', e.message);
    }
    res.json(saved);
  } catch (err) {
    next(err);
  }
};

export const deleteChapter = async (req, res, next) => {
  try {
    const item = await Chapter.findById(req.params.id);
    if (!item) {
      res.status(404);
      throw new Error('Chapter not found');
    }
    item.isDeleted = true;
    await item.save();
    try {
      await removeChapterFromSyllabus(item._id);
    } catch (e) {
      console.warn('Chapter sync delete warning:', e.message);
    }
    res.json({ message: 'Chapter deleted successfully', id: req.params.id });
  } catch (err) {
    next(err);
  }
};


// ==========================================
// 5. CONTENT APPROVAL SYSTEM CONTROLLER
// ==========================================
export const getContentApprovals = async (req, res, next) => {
  try {
    const list = await ContentApproval.find({ isDeleted: false }).sort({ createdAt: -1 });

    const pendingCount = list.filter(i => i.status === 'Pending Review').length;
    res.json({ list, pendingCount });
  } catch (err) {
    next(err);
  }
};

const APPROVAL_STATUSES = ['Pending Review', 'Approved', 'Rejected', 'Changes Requested'];
// 'Changes Requested' sends the material back to its author, out of students' sight.
const MATERIAL_STATUS_FOR_REVIEW = {
  'Pending Review': 'Pending Review',
  Approved: 'Approved',
  Rejected: 'Rejected',
  'Changes Requested': 'Draft',
};

export const updateApprovalStatus = async (req, res, next) => {
  try {
    const { status, reviewComments, reviewer } = req.body;
    if (status !== undefined && !APPROVAL_STATUSES.includes(status)) {
      res.status(400);
      throw new Error(`status must be one of: ${APPROVAL_STATUSES.join(', ')}`);
    }
    const approval = await ContentApproval.findById(req.params.id);
    if (!approval || approval.isDeleted) {
      res.status(404);
      throw new Error('Approval item not found');
    }

    approval.status = status || approval.status;
    if (reviewComments !== undefined) approval.reviewComments = reviewComments;
    if (reviewer) approval.reviewer = reviewer;

    approval.history.push({
      status: status || approval.status,
      reviewer: reviewer || 'Master Admin',
      remarks: reviewComments || `Status updated to ${status}`,
      date: new Date()
    });

    const updated = await approval.save();

    // The review decides whether students can see the material it is about.
    if (status && approval.materialRef) {
      await EducationalMaterial.updateOne(
        { _id: approval.materialRef, isDeleted: false },
        { status: MATERIAL_STATUS_FOR_REVIEW[status] }
      );
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
};


// ==========================================
// 6. EDUCATIONAL MATERIAL ORGANIZATION CONTROLLER
// ==========================================
export const getEducationalMaterials = async (req, res, next) => {
  try {
    // Admins see everything. Others see only released material: 'Student Only' needs a
    // signed-in account, 'Private' and unreleased items are never shown.
    const visible = req.user?.role === 'admin' ? {} : {
      status: { $in: ['Published', 'Approved'] },
      visibility: { $in: req.user ? ['Public', 'Student Only'] : ['Public'] },
    };
    const list = await EducationalMaterial.find({ isDeleted: false, ...visible }).sort({ createdAt: -1 });

    res.json(list);
  } catch (err) {
    next(err);
  }
};

export const createEducationalMaterial = async (req, res, next) => {
  try {
    const { materialTitle, materialType, fileUrl, fileSize, description, board, classId, subject, chapter, tags, language, status, visibility } = req.body;
    if (!materialTitle) {
      res.status(400);
      throw new Error('Material Title is required');
    }

    const item = await EducationalMaterial.create({
      materialTitle,
      materialType: materialType || 'PDF Notes',
      fileUrl: fileUrl || '',
      fileSize: fileSize || '',
      description: description || '',
      board: board || '',
      classId: classId || '',
      subject: subject || '',
      chapter: chapter || '',
      tags: tags || [],
      language: language || 'English',
      status: status || 'Pending Review',
      visibility: visibility || 'Public',
      version: 'v1.0',
      versionHistory: [
        { version: 'v1.0', fileUrl: fileUrl || '', updatedBy: 'Admin', notes: 'Initial creation', updatedAt: new Date() }
      ]
    });

    // Also auto-add to Content Approval queue if status is Pending Review
    if (item.status === 'Pending Review') {
      await ContentApproval.create({
        materialTitle: item.materialTitle,
        materialType: item.materialType,
        materialRef: item._id,
        board: item.board,
        classId: item.classId,
        subject: item.subject,
        status: 'Pending Review',
        history: [{ status: 'Submitted', reviewer: 'Content Author', remarks: 'New material submitted for review', date: new Date() }]
      });
    }

    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

export const updateEducationalMaterial = async (req, res, next) => {
  try {
    const item = await EducationalMaterial.findById(req.params.id);
    if (!item || item.isDeleted) {
      res.status(404);
      throw new Error('Material not found');
    }

    const { materialTitle, materialType, fileUrl, fileSize, description, board, classId, subject, chapter, tags, language, status, visibility, updateNotes } = req.body;

    let isFileChanged = fileUrl && fileUrl !== item.fileUrl;

    if (materialTitle) item.materialTitle = materialTitle;
    if (materialType) item.materialType = materialType;
    if (fileUrl) item.fileUrl = fileUrl;
    if (fileSize) item.fileSize = fileSize;
    if (description !== undefined) item.description = description;
    if (board) item.board = board;
    if (classId) item.classId = classId;
    if (subject) item.subject = subject;
    if (chapter) item.chapter = chapter;
    if (tags) item.tags = tags;
    if (language) item.language = language;
    if (status) item.status = status;
    if (visibility) item.visibility = visibility;

    if (isFileChanged) {
      const vNum = parseFloat(item.version.replace('v', '')) + 0.1;
      item.version = `v${vNum.toFixed(1)}`;
      item.versionHistory.push({
        version: item.version,
        fileUrl: fileUrl,
        updatedBy: 'Admin',
        notes: updateNotes || 'File updated to new version',
        updatedAt: new Date()
      });
    }

    const updated = await item.save();
    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deleteEducationalMaterial = async (req, res, next) => {
  try {
    const item = await EducationalMaterial.findById(req.params.id);
    if (!item) {
      res.status(404);
      throw new Error('Material not found');
    }
    item.isDeleted = true;
    await item.save();
    res.json({ message: 'Material deleted successfully', id: req.params.id });
  } catch (err) {
    next(err);
  }
};
