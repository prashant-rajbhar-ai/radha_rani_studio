const express = require('express');
const axios = require('axios');

const router = express.Router();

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
async function sendInteractiveButtons(to, bodyText, buttons, headerText = '') {
  if (!to) return;

  const interactive = {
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
  };

  if (headerText) {
    interactive.header = {
      type: 'text',
      text: String(headerText).slice(0, 60),
    };
  }

  await postWhatsAppMessage({
    to,
    type: 'interactive',
    interactive,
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

    if (
      buttonId === 'BTN_PACKAGES' ||
      incoming.includes('explore packages') ||
      incoming.includes('explore wedding packages') ||
      incoming.includes('package') ||
      incoming.includes('price') ||
      incoming.includes('tariff')
    ) {
      await sendInteractiveButtons(
        from,
        [
          '*Our Photography & Cinematography Packages*',
          '',
          '🎉 *Small Events* — Starting at ₹2,000',
          '📸 *Basic Package* — Starting at ₹10,000',
          '🌸 *Standard Package* — Starting at ₹25,000',
          '👑 *Premium Package* — Custom wedding & cinema coverage',
          '',
          'Full details & booking: https://radharanistudio.in',
        ].join('\n'),
        [
          { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
          { id: 'BTN_BOOK_NOW', title: 'Book a Date' },
          { id: 'BTN_TEAM', title: 'Talk to Our Team' },
        ],
        'Radha Rani Studio Packages',
      );
    } else if (
      buttonId === 'BTN_AVAILABILITY' ||
      incoming.includes('check availability') ||
      incoming.includes('availability')
    ) {
      await sendTextMessage(
        from,
        '📅 Please reply with your *event date* in *DD-MM-YYYY* format (for example: *15-12-2026*) and your *city/venue* so our team can confirm date availability for you.',
      );
    } else if (
      buttonId === 'BTN_BOOK_NOW' ||
      incoming.includes('book a date') ||
      incoming.includes('book')
    ) {
      await sendTextMessage(
        from,
        '✨ You can check live dates and reserve your booking directly on *Radha Rani Studio* here:\nhttps://radharanistudio.in\n\nOr reply with your *event date (DD-MM-YYYY)* and *preferred package* and we will assist you.',
      );
    } else if (
      buttonId === 'BTN_TEAM' ||
      incoming.includes('talk to our team') ||
      incoming.includes('team') ||
      incoming.includes('call')
    ) {
      await sendTextMessage(
        from,
        '🙋‍♂️ Our team at *Radha Rani Studio* is happy to help! Share your event date, location, and questions right here, or visit https://radharanistudio.in',
      );
    } else {
      await sendInteractiveButtons(
        from,
        [
          '🌸 *Welcome to Radha Rani Studio!* ❤️',
          '',
          'We specialize in wedding photography, cinematography, and capturing your special celebrations.',
          '',
          'Tap an option below to continue:',
        ].join('\n'),
        [
          { id: 'BTN_PACKAGES', title: 'Explore Packages' },
          { id: 'BTN_AVAILABILITY', title: 'Check Availability' },
          { id: 'BTN_TEAM', title: 'Talk to Our Team' },
        ],
        'Radha Rani Studio',
      );
    }
  } catch (err) {
    console.error('WhatsApp webhook error:', err.response?.data || err.message);
  }
});

module.exports = router;
