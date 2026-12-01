const express = require('express');
const axios = require('axios');
const Booking = require('../models/bookingModel');
const Package = require('../models/packageModel');
const WhatsAppMessage = require('../models/whatsappMessageModel');
const { expireTemporaryHolds } = require('../utils/bookingService');
const {
  logWhatsappMessage,
} = require('../controllers/whatsappInboxController');

const router = express.Router();

// In-memory conversation state per WhatsApp phone number (resets if server restarts)
const chatSessions = new Map();
const HUMAN_HANDOFF_MS = 2 * 60 * 60 * 1000;

function getWhatsAppConfig() {
  return {
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
  };
}

async function postWhatsAppMessage(payload) {
  const { token, phoneNumberId, apiVersion } = getWhatsAppConfig();
  if (!token || !phoneNumberId) return '';

  const response = await axios.post(
    `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
    {
      messaging_product: 'whatsapp',
      ...payload,
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
  );

  return response.data?.messages?.[0]?.id || '';
}

// Free inside 24-hour customer service window (counts toward 1,000 free monthly Service messages)
async function sendInteractiveButtons(to, bodyText, buttons) {
  if (!to) return;

  const metaMessageId = await postWhatsAppMessage({
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: bodyText },
      action: {
        buttons: buttons.slice(0, 3).map(btn => ({
          type: 'reply',
          reply: {
            id: btn.id,
            title: String(btn.title).slice(0, 20), // Meta 20-char interactive button limit
          },
        })),
      },
    },
  });

  await logWhatsappMessage({
    waId: to,
    direction: 'outbound',
    senderType: 'bot',
    type: 'interactive',
    body: bodyText,
    metaMessageId,
  }).catch(err =>
    console.error('Failed to log bot interactive reply:', err.message),
  );
}

async function sendTextMessage(to, body) {
  if (!to || !body) return;

  const metaMessageId = await postWhatsAppMessage({
    to,
    type: 'text',
    text: {
      preview_url: true,
      body,
    },
  });

  await logWhatsappMessage({
    waId: to,
    direction: 'outbound',
    senderType: 'bot',
    type: 'text',
    body,
    metaMessageId,
  }).catch(err => console.error('Failed to log bot text reply:', err.message));
}

function getIstTodayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Extracts one or more valid dates (DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, YYYY/MM/DD)
 * from a WhatsApp message, deduplicated and sorted chronologically (up to 7 dates).
 */
function parseUserEventDates(text) {
  const input = String(text || '');
  const found = new Set();

  const validateAndAdd = (yyyy, mm, dd) => {
    const yearNum = Number(yyyy);
    const monthNum = Number(mm);
    const dayNum = Number(dd);
    if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) return;

    const checkDate = new Date(Date.UTC(yearNum, monthNum - 1, dayNum));
    if (
      checkDate.getUTCFullYear() !== yearNum ||
      checkDate.getUTCMonth() !== monthNum - 1 ||
      checkDate.getUTCDate() !== dayNum
    ) {
      return;
    }
    found.add(`${yyyy}-${mm}-${dd}`);
  };

  for (const match of input.matchAll(/\b(\d{2})[-/](\d{2})[-/](\d{4})\b/g)) {
    validateAndAdd(match[3], match[2], match[1]);
  }
  for (const match of input.matchAll(/\b(\d{4})[-/](\d{2})[-/](\d{2})\b/g)) {
    validateAndAdd(match[1], match[2], match[3]);
  }

  return Array.from(found).sort().slice(0, 7);
}

function formatDisplayDate(dateKey) {
  const [yyyy, mm, dd] = dateKey.split('-');
  const dateObj = new Date(`${yyyy}-${mm}-${dd}T00:00:00+05:30`);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dateObj);
}

function formatDmyFromDateKey(dateKey) {
  const [yyyy, mm, dd] = String(dateKey || '').split('-');
  if (!yyyy || !mm || !dd) return '';
  return `${dd}-${mm}-${yyyy}`;
}

function buildBookingUrl(dateKeysInput) {
  const baseUrl = 'https://radharanistudio.in/';
  const dateKeys = (
    Array.isArray(dateKeysInput)
      ? dateKeysInput
      : dateKeysInput
        ? [dateKeysInput]
        : []
  ).filter(Boolean);

  if (!dateKeys.length) {
    return `${baseUrl}#tariffs`;
  }

  const params = new URLSearchParams({
    date: dateKeys[0],
    eventDate: formatDmyFromDateKey(dateKeys[0]),
  });
  if (dateKeys.length > 1) {
    params.set('dates', dateKeys.join(','));
  }
  return `${baseUrl}?${params.toString()}#tariffs`;
}

