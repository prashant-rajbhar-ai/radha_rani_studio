const Booking = require('../models/bookingModel');
const AppError = require('./appError');

const ADVANCE_PERCENTAGE = 20;
const ONLINE_HOLD_MINUTES = 30;
const MAX_EVENT_DAYS = 7;

// Included days and extra-day charges per package (easy to tune anytime)
const PACKAGE_DAY_RULES = {
  small: {
    includedDays: 1,
    extraDayRate: 2000,
    maxDays: 3,
  },
  basic: {
    includedDays: 1,
    extraDayRate: 5000,
    maxDays: 5,
  },
  standard: {
    includedDays: 3,
    extraDayRate: 6000,
    maxDays: 7,
  },
  premium: {
    includedDays: 4,
    extraDayRate: 7500,
    maxDays: 7,
  },
  default: {
    includedDays: 1,
    extraDayRate: 5000,
    maxDays: 7,
  },
};

const INDIAN_STATES_AND_UTS = new Set([
  'andhra pradesh',
  'arunachal pradesh',
  'assam',
  'bihar',
  'chhattisgarh',
  'goa',
  'gujarat',
  'haryana',
  'himachal pradesh',
  'jharkhand',
  'karnataka',
  'kerala',
  'madhya pradesh',
  'maharashtra',
  'manipur',
  'meghalaya',
  'mizoram',
  'nagaland',
  'odisha',
  'punjab',
  'rajasthan',
  'sikkim',
  'tamil nadu',
  'telangana',
  'tripura',
  'uttar pradesh',
  'uttarakhand',
  'west bengal',
  'andaman and nicobar islands',
  'chandigarh',
  'dadra and nagar haveli and daman and diu',
  'delhi',
  'jammu and kashmir',
  'ladakh',
  'lakshadweep',
  'puducherry',
]);

let dateIndexPromise;

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function getPackageDayRule(packageName) {
  const lower = String(packageName || '').toLowerCase();
  if (lower.includes('small')) return { ...PACKAGE_DAY_RULES.small };
  if (lower.includes('basic')) return { ...PACKAGE_DAY_RULES.basic };
  if (lower.includes('standard')) return { ...PACKAGE_DAY_RULES.standard };
  if (lower.includes('premium')) return { ...PACKAGE_DAY_RULES.premium };
  return { ...PACKAGE_DAY_RULES.default };
}

function calculateMultiDayPricing(packageName, basePrice, dayCount = 1) {
  const rule = getPackageDayRule(packageName);
  const totalDays = Math.max(1, Number.parseInt(dayCount, 10) || 1);

  if (totalDays > rule.maxDays) {
    throw new AppError(
      `The ${packageName || 'selected package'} supports up to ${rule.maxDays} event day${rule.maxDays > 1 ? 's' : ''} per booking. Please contact the studio for longer custom coverage.`,
      400,
    );
  }

  const basePackagePrice = roundMoney(basePrice);
  const extraDaysCount = Math.max(totalDays - rule.includedDays, 0);
  const extraDayRate = roundMoney(rule.extraDayRate);
  const extraDaysCharge = roundMoney(extraDaysCount * extraDayRate);
  const packageSubtotal = roundMoney(basePackagePrice + extraDaysCharge);

  return {
    basePackagePrice,
    includedDays: rule.includedDays,
    maxDays: rule.maxDays,
    totalDays,
    extraDaysCount,
    extraDayRate,
    extraDaysCharge,
    packageSubtotal,
  };
}

function calculateAdvance(packagePrice) {
  const price = roundMoney(packagePrice);
  if (!Number.isFinite(price) || price <= 0) {
    throw new AppError('The selected package has an invalid price.', 400);
  }
  return roundMoney((price * ADVANCE_PERCENTAGE) / 100);
}

function getTodayIndiaKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDateKeyShort(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')))
    return String(dateKey || '');
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function normalizeEventDate(value) {
  const eventDateKey = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDateKey)) {
    throw new AppError('Please select a valid event date.', 400);
  }

  const [year, month, day] = eventDateKey.split('-').map(Number);
  const eventDate = new Date(Date.UTC(year, month - 1, day));
  if (
    eventDate.getUTCFullYear() !== year ||
    eventDate.getUTCMonth() !== month - 1 ||
    eventDate.getUTCDate() !== day
  ) {
    throw new AppError('Please select a valid event date.', 400);
  }

  if (eventDateKey < getTodayIndiaKey()) {
    throw new AppError('Event date cannot be in the past.', 400);
  }

  return { eventDateKey, eventDate };
}

/**
 * Normalizes either a single date (`eventDate`) or multiple wedding dates
 * (`eventDates` or `eventSchedule: [{ dateKey, eventLabel }]`).
 * Always returns dates sorted chronologically with duplicates removed.
 */
function normalizeEventDates({ eventSchedule, eventDates, eventDate } = {}) {
  const rawEntries = [];

  if (Array.isArray(eventSchedule) && eventSchedule.length > 0) {
    eventSchedule.forEach(item => {
      if (typeof item === 'string') {
        rawEntries.push({ dateKey: item, eventLabel: '' });
      } else if (item && typeof item === 'object') {
        rawEntries.push({
          dateKey: item.dateKey || item.date || '',
          eventLabel: String(item.eventLabel || item.label || '')
            .trim()
            .slice(0, 40),
        });
      }
    });
  } else if (Array.isArray(eventDates) && eventDates.length > 0) {
    eventDates.forEach(item => {
      rawEntries.push({ dateKey: item, eventLabel: '' });
    });
  } else if (eventDate) {
    rawEntries.push({ dateKey: eventDate, eventLabel: '' });
  }

  if (rawEntries.length === 0) {
    throw new AppError('Please select at least one event date.', 400);
  }

  const byKey = new Map();
  rawEntries.forEach(entry => {
    const normalized = normalizeEventDate(entry.dateKey);
    const existing = byKey.get(normalized.eventDateKey);
    const cleanedLabel = String(entry.eventLabel || '')
      .trim()
      .slice(0, 40);
    if (!existing) {
      byKey.set(normalized.eventDateKey, {
        dateKey: normalized.eventDateKey,
        date: normalized.eventDate,
        eventLabel: cleanedLabel,
      });
    } else if (!existing.eventLabel && cleanedLabel) {
      existing.eventLabel = cleanedLabel;
    }
  });

  const sortedSchedule = Array.from(byKey.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );

  if (sortedSchedule.length > MAX_EVENT_DAYS) {
    throw new AppError(
      `You can reserve up to ${MAX_EVENT_DAYS} dates in a single online booking. Contact the studio for longer coverage.`,
      400,
    );
  }

  const normalizedSchedule = sortedSchedule.map((item, idx) => ({
    dateKey: item.dateKey,
    date: item.date,
    eventLabel:
      item.eventLabel ||
      (sortedSchedule.length === 1 ? 'Event Day' : `Day ${idx + 1}`),
  }));

  const eventDateKeys = normalizedSchedule.map(item => item.dateKey);

  return {
    eventDate: normalizedSchedule[0].date,
    eventDateKey: eventDateKeys[0],
    eventDateKeys,
    eventSchedule: normalizedSchedule,
    totalDays: eventDateKeys.length,
  };
}

function normalizeIndianPhone(value) {
  const submitted = String(value || '').trim();
  const compact = submitted.replace(/[\s()-]/g, '');
  const digits = compact.startsWith('+91') ? compact.slice(3) : compact;
  if (!/^[6-9]\d{9}$/.test(digits)) {
    throw new AppError(
      'Please enter a valid 10-digit Indian mobile number, optionally with +91.',
      400,
    );
  }
  return `+91${digits}`;
}

