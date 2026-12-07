const mongoose = require('mongoose');

const eventLocationSchema = new mongoose.Schema(
  {
    venueName: { type: String, required: true, trim: true, maxlength: 120 },
    addressLine: { type: String, required: true, trim: true, maxlength: 200 },
    locality: { type: String, required: true, trim: true, maxlength: 100 },
    district: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 100 },
    pinCode: {
      type: String,
      required: true,
      trim: true,
      match: [
        /^[1-9]\d{5}$/,
        'Please provide a valid 6-digit Indian PIN code.',
      ],
    },
    landmark: { type: String, trim: true, maxlength: 120, default: '' },
    country: {
      type: String,
      enum: ['India'],
      default: 'India',
      required: true,
    },
  },
  { _id: false },
);

const eventScheduleItemSchema = new mongoose.Schema(
  {
    dateKey: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    date: { type: Date, required: true },
    eventLabel: {
      type: String,
      trim: true,
      maxlength: 40,
      default: 'Event Day',
    },
  },
  { _id: false },
);

const clientDetailsSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 100 },
    email: { type: String, trim: true, lowercase: true, default: '' },
    phoneNumber: { type: String, trim: true, required: true },
  },
  { _id: false },
);

const cancellationRequestSchema = new mongoose.Schema(
  {
    reason: { type: String, required: true, trim: true, maxlength: 120 },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    requestedAt: { type: Date, default: Date.now },
    reviewedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.ObjectId, ref: 'User' },
    adminNote: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: true },
);

const paymentEntrySchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    method: {
      type: String,
      enum: ['razorpay', 'cash', 'upi', 'bank_transfer', 'card'],
      required: true,
    },
    referenceId: { type: String, trim: true, maxlength: 120, default: '' },
    paidAt: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    recordedBy: { type: mongoose.Schema.ObjectId, ref: 'User' },
  },
  { _id: true },
);

