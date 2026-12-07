const validator = require('validator');
const Booking = require('../models/bookingModel');
const Package = require('../models/packageModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const sendBookingReceiptEmail = require('../utils/receiptEmailService');
const sendBookingReceiptWhatsapp = require('../utils/receiptWhatsappService');
const sendEmail = require('../utils/email');
const { evaluateTravelForLocation } = require('../utils/travelPricingService');
const { resolveCloudSelection } = require('../utils/cloudPlanService');
const {
  ADVANCE_PERCENTAGE,
  roundMoney,
  calculateMultiDayPricing,
  calculateAdvance,
  normalizeEventDates,
  normalizeIndianPhone,
  normalizeEventLocation,
  ensureEventDatesAvailable,
  expireTemporaryHolds,
  isDuplicateDateError,
} = require('../utils/bookingService');

const OFFLINE_PAYMENT_METHODS = ['cash', 'upi', 'bank_transfer', 'card'];
const ALL_PAYMENT_METHODS = ['razorpay', ...OFFLINE_PAYMENT_METHODS];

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

exports.getDashboardSummary = catchAsync(async (req, res) => {
  await expireTemporaryHolds();
  const todayIndia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const today = new Date(`${todayIndia}T00:00:00.000Z`);

  const [summary] = await Booking.aggregate([
    // Keep finalized cancellations in historical booking totals and collections.
    // Exclude demo bookings and failed/unpaid payment attempts.
    { $match: { isDemo: { $ne: true }, paymentStatus: { $ne: 'failed' } } },
    {
      $group: {
        _id: null,
        totalBookings: { $sum: 1 },
        fullyPaidBookings: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$paymentStatus', 'paid'] },
                  { $ne: ['$bookingStatus', 'cancelled'] },
                ],
              },
              1,
              0,
            ],
          },
        },
        partiallyPaidBookings: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$paymentStatus', 'partially_paid'] },
                  { $ne: ['$bookingStatus', 'cancelled'] },
                ],
              },
              1,
              0,
            ],
          },
        },
        pendingBookings: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$paymentStatus', 'pending'] },
                  { $ne: ['$bookingStatus', 'cancelled'] },
                ],
              },
              1,
              0,
            ],
          },
        },
        // Actual receipts remain collected after cancellation. Deduct a refund
        // only after the admin marks the transfer as completed.
        amountCollected: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  {
                    $ifNull: [
                      '$amountPaid',
                      {
                        $cond: [
                          { $eq: ['$paymentStatus', 'paid'] },
                          '$price',
                          0,
                        ],
                      },
                    ],
                  },
                  {
                    $cond: [
                      { $eq: ['$refundStatus', 'refunded'] },
                      { $ifNull: ['$refundAmount', 0] },
                      0,
                    ],
                  },
                ],
              },
            ],
          },
        },
        // A finalized cancellation has no remaining collectible balance.
        balanceOutstanding: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $eq: ['$bookingStatus', 'cancelled'] },
                  { $eq: ['$paymentStatus', 'cancelled'] },
                  { $in: ['$paymentStatus', ['failed', 'paid']] },
                ],
              },
              0,
              { $ifNull: ['$balanceDue', '$price'] },
            ],
          },
        },
        onlineBookings: {
          $sum: {
            $cond: [
              { $eq: [{ $ifNull: ['$bookingSource', 'online'] }, 'online'] },
              1,
              0,
            ],
          },
        },
        offlineBookings: {
          $sum: { $cond: [{ $eq: ['$bookingSource', 'offline'] }, 1, 0] },
        },
      },
    },
  ]);

  const upcomingBookings = await Booking.countDocuments({
    isDemo: { $ne: true },
    bookingStatus: { $ne: 'cancelled' },
    paymentStatus: { $nin: ['failed', 'cancelled'] },
    $or: [
      { eventDate: { $gte: today } },
      { eventDateKeys: { $gte: todayIndia } },
    ],
  });

  res.status(200).json({
    status: 'success',
    data: {
      totalBookings: summary?.totalBookings || 0,
      fullyPaidBookings: summary?.fullyPaidBookings || 0,
      partiallyPaidBookings: summary?.partiallyPaidBookings || 0,
      pendingBookings: summary?.pendingBookings || 0,
      amountCollected: roundMoney(summary?.amountCollected || 0),
      balanceOutstanding: roundMoney(summary?.balanceOutstanding || 0),
      onlineBookings: summary?.onlineBookings || 0,
      offlineBookings: summary?.offlineBookings || 0,
      upcomingBookings,
    },
  });
});