function normalizeEventLocation(submittedLocation) {
  if (
    !submittedLocation ||
    typeof submittedLocation !== 'object' ||
    Array.isArray(submittedLocation)
  ) {
    throw new AppError('Please provide the event venue address.', 400);
  }

  const fieldLimits = {
    venueName: 120,
    addressLine: 200,
    locality: 100,
    district: 100,
    state: 100,
  };
  const labels = {
    venueName: 'the venue name',
    addressLine: 'the full event address',
    locality: 'the village, town or locality',
    district: 'the district',
    state: 'the state or union territory',
  };
  const eventLocation = {};

  for (const [field, maxLength] of Object.entries(fieldLimits)) {
    const value = String(submittedLocation[field] || '').trim();
    if (!value) throw new AppError(`Please provide ${labels[field]}.`, 400);
    if (value.length > maxLength) {
      throw new AppError(
        `The ${field} is too long. Please shorten it and try again.`,
        400,
      );
    }
    eventLocation[field] = value;
  }

  if (!INDIAN_STATES_AND_UTS.has(eventLocation.state.toLowerCase())) {
    throw new AppError(
      'Please provide a valid Indian state or union territory.',
      400,
    );
  }

  const pinCode = String(submittedLocation.pinCode || '').trim();
  if (!/^[1-9]\d{5}$/.test(pinCode)) {
    throw new AppError('Please provide a valid 6-digit Indian PIN code.', 400);
  }

  eventLocation.pinCode = pinCode;
  eventLocation.landmark = String(submittedLocation.landmark || '')
    .trim()
    .slice(0, 120);
  eventLocation.country = 'India';
  return eventLocation;
}

async function ensureEventDateIndex() {
  if (!dateIndexPromise) {
    dateIndexPromise = Promise.all([
      Booking.collection.createIndex(
        { eventDateKey: 1 },
        { unique: true, sparse: true, name: 'unique_booking_event_date' },
      ),
      Booking.collection.createIndex(
        { eventDateKeys: 1 },
        { unique: true, sparse: true, name: 'unique_booking_event_dates' },
      ),
    ]).catch(error => {
      dateIndexPromise = null;
      throw error;
    });
  }
  await dateIndexPromise;
}

async function expireTemporaryHolds() {
  const now = new Date();
  await Booking.updateMany(
    {
      paymentStatus: 'pending',
      reservationExpiresAt: { $type: 'date', $lte: now },
    },
    {
      $set: { paymentStatus: 'failed' },
      $unset: {
        eventDateKey: '',
        eventDateKeys: '',
        reservationExpiresAt: '',
      },
    },
  );
}

