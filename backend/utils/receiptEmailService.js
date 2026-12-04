const fs = require('fs');
const path = require('path');
const sendEmail = require('./email');
const generateReceiptPdf = require('./receiptPdf');

const EMAIL_ASSETS = {
  logo: {
    fileNames: ['favicon-transparent.png', 'logo.png', 'whatsapp-preview.png'],
    remoteUrls: [
      'https://media.radharanistudio.in/images/favicon-transparent.png',
      'https://radharanistudio.in/images/favicon-transparent.png',
      'https://media.radharanistudio.in/images/logo.png',
      'https://radharanistudio.in/images/logo.png',
    ],
    fallbackUrl:
      'https://media.radharanistudio.in/images/favicon-transparent.png',
  },
  signature: {
    fileNames: [
      'signature - Edited.png',
      'signature-edited.png',
      'signature.png',
      'signature.jpg',
      'signature.jpeg',
    ],
    remoteUrls: [
      'https://media.radharanistudio.in/images/signature%20-%20Edited.png',
      'https://radharanistudio.in/images/signature%20-%20Edited.png',
      'https://media.radharanistudio.in/images/signature.png',
      'https://radharanistudio.in/images/signature.png',
    ],
    fallbackUrl:
      'https://media.radharanistudio.in/images/signature%20-%20Edited.png',
  },
};

const emailAssetCache = new Map();

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    character =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

