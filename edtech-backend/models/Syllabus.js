import mongoose from 'mongoose';
import { RESOURCE_CATEGORIES, defaultCategory } from '../utils/resourceCategory.js';

// One attachment on a chapter or a topic. A single typed array (rather than
// separate videos[]/pdfs[]) so new kinds — notes, links, quizzes — can be added
// later without a migration.
const resourceSchema = new mongoose.Schema({
  title: { type: String, required: true },
  // Legacy rows were saved with 'PDF', so values are normalised lowercase on read.
  type: { type: String, default: 'pdf' },
  // Which of the chapter's two PDF fields the file belongs to. The default also fills in
  // rows stored before this field existed, whenever they are read as documents.
  category: {
    type: String,
    enum: RESOURCE_CATEGORIES,
    default() { return defaultCategory(this); },
  },
  url: { type: String, default: '' },
  // Derived from the url for videos: 'youtube' | 'vimeo' | 'external'.
  provider: { type: String, default: '' },
  // Free-form display hints: '12:30' for a video, '8 pages' for a PDF.
  duration: { type: String, default: '' },
  // 1-based, inclusive page range inside the PDF at `url`. Lets many chapters point at
  // one shared whole-subject file instead of needing a PDF per chapter. null means the
  // resource is the whole file (every pre-existing resource).
  pageStart: { type: Number, default: null },
  pageEnd: { type: Number, default: null },
  // Marks a resource a PDF import created, and which detected chapter it belongs to, so a
  // re-import can refresh its page range. kind '' means an admin attached it by hand.
  source: {
    kind: { type: String, default: '' },
    importKey: { type: String, default: '' },
  },
});

// Provenance shared by chapters and topics. kind '' means an admin typed the row by hand,
// and a PDF re-import must never modify or remove it; only rows with a non-empty kind
// are the import's to update. A plain object (not a schema) so there is no extra _id.
const importSource = {
  kind: { type: String, default: '' },
  // Stable identity of the detected entry across re-imports (titles can repeat or be edited).
  importKey: { type: String, default: '' },
  // Hash of the PDF the row was detected from, to tell a re-import of the same file from a new one.
  fileHash: { type: String, default: '' },
  // Which detection tier found it: 'outline' | 'toc' | 'ai'.
  detectedBy: { type: String, default: '' },
  importedAt: { type: Date, default: null },
};

const topicSchema = new mongoose.Schema({
  name: { type: String, required: true },
  completed: { type: Boolean, default: false },
  resources: [resourceSchema],
  source: importSource,
});

const chapterSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  progress: { type: Number, default: 0 },
  topics: [topicSchema],
  resources: [resourceSchema],
  source: importSource,
});

const syllabusSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: () => `sys-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
    },
    board: {
      type: String,
      required: [true, 'Please specify education board (e.g. cbse, icse, state)'],
      lowercase: true,
      trim: true,
    },
    class: {
      type: String,
      required: [true, 'Please specify class (e.g. 9, 10, 11, 12)'],
      trim: true,
    },
    subjectName: {
      type: String,
      required: [true, 'Please specify subject name'],
      trim: true,
    },
    subjectCode: {
      type: String,
      default: '',
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    color: {
      type: String,
      default: '#4F6EF7',
    },
    icon: {
      type: String,
      default: 'BookOpen',
    },
    status: {
      type: String,
      enum: ['Published', 'Draft'],
      default: 'Published',
    },
    chapters: [chapterSchema],
    // A tombstone. Deleting a built-in (generated) subject cannot remove a row that was
    // never stored, so the delete is recorded as a row with this flag instead. Such a row
    // is excluded from every read and suppresses the generated subject of the same name
    // for that board and class, for admins and students alike. Unlike 'Draft', which only
    // hides a subject from students, this is permanent: there is no restore in the UI.
    isDeleted: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  {
    timestamps: true,
    _id: false // Allow custom string _id values
  }
);

const Syllabus = mongoose.model('Syllabus', syllabusSchema);

export default Syllabus;
