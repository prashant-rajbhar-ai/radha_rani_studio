const generateReceiptPdf = require('./receiptPdf');

const API_VERSION = process.env.WHATSAPP_API_VERSION || 'v26.0';
const REQUEST_TIMEOUT_MS = 15000;

/**
 * Normalizes Indian phone numbers to Meta's digits-only format (e.g., 919876543210).
 * Returns null if missing or invalid.
 */
function formatWhatsAppPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

/**
 * Formats INR values cleanly for WhatsApp template variables (e.g., 15,000).
 */
function formatInrAmount(amount) {
  const numeric = Number(amount || 0);
  return Number.isFinite(numeric)
    ? numeric.toLocaleString('en-IN', { maximumFractionDigits: 2 })
    : '0';
}

function formatSingleShortDate(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()))
    return String(value || '').trim() || 'TBD';
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Formats single or multi-day event schedules cleanly on one line for WhatsApp template variables.
 */
function formatEventDate(booking) {
  const keys =
    Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length > 0
      ? booking.eventDateKeys
      : Array.isArray(booking.eventSchedule) && booking.eventSchedule.length > 0
        ? booking.eventSchedule.map(item => item.dateKey).filter(Boolean)
        : [];

  if (keys.length > 1) {
    const formattedList = keys.map(k =>
      formatSingleShortDate(`${k}T00:00:00.000Z`),
    );
    if (formattedList.length <= 3) {
      return formattedList.join(', ');
    }
    return `${formattedList[0]} - ${formattedList[formattedList.length - 1]} (${formattedList.length} Days)`;
  }

  const rawDate =
    booking.eventDate ||
    booking.date ||
    booking.event?.date ||
    booking.clientDetails?.eventDate;

  if (!rawDate) return 'TBD';
  return formatSingleShortDate(rawDate);
}

/**
 * Uploads the receipt PDF Buffer to Meta's Media API and returns the temporary media ID.
 */
async function uploadPdfToMeta({ baseUrl, accessToken, pdfBuffer, filename }) {
  const formData = new FormData();
  const pdfBlob = new Blob([pdfBuffer], { type: 'application/pdf' });

  formData.append('file', pdfBlob, filename);
  formData.append('type', 'application/pdf');
  formData.append('messaging_product', 'whatsapp');

  // Do not manually set Content-Type; fetch sets multipart/form-data with the boundary automatically.
  const response = await fetch(`${baseUrl}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) {
    const errMsg = data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Meta media upload failed: ${errMsg}`);
  }

  return data.id;
}