exports.getAllBookings = catchAsync(async (req, res) => {
  await expireTemporaryHolds();
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(
    Math.max(Number.parseInt(req.query.limit, 10) || 20, 1),
    100,
  );
  const filter = {};
  const andClauses = [];

  const allowedStatuses = [
    'pending',
    'partially_paid',
    'paid',
    'failed',
    'cancelled',
  ];
  if (allowedStatuses.includes(req.query.paymentStatus))
    filter.paymentStatus = req.query.paymentStatus;
  const allowedBookingStatuses = ['confirmed', 'cancellation_requested', 'cancelled', 'completed'];
  if (allowedBookingStatuses.includes(req.query.bookingStatus)) {
    // Older booking documents predate bookingStatus. Keep them visible under
    // Confirmed, and include legacy paymentStatus cancellations in Cancelled.
    if (req.query.bookingStatus === 'confirmed') {
      andClauses.push({
        paymentStatus: { $ne: 'cancelled' },
        $or: [
          { bookingStatus: 'confirmed' },
          { bookingStatus: { $exists: false } },
        ],
      });
    } else if (req.query.bookingStatus === 'cancelled') {
      andClauses.push({
        $or: [
          { bookingStatus: 'cancelled' },
          { paymentStatus: 'cancelled' },
        ],
      });
    } else {
      filter.bookingStatus = req.query.bookingStatus;
    }
  }
  if (req.query.bookingSource === 'offline') filter.bookingSource = 'offline';
  if (req.query.bookingSource === 'online') {
    // Historical bookings predate the bookingSource field and are treated as online.
    andClauses.push({
      $or: [{ bookingSource: 'online' }, { bookingSource: { $exists: false } }],
    });
  }

  if (req.query.from || req.query.to) {
    const dateClause = {};
    const keyClause = {};
    if (req.query.from) {
      dateClause.$gte = new Date(`${req.query.from}T00:00:00.000Z`);
      keyClause.$gte = req.query.from;
    }
    if (req.query.to) {
      dateClause.$lte = new Date(`${req.query.to}T23:59:59.999Z`);
      keyClause.$lte = req.query.to;
    }
    andClauses.push({
      $or: [
        { eventDate: dateClause },
        { eventDateKeys: { $elemMatch: keyClause } },
      ],
    });
  }

  if (andClauses.length) filter.$and = andClauses;

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .sort({ eventDate: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Booking.countDocuments(filter),
  ]);

  res.status(200).json({
    status: 'success',
    results: bookings.length,
    total,
    page,
    pages: Math.ceil(total / limit),
    data: { bookings },
  });
});

