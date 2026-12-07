const express = require('express');
const axios = require('axios');
const { AsyncLocalStorage } = require('async_hooks');
const Booking = require('../models/bookingModel');
const Package = require('../models/packageModel');
const WhatsAppMessage = require('../models/whatsappMessageModel');
const { expireTemporaryHolds } = require('../utils/bookingService');
const {
  logWhatsappMessage,
} = require('../controllers/whatsappInboxController');
const { downloadAndStoreWhatsAppMedia } = require('../utils/whatsappR2Media');

const router = express.Router();
const waRequestContext = new AsyncLocalStorage();

// In-memory conversation state per WhatsApp phone number (resets if server restarts)
const chatSessions = new Map();
const HUMAN_HANDOFF_MS = 2 * 60 * 60 * 1000;

const WELCOME_AND_LANGUAGE_PROMPT = [
  '🌸 *Welcome to Radha Rani Studio!* ❤️',
  '🌸 *राधा रानी स्टूडियो में आपका स्वागत है!* ❤️',
  '',
  'We specialize in wedding photography, cinematography, and capturing your special celebrations.',
  'हम वेडिंग फोटोग्राफी और सिनेमैटोग्राफी के माध्यम से आपके खास पलों को संजोते हैं।',
  '',
  'Please select your preferred language:',
  'कृपया अपनी भाषा चुनें:',
].join('\n');

