// The single store for every piece of subject content: PDFs, videos, quizzes,
// worksheets, links. Replaces EducationalMaterial, StudyMaterial and the
// `resources[]` embedded in Syllabus.chapters.
//
// `chapter` and `topicId` are optional so subject-level content (a syllabus PDF,
// a year's question paper) has somewhere to live without inventing a chapter.
import mongoose from 'mongoose';

export const CONTENT_KINDS = [
  'pdf', 'video', 'image', 'ppt', 'doc', 'audio',
  'assignment', 'worksheet', 'sample_paper', 'previous_year',
  'quiz', 'link',
];

export const CONTENT_SOURCES = ['upload', 'diksha', 'youtube', 'external'];

const versionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    url: { type: String, default: '' },
    updatedBy: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
    notes: { type: String, default: '' },
  },
  { _id: false }
);

const contentItemSchema = new mongoose.Schema(
  {
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CatalogSubject',
      required: [true, 'Content must belong to a subject'],
    },
    chapter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CatalogChapter',
      default: null,
    },
    // Points at a CatalogChapter.topics[]._id. Not a ref: topics are embedded.
    topicId: { type: mongoose.Schema.Types.ObjectId, default: null },

    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    kind: { type: String, enum: CONTENT_KINDS, required: true },

    url: {
      type: String,
      default: '',
      trim: true,
      validate: {
        validator: (v) => !v || /^https:\/\//i.test(v),
        message: 'Content url must be https',
      },
    },
    fileSize: { type: Number, default: null },   // bytes, not '2.5 MB'
    durationSec: { type: Number, default: null },
    language: { type: String, default: 'English' },
    tags: [{ type: String, trim: true }],
    order: { type: Number, default: 0 },

    source: { type: String, enum: CONTENT_SOURCES, default: 'upload' },
    // DIKSHA do_… id, for dedup. Left undefined (not null) when absent: a unique
    // index must not see many identical nulls.
    externalId: { type: String },
    license: { type: String, default: '' },
    attribution: {
      creator: { type: String, default: '' },
      organisation: { type: String, default: '' },
    },

    status: {
      type: String,
      enum: ['draft', 'pending_review', 'approved', 'published', 'rejected'],
      default: 'draft',
    },
    visibility: {
      type: String,
      enum: ['public', 'student_only', 'private'],
      default: 'public',
    },
    version: { type: Number, default: 1 },
    versionHistory: [versionSchema],

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    legacyId: { type: String, default: null },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

contentItemSchema.index({ subject: 1, status: 1, visibility: 1, isDeleted: 1 });
contentItemSchema.index({ chapter: 1, order: 1 });
// partialFilterExpression, not sparse: `sparse` still indexes an explicit null,
// so every item without a DIKSHA id would collide on the same null key.
contentItemSchema.index(
  { externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
);
contentItemSchema.index({ title: 'text', tags: 'text' });

export default mongoose.model('ContentItem', contentItemSchema);
