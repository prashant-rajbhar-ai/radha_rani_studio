const WhatsAppMessage = require('../models/whatsappMessageModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');

const GRAPH_VERSION = process.env.WHATSAPP_API_VERSION || 'v27.0';
const PHONE_NUMBER_ID =
  process.env.WHATSAPP_PHONE_NUMBER_ID || '1453005081234417';
const WINDOW_MS = 24 * 60 * 60 * 1000;

function normalizeWaId(raw = '') {
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Reusable logger for whatsappWebhookRoutes.js.
 * Deduplicates Meta webhook retries automatically using metaMessageId.
 */
async function logWhatsappMessage({
  waId,
  customerName = '',
  direction = 'inbound',
  senderType = direction === 'inbound' ? 'customer' : 'bot',
  type = 'text',
  body = '',
  mediaId = '',
  mediaKey = '',
  mediaUrl = '',
  mediaMimeType = '',
  mediaSizeBytes = 0,
  metaMessageId = '',
  timestamp = new Date(),
}) {
  const cleanWaId = normalizeWaId(waId);
  const cleanBody = String(body || '').trim();
  if (!cleanWaId || !cleanBody) return null;

  const doc = {
    waId: cleanWaId,
    customerName: String(customerName || '')
      .trim()
      .slice(0, 120),
    direction,
    senderType,
    type: String(type || 'text'),
    body: cleanBody.slice(0, 4096),
    mediaId: String(mediaId || '').trim(),
    mediaKey: String(mediaKey || '').trim(),
    mediaUrl: String(mediaUrl || '').trim(),
    mediaMimeType: String(mediaMimeType || '').trim(),
    mediaSizeBytes: Number(mediaSizeBytes) || 0,
    readByAdmin: direction === 'outbound',
    timestamp: timestamp instanceof Date ? timestamp : new Date(timestamp),
  };

  if (metaMessageId) {
    doc.metaMessageId = String(metaMessageId).trim();
    return WhatsAppMessage.findOneAndUpdate(
      { metaMessageId: doc.metaMessageId },
      { $setOnInsert: doc },
      { upsert: true, new: true },
    );
  }

  return WhatsAppMessage.create(doc);
}

exports.logWhatsappMessage = logWhatsappMessage;

// GET /api/v1/whatsapp/admin/conversations
exports.getConversations = catchAsync(async (req, res) => {
  const conversations = await WhatsAppMessage.aggregate([
    { $sort: { timestamp: -1 } },
    {
      $group: {
        _id: '$waId',
        waId: { $first: '$waId' },
        customerName: {
          $max: {
            $cond: [
              { $gt: [{ $strLenCP: { $ifNull: ['$customerName', ''] } }, 0] },
              '$customerName',
              '',
            ],
          },
        },
        lastMessage: { $first: '$body' },
        lastDirection: { $first: '$direction' },
        lastSenderType: { $first: '$senderType' },
        lastMessageAt: { $first: '$timestamp' },
        lastInboundAt: {
          $max: {
            $cond: [{ $eq: ['$direction', 'inbound'] }, '$timestamp', null],
          },
        },
        unreadCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$direction', 'inbound'] },
                  { $eq: ['$readByAdmin', false] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
    { $sort: { lastMessageAt: -1 } },
    { $limit: 100 },
  ]);

  const now = Date.now();
  const formatted = conversations.map(item => {
    const lastInboundMs = item.lastInboundAt
      ? new Date(item.lastInboundAt).getTime()
      : 0;
    const windowExpiresAt = lastInboundMs ? lastInboundMs + WINDOW_MS : 0;
    return {
      waId: item.waId,
      customerName: item.customerName || `+${item.waId}`,
      lastMessage: item.lastMessage,
      lastDirection: item.lastDirection,
      lastSenderType: item.lastSenderType,
      lastMessageAt: item.lastMessageAt,
      lastInboundAt: item.lastInboundAt,
      unreadCount: item.unreadCount || 0,
      canReplyFreeform: Boolean(windowExpiresAt && windowExpiresAt > now),
      windowExpiresAt: windowExpiresAt ? new Date(windowExpiresAt) : null,
    };
  });

  const totalUnread = formatted.reduce(
    (sum, conv) => sum + (conv.unreadCount || 0),
    0,
  );

  res.status(200).json({
    status: 'success',
    results: formatted.length,
    totalUnread,
    data: { conversations: formatted },
  });
});

// GET /api/v1/whatsapp/admin/conversations/:waId/messages
// GET /api/v1/whatsapp/admin/conversations/:waId/messages
exports.getConversationMessages = catchAsync(async (req, res, next) => {
  const waId = normalizeWaId(req.params.waId);
  if (!waId) {
    return next(new AppError('Please provide a valid WhatsApp number.', 400));
  }

  await WhatsAppMessage.updateMany(
    { waId, direction: 'inbound', readByAdmin: false },
    { $set: { readByAdmin: true } },
  );

  // Fetch the latest 200 messages first, then reverse to chronological order
  const latestMessages = await WhatsAppMessage.find({ waId })
    .sort({ timestamp: -1, _id: -1 })
    .limit(200)
    .lean();

  const messages = latestMessages.reverse();

  const lastInbound = [...messages]
    .reverse()
    .find(msg => msg.direction === 'inbound');
  const lastInboundAt = lastInbound ? lastInbound.timestamp : null;
  const windowExpiresAt = lastInboundAt
    ? new Date(new Date(lastInboundAt).getTime() + WINDOW_MS)
    : null;
  const canReplyFreeform = Boolean(
    windowExpiresAt && windowExpiresAt.getTime() > Date.now(),
  );

  res.status(200).json({
    status: 'success',
    results: messages.length,
    data: {
      waId,
      canReplyFreeform,
      lastInboundAt,
      windowExpiresAt,
      messages,
    },
  });
});

// POST /api/v1/whatsapp/admin/conversations/:waId/reply
exports.sendAdminReply = catchAsync(async (req, res, next) => {
  const waId = normalizeWaId(req.params.waId);
  const text = String(req.body.text || req.body.message || '').trim();
  const customerName = String(req.body.customerName || '').trim();

  if (!waId || waId.length < 10) {
    return next(new AppError('Please provide a valid WhatsApp number.', 400));
  }
  if (!text || text.length > 4096) {
    return next(
      new AppError('Please enter a reply message (max 4096 characters).', 400),
    );
  }

  const accessToken = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  if (!accessToken) {
    return next(
      new AppError(
        'WHATSAPP_ACCESS_TOKEN is not configured in Render environment variables.',
        503,
      ),
    );
  }

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${PHONE_NUMBER_ID}/messages`;
  const metaResponse = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: waId,
      type: 'text',
      text: {
        preview_url: true,
        body: text,
      },
    }),
  });

  const metaData = await metaResponse.json().catch(() => ({}));
  if (!metaResponse.ok) {
    const errCode = metaData?.error?.code;
    const rawMsg =
      metaData?.error?.error_data?.details ||
      metaData?.error?.message ||
      'Meta Cloud API failed to send the WhatsApp message.';
    const friendlyMsg =
      errCode === 131047
        ? 'The 24-hour customer reply window has expired for this chat. Meta only allows free-form replies within 24 hours of the customer’s last message.'
        : rawMsg;
    return next(new AppError(friendlyMsg, 502));
  }

  const metaMessageId = metaData?.messages?.[0]?.id || '';
  const saved = await logWhatsappMessage({
    waId,
    customerName,
    direction: 'outbound',
    senderType: 'admin',
    type: 'text',
    body: text,
    metaMessageId,
    timestamp: new Date(),
  });

  res.status(201).json({
    status: 'success',
    message: 'WhatsApp reply sent.',
    data: { message: saved },
  });
});