exports.createOfflineBooking = catchAsync(async (req, res, next) => {
  const customerName = String(req.body.customerName || '').trim();
  if (!customerName || customerName.length > 100) {
    return next(
      new AppError(
        'Please provide the customer name (maximum 100 characters).',
        400,
      ),
    );
  }

  const phoneNumber = normalizeIndianPhone(req.body.phoneNumber);
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();
  const isDemo = req.body.isDemo === true;
  if (email && !validator.isEmail(email))
    return next(
      new AppError('Please provide a valid customer email address.', 400),
    );
  if (!isDemo && !OFFLINE_PAYMENT_METHODS.includes(req.body.paymentMethod)) {
    return next(
      new AppError('Select how the initial offline payment was received.', 400),
    );
  }
  const paymentChoice = req.body.paymentChoice || 'advance';
  if (!isDemo && !['advance', 'full'].includes(paymentChoice)) {
    return next(
      new AppError(
        'Choose either the 10% advance or full booking payment.',
        400,
      ),
    );
  }
  if (!isDemo && req.body.advancePolicyAccepted !== true) {
    return next(
      new AppError(
        'Confirm that the customer has been informed of and accepted the payment and cancellation policy.',
        400,
      ),
    );
  }

  const pkg = await Package.findOne({ _id: req.body.packageId, active: { $ne: false } });
  if (!pkg)
    return next(
      new AppError('Please select a valid photography package.', 404),
    );

  const { eventDate, eventDateKey, eventDateKeys, eventSchedule, totalDays } =
    normalizeEventDates({
      eventSchedule: req.body.eventSchedule,
      eventDates: req.body.eventDates,
      eventDate: req.body.eventDate,
    });
  const eventLocation = normalizeEventLocation(req.body.eventLocation);

  const dayPricing = calculateMultiDayPricing(pkg, pkg.price, totalDays);
  const cloudSelection = resolveCloudSelection(
    pkg,
    req.body.cloudPlan,
    req.body.cloudRetentionDays,
  );
  const cloudAddonCharge = isDemo
    ? 0
    : roundMoney(cloudSelection.cloudAddonCharge || 0);

  // Admin can optionally override extraDaysCharge for custom offline deals
  const hasManualExtraDays =
    req.body.extraDaysCharge !== undefined &&
    req.body.extraDaysCharge !== null &&
    String(req.body.extraDaysCharge).trim() !== '';
  let extraDaysCharge = isDemo ? 0 : dayPricing.extraDaysCharge;
  if (hasManualExtraDays && !isDemo) {
    const parsedExtra = roundMoney(req.body.extraDaysCharge);
    if (!Number.isFinite(parsedExtra) || parsedExtra < 0) {
      return next(
        new AppError(
          'Extra days charge must be zero or a positive amount.',
          400,
        ),
      );
    }
    extraDaysCharge = parsedExtra;
  }

  // Admin can pass an explicit travelCharge (e.g., 0 to waive or a custom outstation quote);
  // otherwise compute travel automatically from the venue location.
  const hasManualTravel =
    req.body.travelCharge !== undefined &&
    req.body.travelCharge !== null &&
    String(req.body.travelCharge).trim() !== '';

  let travelCharge = 0;
  let travelDistanceKm = null;

  if (isDemo) {
    travelCharge = 0;
    travelDistanceKm = null;
  } else if (hasManualTravel) {
    const parsedTravel = roundMoney(req.body.travelCharge);
    if (!Number.isFinite(parsedTravel) || parsedTravel < 0) {
      return next(
        new AppError('Travel charge must be zero or a positive amount.', 400),
      );
    }
    travelCharge = parsedTravel;
  } else {
    const travel = await evaluateTravelForLocation(eventLocation);
    if (!travel.available) {
      return next(new AppError(travel.message, 400));
    }
    travelCharge = roundMoney(travel.travelCharge || 0);
    travelDistanceKm = travel.distanceKm;
  }

  await ensureEventDatesAvailable(eventDateKeys);

  const basePackagePrice = isDemo ? 0 : dayPricing.basePackagePrice;
  const price = isDemo
    ? 0
    : roundMoney(
        basePackagePrice + extraDaysCharge + travelCharge + cloudAddonCharge,
      );
  const advanceAmount = isDemo ? 0 : calculateAdvance(price);
  const initialPaymentAmount = isDemo
    ? 0
    : paymentChoice === 'full'
      ? price
      : advanceAmount;
  const balanceDue = roundMoney(Math.max(price - initialPaymentAmount, 0));

  const booking = {
    package: pkg._id,
    clientDetails: { name: customerName, email, phoneNumber },
    createdBy: req.user.id,
    bookingSource: 'offline',
    isDemo,
    price,
    basePackagePrice,
    includedDays: dayPricing.includedDays,
    extraDaysCount: dayPricing.extraDaysCount,
    extraDayRate: dayPricing.extraDayRate,
    extraDaysCharge,
    travelCharge,
    travelDistanceKm,
    cloudPlan: cloudSelection.cloudPlan,
    cloudServiceEnabled: cloudSelection.cloudServiceEnabled,
    cloudRetentionDays: cloudSelection.cloudRetentionDays,
    cloudAddonCharge,
    guestAccessDays: cloudSelection.guestAccessDays,
    qrCardsIncluded: cloudSelection.qrCardsIncluded,
    advancePercentage: ADVANCE_PERCENTAGE,
    advanceAmount,
    initialPaymentChoice: isDemo ? undefined : paymentChoice,
    initialPaymentAmount,
    amountPaid: initialPaymentAmount,
    balanceDue,
    paymentEntries: isDemo
      ? []
      : [
          {
            amount: initialPaymentAmount,
            method: req.body.paymentMethod,
            referenceId: String(req.body.paymentReference || '')
              .trim()
              .slice(0, 120),
            paidAt: new Date(),
            note:
              paymentChoice === 'full'
                ? 'Full package payment recorded by administrator for an offline booking.'
                : `${ADVANCE_PERCENTAGE}% offline booking advance recorded by administrator.`,
            recordedBy: req.user.id,
          },
        ],
    eventDate,
    eventDateKey,
    eventDateKeys,
    eventSchedule,
    eventLocation,
    paymentStatus: balanceDue <= 0 ? 'paid' : 'partially_paid',
    policyAcceptedAt: isDemo ? undefined : new Date(),
    adminNotes: String(req.body.adminNotes || '')
      .trim()
      .slice(0, 1000),
  };

  let created;
  try {
    created = await Booking.create(booking);
  } catch (error) {
    if (isDuplicateDateError(error)) {
      return next(
        new AppError(
          'One or more selected dates were just reserved by another booking. No offline booking was created.',
          409,
        ),
      );
    }
    throw error;
  }

  const populated = await Booking.findById(created._id);
  const [receiptEmail, receiptWhatsapp] = isDemo
    ? [{ sent: false, reason: 'demo_booking' }, { sent: false, reason: 'demo_booking' }]
    : await Promise.all([
        sendAndTrackReceiptEmail(populated, {
          isBalancePayment: false,
          latestPaymentAmount: initialPaymentAmount,
        }),
        sendAndTrackReceiptWhatsapp(populated, {
          isBalancePayment: false,
          latestPaymentAmount: initialPaymentAmount,
        }),
      ]);

  const dateLabel = totalDays > 1 ? `${totalDays} event dates` : 'event date';

  res.status(201).json({
    status: 'success',
    receiptEmail,
    receiptWhatsapp,
    message: isDemo
      ? `Demo booking saved at ₹0. The ${dateLabel} is reserved; no payment or receipt was recorded.`
      : paymentChoice === 'full'
        ? `Offline booking saved. Full payment recorded and ${dateLabel} reserved.`
        : `Offline booking saved. The 20% advance was recorded and ${dateLabel} reserved.`,
    data: { booking: populated },
  });
});


