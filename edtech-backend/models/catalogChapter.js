// A chapter of one subject. Topics are embedded: they are small, always read
// with the chapter, and never queried on their own.
// NOTE: a topic has no `completed` flag. Per-user state lives in UserProgress —
// storing it here made one student's progress visible to every student.
import mongoose from 'mongoose';

const topicSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
  },
  { _id: true }
);

const catalogChapterSchema = new mongoose.Schema(
  {
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CatalogSubject',
      required: [true, 'Chapter must belong to a subject'],
    },
    number: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    learningObjectives: { type: String, default: '' },
    estimatedMinutes: { type: Number, default: 240 },
    topics: [topicSchema],
    status: { type: String, enum: ['published', 'draft'], default: 'published' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

catalogChapterSchema.index({ subject: 1, number: 1 }, { unique: true });
catalogChapterSchema.index({ subject: 1, status: 1, isDeleted: 1 });

export default mongoose.model('CatalogChapter', catalogChapterSchema);