const COPY = {
  en: {
    menuBody: [
      '✅ Language set to *English*.',
      '',
      'How can *Radha Rani Studio* help you today? Tap an option below:',
    ].join('\n'),
    btnPackages: 'Explore Packages',
    btnAvailability: 'Check Availability',
    btnBookNow: 'Book a Date',
    btnTeam: 'Talk to Our Team',
    websiteCtaBody:
      'Explore our photo & video galleries or book directly online:',
    websiteCtaButton: 'Visit our website',
    packagesHeader: '📸 *Radha Rani Studio Packages*',
    packagesFooter:
      'Multi-day wedding functions (Haldi, Mehndi, Tilak & Wedding) can be reserved together online: https://radharanistudio.in',
    defaultPackages: [
      'Our current photography packages and prices are available on our website: https://radharanistudio.in/#tariffs',
    ],
    askDates:
      '📅 Please reply with your *event date(s)* in *DD-MM-YYYY* format (for example: *12-01-2027* or *10-01-2027, 11-01-2027, 12-01-2027*) so I can check live availability in our calendar.',
    pastDate: dateLabel =>
      `⚠️ *${dateLabel}* is in the past. Please send upcoming event date(s) in *DD-MM-YYYY* format (for example: *12-01-2027*).`,
    singleAvailable: (dateLabel, url) =>
      [
        `✅ *Good news! ${dateLabel}* is *available* at *Radha Rani Studio*.`,
        '',
        `Reserve this date directly here:\n${url}`,
      ].join('\n'),
    singleBooked: dateLabel =>
      [
        `⚠️ *${dateLabel}* is already *booked or reserved*.`,
        '',
        'Reply with another date in *DD-MM-YYYY* format to check availability, or tap below:',
      ].join('\n'),
    multiHeader: '📅 *Wedding Date Availability Check*',
    multiAvailableLine: dateLabel => `✅ *${dateLabel}* — Available`,
    multiBookedLine: dateLabel => `⚠️ *${dateLabel}* — Already Booked`,
    multiReserveSuffix: (plural, url) =>
      `Reserve your available date${plural ? 's' : ''} online here:\n${url}`,
    multiNoneAvailableSuffix:
      'Reply with alternative dates in *DD-MM-YYYY* format to check again.',
    bookNowBody: (dateNote, url) =>
      [
        `✨ Ready to lock in your event${dateNote}?`,
        '',
        'Complete your package & venue details on *Radha Rani Studio* to confirm your dates with an instant WhatsApp receipt:',
        url,
      ].join('\n'),
    teamReply:
      '🙋‍♂️ Our team at *Radha Rani Studio* is happy to assist you! Share your event dates, venue/district, and requirements right here, or visit https://radharanistudio.in',
    invalidDate:
      '⚠️ Please enter valid date(s) in *DD-MM-YYYY* format (for example: *12-01-2027* or *10-01-2027, 11-01-2027*), or type *Menu* to return to the options.',
  },
  hi: {
    menuBody: [
      '✅ भाषा *हिन्दी* चुन ली गई है।',
      '',
      '*राधा रानी स्टूडियो* आपकी क्या सहायता कर सकता है? नीचे दिए विकल्पों में से चुनें:',
    ].join('\n'),
    btnPackages: 'पैकेज देखें',
    btnAvailability: 'तारीख जांचें',
    btnBookNow: 'तारीख बुक करें',
    btnTeam: 'टीम से बात करें',
    websiteCtaBody: 'हमारी फोटो व वीडियो गैलरी देखने और ऑनलाइन बुकिंग के लिए:',
    websiteCtaButton: 'वेबसाइट देखें',
    packagesHeader: '📸 *राधा रानी स्टूडियो पैकेज*',
    packagesFooter:
      'कई दिनों के शादी समारोह (हल्दी, मेहंदी, तिलक और शादी) एक साथ ऑनलाइन बुक किए जा सकते हैं: https://radharanistudio.in',
    defaultPackages: [
      'हमारे वर्तमान फोटोग्राफी पैकेज और कीमतें वेबसाइट पर देखें: https://radharanistudio.in/#tariffs',
    ],
    askDates:
      '📅 कृपया अपनी *कार्यक्रम की तारीख (DD-MM-YYYY)* लिखकर भेजें (उदाहरण: *12-01-2027* या *10-01-2027, 11-01-2027*), ताकि हम कैलेंडर में उपलब्धता जांच सकें।',
    pastDate: dateLabel =>
      `⚠️ *${dateLabel}* बीती हुई तारीख है। कृपया आने वाली तारीख *DD-MM-YYYY* फ़ॉर्मेट में भेजें (उदाहरण: *12-01-2027*)।`,
    singleAvailable: (dateLabel, url) =>
      [
        `✅ *खुशखबरी! ${dateLabel}* को *राधा रानी स्टूडियो* की बुकिंग के लिए तारीख *उपलब्ध* है।`,
        '',
        `यहाँ से सीधे तारीख बुक करें:\n${url}`,
      ].join('\n'),
    singleBooked: dateLabel =>
      [
        `⚠️ *${dateLabel}* पहले से *बुक या आरक्षित* है।`,
        '',
        'उपलब्धता जांचने के लिए दूसरी तारीख *DD-MM-YYYY* फ़ॉर्मेट में भेजें या नीचे दिए विकल्प चुनें:',
      ].join('\n'),
    multiHeader: '📅 *शादी की तारीखों की उपलब्धता*',
    multiAvailableLine: dateLabel => `✅ *${dateLabel}* — उपलब्ध`,
    multiBookedLine: dateLabel => `⚠️ *${dateLabel}* — पहले से बुक`,
    multiReserveSuffix: (_plural, url) =>
      `उपलब्ध तारीखें यहाँ ऑनलाइन बुक करें:\n${url}`,
    multiNoneAvailableSuffix:
      'दोबारा जांचने के लिए *DD-MM-YYYY* फ़ॉर्मेट में अन्य तारीखें भेजें।',
    bookNowBody: (dateNote, url) =>
      [
        `✨ क्या आप अपना कार्यक्रम${dateNote} पक्का करना चाहते हैं?`,
        '',
        'तुरंत WhatsApp रसीद के साथ बुकिंग पक्की करने के लिए *Radha Rani Studio* पर पैकेज और वेन्यू की जानकारी भरें:',
        url,
      ].join('\n'),
    teamReply:
      '🙋‍♂️ *राधा रानी स्टूडियो* की टीम आपकी सहायता के लिए तैयार है! कृपया अपनी तारीख, वेन्यू/ज़िला और ज़रूरत यहाँ लिखकर भेजें, या वेबसाइट देखें: https://radharanistudio.in',
    invalidDate:
      '⚠️ कृपया सही तारीख *DD-MM-YYYY* फ़ॉर्मेट में लिखें (उदाहरण: *12-01-2027* या *10-01-2027, 11-01-2027*), या विकल्प देखने के लिए *Menu* लिखें।',
  },
};

function getWhatsAppConfig() {
  const store = waRequestContext.getStore();
  return {
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: store?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID,
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
  };
}

function parseExplicitLanguageSwitch(buttonId, text) {
  if (buttonId === 'LANG_HI') return 'hi';
  if (buttonId === 'LANG_EN') return 'en';

  const clean = String(text || '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (clean === 'hindi' || clean === 'हिन्दी' || clean === 'हिंदी') {
    return 'hi';
  }
  if (clean === 'english' || clean === 'अंग्रेजी' || clean === 'अंग्रेज़ी') {
    return 'en';
  }
  return null;
}

