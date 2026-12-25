import express from 'express';
import {
  getSyllabuses,
  getSyllabusById,
  createSyllabus,
  updateSyllabus,
  deleteSyllabus,
} from '../controllers/syllabusController.js';

import { adminOnly, optionalAuth } from '../middleware/authMiddleware.js';

const router = express.Router();


// Public routes for fetching syllabus. A signed-in admin also sees Draft (hidden) subjects.
router.route('/').get(optionalAuth, getSyllabuses);
router.route('/:id').get(optionalAuth, getSyllabusById);

// Admin / Content Management routes for managing syllabus dynamically
router.route('/').post(...adminOnly, createSyllabus);
router.route('/:id').put(...adminOnly, updateSyllabus);
router.route('/:id').delete(...adminOnly, deleteSyllabus);

export default router;