function money(value) {
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0)}`;
}

function formatDate(value) {
  if (!value) return 'To be confirmed';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'To be confirmed';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function formatShortDate(value) {
  if (!value) return 'To be confirmed';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'To be confirmed';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatEventSchedule(booking) {
  if (
    Array.isArray(booking.eventSchedule) &&
    booking.eventSchedule.length > 1
  ) {
    return booking.eventSchedule
      .map(item => {
        const dateStr = formatShortDate(item.date || item.dateKey);
        const label = String(item.eventLabel || '').trim();
        const showLabel =
          label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
        return showLabel ? `${dateStr} (${label})` : dateStr;
      })
      .join(', ');
  }

  if (
    Array.isArray(booking.eventDateKeys) &&
    booking.eventDateKeys.length > 1
  ) {
    return booking.eventDateKeys
      .map(key => formatShortDate(`${key}T00:00:00.000Z`))
      .join(', ');
  }

  if (
    Array.isArray(booking.eventSchedule) &&
    booking.eventSchedule.length === 1
  ) {
    const only = booking.eventSchedule[0];
    const dateStr = formatDate(only.date || only.dateKey || booking.eventDate);
    const label = String(only.eventLabel || '').trim();
    const showLabel =
      label && !/^event day$/i.test(label) && !/^day 1$/i.test(label);
    return showLabel ? `${dateStr} (${label})` : dateStr;
  }

  return formatDate(booking.eventDate);
}

function formatVenue(booking) {
  const loc = booking.eventLocation || {};
  const parts = [
    loc.venueName,
    loc.addressLine,
    loc.locality,
    loc.district,
    loc.state,
    loc.pinCode ? `PIN ${loc.pinCode}` : '',
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  const seen = new Set();
  const deduped = [];
  parts
    .join(', ')
    .split(',')
    .map(p => p.trim())
    .filter(Boolean)
    .forEach(part => {
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(part);
      }
    });

  return (
    deduped.join(', ') || booking.venue || 'To be confirmed with the studio'
  );
}

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return null;
}

function loadLocalImageBuffer(fileNames) {
  const roots = [
    path.resolve(__dirname, '../../frontend/images'),
    path.resolve(__dirname, '../public/images'),
    path.resolve(__dirname, '../assets/images'),
    path.resolve(process.cwd(), 'frontend/images'),
    path.resolve(process.cwd(), 'images'),
  ];

  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      const entries = fs.readdirSync(root);
      for (const target of fileNames) {
        const match = entries.find(
          entry => entry.toLowerCase() === target.toLowerCase(),
        );
        if (match) {
          const fullPath = path.join(root, match);
          const buf = fs.readFileSync(fullPath);
          const meta = detectImageType(buf);
          if (meta) return { buffer: buf, ...meta, source: fullPath };
        }
      }
    } catch (_) {
      // Check next candidate directory
    }
  }
  return null;
}

async function loadEmailImageAsset(assetKey) {
  if (emailAssetCache.has(assetKey)) return emailAssetCache.get(assetKey);
  const cfg = EMAIL_ASSETS[assetKey];
  if (!cfg) return null;

  const localAsset = loadLocalImageBuffer(cfg.fileNames);
  if (localAsset) {
    emailAssetCache.set(assetKey, localAsset);
    console.log(
      `[ReceiptEmail] Loaded "${assetKey}" from disk: ${localAsset.source} (${localAsset.contentType})`,
    );
    return localAsset;
  }

  for (const url of cfg.remoteUrls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) continue;
      const headerType = String(
        res.headers.get('content-type') || '',
      ).toLowerCase();
      if (headerType.includes('text/html')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      const meta = detectImageType(buf);
      if (meta) {
        const remoteAsset = { buffer: buf, ...meta, source: url };
        emailAssetCache.set(assetKey, remoteAsset);
        console.log(
          `[ReceiptEmail] Loaded "${assetKey}" from URL: ${url} (${meta.contentType}, ${buf.length} bytes)`,
        );
        return remoteAsset;
      }
    } catch (_) {
      // Try next URL
    }
  }

  console.warn(
    `[ReceiptEmail] Could not load "${assetKey}" from disk or remote URLs.`,
  );
  return null;
}

function customerOf(booking) {
  return booking.user || booking.clientDetails || {};
}

async function sendBookingReceiptEmail(booking, options = {}) {
  const customer = customerOf(booking);
  const email = String(customer.email || '').trim();
  if (!email) return { sent: false, reason: 'no_customer_email' };

  const receiptNumber = String(
    booking._id || booking.id || booking.razorpayPaymentId || 'RRS-RECEIPT',
  );
  const shortCode = `RRS-${receiptNumber.slice(-8).toUpperCase()}`;
  const customerName = customer.name || 'Customer';
  const packageName =
    booking.package?.name || booking.packageName || 'Photography package';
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

  const entries = Array.isArray(booking.paymentEntries)
    ? booking.paymentEntries
    : [];
  const isBalancePayment =
    options.isBalancePayment !== undefined
      ? Boolean(options.isBalancePayment)
      : entries.length > 1;
  const latestEntry = entries.length ? entries[entries.length - 1] : null;
  const latestPaymentAmount =
    options.latestPaymentAmount !== undefined &&
    options.latestPaymentAmount !== null
      ? Number(options.latestPaymentAmount)
      : Number(latestEntry?.amount || 0);

  const totalDays =
    Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length > 0
      ? booking.eventDateKeys.length
      : Array.isArray(booking.eventSchedule) && booking.eventSchedule.length > 0
        ? booking.eventSchedule.length
        : 1;
  const dateRowLabel =
    totalDays > 1 ? `Event dates (${totalDays} days)` : 'Event date';
  const datePhrase = totalDays > 1 ? 'event dates' : 'event date';

  const paymentStatus = balanceDue <= 0 ? 'Fully Paid' : 'Partially Paid';
  const eventDateText = formatEventSchedule(booking);
  const venueText = formatVenue(booking);
  const pdf = generateReceiptPdf(booking);
  const filename = `Radha-Rani-Studio-Receipt-${receiptNumber.slice(-12)}.pdf`;

  const attachments = [
    { filename, content: pdf, contentType: 'application/pdf' },
  ];

  const [logoAsset, sigAsset] = await Promise.all([
    loadEmailImageAsset('logo'),
    loadEmailImageAsset('signature'),
  ]);

  let logoSrc = EMAIL_ASSETS.logo.fallbackUrl;
  if (logoAsset) {
    attachments.push({
      filename: `rrs-logo.${logoAsset.ext}`,
      content: logoAsset.buffer,
      contentType: logoAsset.contentType,
      disposition: 'inline',
      content_id: 'rrs-logo',
    });
    logoSrc = 'cid:rrs-logo';
  }

  let sigSrc = EMAIL_ASSETS.signature.fallbackUrl;
  if (sigAsset) {
    attachments.push({
      filename: `rrs-signature.${sigAsset.ext}`,
      content: sigAsset.buffer,
      contentType: sigAsset.contentType,
      disposition: 'inline',
      content_id: 'rrs-signature',
    });
    sigSrc = 'cid:rrs-signature';
  }

  let subject;
  let heading;
  let leadMessage;
  let attachmentNote;

  if (isBalancePayment && balanceDue <= 0) {
    subject = `Remaining Amount Received (Paid in Full) — Updated Receipt ${shortCode}`;
    heading = `Final Payment Received, ${customerName}!`;
    leadMessage = `We have received your remaining amount of ${money(latestPaymentAmount || amountPaid)} toward your booking with Radha Rani Studio. Your booking is now paid in full.`;
    attachmentNote =
      'Your updated official payment receipt is attached to this email as a PDF.';
  } else if (isBalancePayment) {
    subject = `Payment Received — Updated Receipt ${shortCode}`;
    heading = `Payment Received, ${customerName}!`;
    leadMessage = `We have received your payment of ${money(latestPaymentAmount || amountPaid)} toward your booking with Radha Rani Studio.`;
    attachmentNote =
      'Your updated official payment receipt with the latest balance summary is attached to this email as a PDF.';
  } else if (balanceDue <= 0) {
    subject = `Booking Confirmed (Paid in Full) — Receipt ${shortCode}`;
    heading = `Thank you, ${customerName}!`;
    leadMessage = `Thank you for choosing Radha Rani Studio. We have received your full booking payment of ${money(amountPaid)} and confirmed your ${datePhrase}.`;
    attachmentNote =
      'Your official payment receipt is attached to this email as a PDF.';
  } else {
    subject = `Booking Confirmed (Advance Received) — Receipt ${shortCode}`;
    heading = `Thank you, ${customerName}!`;
    leadMessage = `Thank you for choosing Radha Rani Studio. We have received your booking advance of ${money(amountPaid)} and reserved your ${datePhrase}.`;
    attachmentNote =
      'Your official payment receipt is attached to this email as a PDF.';
  }

  const latestPaymentRowText =
    isBalancePayment && latestPaymentAmount > 0
      ? [`Latest payment received: ${money(latestPaymentAmount)}`]
      : [];

  const latestPaymentRowHtml =
    isBalancePayment && latestPaymentAmount > 0
      ? `<tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Latest payment received</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;color:#28734f;">${money(latestPaymentAmount)}</td></tr>`
      : '';

  const text = [
    `Hello ${customerName},`,
    '',
    leadMessage,
    '',
    attachmentNote,
    `Receipt No: ${shortCode}`,
    `Package: ${packageName}`,
    `${dateRowLabel}: ${eventDateText}`,
    `Venue: ${venueText}`,
    `Total booking value: ${money(packagePrice)}`,
    ...latestPaymentRowText,
    `Total amount received: ${money(amountPaid)}`,
    `Remaining balance: ${money(balanceDue)}`,
    `Payment status: ${paymentStatus}`,
    '',
    'For any corrections or assistance, please contact us at +91 7458006822 or radharanistudio2026@gmail.com.',
    '',
    'Warm regards,',
    'Prashant — Authorized Signatory, Radha Rani Studio',
  ].join('\n');

  const html = `
    <div style="margin:0;padding:28px 12px;background:#f7f4ef;font-family:Arial,sans-serif;color:#30271f;">
      <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e9e1d6;border-radius:12px;overflow:hidden;">
        <div style="padding:26px 30px 20px;text-align:center;border-bottom:2px solid #c18b35;background:#fdfaf4;">
          <img src="${logoSrc}" alt="Radha Rani Studio Logo" style="height:84px;width:auto;max-width:135px;display:block;margin:0 auto 12px;object-fit:contain;" />
          <div style="font-family:Georgia,serif;font-size:22px;letter-spacing:2px;font-weight:bold;color:#312418;">RADHA RANI STUDIO</div>
          <div style="margin-top:6px;color:#84766a;font-size:13px;">Wedding Photography &amp; Cinematography</div>
        </div>
        <div style="padding:28px 30px;">
          <h2 style="margin:0 0 18px;font-family:Georgia,serif;font-size:24px;color:#312418;">${escapeHtml(heading)}</h2>
          <p style="line-height:1.65;color:#5e554d;">${escapeHtml(leadMessage)}</p>
          <p style="line-height:1.65;color:#5e554d;">${escapeHtml(attachmentNote)}</p>
          <table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0;">
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Receipt No</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${escapeHtml(shortCode)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Package</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${escapeHtml(packageName)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;vertical-align:top;">${escapeHtml(dateRowLabel)}</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${escapeHtml(eventDateText)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;vertical-align:top;">Venue</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${escapeHtml(venueText)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Total booking value</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${money(packagePrice)}</td></tr>
            ${latestPaymentRowHtml}
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Total received</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;color:#28734f;">${money(amountPaid)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;border-bottom:1px solid #eee7df;">Remaining balance</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #eee7df;font-weight:bold;">${money(balanceDue)}</td></tr>
            <tr><td style="padding:9px 0;color:#7a6f65;">Payment status</td><td style="padding:9px 0;text-align:right;font-weight:bold;color:${balanceDue <= 0 ? '#28734f' : '#a87515'};">${escapeHtml(paymentStatus)}</td></tr>
          </table>
          <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:24px;border-top:1px solid #e9e1d6;">
            <tr>
              <td style="padding-top:16px;vertical-align:bottom;font-size:13px;line-height:1.6;color:#7a6f65;">
                For any corrections or assistance:<br>
                <strong style="color:#312418;">+91 7458006822</strong><br>
                radharanistudio2026@gmail.com<br>
                <a href="https://radharanistudio.in" style="color:#a87515;text-decoration:none;">https://radharanistudio.in</a>
              </td>
              <td style="padding-top:16px;text-align:right;vertical-align:bottom;">
                <img src="${sigSrc}" alt="Authorized Signature" style="height:52px;width:auto;max-width:160px;display:block;margin-left:auto;margin-bottom:4px;object-fit:contain;" />
                <div style="border-top:1px solid #d9cbb8;padding-top:5px;font-size:13px;font-weight:bold;color:#312418;">Prashant</div>
                <div style="font-size:11px;color:#7a6f65;">Authorized Signatory, Radha Rani Studio</div>
              </td>
            </tr>
          </table>
        </div>
      </div>
    </div>`;

  await sendEmail({
    email,
    subject,
    message: text,
    html,
    attachments,
  });

  return { sent: true, email, filename };
}

module.exports = sendBookingReceiptEmail;
