const Razorpay = require('razorpay');
const crypto = require('crypto');
const Package = require('../models/packageModel');
const Booking = require('../models/bookingModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const sendBookingReceiptEmail = require('../utils/receiptEmailService');
const sendBookingReceiptWhatsapp = require('../utils/receiptWhatsappService');
const sendEmail = require('../utils/email');
const generateReceiptPdf = require('../utils/receiptPdf');
const { evaluateTravelForLocation } = require('../utils/travelPricingService');
const {
  ADVANCE_PERCENTAGE,
  ONLINE_HOLD_MINUTES,
  roundMoney,
  calculateMultiDayPricing,
  calculateAdvance,
  normalizeEventDates,
  normalizeEventLocation,
  ensureEventDatesAvailable,
  getBookedDateKeys,
  isDuplicateDateError,
} = require('../utils/bookingService');

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const {
  CLOUD_PLANS,
  isCloudEligiblePackage,
  resolveCloudSelection,
} = require('../utils/cloudPlanService');

async function sendAndTrackReceiptEmail(booking, options = {}) {
  try {
    const result = await sendBookingReceiptEmail(booking, options);
    const update = {
      receiptEmailStatus: result.sent ? 'sent' : 'no_email',
      receiptEmailLastError: '',
    };
    if (result.sent) update.receiptEmailSentAt = new Date();

    Object.assign(booking, update);
    await Booking.updateOne({ _id: booking._id }, { $set: update });
    return result;
  } catch (error) {
    const update = {
      receiptEmailStatus: 'failed',
      receiptEmailLastError: String(
        error.message || 'Email delivery failed',
      ).slice(0, 300),
    };
    Object.assign(booking, update);
    await Booking.updateOne({ _id: booking._id }, { $set: update });
    console.error(
      `Receipt email failed for booking ${booking._id}:`,
      error.message,
    );
    return { sent: false, reason: 'email_failed' };
  }
}

async function sendAndTrackReceiptWhatsapp(booking, options = {}) {
  try {
    const result = await sendBookingReceiptWhatsapp(booking, options);
    const status = result.sent
      ? 'sent'
      : ['disabled', 'no_phone'].includes(result.reason)
        ? result.reason
        : 'failed';
    const update = {
      receiptWhatsappStatus: status,
      receiptWhatsappLastError: '',
    };
    if (result.sent) {
      update.receiptWhatsappSentAt = new Date();
      update.receiptWhatsappMessageId = result.messageId || '';
    }

    Object.assign(booking, update);
    await Booking.updateOne({ _id: booking._id }, { $set: update });
    return result;
  } catch (error) {
    const update = {
      receiptWhatsappStatus: 'failed',
      receiptWhatsappLastError: String(
        error.message || 'WhatsApp delivery failed',
      ).slice(0, 300),
    };
    Object.assign(booking, update);
    await Booking.updateOne({ _id: booking._id }, { $set: update });
    console.error(
      `Receipt WhatsApp failed for booking ${booking._id}:`,
      error.message,
    );
    return { sent: false, reason: 'whatsapp_failed' };
  }
}

exports.getBookedDates = catchAsync(async (req, res) => {
  const bookedDates = await getBookedDateKeys();
  res.status(200).json({
    status: 'success',
    results: bookedDates.length,
    data: {
      bookedDates,
      cloudPlans: CLOUD_PLANS,
    },
  });
});

exports.checkLocation = catchAsync(async (req, res, next) => {
  const locationInput = req.body.eventLocation || req.body || {};
  const pinCode = String(locationInput.pinCode || '').trim();
  const locality = String(locationInput.locality || '').trim();
  const district = String(locationInput.district || '').trim();
  const state = String(locationInput.state || '').trim();

  if (!/^[1-9]\d{5}$/.test(pinCode) && !district) {
    return next(
      new AppError(
        'Please provide a valid 6-digit Indian PIN code or district.',
        400,
      ),
    );
  }

  const travel = await evaluateTravelForLocation({
    pinCode,
    locality,
    district,
    state,
  });

  const requestedDays = Array.isArray(req.body.eventSchedule)
    ? req.body.eventSchedule.length
    : Array.isArray(req.body.eventDates)
      ? req.body.eventDates.length
      : Number.parseInt(req.body.dayCount, 10) || 1;

  let pricing = null;
  if (req.body.packageId) {
    const pkg = await Package.findOne({ _id: req.body.packageId, active: { $ne: false } });
    if (!pkg) return next(new AppError('This package is no longer available. Please refresh the page and choose an active package.', 404));
    if (pkg) {
      const dayPricing = calculateMultiDayPricing(
        pkg,
        pkg.price,
        requestedDays,
      );
      const cloudSelection = resolveCloudSelection(
        pkg,
        req.body.cloudPlan,
        req.body.cloudRetentionDays,
      );
      const travelCharge = travel.available
        ? roundMoney(travel.travelCharge || 0)
        : 0;
      const cloudAddonCharge = roundMoney(cloudSelection.cloudAddonCharge || 0);
      const totalPrice = roundMoney(
        dayPricing.packageSubtotal + travelCharge + cloudAddonCharge,
      );
      const advanceAmount = calculateAdvance(totalPrice);
      pricing = {
        basePackagePrice: dayPricing.basePackagePrice,
        includedDays: dayPricing.includedDays,
        totalDays: dayPricing.totalDays,
        extraDaysCount: dayPricing.extraDaysCount,
        extraDayRate: dayPricing.extraDayRate,
        extraDaysCharge: dayPricing.extraDaysCharge,
        travelCharge,
        cloudPlan: cloudSelection.cloudPlan,
        cloudServiceEnabled: cloudSelection.cloudServiceEnabled,
        cloudRetentionDays: cloudSelection.cloudRetentionDays,
        cloudAddonCharge,
        guestAccessDays: cloudSelection.guestAccessDays,
        qrCardsIncluded: cloudSelection.qrCardsIncluded,
        cloudEligible: isCloudEligiblePackage(pkg),
        totalPrice,
        advancePercentage: ADVANCE_PERCENTAGE,
        advanceAmount,
      };
    }
  }

  res.status(200).json({
    status: 'success',
    data: {
      ...travel,
      pricing,
    },
  });
});

exports.createOrder = catchAsync(async (req, res, next) => {
  const pkg = await Package.findOne({ _id: req.params.packageId, active: { $ne: false } });
  if (!pkg) return next(new AppError('No active package found with that ID.', 404));

  const { eventDate, eventDateKey, eventDateKeys, eventSchedule, totalDays } =
    normalizeEventDates({
      eventSchedule: req.body.eventSchedule,
      eventDates: req.body.eventDates,
      eventDate: req.body.eventDate,
    });
  const eventLocation = normalizeEventLocation(req.body.eventLocation);

  if (req.body.advancePolicyAccepted !== true) {
    return next(
      new AppError(
        'Please accept the payment and cancellation policy before continuing.',
        400,
      ),
    );
  }

  const paymentChoice = req.body.paymentChoice || 'advance';
  if (!['advance', 'full'].includes(paymentChoice)) {
    return next(
      new AppError(
        'Please choose either the 10% advance or full package payment.',
        400,
      ),
    );
  }

  const dayPricing = calculateMultiDayPricing(pkg, pkg.price, totalDays);

  const travel = await evaluateTravelForLocation(eventLocation);
  if (!travel.available) {
    return next(new AppError(travel.message, 400));
  }

  await ensureEventDatesAvailable(eventDateKeys);

  const cloudSelection = resolveCloudSelection(
    pkg,
    req.body.cloudPlan,
    req.body.cloudRetentionDays,
  );

  const travelCharge = roundMoney(travel.travelCharge || 0);
  const cloudAddonCharge = roundMoney(cloudSelection.cloudAddonCharge || 0);
  const totalBookingPrice = roundMoney(
    dayPricing.packageSubtotal + travelCharge + cloudAddonCharge,
  );
  const advanceAmount = calculateAdvance(totalBookingPrice);
  const initialPaymentAmount =
    paymentChoice === 'full' ? totalBookingPrice : advanceAmount;
  const balanceDue = roundMoney(
    Math.max(totalBookingPrice - initialPaymentAmount, 0),
  );
  const reservationExpiresAt = new Date(
    Date.now() + ONLINE_HOLD_MINUTES * 60 * 1000,
  );

  let booking;
  try {
    booking = await Booking.create({
      package: pkg._id,
      user: req.user.id,
      createdBy: req.user.id,
      bookingSource: 'online',
      price: totalBookingPrice,
      basePackagePrice: dayPricing.basePackagePrice,
      includedDays: dayPricing.includedDays,
      extraDaysCount: dayPricing.extraDaysCount,
      extraDayRate: dayPricing.extraDayRate,
      extraDaysCharge: dayPricing.extraDaysCharge,
      travelCharge,
      travelDistanceKm: travel.distanceKm,
      cloudPlan: cloudSelection.cloudPlan,
      cloudServiceEnabled: cloudSelection.cloudServiceEnabled,
      cloudRetentionDays: cloudSelection.cloudRetentionDays,
      cloudAddonCharge,
      guestAccessDays: cloudSelection.guestAccessDays,
      qrCardsIncluded: cloudSelection.qrCardsIncluded,
      advancePercentage: ADVANCE_PERCENTAGE,
      advanceAmount,
      initialPaymentChoice: paymentChoice,
      initialPaymentAmount,
      amountPaid: 0,
      balanceDue: totalBookingPrice,
      eventDate,
      eventDateKey,
      eventDateKeys,
      eventSchedule,
      reservationExpiresAt,
      eventLocation,
      paymentStatus: 'pending',
      policyAcceptedAt: new Date(),
    });
  } catch (error) {
    if (isDuplicateDateError(error)) {
      return next(
        new AppError(
          'One or more of your selected dates were just reserved by another customer. Please choose available dates.',
          409,
        ),
      );
    }
    throw error;
  }

  try {
    const order = await razorpay.orders.create({
      amount: Math.round(initialPaymentAmount * 100),
      currency: 'INR',
      receipt: `rrs_${String(booking._id).slice(-16)}`,
      notes: {
        bookingId: String(booking._id),
        bookingSource: 'online',
        paymentChoice,
        totalDays: String(totalDays),
        extraDaysCharge: String(dayPricing.extraDaysCharge),
        cloudPlan: cloudSelection.cloudPlan,
        cloudAddonCharge: String(cloudAddonCharge),
        advancePercentage: String(ADVANCE_PERCENTAGE),
        basePackagePrice: String(dayPricing.basePackagePrice),
        travelCharge: String(travelCharge),
        travelDistanceKm: String(travel.distanceKm ?? ''),
      },
    });

    booking.razorpayOrderId = order.id;
    await booking.save();

    return res.status(201).json({
      status: 'success',
      key_id: process.env.RAZORPAY_KEY_ID,
      order,
      booking,
      payment: {
        basePackagePrice: dayPricing.basePackagePrice,
        includedDays: dayPricing.includedDays,
        totalDays: dayPricing.totalDays,
        extraDaysCount: dayPricing.extraDaysCount,
        extraDayRate: dayPricing.extraDayRate,
        extraDaysCharge: dayPricing.extraDaysCharge,
        travelCharge,
        travelDistanceKm: travel.distanceKm,
        cloudPlan: cloudSelection.cloudPlan,
        cloudServiceEnabled: cloudSelection.cloudServiceEnabled,
        cloudRetentionDays: cloudSelection.cloudRetentionDays,
        cloudAddonCharge,
        packagePrice: totalBookingPrice,
        totalPrice: totalBookingPrice,
        paymentChoice,
        advancePercentage: ADVANCE_PERCENTAGE,
        advanceAmount,
        amountDueNow: initialPaymentAmount,
        balanceDue,
        holdMinutes: ONLINE_HOLD_MINUTES,
      },
    });
  } catch (error) {
    await Booking.updateOne(
      { _id: booking._id, paymentStatus: 'pending' },
      {
        $set: { paymentStatus: 'failed' },
        $unset: {
          eventDateKey: '',
          eventDateKeys: '',
          reservationExpiresAt: '',
        },
      },
    );
    throw error;
  }
});

exports.verifyPayment = catchAsync(async (req, res, next) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
    req.body;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return next(
      new AppError('Please provide all required payment details.', 400),
    );
  }
  if (!/^[a-f0-9]{64}$/i.test(String(razorpay_signature))) {
    return next(
      new AppError(
        'Payment verification failed. Invalid transaction signature.',
        400,
      ),
    );
  }

  const signedPayload = `${razorpay_order_id}|${razorpay_payment_id}`;
  const generatedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(signedPayload)
    .digest('hex');
  const expected = Buffer.from(generatedSignature, 'hex');
  const received = Buffer.from(razorpay_signature, 'hex');
  if (
    expected.length !== received.length ||
    !crypto.timingSafeEqual(expected, received)
  ) {
    return next(
      new AppError(
        'Payment verification failed. Invalid transaction signature.',
        400,
      ),
    );
  }

  const booking = await Booking.findOne({
    razorpayOrderId: razorpay_order_id,
    user: req.user.id,
  });
  if (!booking)
    return next(
      new AppError('No booking found for this transaction and user.', 404),
    );

  if (['cancelled', 'completed'].includes(booking.bookingStatus)) {
    return next(new AppError('This booking is no longer active. If payment was captured, contact the studio before retrying.', 409));
  }

  if (
    booking.razorpayPaymentId === razorpay_payment_id &&
    ['partially_paid', 'paid'].includes(booking.paymentStatus)
  ) {
    return res.status(200).json({
      status: 'success',
      message: 'This booking payment was already verified.',
      booking,
    });
  }
  if (booking.paymentStatus !== 'pending') {
    return next(
      new AppError(
        'This booking is no longer awaiting its advance payment. Please contact the studio if money was debited.',
        409,
      ),
    );
  }

  if (
    booking.reservationExpiresAt &&
    booking.reservationExpiresAt <= new Date()
  ) {
    await Booking.updateOne(
      { _id: booking._id, paymentStatus: 'pending' },
      {
        $set: { paymentStatus: 'failed' },
        $unset: {
          eventDateKey: '',
          eventDateKeys: '',
          reservationExpiresAt: '',
        },
      },
    );
    return next(
      new AppError(
        'The temporary date hold expired before payment verification. Please contact Radha Rani Studio immediately with your Razorpay payment ID.',
        409,
      ),
    );
  }

  const hasRecordedInitialAmount =
    Number.isFinite(Number(booking.initialPaymentAmount)) &&
    Number(booking.initialPaymentAmount) > 0;
  const isLegacyFullPayment =
    !hasRecordedInitialAmount &&
    (!Number.isFinite(Number(booking.advanceAmount)) ||
      Number(booking.advanceAmount) <= 0);
  const amountReceived = hasRecordedInitialAmount
    ? roundMoney(booking.initialPaymentAmount)
    : isLegacyFullPayment
      ? roundMoney(booking.price)
      : roundMoney(booking.advanceAmount);
  booking.amountPaid = amountReceived;
  booking.balanceDue = roundMoney(Math.max(booking.price - amountReceived, 0));
  booking.paymentStatus = booking.balanceDue <= 0 ? 'paid' : 'partially_paid';
  booking.paymentEntries.push({
    amount: amountReceived,
    method: 'razorpay',
    referenceId: razorpay_payment_id,
    paidAt: new Date(),
    note:
      booking.initialPaymentChoice === 'full' || isLegacyFullPayment
        ? 'Full package payment received through Razorpay.'
        : `${ADVANCE_PERCENTAGE}% booking advance received through Razorpay.`,
  });
  booking.razorpayPaymentId = razorpay_payment_id;
  booking.razorpaySignature = razorpay_signature;
  booking.reservationExpiresAt = undefined;
  await booking.save();

  const [receiptEmail, receiptWhatsapp] = await Promise.all([
    sendAndTrackReceiptEmail(booking, {
      isBalancePayment: false,
      latestPaymentAmount: amountReceived,
    }),
    sendAndTrackReceiptWhatsapp(booking, {
      isBalancePayment: false,
      latestPaymentAmount: amountReceived,
    }),
  ]);

  const dateWord =
    Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length > 1
      ? 'event dates are'
      : 'event date is';

  res.status(200).json({
    status: 'success',
    message:
      booking.balanceDue <= 0
        ? `Full package payment verified. Your ${dateWord} reserved.`
        : `Booking advance verified. Your ${dateWord} reserved.`,
    receiptEmail,
    receiptWhatsapp,
    booking,
  });
});


