const axios = require('axios');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const MAX_MEDIA_BYTES = Number(
  process.env.WA_MAX_MEDIA_BYTES || 25 * 1024 * 1024,
);

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
};

function getR2Client() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  if (!accountId || !accessKeyId || !secretAccessKey) return null;

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
}

function resolveExtension(mimeType = '', originalName = '') {
  const cleanMime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (MIME_TO_EXT[cleanMime]) return MIME_TO_EXT[cleanMime];

  const match = String(originalName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  if (match) return match[1].toLowerCase();

  const subtype = cleanMime.split('/')[1];
  return subtype ? subtype.replace(/[^a-z0-9]/g, '') || 'bin' : 'bin';
}

function extractInboundMedia(message) {
  if (!message || typeof message !== 'object') return null;
  const mediaType = message.type;
  const payload = message[mediaType];
  if (!payload || typeof payload !== 'object' || !payload.id) return null;

  return {
    type: mediaType,
    mediaId: String(payload.id).trim(),
    mimeType: String(payload.mime_type || '').trim(),
    filename: String(payload.filename || '').trim(),
    caption: String(payload.caption || '').trim(),
  };
}

async function downloadAndStoreWhatsAppMedia({
  message,
  waId,
  token,
  apiVersion = 'v27.0',
}) {
  const info = extractInboundMedia(message);
  if (!info) return null;

  const r2 = getR2Client();
  const bucket = String(process.env.R2_BUCKET_NAME || '').trim();
  const publicBase = String(process.env.R2_PUBLIC_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');

  if (!r2 || !bucket || !token) {
    return {
      mediaId: info.mediaId,
      mediaMimeType: info.mimeType,
      mediaKey: '',
      mediaUrl: '',
      mediaSizeBytes: 0,
    };
  }

  // Step 1: Fetch temporary download URL from Meta Graph API
  const metaRes = await axios.get(
    `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(info.mediaId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 15000,
    },
  );

  const downloadUrl = metaRes.data?.url;
  const reportedSize = Number(metaRes.data?.file_size || 0);
  if (!downloadUrl) {
    throw new Error(
      `No download URL returned for WhatsApp media ${info.mediaId}`,
    );
  }
  if (reportedSize > MAX_MEDIA_BYTES) {
    throw new Error(
      `WhatsApp media ${info.mediaId} (${reportedSize} bytes) exceeds limit (${MAX_MEDIA_BYTES})`,
    );
  }

  // Step 2: Download binary media stream using Bearer auth
  const fileRes = await axios.get(downloadUrl, {
    headers: { Authorization: `Bearer ${token}` },
    responseType: 'arraybuffer',
    maxContentLength: MAX_MEDIA_BYTES,
    maxBodyLength: MAX_MEDIA_BYTES,
    timeout: 30000,
  });

  const buffer = Buffer.from(fileRes.data);
  const contentType =
    info.mimeType ||
    String(fileRes.headers['content-type'] || 'application/octet-stream')
      .split(';')[0]
      .trim();
  const ext = resolveExtension(contentType, info.filename);
  const safeWaId = String(waId || 'unknown').replace(/\D/g, '') || 'unknown';
  const mediaKey = `whatsapp-inbound/${safeWaId}/${Date.now()}-${info.mediaId}.${ext}`;

  // Step 3: Upload to Cloudflare R2
  await r2.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: mediaKey,
      Body: buffer,
      ContentType: contentType,
    }),
  );

  const mediaUrl = publicBase
    ? `${publicBase}/${mediaKey}`
    : `https://${bucket}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${mediaKey}`;

  return {
    mediaId: info.mediaId,
    mediaKey,
    mediaUrl,
    mediaMimeType: contentType,
    mediaSizeBytes: buffer.length,
  };
}

module.exports = {
  extractInboundMedia,
  downloadAndStoreWhatsAppMedia,
};