async function postTemplateMessage({
  baseUrl,
  accessToken,
  recipient,
  templateName,
  templateLang,
  mediaId,
  filename,
  bodyTexts,
}) {
  const payload = {
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'template',
    template: {
      name: templateName,
      language: { code: templateLang },
      components: [
        {
          type: 'header',
          parameters: [
            {
              type: 'document',
              document: {
                id: mediaId,
                filename,
              },
            },
          ],
        },
        {
          type: 'body',
          parameters: bodyTexts.map(text => ({
            type: 'text',
            text: String(text),
          })),
        },
      ],
    },
  };

  const response = await fetch(`${baseUrl}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

/**
 * Sends a booking receipt PDF on WhatsApp using an approved Meta Utility template.
 * Uses `booking_balance_receipt` for subsequent/final balance payments and
 * `booking_receipt_pdf` for initial booking confirmations.
 *
 * Returns { sent: boolean, reason?: string, messageId?: string }.
 */
async function sendBookingReceiptWhatsapp(booking, options = {}) {
  const enabled =
    String(process.env.WHATSAPP_ENABLED || '').toLowerCase() === 'true';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  const initialTemplateName =
    process.env.WHATSAPP_RECEIPT_TEMPLATE ||
    process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME ||
    'booking_receipt_pdf';
  const balanceTemplateName =
    process.env.WHATSAPP_BALANCE_RECEIPT_TEMPLATE || 'booking_balance_receipt';
  const templateLang =
    process.env.WHATSAPP_RECEIPT_TEMPLATE_LANG ||
    process.env.WHATSAPP_RECEIPT_TEMPLATE_LANGUAGE ||
    'en';
  const balanceTemplateLang =
    process.env.WHATSAPP_BALANCE_RECEIPT_TEMPLATE_LANG || templateLang;

  if (!enabled || !phoneNumberId || !accessToken) {
    return { sent: false, reason: 'disabled' };
  }

  // Supports both offline bookings (clientDetails) and online bookings (populated user)
  const customerName = String(
    booking.clientDetails?.name || booking.user?.name || 'Customer',
  ).trim();
  const rawPhone =
    booking.clientDetails?.phoneNumber || booking.user?.phoneNumber || '';
  const recipient = formatWhatsAppPhone(rawPhone);

  if (!recipient) {
    return { sent: false, reason: 'no_phone' };
  }

  const entries = Array.isArray(booking.paymentEntries)
    ? booking.paymentEntries
    : [];
  const isBalancePayment =
    options.isBalancePayment !== undefined
      ? Boolean(options.isBalancePayment)
      : entries.length > 1;

  const packagePrice = Number(booking.price || 0);
  const amountPaid =
    booking.amountPaid !== undefined && booking.amountPaid !== null
      ? Number(booking.amountPaid)
      : booking.paymentStatus === 'paid'
        ? packagePrice
        : Math.max(packagePrice - Number(booking.balanceDue || 0), 0);
  const balanceDue =
    booking.balanceDue !== undefined && booking.balanceDue !== null
      ? Number(booking.balanceDue)
      : Math.max(packagePrice - amountPaid, 0);

  const latestEntry = entries.length ? entries[entries.length - 1] : null;
  const latestPaymentAmount =
    options.latestPaymentAmount !== undefined &&
    options.latestPaymentAmount !== null
      ? Number(options.latestPaymentAmount)
      : Number(latestEntry?.amount || amountPaid);

  const receiptId = String(booking._id).slice(-12);
  const filename = `Radha-Rani-Studio-Receipt-${receiptId}.pdf`;
  const eventDate = formatEventDate(booking);
  const totalAmount = formatInrAmount(
    booking.price !== undefined && booking.price !== null
      ? booking.price
      : booking.amountPaid,
  );

  // Supports both sync Buffer and Promise<Buffer> from receiptPdf.js
  const pdfBuffer = await Promise.resolve(generateReceiptPdf(booking));
  const baseUrl = `https://graph.facebook.com/${API_VERSION}/${phoneNumberId}`;

  // Step 1: Upload receipt PDF privately to Meta
  const mediaId = await uploadPdfToMeta({
    baseUrl,
    accessToken,
    pdfBuffer,
    filename,
  });

  // Step 2: Send the appropriate Utility template with the PDF attached in the header
  let result;
  if (isBalancePayment) {
    const paymentPhrase =
      balanceDue <= 0
        ? `remaining amount of ₹${formatInrAmount(latestPaymentAmount)}`
        : `payment of ₹${formatInrAmount(latestPaymentAmount)}`;
    const totalPaidLabel = `₹${formatInrAmount(amountPaid)}`;
    const remainingLabel =
      balanceDue <= 0 ? '₹0 (Fully Paid)' : `₹${formatInrAmount(balanceDue)}`;

    result = await postTemplateMessage({
      baseUrl,
      accessToken,
      recipient,
      templateName: balanceTemplateName,
      templateLang: balanceTemplateLang,
      mediaId,
      filename,
      bodyTexts: [
        customerName,
        paymentPhrase,
        receiptId.toUpperCase(),
        eventDate,
        totalPaidLabel,
        remainingLabel,
      ],
    });

    // Fallback to the original template if `booking_balance_receipt` is still pending Meta approval
    const errCode = Number(result.data?.error?.code || 0);
    const errMsg = String(result.data?.error?.message || '');
    const isTemplateUnavailable =
      !result.ok &&
      ([132001, 132000, 132015].includes(errCode) ||
        /template.*not exist|not found|paused|rejected/i.test(errMsg));

    if (isTemplateUnavailable && balanceTemplateName !== initialTemplateName) {
      console.warn(
        `Template "${balanceTemplateName}" is not active yet (${errMsg}). Falling back to "${initialTemplateName}".`,
      );
      result = await postTemplateMessage({
        baseUrl,
        accessToken,
        recipient,
        templateName: initialTemplateName,
        templateLang,
        mediaId,
        filename,
        bodyTexts: [
          customerName,
          receiptId.toUpperCase(),
          eventDate,
          totalAmount,
        ],
      });
    }
  } else {
    result = await postTemplateMessage({
      baseUrl,
      accessToken,
      recipient,
      templateName: initialTemplateName,
      templateLang,
      mediaId,
      filename,
      bodyTexts: [
        customerName,
        receiptId.toUpperCase(),
        eventDate,
        totalAmount,
      ],
    });
  }

  if (!result.ok) {
    const errCode = result.data?.error?.code
      ? ` (#${result.data.error.code})`
      : '';
    const errMsg = result.data?.error?.message || `HTTP ${result.status}`;
    throw new Error(`Meta message send failed${errCode}: ${errMsg}`);
  }

  return {
    sent: true,
    messageId: result.data.messages?.[0]?.id || '',
  };
}

module.exports = sendBookingReceiptWhatsapp;
