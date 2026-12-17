import mongoose from 'mongoose';

// One attachment on a chapter or a topic. A single typed array (rather than
// separate videos[]/pdfs[]) so new kinds — notes, links, quizzes — can be added
// later without a migration.
const resourceSchema = new mongoose.Schema({
  title: { type: String, required: true },
  // Legacy rows were saved with 'PDF', so values are normalised lowercase on read.
  type: { type: String, default: 'pdf' },
  url: { type: String, default: '' },
  // Derived from the url for videos: 'youtube' | 'vimeo' | 'external'.
  provider: { type: String, default: '' },
  // Free-form display hints: '12:30' for a video, '8 pages' for a PDF.
  duration: { type: String, default: '' },
});

const topicSchema = new mongoose.Schema({
  name: { type: String, required: true },
  completed: { type: Boolean, default: false },
  resources: [resourceSchema],
});

const chapterSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  progress: { type: Number, default: 0 },
  topics: [topicSchema],
  resources: [resourceSchema],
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
