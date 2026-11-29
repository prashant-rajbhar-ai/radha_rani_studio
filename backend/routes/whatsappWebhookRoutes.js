const express = require('express');
const axios = require('axios');

const router = express.Router();

async function sendTemplateMessage(to, templateName) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!to || !token || !phoneNumberId) return;

  await axios.post(
    `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: 'en' },
      },
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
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
    const buttonText =
      message.button?.text || message.interactive?.button_reply?.title || '';
    const textBody = message.text?.body || '';
    const incoming = `${buttonText} ${textBody}`.trim().toLowerCase();

    if (
      incoming.includes('explore wedding packages') ||
      incoming.includes('package') ||
      incoming.includes('price') ||
      incoming.includes('tariff')
    ) {
      await sendTemplateMessage(from, 'wedding_package_details');
    } else {
      await sendTemplateMessage(from, 'customer_welcome');
    }
  } catch (err) {
    console.error('WhatsApp webhook error:', err.response?.data || err.message);
  }
});

module.exports = router;
