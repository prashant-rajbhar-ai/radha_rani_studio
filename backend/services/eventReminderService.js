const axios = require('axios');
const Booking = require('../models/bookingModel');
const User = require('../models/userModel');

const REMINDER_WINDOWS = [
  { daysAhead: 7, flagKey: 'sevenDaysBefore' },
  { daysAhead: 2, flagKey: 'twoDaysBefore' },
  { daysAhead: 1, flagKey: 'oneDayBefore' },
];

function sanitizeTemplateParam(value, fallback = '-') {
  const cleaned = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || fallback;
}

function getIstDateKey(dateInput = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dateInput));
}

function getIstDayStart(dateInput = new Date()) {
  return new Date(`${getIstDateKey(dateInput)}T00:00:00+05:30`);
}

function formatDateInIst(dateInput) {
  if (!dateInput) return 'TBD';
  const raw = String(dateInput).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+05:30`)
    : new Date(dateInput);

  if (Number.isNaN(parsed.getTime())) return 'TBD';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

function normalizePhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function isMeaningfulEventLabel(rawLabel) {
  const label = String(rawLabel || '').trim();
  if (!label) return false;
  return !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
}

function buildVenueText(booking) {
  const loc = booking.eventLocation || {};
  const parts = [loc.venueName, loc.locality, loc.district]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  const unique = [];
  const seen = new Set();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique.join(', ') || 'Venue to be confirmed';
}

/**
 * Extracts any saved event names from `eventSchedule` (Wedding, Haldi, Mehndi,
 * Tilak, Engagement, Birthday, Reception, Mundan, etc.) into single-line
 * Meta-safe strings for WhatsApp reminder templates.
 */
function buildEventDetails(booking) {
  const packageName =
    booking.package?.name || booking.packageName || 'Photography Package';

  const fallbackEventType = String(
    booking.eventType ||
      booking.eventName ||
      booking.eventTitle ||
      booking.clientDetails?.eventType ||
      '',
  ).trim();

  const scheduleEntries = Array.isArray(booking.eventSchedule)
    ? booking.eventSchedule.filter(item => item && (item.date || item.dateKey))
    : [];

  const uniqueLabels = [];
  const seenLabels = new Set();
  const addLabel = raw => {
    const clean = String(raw || '').trim();
    if (!isMeaningfulEventLabel(clean)) return;
    const key = clean.toLowerCase();
    if (!seenLabels.has(key)) {
      seenLabels.add(key);
      uniqueLabels.push(clean);
    }
  };

  let scheduleSummary = '';

  if (scheduleEntries.length > 0) {
    scheduleSummary = scheduleEntries
      .map(item => {
        const dateStr = formatDateInIst(item.dateKey || item.date);
        const label = String(item.eventLabel || '').trim();
        addLabel(label);
        return isMeaningfulEventLabel(label)
          ? `${dateStr} (${label})`
          : dateStr;
      })
      .join(', ');
  } else if (
    Array.isArray(booking.eventDateKeys) &&
    booking.eventDateKeys.length > 0
  ) {
    const datesText = booking.eventDateKeys
      .map(key => formatDateInIst(key))
      .join(', ');
    addLabel(fallbackEventType);
    scheduleSummary = isMeaningfulEventLabel(fallbackEventType)
      ? `${datesText} (${fallbackEventType})`
      : datesText;
  } else {
    const singleDate = formatDateInIst(booking.eventDate);
    addLabel(fallbackEventType);
    scheduleSummary = isMeaningfulEventLabel(fallbackEventType)
      ? `${singleDate} (${fallbackEventType})`
      : singleDate;
  }

  const eventNamesText = uniqueLabels.join(', ');
  const teamEventAndPackage = eventNamesText
    ? `${eventNamesText} - ${packageName}`
    : packageName;

  return {
    scheduleSummary: sanitizeTemplateParam(scheduleSummary, 'TBD'),
    teamEventAndPackage: sanitizeTemplateParam(
      teamEventAndPackage,
      packageName,
    ),
  };
}

async function sendWhatsAppTemplate({ to, templateName, bodyParams }) {
  const whatsappToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const recipient = normalizePhone(to);
  if (!recipient || !whatsappToken || !phoneNumberId) return;

  await axios.post(
    `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
    {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'template',
      template: {
        name: templateName,
        language: { code: 'en' },
        components: [
          {
            type: 'body',
            parameters: bodyParams.map(text => ({
              type: 'text',
              text: sanitizeTemplateParam(text),
            })),
          },
        ],
      },
    },
    {
      headers: {
        Authorization: `Bearer ${whatsappToken}`,
        'Content-Type': 'application/json',
      },
    },
  );
}

