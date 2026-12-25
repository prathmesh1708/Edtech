import Todo from '../models/Todo.js';
import Activity from '../models/Activity.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import User from '../models/User.js';
import { countChatQuestions } from '../utils/aiCommon.js';
import { getActiveSubscriptions, subscriptionCoversSubject } from '../utils/entitlements.js';
import { emailInUse } from '../utils/accounts.js';
import { boardClassClauses } from './syllabusController.js';
import { getBoardRegex, normBoard, normClass, classFilterClause } from '../utils/boardClass.js';
import { findChaptersMapForScope, mergeSyllabusAndExternalChapters, formatExternalChapter } from '../utils/syllabusHelpers.js';
import crypto from 'crypto';

const PRIVATE_FIELDS = '-password -fcmTokens';
const toPublicStudent = (doc) => {
  const { password, fcmTokens, ...rest } = doc.toObject();
  return rest;
};

const toTodo = (t) => ({ id: t._id, text: t.text, completed: t.completed });

/**
 * @desc    Get student dashboard data (stats, enrolled subjects, todos, activities)
 * @route   GET /api/student/dashboard
 * @access  Private / Student
 */
export const getDashboardData = async (req, res, next) => {
  const userId = req.user._id;
  const board = req.query.board || req.user.board || 'cbse';
  const classVal = String(req.query.class || req.user.classId || '10');

  try {
    // Same board/class matching as the syllabus page, so 'Class 9' and 'State Board'
    // accounts see their subjects. Drafts are hidden; rows saved before `status` existed
    // have no such field and count as published. Newest first; one card per subject name.
    const nc = normClass(classVal);
    const subjectFilter = {
      isDeleted: false,
      status: { $ne: 'Inactive' },
      ...(board && { board: { $regex: getBoardRegex(board) } }),
      ...(nc && { $or: classFilterClause(nc) }),
    };

    const [allSylRows, adminSubjRows, chaptersMap] = await Promise.all([
      Syllabus.find({ $and: boardClassClauses(board, classVal) }).sort({ createdAt: -1 }).maxTimeMS(3000),
      Subject.find(subjectFilter).sort({ createdAt: -1 }).maxTimeMS(3000),
      findChaptersMapForScope({ board, classVal }),
    ]);

    const hiddenNames = new Set();
    const seen = new Set();
    const syllabuses = allSylRows.filter((row) => {
      const key = String(row.subjectName).trim().toLowerCase();
      if (row.status === 'Draft') {
        hiddenNames.add(key);
        return false;
      }
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let totalChapters = 0;
    let totalProgressSum = 0;

    const activeSubs = await getActiveSubscriptions(userId);

    const subjects = syllabuses.map(item => {
      const key = String(item.subjectName).trim().toLowerCase();
      const scopeKey = `${normBoard(item.board)}|${normClass(item.class) || ''}|${key}`;
      const mergedChapters = mergeSyllabusAndExternalChapters(item.chapters || [], chaptersMap.get(scopeKey) || []);
      const chapterCount = mergedChapters.length;
      let subjectAvgProgress = 0;
      if (chapterCount > 0) {
        const sumProg = mergedChapters.reduce((acc, ch) => acc + (ch.progress || 0), 0);
        subjectAvgProgress = Math.round(sumProg / chapterCount);
      }
      totalChapters += chapterCount;
      totalProgressSum += subjectAvgProgress;

      const unlocked = req.user?.role === 'admin' || activeSubs.some((sub) => subscriptionCoversSubject(sub, {
        id: item._id,
        subjectName: item.subjectName,
        subjectCode: item.subjectCode,
        board: item.board,
        classVal: item.class,
      }));

      return {
        id: item._id,
        name: item.subjectName,
        code: item.subjectCode,
        color: item.color || '#4F6EF7',
        chapters: `${chapterCount} ${chapterCount === 1 ? 'Chapter' : 'Chapters'}`,
        chapterCount,
        progress: subjectAvgProgress,
        unlocked,
      };
    });

    adminSubjRows.forEach(sub => {
      const key = String(sub.subjectName).trim().toLowerCase();
      if (seen.has(key) || hiddenNames.has(key)) return;
      seen.add(key);
      const scopeKey = `${normBoard(sub.board)}|${normClass(sub.classId) || ''}|${key}`;
      const extChapters = (chaptersMap.get(scopeKey) || []).map(formatExternalChapter);
      const chapterCount = extChapters.length;
      totalChapters += chapterCount;
      const unlocked = req.user?.role === 'admin' || activeSubs.some((s) => subscriptionCoversSubject(s, {
        id: sub._id,
        subjectName: sub.subjectName,
        subjectCode: sub.subjectCode,
        board: sub.board,
        classVal: sub.classId,
      }));
      subjects.push({
        id: sub._id,
        name: sub.subjectName,
        code: sub.subjectCode,
        color: sub.color || '#4F6EF7',
        chapters: `${chapterCount} ${chapterCount === 1 ? 'Chapter' : 'Chapters'}`,
        chapterCount,
        progress: 0,
        unlocked,
      });
    });

    const overallSyllabusProgress = subjects.length > 0 ? Math.round(totalProgressSum / subjects.length) : 0;

    const todos = await Todo.find({ user: userId }).sort({ createdAt: -1 }).maxTimeMS(3000);
    const activities = await Activity.find({ user: userId }).sort({ createdAt: -1 }).limit(6).maxTimeMS(3000);

    // Calculate dynamic student metrics
    const userStudyHours = req.user?.studyHours !== undefined ? req.user.studyHours : 0.0;
    const userStreak = req.user?.streak ?? 0;
    
    // Class rank: If user has completed chapters/quizzes show rank, otherwise '#--' (Unranked)
    const userClassRank = (overallSyllabusProgress > 0 || userStudyHours > 0) ? '#1' : '#--';

    // Questions the student has asked the AI tutor (all time).
    const aiQueriesCount = await countChatQuestions(userId);

    res.json({
      stats: {
        overallSyllabusProgress,
        aiQueriesCount,
        studyHours: userStudyHours,
        classRank: userClassRank,
        streak: userStreak
      },
      subjects,
      todos: todos.map(toTodo),
      activities: activities.map(a => ({ id: a._id, text: a.text, badge: a.badge, createdAt: a.createdAt }))
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get the signed-in student's todos
 * @route   GET /api/student/todos
 * @access  Private / Student
 */
export const getTodos = async (req, res, next) => {
  try {
    const todos = await Todo.find({ user: req.user._id }).sort({ createdAt: -1 }).maxTimeMS(3000);
    res.json(todos.map(toTodo));
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create new todo task
 * @route   POST /api/student/todos
 * @access  Private / Student
 */
export const createTodo = async (req, res, next) => {
  const { text } = req.body;
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ message: 'Task text is required' });
  }

  try {
    const saved = await Todo.create({ user: req.user._id, text: text.trim(), completed: false });
    res.status(201).json(toTodo(saved));
  } catch (error) {
    next(error);
  }
};

// A todo is only ever found through its owner, so another student's id is a 404.
const findOwnTodo = (req) => Todo.findOne({ _id: req.params.id, user: req.user._id }).maxTimeMS(3000);

/**
 * @desc    Toggle todo completion status
 * @route   PUT /api/student/todos/:id
 * @access  Private / Student
 */
export const toggleTodo = async (req, res, next) => {
  try {
    const todo = await findOwnTodo(req);
    if (!todo) return res.status(404).json({ message: 'Task not found' });
    todo.completed = !todo.completed;
    res.json(toTodo(await todo.save()));
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete todo task
 * @route   DELETE /api/student/todos/:id
 * @access  Private / Student
 */
export const deleteTodo = async (req, res, next) => {
  try {
    const todo = await findOwnTodo(req);
    if (!todo) return res.status(404).json({ message: 'Task not found' });
    await todo.deleteOne();
    res.json({ message: 'Task removed successfully', id: req.params.id });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get all students for admin panel
 * @route   GET /api/student/admin
 * @access  Private / Admin
 */
export const getStudentsAdmin = async (req, res, next) => {
  try {
    // Never send password hashes or device push tokens to the browser.
    const students = await User.find({ role: { $ne: 'admin' } }).select(PRIVATE_FIELDS).sort({ createdAt: -1 });

    res.json(students);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create/enroll a student from admin panel
 * @route   POST /api/student/admin
 * @access  Private / Admin
 */
export const createStudentAdmin = async (req, res, next) => {
  const { 
    name, email, password, phone, classId, board, status,
    studentId, dob, gender, address, parentName, parentPhone,
    section, rollNumber, batch, photoUrl, emailVerified
  } = req.body;
  try {
    if (!name || !email) {
      res.status(400);
      throw new Error('Please include name and email');
    }

    if (await emailInUse(email)) {
      res.status(400);
      throw new Error('Student email already registered');
    }

    // No fixed default password: generate a one-time one and show it to the admin once.
    const temporaryPassword = password ? undefined : crypto.randomBytes(6).toString('base64url');
    const studentPassword = password || temporaryPassword;

    const student = await User.create({
      name,
      email,
      password: studentPassword,
      role: 'student',
      phone: phone || '',
      classId: classId || '',
      board: board || '',
      status: status || 'Active',
      studentId: studentId || `STU-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      dob: dob || '',
      gender: gender || '',
      address: address || '',
      parentName: parentName || '',
      parentPhone: parentPhone || '',
      section: section || '',
      rollNumber: rollNumber || '',
      batch: batch || '',
      photoUrl: photoUrl || '',
      emailVerified: emailVerified !== undefined ? emailVerified : false
    });

    res.status(201).json({ ...toPublicStudent(student), ...(temporaryPassword && { temporaryPassword }) });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update a student's record from admin panel
 * @route   PUT /api/student/admin/:id
 * @access  Private / Admin
 */
export const updateStudentAdmin = async (req, res, next) => {
  const { 
    name, email, phone, classId, board, status, password,
    studentId, dob, gender, address, parentName, parentPhone,
    section, rollNumber, batch, photoUrl, emailVerified
  } = req.body;
  try {
    const student = await User.findById(req.params.id);
    if (!student || student.role !== 'student') {
      res.status(404);
      throw new Error('Student not found');
    }

    if (email && String(email).trim().toLowerCase() !== String(student.email || '').toLowerCase()) {
      if (await emailInUse(String(email).trim(), student._id)) {
        res.status(400);
        throw new Error('This email is already registered to another account.');
      }
    }

    student.name = name || student.name;
    student.email = email || student.email;
    student.phone = phone !== undefined ? phone : student.phone;
    student.classId = classId !== undefined ? classId : student.classId;
    student.board = board || student.board;
    student.status = status || student.status;
    if (studentId) student.studentId = studentId;
    if (dob !== undefined) student.dob = dob;
    if (gender !== undefined) student.gender = gender;
    if (address !== undefined) student.address = address;
    if (parentName !== undefined) student.parentName = parentName;
    if (parentPhone !== undefined) student.parentPhone = parentPhone;
    if (section !== undefined) student.section = section;
    if (rollNumber !== undefined) student.rollNumber = rollNumber;
    if (batch !== undefined) student.batch = batch;
    if (photoUrl !== undefined) student.photoUrl = photoUrl;
    if (emailVerified !== undefined) student.emailVerified = emailVerified;
    if (password) student.password = password;

    const updatedStudent = await student.save();
    res.json(toPublicStudent(updatedStudent));
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a student from admin panel
 * @route   DELETE /api/student/admin/:id
 * @access  Private / Admin
 */
export const deleteStudentAdmin = async (req, res, next) => {
  try {
    const student = await User.findById(req.params.id);
    if (!student || student.role !== 'student') {
      res.status(404);
      throw new Error('Student not found');
    }

    await student.deleteOne();
    res.json({ message: 'Student removed successfully', id: req.params.id });
  } catch (error) {
    next(error);
  }
};