function isBookingOwner(booking, user) {
  if (!booking || !user) return false;
  const bookingUserId = booking.user?._id
    ? String(booking.user._id)
    : String(booking.user || '');
  if (bookingUserId && bookingUserId === String(user.id)) return true;

  const userEmail = String(user.email || '')
    .trim()
    .toLowerCase();
  const clientEmail = String(booking.clientDetails?.email || '')
    .trim()
    .toLowerCase();
  return Boolean(userEmail && clientEmail && userEmail === clientEmail);
}

exports.createBalanceOrder = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));

  if (['cancelled', 'cancellation_requested', 'completed'].includes(booking.bookingStatus)) {
    return next(new AppError('Payments are unavailable while this booking is cancelled or awaiting cancellation review.', 409));
  }

  if (req.user.role !== 'admin' && !isBookingOwner(booking, req.user)) {
    return next(
      new AppError('You do not have permission to pay for this booking.', 403),
    );
  }

  if (booking.paymentStatus === 'paid') {
    return next(new AppError('This booking is already fully paid.', 400));
  }

  if (booking.paymentStatus !== 'partially_paid') {
    return next(
      new AppError(
        'Remaining balance payment is only available for partially paid bookings.',
        409,
      ),
    );
  }

  const totalPrice = roundMoney(Number(booking.price || 0));
  const amountPaid = roundMoney(Number(booking.amountPaid || 0));
  const remainingBalance = roundMoney(Math.max(totalPrice - amountPaid, 0));

  if (remainingBalance <= 0) {
    return next(new AppError('No remaining balance is due on this booking.', 400));
  }

  const receiptSuffix = `${String(booking._id).slice(-12)}_${Date.now().toString().slice(-4)}`;
  const order = await razorpay.orders.create({
    amount: Math.round(remainingBalance * 100),
    currency: 'INR',
    receipt: `rrs_bal_${receiptSuffix}`,
    notes: {
      bookingId: String(booking._id),
      paymentType: 'remaining_balance',
      totalPrice: String(totalPrice),
      amountPaidBefore: String(amountPaid),
      remainingBalance: String(remainingBalance),
    },
  });

  booking.pendingBalanceOrderId = order.id;
  booking.pendingBalanceOrderAmount = remainingBalance;
  await booking.save();

  return res.status(201).json({
    status: 'success',
    key_id: process.env.RAZORPAY_KEY_ID,
    order,
    booking,
    payment: {
      totalPrice,
      amountPaid,
      amountDueNow: remainingBalance,
      balanceDue: remainingBalance,
    },
  });
});

