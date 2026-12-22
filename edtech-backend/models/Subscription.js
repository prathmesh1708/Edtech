import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Please add a reference to a User'],
    },
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      default: null,
    },
    planName: {
      type: String,
      required: [true, 'Please specify the plan name'],
      trim: true,
    },
    isCustom: {
      type: Boolean,
      default: false,
    },
    board: {
      type: String,
      default: 'all',
      trim: true,
      lowercase: true,
    },
    targetClass: {
      type: String,
      default: 'All Classes',
      trim: true,
    },
    normalizedClass: {
      type: String,
      default: null,
    },
    targetSubject: {
      type: String,
      default: 'All Subjects',
      trim: true,
    },
    subjectIds: {
      type: [String],
      default: [],
    },
    selectedSubjects: {
      type: [String],
      default: [],
    },
    duration: {
      type: String,
      enum: ['Monthly', 'Quarterly', 'Yearly'],
      default: 'Monthly',
    },
    status: {
      type: String,
      required: [true, 'Please specify active status'],
      enum: ['pending', 'active', 'expired', 'canceled', 'failed'],
      default: 'pending',
    },
    price: {
      type: Number,
      required: [true, 'Please specify subscription price'],
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      trim: true,
    },
    startsAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: [true, 'Please specify plan expiry date'],
    },
    paymentProvider: {
      type: String,
      enum: ['razorpay', 'admin', 'dev_mock'],
      default: 'razorpay',
    },
    razorpayOrderId: {
      type: String,
      trim: true,
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
    },
    razorpaySignature: {
      type: String,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      default: null,
    },
    grantedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

subscriptionSchema.index({ user: 1, status: 1, expiresAt: 1 });
subscriptionSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });
subscriptionSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });

const Subscription = mongoose.model('Subscription', subscriptionSchema);
export default Subscription;
