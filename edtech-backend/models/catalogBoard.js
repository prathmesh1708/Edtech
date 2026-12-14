// Canonical board master list for the catalog schema (see CONTENT_SCHEMA_PLAN.md).
// `slug` is the one board identity used by the API, the UI pills and the DIKSHA
// mapper; `name` is display only. Named CatalogBoard so it can live beside the
// legacy `Board` model until P6 retires it.
import mongoose from 'mongoose';

const catalogBoardSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: [true, 'Board slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
    code: { type: String, default: '', trim: true },
    type: {
      type: String,
      enum: ['national', 'state', 'international'],
      default: 'national',
    },
    stateName: { type: String, default: '' },
    // DIKSHA's own board value ('CBSE', 'State (Madhya Pradesh)'), or null when
    // the board has no DIKSHA corpus (ICSE, IB). Replaces the hand-written
    // STATE_NAMES table in utils/dikshaMapper.js.
    dikshaValue: { type: String, default: null },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

catalogBoardSchema.index({ status: 1, isDeleted: 1 });

export default mongoose.model('CatalogBoard', catalogBoardSchema);