async function sendAdminCancellationEmail(booking, subject, message) {
  const recipient = booking.user?.email || booking.clientDetails?.email || '';
  if (!recipient) return { sent: false, reason: 'no_customer_email' };
  try {
    await sendEmail({
      email: [{ email: recipient, name: booking.user?.name || booking.clientDetails?.name || 'Customer' }],
      subject,
      message,
      category: 'booking-cancellation',
    });
    return { sent: true };
  } catch (error) {
    console.error(`Cancellation update email failed for booking ${booking._id}:`, error.message);
    return { sent: false, reason: 'email_failed' };
  }
}

exports.manageCancellation = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));

  const action = String(req.body.action || '').trim();
  const adminNote = String(req.body.adminNote || '').trim().slice(0, 500);
  const latestRequest = Array.isArray(booking.cancellationRequests) && booking.cancellationRequests.length
    ? booking.cancellationRequests[booking.cancellationRequests.length - 1]
    : null;
  const lifecycle = booking.paymentStatus === 'cancelled' ? 'cancelled' : (booking.bookingStatus || 'confirmed');
  let emailSubject = '';
  let emailMessage = '';
  let responseMessage = '';

  if (action === 'reject') {
    if (lifecycle !== 'cancellation_requested' || !latestRequest || latestRequest.status !== 'pending') {
      return next(new AppError('There is no pending customer cancellation request to reject.', 409));
    }
    if (!adminNote) return next(new AppError('Please provide a reason for rejecting the cancellation request.', 400));
    latestRequest.status = 'rejected';
    latestRequest.reviewedAt = new Date();
    latestRequest.reviewedBy = req.user.id;
    latestRequest.adminNote = adminNote;
    booking.bookingStatus = 'confirmed';
    await booking.save();
    responseMessage = 'Cancellation request rejected. The booking remains confirmed and its event date stays reserved.';
    emailSubject = 'Cancellation request update - Radha Rani Studio';
    emailMessage = `Hello ${booking.user?.name || booking.clientDetails?.name || 'Customer'},\n\nYour cancellation request for booking ${String(booking._id).slice(-8).toUpperCase()} was not approved.\nStudio note: ${adminNote}\n\nYour booking remains confirmed and the event date is still reserved. Please contact the studio if you need assistance.\n\nRadha Rani Studio`;
  } else if (action === 'approve' || action === 'cancel') {
    if (['cancelled', 'completed'].includes(lifecycle) || booking.paymentStatus === 'cancelled') {
      return next(new AppError('This booking has already been cancelled or completed.', 409));
    }
    if (action === 'approve' && (lifecycle !== 'cancellation_requested' || !latestRequest || latestRequest.status !== 'pending')) {
      return next(new AppError('There is no pending customer cancellation request to approve.', 409));
    }
    if (booking.paymentStatus === 'pending' || booking.pendingBalanceOrderId) {
      return next(new AppError('A Razorpay payment order is still awaiting verification. Confirm its payment status before finalizing this cancellation so a captured payment is not lost.', 409));
    }
    const cancellationReason = action === 'approve'
      ? latestRequest.reason
      : String(req.body.cancellationReason || '').trim();
    if (!cancellationReason) return next(new AppError('Please provide a cancellation reason.', 400));

    const amountPaid = roundMoney(booking.amountPaid ?? (booking.paymentStatus === 'paid' ? booking.price : 0));
    const refundAmount = roundMoney(req.body.refundAmount ?? 0);
    if (!Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > amountPaid + 0.009) {
      return next(new AppError(`Refund amount must be between ₹0 and the amount received (₹${amountPaid.toFixed(2)}).`, 400));
    }

    if (action === 'approve' || (action === 'cancel' && lifecycle === 'cancellation_requested' && latestRequest?.status === 'pending')) {
      latestRequest.status = 'approved';
      latestRequest.reviewedAt = new Date();
      latestRequest.reviewedBy = req.user.id;
      latestRequest.adminNote = adminNote;
    }
    booking.bookingStatus = 'cancelled';
    booking.cancelledAt = new Date();
    booking.cancelledBy = req.user.id;
    booking.cancellationType = action === 'approve' ? 'customer' : 'admin';
    booking.cancellationReason = cancellationReason;
    booking.cancellationAdminNote = adminNote;
    booking.refundAmount = refundAmount;
    booking.refundStatus = refundAmount > 0 ? 'pending' : 'not_applicable';

    // Release the unique reservation keys only after final approval. Keep the
    // event date history and all payment evidence on the booking document.
    booking.eventDateKey = undefined;
    booking.eventDateKeys = undefined;
    booking.reservationExpiresAt = undefined;
    await booking.save();

    responseMessage = refundAmount > 0
      ? `Booking cancelled. The date is available again. A refund of ₹${refundAmount.toFixed(2)} is recorded as pending; no automatic payment was issued.`
      : 'Booking cancelled. The date is available again. No refund has been recorded.';
    emailSubject = action === 'approve'
      ? 'Cancellation approved - Radha Rani Studio'
      : 'Booking cancelled by Radha Rani Studio';
    emailMessage = `Hello ${booking.user?.name || booking.clientDetails?.name || 'Customer'},\n\nYour booking ${String(booking._id).slice(-8).toUpperCase()} has been cancelled.\nReason: ${cancellationReason}\nRefund amount recorded: ₹${refundAmount.toFixed(2)}\nRefund status: ${booking.refundStatus.replace(/_/g, ' ')}\n${adminNote ? `Studio note: ${adminNote}\n` : ''}\nA pending refund is not yet a completed transfer. The studio will update the refund status after processing.\n\nRadha Rani Studio`;
  } else if (action === 'mark_refund_processing' || action === 'mark_refunded') {
    if (lifecycle !== 'cancelled' || Number(booking.refundAmount || 0) <= 0) {
      return next(new AppError('There is no refundable cancellation amount to update.', 409));
    }
    if (!['pending', 'processing'].includes(booking.refundStatus)) {
      return next(new AppError('This refund is not awaiting processing.', 409));
    }
    if (action === 'mark_refund_processing') {
      booking.refundStatus = 'processing';
      responseMessage = 'Refund status updated to processing. No payment was initiated by this action.';
    } else {
      booking.refundStatus = 'refunded';
      booking.refundedAt = new Date();
      booking.refundReference = String(req.body.refundReference || '').trim().slice(0, 120);
      responseMessage = 'Refund marked as completed. Make sure the refund was actually transferred before using this action.';
      emailSubject = 'Refund update - Radha Rani Studio';
      emailMessage = `Hello ${booking.user?.name || booking.clientDetails?.name || 'Customer'},\n\nThe studio has marked the refund of ₹${Number(booking.refundAmount).toFixed(2)} for booking ${String(booking._id).slice(-8).toUpperCase()} as completed.${booking.refundReference ? `\nRefund reference: ${booking.refundReference}` : ''}\n\nPlease allow your payment provider's normal processing time for the funds to appear.\n\nRadha Rani Studio`;
    }
    if (adminNote) booking.cancellationAdminNote = adminNote;
    await booking.save();
  } else {
    return next(new AppError('Choose a valid cancellation action.', 400));
  }

  const notification = emailSubject
    ? await sendAdminCancellationEmail(booking, emailSubject, emailMessage)
    : { sent: false, reason: 'not_required' };
  res.status(200).json({ status: 'success', message: responseMessage, notification, data: { booking } });
});

