const express = require('express');
const axios = require('axios');
const Booking = require('../models/bookingModel');
const Package = require('../models/packageModel');

const router = express.Router();

// In-memory conversation state per WhatsApp phone number (resets if server restarts)
const chatSessions = new Map();

function getWhatsAppConfig() {
  return {
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
  };
}

async function postWhatsAppMessage(payload) {
  const { token, phoneNumberId } = getWhatsAppConfig();
  if (!token || !phoneNumberId) return;

  await axios.post(
    `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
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
}

// Free inside 24-hour customer service window (counts toward 1,000 free monthly Service messages)
async function sendInteractiveButtons(to, bodyText, buttons) {
  if (!to) return;

  await postWhatsAppMessage({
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
}

async function sendTextMessage(to, body) {
  if (!to || !body) return;

  await postWhatsAppMessage({
    to,
    type: 'text',
    text: {
      preview_url: true,
      body,
    },
  });
}

function getIstTodayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parseUserEventDate(text) {
  let yyyy;
  let mm;
  let dd;

  // Matches DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = String(text || '').match(
    /\b(\d{2})[-/](\d{2})[-/](\d{4})\b/,
  );
  if (dmyMatch) {
    [, dd, mm, yyyy] = dmyMatch;
  } else {
    // Matches YYYY-MM-DD or YYYY/MM/DD
    const ymdMatch = String(text || '').match(
      /\b(\d{4})[-/](\d{2})[-/](\d{2})\b/,
    );
    if (ymdMatch) {
      [, yyyy, mm, dd] = ymdMatch;
    }
  }

  if (!yyyy || !mm || !dd) return null;

  const yearNum = Number(yyyy);
  const monthNum = Number(mm);
  const dayNum = Number(dd);

  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) return null;

  const checkDate = new Date(Date.UTC(yearNum, monthNum - 1, dayNum));
  if (
    checkDate.getUTCFullYear() !== yearNum ||
    checkDate.getUTCMonth() !== monthNum - 1 ||
    checkDate.getUTCDate() !== dayNum
  ) {
    return null;
  }

  return `${yyyy}-${mm}-${dd}`;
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

function buildBookingUrl(dateKey) {
  const baseUrl = 'https://radharanistudio.in/';
  if (!dateKey) {
    return `${baseUrl}#booking`;
  }
  const params = new URLSearchParams({
    date: dateKey,
    eventDate: formatDmyFromDateKey(dateKey),
  });
  return `${baseUrl}?${params.toString()}#booking`;
}

async function isDateAvailable(dateKey) {
  const dayStart = new Date(`${dateKey}T00:00:00+05:30`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  const existingBooking = await Booking.findOne({
    paymentStatus: { $nin: ['failed', 'cancelled'] },
    $or: [
      { eventDateKey: dateKey },
      { eventDate: { $gte: dayStart, $lt: dayEnd } },
    ],
  }).select('_id eventDateKey paymentStatus');

  return !existingBooking;
}

async function sendPackagesReply(from) {
  let packageLines = [
    '🎉 *Small Events* — Starting at ₹2,000',
    '📸 *Basic Package* — Starting at ₹10,000',
    '🌸 *Standard Package* — Starting at ₹25,000',
    '👑 *Premium Package* — Custom wedding & cinema coverage',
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
      'View full details & book online: https://radharanistudio.in',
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
    const incoming = `${buttonId} ${buttonTitle} ${textBody}`
      .trim()
      .toLowerCase();

    const parsedDateKey = parseUserEventDate(textBody);
    const session = chatSessions.get(from) || {};

    // 1. Check live date availability whenever the customer sends a date (e.g., 12-01-2027)
    if (parsedDateKey) {
      const displayDate = formatDisplayDate(parsedDateKey);

      if (parsedDateKey < getIstTodayKey()) {
        await sendInteractiveButtons(
          from,
          `⚠️ *${displayDate}* is in the past. Please send an upcoming event date in *DD-MM-YYYY* format (for example: *12-01-2027*).`,
          [
            { id: 'BTN_PACKAGES', title: 'Explore Packages' },
            { id: 'BTN_TEAM', title: 'Talk to Our Team' },
          ],
        );
        return;
      }

      const available = await isDateAvailable(parsedDateKey);

      if (available) {
        chatSessions.set(from, {
          ...session,
          selectedDateKey: parsedDateKey,
          awaitingDate: false,
        });

        await sendInteractiveButtons(
          from,
          [
            `✅ *Good news! ${displayDate}* is *available* at *Radha Rani Studio*.`,
            '',
            `Reserve this date directly here:\n${buildBookingUrl(parsedDateKey)}`,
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
            `⚠️ *${displayDate}* is already *booked or reserved*.`,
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

    // 2. Packages button or keyword
    if (
      buttonId === 'BTN_PACKAGES' ||
      incoming.includes('explore packages') ||
      incoming.includes('explore wedding packages') ||
      incoming.includes('package') ||
      incoming.includes('price') ||
      incoming.includes('tariff')
    ) {
      chatSessions.set(from, { ...session, awaitingDate: false });
      await sendPackagesReply(from);
      return;
    }

    // 3. Check Availability button or keyword
    if (
      buttonId === 'BTN_AVAILABILITY' ||
      incoming.includes('check availability') ||
      incoming.includes('availability')
    ) {
      chatSessions.set(from, { ...session, awaitingDate: true });
      await sendTextMessage(
        from,
        '📅 Please reply with your *event date* in *DD-MM-YYYY* format (for example: *12-01-2027*) so I can check live availability in our calendar.',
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
      const dateNote = session.selectedDateKey
        ? ` for *${formatDisplayDate(session.selectedDateKey)}*`
        : '';
      const bookingUrl = buildBookingUrl(session.selectedDateKey);

      await sendInteractiveButtons(
        from,
        [
          `✨ Ready to lock in your event${dateNote}?`,
          '',
          'Complete your package & venue details on *Radha Rani Studio* to confirm your date with an instant WhatsApp receipt:',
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

    // 5. Talk to Our Team button or keyword
    if (
      buttonId === 'BTN_TEAM' ||
      incoming.includes('talk to our team') ||
      incoming.includes('team') ||
      incoming.includes('call')
    ) {
      chatSessions.set(from, { ...session, awaitingDate: false });
      await sendTextMessage(
        from,
        '🙋‍♂️ Our team at *Radha Rani Studio* is happy to assist you! Share your event date, venue/district, and requirements right here, or visit https://radharanistudio.in',
      );
      return;
    }

    // 6. If user was prompted for a date but typed an invalid format
    if (session.awaitingDate) {
      await sendTextMessage(
        from,
        '⚠️ Please enter a valid date in *DD-MM-YYYY* format (for example: *12-01-2027*), or type *Hi* to return to the main menu.',
      );
      return;
    }

    // 7. Default Welcome menu with clean interactive reply buttons
    await sendWelcomeReply(from);
  } catch (err) {
    console.error('WhatsApp webhook error:', err.response?.data || err.message);
  }
});

module.exports = router;