async function isDateAvailable(dateKey) {
  await expireTemporaryHolds();
  const now = new Date();
  const dayStart = new Date(`${dateKey}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  const existingBooking = await Booking.findOne({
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
          { eventDateKeys: dateKey },
          { eventDateKey: dateKey },
          { eventDate: { $gte: dayStart, $lt: dayEnd } },
        ],
      },
    ],
  }).select('_id eventDateKey eventDateKeys paymentStatus');

  return !existingBooking;
}

async function sendPackagesReply(from) {
  let packageLines = [
    '🎉 *Small Events* — Starting at ₹2,000 (1 Day)',
    '📸 *Basic Package* — Starting at ₹10,000 (1 Day)',
    '🌸 *Standard Package* — Starting at ₹25,000 (Up to 3 Days)',
    '👑 *Premium Package* — Starting at ₹30,000 (Up to 4 Days)',
  ];

  try {
    const dbPackages = await Package.find({ active: { $ne: false } })
      .sort({ price: 1 })
      .limit(5)
      .select('name price');

    if (dbPackages.length > 0) {
      packageLines = dbPackages.map(
        pkg =>
          `• *${pkg.name}* — ₹${Number(pkg.price || 0).toLocaleString('en-IN')}`,
      );
    }
  } catch (_) {
    // Fallback to default package summary if query fails
  }

  await sendInteractiveButtons(
    from,
    [
      '📸 *Radha Rani Studio Packages*',
      '',
      ...packageLines,
      '',
      'Multi-day wedding functions (Haldi, Mehndi, Tilak & Wedding) can be reserved together online: https://radharanistudio.in',
    ].join('\n'),
    [
      { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
      { id: 'BTN_BOOK_NOW', title: 'Book a Date' },
      { id: 'BTN_TEAM', title: 'Talk to Our Team' },
    ],
  );
}

async function sendWelcomeReply(from) {
  await sendInteractiveButtons(
    from,
    [
      '🌸 *Welcome to Radha Rani Studio!* ❤️',
      '',
      'We specialize in wedding photography, cinematography, and capturing your special celebrations.',
      '',
      'Please tap on one of the options below to continue:',
    ].join('\n'),
    [
      { id: 'BTN_PACKAGES', title: 'Explore Packages' },
      { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
      { id: 'BTN_TEAM', title: 'Talk to Our Team' },
    ],
  );
}

// Meta Webhook Verification
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// Incoming WhatsApp Messages & Button Replies
router.post('/', async (req, res) => {
  res.sendStatus(200); // Acknowledge Meta immediately

  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    const message = change?.messages?.[0];
    if (!message) return;

    const from = message.from;
    const contact = change?.contacts?.[0];
    const customerName = contact?.profile?.name || '';
    const buttonId =
      message.interactive?.button_reply?.id ||
      message.interactive?.list_reply?.id ||
      '';
    const buttonTitle =
      message.button?.text ||
      message.interactive?.button_reply?.title ||
      message.interactive?.list_reply?.title ||
      '';
    const textBody = message.text?.body || '';

    // Log every inbound customer message for the Admin WhatsApp Inbox
    const loggedBody =
      textBody ||
      buttonTitle ||
      message.image?.caption ||
      message.video?.caption ||
      message.document?.caption ||
      `[${message.type || 'media'} message]`;

    await logWhatsappMessage({
      waId: from,
      customerName,
      direction: 'inbound',
      senderType: 'customer',
      type: message.type || 'text',
      body: loggedBody,
      metaMessageId: message.id,
      timestamp: message.timestamp
        ? new Date(Number(message.timestamp) * 1000)
        : new Date(),
    }).catch(err =>
      console.error('Failed to log inbound WA message:', err.message),
    );

    const incoming = `${buttonId} ${buttonTitle} ${textBody}`
      .trim()
      .toLowerCase();

    const parsedDateKeys = parseUserEventDates(textBody);
    const session = chatSessions.get(from) || {};

    // Explicit menu trigger always clears human handoff pause
    if (['menu', 'hi', 'hello', 'start'].includes(incoming)) {
      chatSessions.set(from, {
        ...session,
        awaitingDate: false,
        humanHandoffUntil: 0,
      });
      await sendWelcomeReply(from);
      return;
    }

    // 1. Check live date availability whenever the customer sends 1 or more dates
    if (parsedDateKeys.length > 0) {
      const todayKey = getIstTodayKey();
      const pastDates = parsedDateKeys.filter(k => k < todayKey);
      const upcomingDates = parsedDateKeys.filter(k => k >= todayKey);

      if (upcomingDates.length === 0) {
        await sendInteractiveButtons(
          from,
          `⚠️ *${formatDisplayDate(pastDates[0])}* is in the past. Please send upcoming event date(s) in *DD-MM-YYYY* format (for example: *12-01-2027*).`,
          [
            { id: 'BTN_PACKAGES', title: 'Explore Packages' },
            { id: 'BTN_TEAM', title: 'Talk to Our Team' },
          ],
        );
        return;
      }

      const checks = await Promise.all(
        upcomingDates.map(async key => ({
          key,
          display: formatDisplayDate(key),
          available: await isDateAvailable(key),
        })),
      );

      const availableKeys = checks.filter(c => c.available).map(c => c.key);

      if (checks.length === 1) {
        const only = checks[0];
        if (only.available) {
          chatSessions.set(from, {
            ...session,
            selectedDateKeys: [only.key],
            awaitingDate: false,
          });

          await sendInteractiveButtons(
            from,
            [
              `✅ *Good news! ${only.display}* is *available* at *Radha Rani Studio*.`,
              '',
              `Reserve this date directly here:\n${buildBookingUrl([only.key])}`,
            ].join('\n'),
            [
              { id: 'BTN_BOOK_NOW', title: 'Book a Date' },
              { id: 'BTN_PACKAGES', title: 'Explore Packages' },
              { id: 'BTN_TEAM', title: 'Talk to Our Team' },
            ],
          );
        } else {
          chatSessions.set(from, { ...session, awaitingDate: true });

          await sendInteractiveButtons(
            from,
            [
              `⚠️ *${only.display}* is already *booked or reserved*.`,
              '',
              'Reply with another date in *DD-MM-YYYY* format to check availability, or tap below:',
            ].join('\n'),
            [
              { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
              { id: 'BTN_PACKAGES', title: 'Explore Packages' },
              { id: 'BTN_TEAM', title: 'Talk to Our Team' },
            ],
          );
        }
        return;
      }

      // Multi-date availability summary
      const statusLines = checks.map(c =>
        c.available
          ? `✅ *${c.display}* — Available`
          : `⚠️ *${c.display}* — Already Booked`,
      );

      if (availableKeys.length > 0) {
        chatSessions.set(from, {
          ...session,
          selectedDateKeys: availableKeys,
          awaitingDate: false,
        });

        await sendInteractiveButtons(
          from,
          [
            '📅 *Wedding Date Availability Check*',
            '',
            ...statusLines,
            '',
            `Reserve your available date${availableKeys.length > 1 ? 's' : ''} online here:\n${buildBookingUrl(availableKeys)}`,
          ].join('\n'),
          [
            { id: 'BTN_BOOK_NOW', title: 'Book a Date' },
            { id: 'BTN_PACKAGES', title: 'Explore Packages' },
            { id: 'BTN_TEAM', title: 'Talk to Our Team' },
          ],
        );
      } else {
        chatSessions.set(from, { ...session, awaitingDate: true });
        await sendInteractiveButtons(
          from,
          [
            '📅 *Wedding Date Availability Check*',
            '',
            ...statusLines,
            '',
            'Reply with alternative dates in *DD-MM-YYYY* format to check again.',
          ].join('\n'),
          [
            { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
            { id: 'BTN_PACKAGES', title: 'Explore Packages' },
            { id: 'BTN_TEAM', title: 'Talk to Our Team' },
          ],
        );
      }
      return;
    }

    // 2. Packages button or keyword
    if (
      buttonId === 'BTN_PACKAGES' ||
      incoming.includes('explore packages') ||
      incoming.includes('explore wedding packages') ||
      incoming.includes('package') ||
      incoming.includes('price') ||
      incoming.includes('tariff')
    ) {
      chatSessions.set(from, {
        ...session,
        awaitingDate: false,
        humanHandoffUntil: 0,
      });
      await sendPackagesReply(from);
      return;
    }

    // 3. Check Availability button or keyword
    if (
      buttonId === 'BTN_AVAILABILITY' ||
      incoming.includes('check availability') ||
      incoming.includes('availability')
    ) {
      chatSessions.set(from, {
        ...session,
        awaitingDate: true,
        humanHandoffUntil: 0,
      });
      await sendTextMessage(
        from,
        '📅 Please reply with your *event date(s)* in *DD-MM-YYYY* format (for example: *12-01-2027* or *10-01-2027, 11-01-2027, 12-01-2027*) so I can check live availability in our calendar.',
      );
      return;
    }

    // 4. Book a Date button or keyword
    if (
      buttonId === 'BTN_BOOK_NOW' ||
      incoming.includes('book a date') ||
      incoming.includes('book now') ||
      incoming.includes('booking')
    ) {
      const savedKeys = Array.isArray(session.selectedDateKeys)
        ? session.selectedDateKeys
        : [];
      const dateNote = savedKeys.length
        ? ` for *${savedKeys.map(formatDisplayDate).join(', ')}*`
        : '';
      const bookingUrl = buildBookingUrl(savedKeys);

      await sendInteractiveButtons(
        from,
        [
          `✨ Ready to lock in your event${dateNote}?`,
          '',
          'Complete your package & venue details on *Radha Rani Studio* to confirm your dates with an instant WhatsApp receipt:',
          bookingUrl,
        ].join('\n'),
        [
          { id: 'BTN_PACKAGES', title: 'Explore Packages' },
          { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
          { id: 'BTN_TEAM', title: 'Talk to Our Team' },
        ],
      );
      return;
    }

    // 5. Talk to Our Team button or keyword (pauses auto-welcome so admin can chat freely)
    if (
      buttonId === 'BTN_TEAM' ||
      incoming.includes('talk to our team') ||
      incoming.includes('team') ||
      incoming.includes('call')
    ) {
      chatSessions.set(from, {
        ...session,
        awaitingDate: false,
        humanHandoffUntil: Date.now() + HUMAN_HANDOFF_MS,
      });
      await sendTextMessage(
        from,
        '🙋‍♂️ Our team at *Radha Rani Studio* is happy to assist you! Share your event dates, venue/district, and requirements right here, or visit https://radharanistudio.in',
      );
      return;
    }

    // 6. If user was prompted for a date but typed an invalid format
    if (session.awaitingDate) {
      await sendTextMessage(
        from,
        '⚠️ Please enter valid date(s) in *DD-MM-YYYY* format (for example: *12-01-2027* or *10-01-2027, 11-01-2027*), or type *Hi* to return to the main menu.',
      );
      return;
    }

    // Pause auto-welcome if customer asked for the team OR admin replied within the last 2 hours
    const cleanWaId = String(from || '').replace(/\D/g, '');
    const recentAdminReply = await WhatsAppMessage.exists({
      waId: cleanWaId,
      direction: 'outbound',
      senderType: 'admin',
      timestamp: { $gte: new Date(Date.now() - HUMAN_HANDOFF_MS) },
    });
    if (
      (session.humanHandoffUntil && session.humanHandoffUntil > Date.now()) ||
      recentAdminReply
    ) {
      return;
    }

    // 7. Default Welcome menu with clean interactive reply buttons
    await sendWelcomeReply(from);
  } catch (err) {
    console.error('WhatsApp webhook error:', err.response?.data || err.message);
  }
});

module.exports = router;
