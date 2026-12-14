// Per-user progress, split out of the shared content documents.
// Previously `topic.completed` and `chapter.progress` lived on the content
// itself, so one student completing a topic marked it complete for everyone.
import mongoose from 'mongoose';

const userProgressSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: 'CatalogSubject', default: null },
    chapter: { type: mongoose.Schema.Types.ObjectId, ref: 'CatalogChapter', default: null },
    topicId: { type: mongoose.Schema.Types.ObjectId, default: null },
    contentItem: { type: mongoose.Schema.Types.ObjectId, ref: 'ContentItem' },

    state: {
      type: String,
      enum: ['not_started', 'in_progress', 'completed'],
      default: 'not_started',
    },
    percent: { type: Number, default: 0, min: 0, max: 100 },
    lastPositionSec: { type: Number, default: 0 },  // video resume point
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userProgressSchema.index({ user: 1, subject: 1 });
userProgressSchema.index({ user: 1, chapter: 1 });
// Same reasoning as ContentItem.externalId: a sparse unique index would treat
// every progress row without a contentItem as the same null key and collide.
userProgressSchema.index(
  { user: 1, contentItem: 1 },
  { unique: true, partialFilterExpression: { contentItem: { $type: 'objectId' } } }
);
userProgressSchema.index({ user: 1, topicId: 1 });

export default mongoose.model('UserProgress', userProgressSchema);