async function sendRemindersForWindow(windowConfig) {
  const todayIst = getIstDayStart(new Date());
  const targetStart = new Date(
    todayIst.getTime() + windowConfig.daysAhead * 24 * 60 * 60 * 1000,
  );
  const targetEnd = new Date(targetStart.getTime() + 24 * 60 * 60 * 1000);
  const targetDateKey = getIstDateKey(targetStart);

  const bookings = await Booking.find({
    $or: [
      { eventDateKey: targetDateKey },
      { eventDate: { $gte: targetStart, $lt: targetEnd } },
    ],
    paymentStatus: { $in: ['partially_paid', 'paid'] },
    [`remindersSent.${windowConfig.flagKey}`]: { $ne: true },
  });

  if (bookings.length === 0) return;

  // Include both team members and admins with active accounts and phone numbers
  const staffRecipients = await User.find({
    role: { $in: ['team', 'admin'] },
    active: { $ne: false },
    phoneNumber: { $exists: true, $ne: '' },
  }).select('name phoneNumber role');

  const envAdminPhone = normalizePhone(process.env.ADMIN_WHATSAPP_PHONE);
  const recipientMap = new Map();

  for (const staff of staffRecipients) {
    const normalized = normalizePhone(staff.phoneNumber);
    if (normalized && !recipientMap.has(normalized)) {
      recipientMap.set(normalized, {
        name:
          staff.name ||
          (staff.role === 'admin' ? 'Studio Admin' : 'Team Member'),
        phoneNumber: normalized,
      });
    }
  }

  if (envAdminPhone && !recipientMap.has(envAdminPhone)) {
    recipientMap.set(envAdminPhone, {
      name: 'Studio Admin',
      phoneNumber: envAdminPhone,
    });
  }

  const staffAndAdminList = Array.from(recipientMap.values());

  for (const booking of bookings) {
    const { scheduleSummary, teamEventAndPackage } = buildEventDetails(booking);
    const venueText = buildVenueText(booking);
    const bookingRef = String(booking._id);
    const clientName =
      booking.user?.name || booking.clientDetails?.name || 'Valued Client';
    const customerPhone =
      booking.user?.phoneNumber || booking.clientDetails?.phoneNumber;

    let anySent = false;

    // 1. Customer reminder (7d, 2d, or 1d before event)
    if (customerPhone) {
      try {
        await sendWhatsAppTemplate({
          to: customerPhone,
          templateName: 'booking_event_reminder',
          bodyParams: [clientName, scheduleSummary, venueText, bookingRef],
        });
        anySent = true;
      } catch (err) {
        console.error(
          `Customer reminder failed for booking ${bookingRef}:`,
          err.response?.data || err.message,
        );
      }
    }

    // 2. Team & Admin reminders (7d, 2d, or 1d before event)
    for (const recipient of staffAndAdminList) {
      try {
        await sendWhatsAppTemplate({
          to: recipient.phoneNumber,
          templateName: 'team_event_notification',
          bodyParams: [
            recipient.name,
            clientName,
            scheduleSummary,
            'As scheduled',
            venueText,
            teamEventAndPackage,
            bookingRef,
            'Photography & Videography',
          ],
        });
        anySent = true;
      } catch (err) {
        console.error(
          `Staff/Admin reminder failed (${recipient.phoneNumber}) for booking ${bookingRef}:`,
          err.response?.data || err.message,
        );
      }
    }

    if (anySent) {
      booking.remindersSent = booking.remindersSent || {};
      booking.remindersSent[windowConfig.flagKey] = true;
      await booking.save();
    }
  }
}

async function runScheduledEventReminders() {
  for (const windowConfig of REMINDER_WINDOWS) {
    await sendRemindersForWindow(windowConfig);
  }
}

function startEventReminderScheduler() {
  runScheduledEventReminders().catch(err =>
    console.error('Initial reminder check failed:', err.message),
  );

  setInterval(
    () => {
      runScheduledEventReminders().catch(err =>
        console.error('Scheduled reminder check failed:', err.message),
      );
    },
    60 * 60 * 1000,
  );
}

module.exports = {
  runScheduledEventReminders,
  startEventReminderScheduler,
};