async function getUserLanguage(waId, session) {
  if (session?.lang === 'hi' || session?.lang === 'en') {
    return session.lang;
  }
  try {
    const latestLangMsg = await WhatsAppMessage.findOne({
      waId,
      type: 'language_pref',
    })
      .sort({ timestamp: -1 })
      .select('body')
      .lean();
    if (latestLangMsg?.body?.includes('[lang:hi]')) return 'hi';
    if (latestLangMsg?.body?.includes('[lang:en]')) return 'en';
  } catch (_) {
    // Return null so user gets the language prompt
  }
  return null;
}

async function setUserLanguage(waId, session, lang) {
  const normalized = lang === 'hi' ? 'hi' : 'en';
  chatSessions.set(waId, { ...session, lang: normalized });
  await logWhatsappMessage({
    waId,
    direction: 'outbound',
    senderType: 'bot',
    type: 'language_pref',
    body: normalized === 'hi' ? '[lang:hi]' : '[lang:en]',
    timestamp: new Date(),
  }).catch(err => console.error('Failed to log WA language:', err.message));
  return normalized;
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

async function sendWebsiteCtaButton(to, lang = 'en') {
  if (!to) return;

  const t = COPY[lang] || COPY.en;
  const websiteUrl = 'https://radharanistudio.in';

  const metaMessageId = await postWhatsAppMessage({
    to,
    type: 'interactive',
    interactive: {
      type: 'cta_url',
      body: { text: t.websiteCtaBody },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: String(t.websiteCtaButton).slice(0, 20),
          url: websiteUrl,
        },
      },
    },
  });

  await logWhatsappMessage({
    waId: to,
    direction: 'outbound',
    senderType: 'bot',
    type: 'interactive',
    body: `${t.websiteCtaBody} (${t.websiteCtaButton}: ${websiteUrl})`,
    metaMessageId,
  }).catch(err =>
    console.error('Failed to log bot CTA URL reply:', err.message),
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

function formatDisplayDate(dateKey, lang = 'en') {
  const [yyyy, mm, dd] = dateKey.split('-');
  const dateObj = new Date(`${yyyy}-${mm}-${dd}T00:00:00+05:30`);
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-GB', {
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
    bookingStatus: { $ne: 'cancelled' },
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

async function sendWelcomeWithLanguageButtons(from) {
  await sendInteractiveButtons(from, WELCOME_AND_LANGUAGE_PROMPT, [
    { id: 'LANG_EN', title: 'English' },
    { id: 'LANG_HI', title: 'हिन्दी' },
  ]);
}

async function sendActionMenu(from, lang = 'en') {
  const t = COPY[lang] || COPY.en;
  await sendInteractiveButtons(from, t.menuBody, [
    { id: 'BTN_PACKAGES', title: t.btnPackages },
    { id: 'BTN_AVAILABILITY', title: t.btnAvailability },
    { id: 'BTN_TEAM', title: t.btnTeam },
  ]);
  await sendWebsiteCtaButton(from, lang);
}

async function sendPackagesReply(from, lang = 'en') {
  const t = COPY[lang] || COPY.en;
  let packageLines = t.defaultPackages;

  try {
    const dbPackages = await Package.find({ active: { $ne: false } })
      .sort({ displayOrder: 1, price: 1 })
      .limit(8)
      .select('name displayTitle price includedDays maxDays');

    if (dbPackages.length > 0) {
      packageLines = dbPackages.map(pkg => {
        const displayName = pkg.displayTitle || pkg.name;
        const maxDays = Number(pkg.maxDays || 1);
        const dayLabel =
          maxDays === 1 ? '1 event day' : `up to ${maxDays} event days`;
        return `• *${displayName}* — ₹${Number(pkg.price || 0).toLocaleString('en-IN')} (${dayLabel})`;
      });
    }
  } catch (_) {
    // Fallback to default package summary if query fails
  }

  await sendInteractiveButtons(
    from,
    [t.packagesHeader, '', ...packageLines, '', t.packagesFooter].join('\n'),
    [
      { id: 'BTN_AVAILABILITY', title: t.btnAvailability },
      { id: 'BTN_BOOK_NOW', title: t.btnBookNow },
      { id: 'BTN_TEAM', title: t.btnTeam },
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

  const entry = req.body?.entry?.[0];
  const change = entry?.changes?.[0]?.value;
  const inboundPhoneNumberId =
    change?.metadata?.phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;

  await waRequestContext.run(
    { phoneNumberId: inboundPhoneNumberId },
    async () => {
      try {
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

        const savedInbound = await logWhatsappMessage({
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
        }).catch(err => {
          console.error('Failed to log inbound WA message:', err.message);
          return null;
        });

        if (
          savedInbound &&
          ['image', 'video', 'document', 'audio'].includes(message.type)
        ) {
          const { token, apiVersion } = getWhatsAppConfig();
          downloadAndStoreWhatsAppMedia({
            message,
            waId: from,
            token,
            apiVersion,
          })
            .then(async mediaInfo => {
              if (!mediaInfo) return;
              await WhatsAppMessage.updateOne(
                { _id: savedInbound._id },
                {
                  $set: {
                    mediaId: mediaInfo.mediaId,
                    mediaKey: mediaInfo.mediaKey,
                    mediaUrl: mediaInfo.mediaUrl,
                    mediaMimeType: mediaInfo.mediaMimeType,
                    mediaSizeBytes: mediaInfo.mediaSizeBytes,
                  },
                },
              );
            })
            .catch(err =>
              console.error(
                'Failed to store WhatsApp media in R2:',
                err.message,
              ),
            );
        }

        const incoming = `${buttonId} ${buttonTitle} ${textBody}`
          .trim()
          .toLowerCase();

        const parsedDateKeys = parseUserEventDates(textBody);
        const prevSession = chatSessions.get(from) || {};
        let lang = await getUserLanguage(from, prevSession);
        let session = { ...prevSession, lang };

        // 0a. User tapped English / हिन्दी button or explicitly typed "english" / "hindi"
        const requestedLang = parseExplicitLanguageSwitch(buttonId, textBody);
        if (requestedLang && parsedDateKeys.length === 0) {
          lang = await setUserLanguage(from, session, requestedLang);
          session = {
            ...session,
            lang,
            awaitingDate: false,
            humanHandoffUntil: 0,
          };
          chatSessions.set(from, session);
          await sendActionMenu(from, lang);
          return;
        }

        // 0b. Greetings or language change always show Welcome + English/हिन्दी buttons first
        if (
          [
            'hi',
            'hello',
            'hey',
            'start',
            'namaste',
            'नमस्ते',
            'language',
            'change language',
            'भाषा',
            'भाषा बदलें',
          ].includes(incoming)
        ) {
          chatSessions.set(from, {
            ...session,
            awaitingDate: false,
            humanHandoffUntil: 0,
          });
          await sendWelcomeWithLanguageButtons(from);
          return;
        }

        // Pause auto-prompt if customer asked for the team OR admin replied within the last 2 hours
        const cleanWaId = String(from || '').replace(/\D/g, '');
        const recentAdminReply = await WhatsAppMessage.exists({
          waId: cleanWaId,
          direction: 'outbound',
          senderType: 'admin',
          timestamp: { $gte: new Date(Date.now() - HUMAN_HANDOFF_MS) },
        });
        const isHumanHandoffActive =
          (session.humanHandoffUntil &&
            session.humanHandoffUntil > Date.now()) ||
          Boolean(recentAdminReply);

        // 0c. First-time user who hasn't selected a language yet -> ask language first
        if (!lang) {
          if (isHumanHandoffActive) return;
          await sendWelcomeWithLanguageButtons(from);
          return;
        }

        const t = COPY[lang];

        // Menu shortcut shows options in their chosen language
        if (['menu', 'मेनू'].includes(incoming)) {
          chatSessions.set(from, {
            ...session,
            awaitingDate: false,
            humanHandoffUntil: 0,
          });
          await sendActionMenu(from, lang);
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
              t.pastDate(formatDisplayDate(pastDates[0], lang)),
              [
                { id: 'BTN_PACKAGES', title: t.btnPackages },
                { id: 'BTN_TEAM', title: t.btnTeam },
              ],
            );
            return;
          }

          const checks = await Promise.all(
            upcomingDates.map(async key => ({
              key,
              display: formatDisplayDate(key, lang),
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
                t.singleAvailable(only.display, buildBookingUrl([only.key])),
                [
                  { id: 'BTN_BOOK_NOW', title: t.btnBookNow },
                  { id: 'BTN_PACKAGES', title: t.btnPackages },
                  { id: 'BTN_TEAM', title: t.btnTeam },
                ],
              );
            } else {
              chatSessions.set(from, { ...session, awaitingDate: true });

              await sendInteractiveButtons(from, t.singleBooked(only.display), [
                { id: 'BTN_AVAILABILITY', title: t.btnAvailability },
                { id: 'BTN_PACKAGES', title: t.btnPackages },
                { id: 'BTN_TEAM', title: t.btnTeam },
              ]);
            }
            return;
          }

          const statusLines = checks.map(c =>
            c.available
              ? t.multiAvailableLine(c.display)
              : t.multiBookedLine(c.display),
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
                t.multiHeader,
                '',
                ...statusLines,
                '',
                t.multiReserveSuffix(
                  availableKeys.length > 1,
                  buildBookingUrl(availableKeys),
                ),
              ].join('\n'),
              [
                { id: 'BTN_BOOK_NOW', title: t.btnBookNow },
                { id: 'BTN_PACKAGES', title: t.btnPackages },
                { id: 'BTN_TEAM', title: t.btnTeam },
              ],
            );
          } else {
            chatSessions.set(from, { ...session, awaitingDate: true });
            await sendInteractiveButtons(
              from,
              [
                t.multiHeader,
                '',
                ...statusLines,
                '',
                t.multiNoneAvailableSuffix,
              ].join('\n'),
              [
                { id: 'BTN_AVAILABILITY', title: t.btnAvailability },
                { id: 'BTN_PACKAGES', title: t.btnPackages },
                { id: 'BTN_TEAM', title: t.btnTeam },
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
          incoming.includes('पैकेज') ||
          incoming.includes('package') ||
          incoming.includes('price') ||
          incoming.includes('tariff')
        ) {
          chatSessions.set(from, {
            ...session,
            awaitingDate: false,
            humanHandoffUntil: 0,
          });
          await sendPackagesReply(from, lang);
          return;
        }

        // 3. Check Availability button or keyword
        if (
          buttonId === 'BTN_AVAILABILITY' ||
          incoming.includes('check availability') ||
          incoming.includes('availability') ||
          incoming.includes('तारीख जांचें') ||
          incoming.includes('उपलब्धता')
        ) {
          chatSessions.set(from, {
            ...session,
            awaitingDate: true,
            humanHandoffUntil: 0,
          });
          await sendTextMessage(from, t.askDates);
          return;
        }

        // 4. Book a Date button or keyword
        if (
          buttonId === 'BTN_BOOK_NOW' ||
          incoming.includes('book a date') ||
          incoming.includes('book now') ||
          incoming.includes('booking') ||
          incoming.includes('तारीख बुक करें') ||
          incoming.includes('बुक')
        ) {
          const savedKeys = Array.isArray(session.selectedDateKeys)
            ? session.selectedDateKeys
            : [];
          const dateNote = savedKeys.length
            ? ` (${savedKeys.map(k => formatDisplayDate(k, lang)).join(', ')})`
            : '';
          const bookingUrl = buildBookingUrl(savedKeys);

          await sendInteractiveButtons(
            from,
            t.bookNowBody(dateNote, bookingUrl),
            [
              { id: 'BTN_PACKAGES', title: t.btnPackages },
              { id: 'BTN_AVAILABILITY', title: t.btnAvailability },
              { id: 'BTN_TEAM', title: t.btnTeam },
            ],
          );
          return;
        }

        // 5. Talk to Our Team button or keyword (pauses auto-welcome so admin can chat freely)
        if (
          buttonId === 'BTN_TEAM' ||
          incoming.includes('talk to our team') ||
          incoming.includes('टीम') ||
          incoming.includes('team') ||
          incoming.includes('call')
        ) {
          chatSessions.set(from, {
            ...session,
            awaitingDate: false,
            humanHandoffUntil: Date.now() + HUMAN_HANDOFF_MS,
          });
          await sendTextMessage(from, t.teamReply);
          return;
        }

        // 6. If user was prompted for a date but typed an invalid format
        if (session.awaitingDate) {
          await sendTextMessage(from, t.invalidDate);
          return;
        }

        if (isHumanHandoffActive) {
          return;
        }

        // 7. Default fallback menu in the user's chosen language
        await sendActionMenu(from, lang);
      } catch (err) {
        console.error(
          'WhatsApp webhook error:',
          err.response?.data || err.message,
        );
      }
    },
  );
});

module.exports = router;