exports.verifyBalancePayment = catchAsync(async (req, res, next) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
    req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return next(
      new AppError('Please provide all required payment details.', 400),
    );
  }

  if (!/^[a-f0-9]{64}$/i.test(String(razorpay_signature))) {
    return next(
      new AppError(
        'Payment verification failed. Invalid transaction signature.',
        400,
      ),
    );
  }

  const signedPayload = `${razorpay_order_id}|${razorpay_payment_id}`;
  const generatedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(signedPayload)
    .digest('hex');
  const expected = Buffer.from(generatedSignature, 'hex');
  const received = Buffer.from(razorpay_signature, 'hex');

  if (
    expected.length !== received.length ||
    !crypto.timingSafeEqual(expected, received)
  ) {
    return next(
      new AppError(
        'Payment verification failed. Invalid transaction signature.',
        400,
      ),
    );
  }

  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));
  if (['cancelled', 'completed'].includes(booking.bookingStatus)) {
    return next(new AppError('This booking is no longer accepting balance payments.', 409));
  }

  if (req.user.role !== 'admin' && !isBookingOwner(booking, req.user)) {
    return next(
      new AppError(
        'You do not have permission to verify payment for this booking.',
        403,
      ),
    );
  }

  // Idempotency guard if Razorpay callback fires twice
  const alreadyRecorded = (booking.paymentEntries || []).some(
    (entry) => entry.referenceId === razorpay_payment_id,
  );
  if (alreadyRecorded) {
    return res.status(200).json({
      status: 'success',
      message: 'This remaining balance payment was already verified.',
      booking,
    });
  }

  if (
    !booking.pendingBalanceOrderId ||
    booking.pendingBalanceOrderId !== razorpay_order_id
  ) {
    return next(
      new AppError(
        'This payment order does not match the active balance order for this booking.',
        400,
      ),
    );
  }

  if (booking.paymentStatus !== 'partially_paid') {
    return next(
      new AppError(
        'This booking is no longer awaiting a remaining balance payment. Please contact Radha Rani Studio if money was debited.',
        409,
      ),
    );
  }

  const totalPrice = roundMoney(Number(booking.price || 0));
  const paidBefore = roundMoney(Number(booking.amountPaid || 0));
  const remainingBefore = roundMoney(Math.max(totalPrice - paidBefore, 0));
  const recordedOrderAmt = roundMoney(
    Number(booking.pendingBalanceOrderAmount || 0),
  );
  const amountReceived =
    recordedOrderAmt > 0
      ? Math.min(recordedOrderAmt, remainingBefore)
      : remainingBefore;

  booking.amountPaid = roundMoney(paidBefore + amountReceived);
  booking.balanceDue = roundMoney(Math.max(totalPrice - booking.amountPaid, 0));
  booking.paymentStatus = booking.balanceDue <= 0 ? 'paid' : 'partially_paid';
  booking.paymentEntries.push({
    amount: amountReceived,
    method: 'razorpay',
    referenceId: razorpay_payment_id,
    paidAt: new Date(),
    note: 'Remaining balance payment received through Razorpay.',
  });
  booking.pendingBalanceOrderId = '';
  booking.pendingBalanceOrderAmount = 0;
  await booking.save();

  const [receiptEmail, receiptWhatsapp] = await Promise.all([
    sendAndTrackReceiptEmail(booking, {
      isBalancePayment: true,
      latestPaymentAmount: amountReceived,
    }),
    sendAndTrackReceiptWhatsapp(booking, {
      isBalancePayment: true,
      latestPaymentAmount: amountReceived,
    }),
  ]);

  return res.status(200).json({
    status: 'success',
    message:
      booking.balanceDue <= 0
        ? 'Remaining balance verified! Your booking is now fully paid.'
        : 'Payment verified and updated on your booking.',
    receiptEmail,
    receiptWhatsapp,
    booking,
  });
});