const bookingSchema = new mongoose.Schema(
  {
    remindersSent: {
      sevenDaysBefore: { type: Boolean, default: false },
      twoDaysBefore: { type: Boolean, default: false },
      oneDayBefore: { type: Boolean, default: false },
    },
    package: {
      type: mongoose.Schema.ObjectId,
      ref: 'Package',
      required: [true, 'A booking must belong to a Package!'],
    },
    // Online bookings reference the customer account. Offline customers do not need
    // website accounts, so their contact information is stored as a booking snapshot.
    user: { type: mongoose.Schema.ObjectId, ref: 'User', required: false },
    clientDetails: { type: clientDetailsSchema, default: undefined },
    createdBy: { type: mongoose.Schema.ObjectId, ref: 'User' },
    bookingSource: {
      type: String,
      enum: ['online', 'offline'],
      default: 'online',
      index: true,
    },
    // Booking lifecycle is kept separate from paymentStatus so cancellation
    // never overwrites payment history or payment settlement state.
    bookingStatus: {
      type: String,
      enum: ['confirmed', 'cancellation_requested', 'cancelled', 'completed'],
      default: 'confirmed',
      index: true,
    },
    cancellationRequests: { type: [cancellationRequestSchema], default: [] },
    // Demo bookings can be zero-value; ordinary bookings must remain above zero.
    isDemo: { type: Boolean, default: false, index: true },
    // Total booking price = package + extra days + travel + cloud add-on
    price: { type: Number, required: true, min: 0 },
    basePackagePrice: { type: Number, min: 0 },
    includedDays: { type: Number, min: 1, default: 1 },
    extraDaysCount: { type: Number, min: 0, default: 0 },
    extraDayRate: { type: Number, min: 0, default: 0 },
    extraDaysCharge: { type: Number, min: 0, default: 0 },
    travelCharge: { type: Number, min: 0, default: 0 },
    travelDistanceKm: { type: Number, min: 0, default: null },
    cloudPlan: {
      type: String,
      enum: ['none', '7d', '90d', '180d', '365d'],
      default: '7d',
    },
    cloudServiceEnabled: {
      type: Boolean,
      default: true,
    },
    cloudAddonCharge: {
      type: Number,
      min: 0,
      default: 0,
    },
    advancePercentage: { type: Number, default: 10, min: 1, max: 100 },
    // advanceAmount represents the configured booking advance percentage.
    advanceAmount: { type: Number, min: 0 },
    // Customer/admin may choose to collect the advance or the full booking price initially.
    // Optional fields keep legacy booking documents readable.
    initialPaymentChoice: { type: String, enum: ['advance', 'full'] },
    initialPaymentAmount: { type: Number, min: 0 },
    amountPaid: { type: Number, min: 0 },
    balanceDue: { type: Number, min: 0 },
    paymentEntries: { type: [paymentEntrySchema], default: [] },
    // First chronological event date (kept for sorting, reminders & legacy compatibility)
    eventDate: {
      type: Date,
      required: [true, 'Please provide the date of the event'],
    },
    eventDateKey: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    // All reserved YYYY-MM-DD dates for multi-day Indian weddings (Haldi, Mehndi, Tilak, Wedding).
    // Must stay `default: undefined` so the sparse unique index ignores failed/cancelled/legacy docs.
    eventDateKeys: {
      type: [String],
      default: undefined,
    },
    eventSchedule: {
      type: [eventScheduleItemSchema],
      default: [],
    },
    // Online orders reserve the date(s) temporarily while the customer completes Razorpay.
    // The keys are unset after a dismissed/expired order; confirmed bookings retain them.
    reservationExpiresAt: { type: Date, default: null },
    eventLocation: { type: eventLocationSchema, default: undefined },
    paymentStatus: {
      type: String,
      enum: ['pending', 'partially_paid', 'paid', 'failed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    razorpayOrderId: { type: String },
    razorpayPaymentId: { type: String },
    razorpaySignature: { type: String },
    pendingBalanceOrderId: { type: String, default: '' },
    pendingBalanceOrderAmount: { type: Number, min: 0, default: 0 },
    receiptEmailStatus: {
      type: String,
      enum: ['not_sent', 'sent', 'failed', 'no_email'],
      default: 'not_sent',
    },
    receiptEmailSentAt: { type: Date },
    receiptEmailLastError: { type: String, maxlength: 300, default: '' },
    receiptWhatsappStatus: {
      type: String,
      enum: ['not_sent', 'sent', 'failed', 'no_phone', 'disabled'],
      default: 'not_sent',
    },
    receiptWhatsappSentAt: { type: Date },
    receiptWhatsappMessageId: { type: String, maxlength: 120, default: '' },
    receiptWhatsappLastError: { type: String, maxlength: 300, default: '' },
    policyAcceptedAt: { type: Date },
    adminNotes: { type: String, trim: true, maxlength: 1000, default: '' },
    cancelledAt: { type: Date },
    cancelledBy: { type: mongoose.Schema.ObjectId, ref: 'User' },
    cancellationType: {
      type: String,
      enum: ['customer', 'admin'],
    },
    cancellationAdminNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    refundAmount: { type: Number, min: 0, default: 0 },
    refundStatus: {
      type: String,
      enum: ['not_applicable', 'pending', 'processing', 'refunded'],
      default: 'not_applicable',
      index: true,
    },
    refundReference: { type: String, trim: true, maxlength: 120, default: '' },
    refundedAt: { type: Date },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    cloudRetentionDays: {
      type: Number,
      enum: [0, 7, 90, 180, 365],
      default: 7,
    },
    galleryFolderPrefix: {
      type: String,
      trim: true,
      default: '',
    },
    galleryPublishedAt: {
      type: Date,
      default: null,
    },
    cloudExpiresAt: {
      type: Date,
      default: null,
    },
    guestAccessApproved: {
      type: Boolean,
      default: false,
    },
    guestAccessCode: {
      type: String,
      trim: true,
      uppercase: true,
      index: true,
      sparse: true,
    },
    guestAccessDays: {
      type: Number,
      min: 0,
      default: 0,
    },
    qrCardsIncluded: {
      type: Number,
      min: 0,
      default: 0,
    },
    guestAccessExpiresAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

// Sparse unique index on primary eventDateKey for legacy compatibility
bookingSchema.index(
  { eventDateKey: 1 },
  { unique: true, sparse: true, name: 'unique_booking_event_date' },
);

// Multikey sparse unique index on eventDateKeys so NO single day can be double-booked across weddings
bookingSchema.index(
  { eventDateKeys: 1 },
  { unique: true, sparse: true, name: 'unique_booking_event_dates' },
);

bookingSchema.pre(/^find/, function populateBookingRelations(next) {
  this.populate({ path: 'user', select: 'name email phoneNumber' }).populate({
    path: 'package',
    select: 'name price imageCover cloudServiceEligible',
  });
  next();
});

bookingSchema.pre('validate', function validateDemoPrice(next) {
  if (!this.isDemo && this.price < 0.01) {
    this.invalidate('price', 'Regular bookings must have a price greater than zero.');
  }
  next();
});

const Booking = mongoose.model('Booking', bookingSchema);
module.exports = Booking;