exports.recordPayment = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));
  if (['cancelled', 'cancellation_requested', 'completed'].includes(booking.bookingStatus)) {
    return next(new AppError('Payments cannot be recorded while this booking is cancelled or awaiting cancellation review.', 409));
  }
  if (['failed', 'cancelled', 'paid'].includes(booking.paymentStatus)) {
    return next(
      new AppError(
        'This booking is not eligible for another payment entry.',
        409,
      ),
    );
  }
  if (booking.paymentStatus === 'pending') {
    return next(
      new AppError(
        'This online booking is still awaiting its 20% Razorpay advance. Do not record another payment until that order is resolved.',
        409,
      ),
    );
  }

  const amount = roundMoney(req.body.amount);
  const balanceDue = roundMoney(
    booking.balanceDue ?? booking.price - (booking.amountPaid || 0),
  );
  if (!Number.isFinite(amount) || amount <= 0)
    return next(new AppError('Enter a payment amount greater than zero.', 400));
  if (!ALL_PAYMENT_METHODS.includes(req.body.paymentMethod))
    return next(new AppError('Select a valid payment method.', 400));
  if (amount > balanceDue + 0.009)
    return next(
      new AppError(
        `The amount cannot exceed the remaining balance of ₹${balanceDue.toFixed(2)}.`,
        400,
      ),
    );

  const alreadyPaid = roundMoney(booking.amountPaid || 0);
  const newAmountPaid = roundMoney(alreadyPaid + amount);
  const newBalance = roundMoney(Math.max(booking.price - newAmountPaid, 0));

  booking.paymentEntries.push({
    amount,
    method: req.body.paymentMethod,
    referenceId: String(req.body.referenceId || '')
      .trim()
      .slice(0, 120),
    paidAt: new Date(),
    note: String(req.body.note || 'Balance payment recorded by administrator.')
      .trim()
      .slice(0, 300),
    recordedBy: req.user.id,
  });
  booking.amountPaid = newAmountPaid;
  booking.balanceDue = newBalance;
  booking.paymentStatus = newBalance <= 0 ? 'paid' : 'partially_paid';
  await booking.save();

  const [receiptEmail, receiptWhatsapp] = await Promise.all([
    sendAndTrackReceiptEmail(booking, {
      isBalancePayment: true,
      latestPaymentAmount: amount,
    }),
    sendAndTrackReceiptWhatsapp(booking, {
      isBalancePayment: true,
      latestPaymentAmount: amount,
    }),
  ]);

  res.status(200).json({
    status: 'success',
    message: 'Payment entry recorded.',
    receiptEmail,
    receiptWhatsapp,
    data: { booking },
  });
});