exports.getReceiptPdf = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));

  if (req.user.role !== 'admin' && !isBookingOwner(booking, req.user)) {
    return next(
      new AppError('You do not have permission to access this receipt.', 403),
    );
  }

  const collected =
    booking.amountPaid !== undefined && booking.amountPaid !== null
      ? Number(booking.amountPaid)
      : booking.paymentStatus === 'paid'
        ? Number(booking.price || 0)
        : 0;
  if (
    collected <= 0 ||
    ['pending', 'failed', 'cancelled'].includes(booking.paymentStatus)
  ) {
    return next(
      new AppError(
        'A receipt is available after a payment has been recorded.',
        409,
      ),
    );
  }

  const pdf = generateReceiptPdf(booking);
  const receiptId = String(booking._id).slice(-12);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="Radha-Rani-Studio-Receipt-${receiptId}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  return res.status(200).send(pdf);
});

exports.getMyBookings = catchAsync(async (req, res) => {
  const email = String(req.user?.email || '')
    .trim()
    .toLowerCase();
  const orFilters = [{ user: req.user.id }];
  if (email) {
    const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    orFilters.push({
      'clientDetails.email': new RegExp(`^${escapedEmail}$`, 'i'),
    });
  }

  const bookings = await Booking.find({
    $or: orFilters,
    paymentStatus: { $in: ['partially_paid', 'paid', 'cancelled'] },
  }).sort({
    createdAt: -1,
  });

  res
    .status(200)
    .json({ status: 'success', results: bookings.length, data: { bookings } });
});

