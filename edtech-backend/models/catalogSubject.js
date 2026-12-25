// A subject for one board + one class. Replaces the overlapping `Syllabus` and
// `Subject` collections. Class is a Number (1..12), never 'Class 10'.
import mongoose from 'mongoose';

const catalogSubjectSchema = new mongoose.Schema(
  {
    board: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CatalogBoard',
      required: [true, 'Subject must belong to a board'],
    },
    classNumber: {
      type: Number,
      required: [true, 'Subject must belong to a class'],
      min: 1,
      max: 12,
    },
    slug: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, default: '', trim: true },
    description: { type: String, default: '' },
    color: { type: String, default: '#4F6EF7' },
    icon: { type: String, default: 'BookOpen' },
    order: { type: Number, default: 0 },

    price: { type: Number, default: 0, min: 0 },
    quarterlyDiscount: { type: Number, default: 10, min: 0, max: 100 },
    yearlyDiscount: { type: Number, default: 20, min: 0, max: 100 },

    status: { type: String, enum: ['published', 'draft'], default: 'published' },
    // Old Syllabus._id was a free-form String ('sys-…', 'curated-…'). Kept so
    // existing bookmarks and shared URLs still resolve after the migration.
    legacyId: { type: String, default: null },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

catalogSubjectSchema.index({ board: 1, classNumber: 1, slug: 1 }, { unique: true });
catalogSubjectSchema.index({ board: 1, classNumber: 1, status: 1, isDeleted: 1 });
catalogSubjectSchema.index({ legacyId: 1 }, { sparse: true });

export default mongoose.model('CatalogSubject', catalogSubjectSchema);