exports.sendReceiptEmailAgain = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));
  const customer = booking.user || booking.clientDetails || {};
  if (!customer.email)
    return next(
      new AppError(
        'No customer email address is recorded for this booking.',
        400,
      ),
    );
  if (['pending', 'failed', 'cancelled'].includes(booking.paymentStatus)) {
    return next(
      new AppError(
        'A receipt can be emailed only after a payment has been recorded.',
        409,
      ),
    );
  }

  const receiptEmail = await sendAndTrackReceiptEmail(booking);
  if (!receiptEmail.sent) {
    return next(
      new AppError(
        'The receipt email could not be sent. Check the SMTP settings in Render and try again.',
        502,
      ),
    );
  }
  res.status(200).json({
    status: 'success',
    message: `PDF receipt emailed to ${customer.email}.`,
    receiptEmail,
  });
});

exports.sendReceiptWhatsappAgain = catchAsync(async (req, res, next) => {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) return next(new AppError('Booking not found.', 404));
  const phoneNumber =
    booking.clientDetails?.phoneNumber || booking.user?.phoneNumber || '';
  if (!phoneNumber) {
    return next(
      new AppError(
        'No customer phone number is recorded for this booking.',
        400,
      ),
    );
  }
  if (['pending', 'failed', 'cancelled'].includes(booking.paymentStatus)) {
    return next(
      new AppError(
        'A receipt can be sent on WhatsApp only after a payment has been recorded.',
        409,
      ),
    );
  }

  const receiptWhatsapp = await sendAndTrackReceiptWhatsapp(booking);
  if (!receiptWhatsapp.sent) {
    const isDisabled = receiptWhatsapp.reason === 'disabled';
    return next(
      new AppError(
        isDisabled
          ? 'WhatsApp receipt automation is currently disabled. Set WHATSAPP_ENABLED=true and add your Meta credentials in Render.'
          : 'The receipt could not be sent on WhatsApp. Check the Meta Cloud API settings in Render and try again.',
        isDisabled ? 503 : 502,
      ),
    );
  }
  res.status(200).json({
    status: 'success',
    message: `PDF receipt sent on WhatsApp to ${phoneNumber}.`,
    receiptWhatsapp,
  });
});
