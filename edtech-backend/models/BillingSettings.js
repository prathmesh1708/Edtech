import mongoose from 'mongoose';

const billingSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    perSubjectMonthly: {
      type: Number,
      default: 499,
      min: 0,
    },
    perSubjectQuarterly: {
      type: Number,
      default: 1299,
      min: 0,
    },
    perSubjectYearly: {
      type: Number,
      default: 3999,
      min: 0,
    },
    quarterlyDiscount: {
      type: Number,
      default: 10,
      min: 0,
      max: 100,
    },
    yearlyDiscount: {
      type: Number,
      default: 20,
      min: 0,
      max: 100,
    },
  },
  {
    timestamps: true,
  }
);

const BillingSettings = mongoose.model('BillingSettings', billingSettingsSchema);
export default BillingSettings;