async function sendCancellationEmail(booking, subject, message) {
  const recipient = booking.user?.email || booking.clientDetails?.email || '';
  if (!recipient) return { sent: false, reason: 'no_customer_email' };
  try {
    await sendEmail({
      email: [{
        email: recipient,
        ...(booking.user?.name || booking.clientDetails?.name
          ? { name: booking.user?.name || booking.clientDetails?.name }
          : {}),
      }],
      subject,
      message,
      category: 'booking-cancellation',
    });
    return { sent: true };
  } catch (error) {
    console.error(`Cancellation email failed for booking ${booking._id}:`, error.message);
    return { sent: false, reason: 'email_failed' };
  }
}

exports.requestBookingCancellation = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));

  if (!isBookingOwner(booking, req.user)) {
    return next(new AppError('You do not have permission to cancel this booking.', 403));
  }
  if (booking.isDemo) {
    return next(new AppError('Demo bookings cannot be cancelled through a customer account.', 409));
  }

  const lifecycle = booking.paymentStatus === 'cancelled' ? 'cancelled' : (booking.bookingStatus || 'confirmed');
  if (['cancelled', 'completed'].includes(lifecycle) || booking.paymentStatus === 'cancelled') {
    return next(new AppError('This booking can no longer be cancelled.', 409));
  }
  if (booking.paymentStatus === 'pending' || booking.paymentStatus === 'failed') {
    return next(new AppError('Only confirmed bookings with a verified payment can be cancelled.', 409));
  }
  if (lifecycle === 'cancellation_requested') {
    return next(new AppError('A cancellation request is already awaiting studio approval.', 409));
  }

  const reason = String(req.body.reason || '').trim();
  const note = String(req.body.note || '').trim();
  if (!reason || reason.length > 120) {
    return next(new AppError('Please select a cancellation reason (maximum 120 characters).', 400));
  }
  if (note.length > 500) {
    return next(new AppError('Additional details must be 500 characters or fewer.', 400));
  }

  const todayIndia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const scheduledKeys = Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length
    ? booking.eventDateKeys
    : [booking.eventDateKey || (booking.eventDate ? new Date(booking.eventDate).toISOString().slice(0, 10) : '')].filter(Boolean);
  if (scheduledKeys.length && scheduledKeys.every(key => key < todayIndia)) {
    return next(new AppError('The event date has already passed. Please contact the studio for assistance.', 409));
  }

  booking.cancellationRequests.push({ reason, note, status: 'pending', requestedAt: new Date() });
  booking.bookingStatus = 'cancellation_requested';
  await booking.save();

  const emailResult = await sendCancellationEmail(
    booking,
    'Cancellation request received - Radha Rani Studio',
    `Hello ${booking.user?.name || booking.clientDetails?.name || 'Customer'},\n\nWe have received your cancellation request for booking ${String(booking._id).slice(-8).toUpperCase()}.\nReason: ${reason}${note ? `\nAdditional details: ${note}` : ''}\n\nYour booking remains reserved until our team reviews the request. No refund has been initiated. We will update you after the review.\n\nRadha Rani Studio`,
  );

  res.status(200).json({
    status: 'success',
    message: 'Cancellation request submitted. Your booking remains reserved until the studio reviews it.',
    notification: emailResult,
    data: { booking },
  });
});