async function ensureEventDatesAvailable(dateKeysInput) {
  const dateKeys = Array.from(
    new Set(
      (Array.isArray(dateKeysInput) ? dateKeysInput : [dateKeysInput])
        .map(k => String(k || '').trim())
        .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)),
    ),
  );

  if (dateKeys.length === 0) {
    throw new AppError('Please select at least one valid event date.', 400);
  }

  await ensureEventDateIndex();
  await expireTemporaryHolds();

  const now = new Date();
  const legacyRangeClauses = dateKeys.map(key => {
    const dayStart = new Date(`${key}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    return { eventDate: { $gte: dayStart, $lt: dayEnd } };
  });

  const conflicts = await Booking.find({
    paymentStatus: { $nin: ['failed', 'cancelled'] },
    $and: [
      {
        $or: [
          { reservationExpiresAt: { $exists: false } },
          { reservationExpiresAt: null },
          { reservationExpiresAt: { $gt: now } },
        ],
      },
      {
        $or: [
          { eventDateKeys: { $in: dateKeys } },
          { eventDateKey: { $in: dateKeys } },
          ...legacyRangeClauses,
        ],
      },
    ],
  }).select('_id eventDate eventDateKey eventDateKeys');

  if (conflicts.length > 0) {
    const requestedSet = new Set(dateKeys);
    const takenKeys = new Set();

    conflicts.forEach(doc => {
      if (Array.isArray(doc.eventDateKeys) && doc.eventDateKeys.length > 0) {
        doc.eventDateKeys.forEach(k => {
          if (requestedSet.has(k)) takenKeys.add(k);
        });
      }
      if (doc.eventDateKey && requestedSet.has(doc.eventDateKey)) {
        takenKeys.add(doc.eventDateKey);
      }
      if (doc.eventDate) {
        const keyFromDate = new Date(doc.eventDate).toISOString().slice(0, 10);
        if (requestedSet.has(keyFromDate)) takenKeys.add(keyFromDate);
      }
    });

    const formattedTaken = Array.from(takenKeys).sort().map(formatDateKeyShort);
    if (formattedTaken.length === 1) {
      throw new AppError(
        `${formattedTaken[0]} is already reserved. Please choose another date.`,
        409,
      );
    }
    if (formattedTaken.length > 1) {
      throw new AppError(
        `These dates are already reserved: ${formattedTaken.join(', ')}. Please choose available dates.`,
        409,
      );
    }
    throw new AppError(
      'One or more selected event dates are already reserved. Please choose available dates.',
      409,
    );
  }
}

async function ensureEventDateAvailable(eventDateKey) {
  return ensureEventDatesAvailable([eventDateKey]);
}

async function getBookedDateKeys(fromKey = getTodayIndiaKey()) {
  await expireTemporaryHolds();
  const now = new Date();
  const fromDate = new Date(`${fromKey}T00:00:00.000Z`);

  const bookings = await Booking.find({
    paymentStatus: { $nin: ['failed', 'cancelled'] },
    $and: [
      {
        $or: [
          { reservationExpiresAt: { $exists: false } },
          { reservationExpiresAt: null },
          { reservationExpiresAt: { $gt: now } },
        ],
      },
      {
        $or: [
          { eventDateKeys: { $gte: fromKey } },
          { eventDateKey: { $gte: fromKey } },
          { eventDate: { $gte: fromDate } },
        ],
      },
    ],
  })
    .select('eventDate eventDateKey eventDateKeys')
    .lean();

  const bookedSet = new Set();
  bookings.forEach(doc => {
    if (Array.isArray(doc.eventDateKeys) && doc.eventDateKeys.length > 0) {
      doc.eventDateKeys.forEach(k => {
        if (k >= fromKey) bookedSet.add(k);
      });
    } else if (doc.eventDateKey) {
      if (doc.eventDateKey >= fromKey) bookedSet.add(doc.eventDateKey);
    } else if (doc.eventDate) {
      const key = new Date(doc.eventDate).toISOString().slice(0, 10);
      if (key >= fromKey) bookedSet.add(key);
    }
  });

  return Array.from(bookedSet).sort();
}

function formatBookingScheduleSummary(booking) {
  if (
    Array.isArray(booking?.eventSchedule) &&
    booking.eventSchedule.length > 0
  ) {
    return booking.eventSchedule
      .map(item => {
        const shortDate = formatDateKeyShort(item.dateKey || item.date);
        const label = String(item.eventLabel || '').trim();
        const showLabel =
          label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
        return showLabel ? `${shortDate} (${label})` : shortDate;
      })
      .join(', ');
  }

  if (
    Array.isArray(booking?.eventDateKeys) &&
    booking.eventDateKeys.length > 0
  ) {
    return booking.eventDateKeys.map(formatDateKeyShort).join(', ');
  }

  if (booking?.eventDate) {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(new Date(booking.eventDate));
  }

  return 'To be confirmed';
}

function isDuplicateDateError(error) {
  return Boolean(
    error &&
    error.code === 11000 &&
    error.keyPattern &&
    (error.keyPattern.eventDateKey || error.keyPattern.eventDateKeys),
  );
}

module.exports = {
  ADVANCE_PERCENTAGE,
  ONLINE_HOLD_MINUTES,
  MAX_EVENT_DAYS,
  PACKAGE_DAY_RULES,
  roundMoney,
  getPackageDayRule,
  calculateMultiDayPricing,
  calculateAdvance,
  getTodayIndiaKey,
  formatDateKeyShort,
  normalizeEventDate,
  normalizeEventDates,
  normalizeIndianPhone,
  normalizeEventLocation,
  ensureEventDateAvailable,
  ensureEventDatesAvailable,
  ensureEventDateIndex,
  expireTemporaryHolds,
  getBookedDateKeys,
  formatBookingScheduleSummary,
  isDuplicateDateError,
};
