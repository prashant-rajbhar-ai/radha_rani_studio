const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LEFT = 44;
const RIGHT = 551;
const CONTENT_WIDTH = RIGHT - LEFT;

// Radha Rani Studio editorial palette (normalized RGB 0..1)
const COLORS = {
  espresso: [0.192, 0.141, 0.094], // #312418
  gold: [0.882, 0.663, 0.196], // #e1a932
  goldDark: [0.659, 0.459, 0.082], // #a87515
  ink: [0.16, 0.13, 0.1],
  muted: [0.455, 0.412, 0.365], // #74695d
  subtle: [0.58, 0.54, 0.49],
  cream: [0.992, 0.98, 0.957], // #fdfaf4
  creamDeep: [0.969, 0.945, 0.898], // #f7f1e5
  border: [0.902, 0.863, 0.8], // #e6dccc
  divider: [0.925, 0.902, 0.867],
  white: [1, 1, 1],
  paidText: [0.141, 0.376, 0.235], // #24603c
  paidBg: [0.918, 0.961, 0.929], // #eaf5ed
  paidBorder: [0.776, 0.894, 0.808],
  partialText: [0.62, 0.41, 0.06],
  partialBg: [0.996, 0.969, 0.902],
  partialBorder: [0.933, 0.847, 0.651],
  pendingText: [0.553, 0.157, 0.133],
  pendingBg: [1, 0.945, 0.937],
  pendingBorder: [0.937, 0.769, 0.749],
};

const ASSET_CONFIG = {
  logo: {
    fileNames: ['favicon-transparent.png', 'logo.png', 'whatsapp-preview.png'],
    remoteUrls: [
      'https://radharanistudio.in/images/favicon-transparent.png',
      'https://media.radharanistudio.in/images/favicon-transparent.png',
      'https://radharanistudio.in/images/logo.png',
    ],
    trimTransparent: false,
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
      'https://radharanistudio.in/images/signature%20-%20Edited.png',
      'https://media.radharanistudio.in/images/signature%20-%20Edited.png',
      'https://radharanistudio.in/images/signature.png',
      'https://media.radharanistudio.in/images/signature.png',
    ],
    trimTransparent: true,
  },
};

const imageCache = new Map();
const remoteFetchInFlight = new Set();

function ascii(value) {
  return String(value ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, '?');
}

function escapePdf(value) {
  return ascii(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function measureTextWidth(value, size = 9, font = 'F1') {
  const text = ascii(value);
  let factor = 1;
  if (font === 'F2') factor = 1.05;
  else if (font === 'F3') factor = 0.98;
  else if (font === 'F4') factor = 0.92;

  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('ilI1.,:;|!`\'" '.includes(ch)) units += 0.28;
    else if ('fjrt()-/\\[]'.includes(ch)) units += 0.34;
    else if ('MWmw@%'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.68;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.52;
  }
  return units * size * factor;
}

function formatAmountNumber(value) {
  const amount = Number(value);
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function formatShortDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatDateTime(value) {
  const date = value ? new Date(value) : new Date();
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(Number.isNaN(date.getTime()) ? new Date() : date);
}

function formatShortReceiptCode(rawId) {
  const clean = String(rawId || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  if (!clean) return 'RRS-RECEIPT';
  return `RRS-${clean.slice(-8)}`;
}

function buildScheduleDisplayLines(booking) {
  if (
    Array.isArray(booking.eventSchedule) &&
    booking.eventSchedule.length > 1
  ) {
    return booking.eventSchedule.map(item => {
      const dateStr = formatShortDate(item.date || item.dateKey);
      const label = String(item.eventLabel || '').trim();
      const showLabel =
        label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
      return showLabel ? `${dateStr} (${label})` : dateStr;
    });
  }

  if (
    Array.isArray(booking.eventDateKeys) &&
    booking.eventDateKeys.length > 1
  ) {
    return booking.eventDateKeys.map(key =>
      formatShortDate(`${key}T00:00:00.000Z`),
    );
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
    return [showLabel ? `${dateStr} (${label})` : dateStr];
  }

  return [formatDate(booking.eventDate)];
}

function buildCleanVenue(location, fallbackVenue) {
  const rawParts = [
    location.venueName,
    location.addressLine,
    location.locality,
    location.district,
    location.state,
    location.pinCode ? `PIN ${location.pinCode}` : '',
    location.landmark ? `Landmark: ${location.landmark}` : '',
    location.country || (location.venueName ? 'India' : ''),
  ].filter(Boolean);

  const seen = new Set();
  const deduped = [];

  rawParts
    .join(', ')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean)
    .forEach(part => {
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(part);
      }
    });

  return (
    deduped.join(', ') || fallbackVenue || 'To be confirmed with the studio'
  );
}

function wrapTextByWidth(value, maxWidth, size = 9, font = 'F1') {
  const text = ascii(value).trim();
  if (!text) return ['-'];
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';

  words.forEach(word => {
    const candidate = line ? `${line} ${word}` : word;
    if (measureTextWidth(candidate, size, font) <= maxWidth) {
      line = candidate;
      return;
    }

    if (line) {
      lines.push(line);
      line = '';
    }

    if (measureTextWidth(word, size, font) <= maxWidth) {
      line = word;
      return;
    }

    let chunk = '';
    for (let i = 0; i < word.length; i += 1) {
      const nextChunk = chunk + word[i];
      if (measureTextWidth(nextChunk, size, font) > maxWidth && chunk) {
        lines.push(chunk);
        chunk = word[i];
      } else {
        chunk = nextChunk;
      }
    }
    line = chunk;
  });

  if (line) lines.push(line);
  return lines.length ? lines : ['-'];
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterPngBlock(raw, startOffset, width, height, channels, bitDepth) {
  const bytesPerPixel = Math.max(1, Math.ceil((bitDepth * channels) / 8));
  const stride = Math.ceil((width * bitDepth * channels) / 8);
  const out = Buffer.alloc(height * stride);
  let srcOffset = startOffset;

  for (let row = 0; row < height; row += 1) {
    const filterType = raw[srcOffset++];
    const rowStart = row * stride;
    const prevStart = (row - 1) * stride;

    for (let i = 0; i < stride; i += 1) {
      const x = raw[srcOffset + i];
      const a = i >= bytesPerPixel ? out[rowStart + i - bytesPerPixel] : 0;
      const b = row > 0 ? out[prevStart + i] : 0;
      const c =
        row > 0 && i >= bytesPerPixel ? out[prevStart + i - bytesPerPixel] : 0;

      let val = x;
      if (filterType === 1) val = (x + a) & 0xff;
      else if (filterType === 2) val = (x + b) & 0xff;
      else if (filterType === 3) val = (x + Math.floor((a + b) / 2)) & 0xff;
      else if (filterType === 4) val = (x + paethPredictor(a, b, c)) & 0xff;

      out[rowStart + i] = val;
    }
    srcOffset += stride;
  }

  return { data: out, stride, nextOffset: srcOffset };
}

function decodeScanlinePixels({
  data,
  stride,
  passW,
  passH,
  colorType,
  bitDepth,
  palette,
  trns,
  fullW,
  rgb,
  alpha,
  startCol = 0,
  startRow = 0,
  colInc = 1,
  rowInc = 1,
}) {
  const sampleBytes = bitDepth === 16 ? 2 : 1;
  const trnsGray =
    colorType === 0 && trns && trns.length >= 2 ? trns.readUInt16BE(0) : -1;
  const hasRgbTrns = Boolean(colorType === 2 && trns && trns.length >= 6);
  const tR = hasRgbTrns ? trns.readUInt16BE(0) : -1;
  const tG = hasRgbTrns ? trns.readUInt16BE(2) : -1;
  const tB = hasRgbTrns ? trns.readUInt16BE(4) : -1;

  for (let py = 0; py < passH; py += 1) {
    const rowStart = py * stride;
    const destY = startRow + py * rowInc;

    for (let px = 0; px < passW; px += 1) {
      const destX = startCol + px * colInc;
      const pixelIndex = destY * fullW + destX;
      const rOff = pixelIndex * 3;

      if (colorType === 3) {
        let idx;
        if (bitDepth === 8) {
          idx = data[rowStart + px];
        } else {
          const perByte = 8 / bitDepth;
          const mask = (1 << bitDepth) - 1;
          const byteVal = data[rowStart + Math.floor(px / perByte)];
          const shift = 8 - bitDepth * ((px % perByte) + 1);
          idx = (byteVal >> shift) & mask;
        }
        const palOff = Math.min(idx * 3, palette.length - 3);
        rgb[rOff] = palette[palOff];
        rgb[rOff + 1] = palette[palOff + 1];
        rgb[rOff + 2] = palette[palOff + 2];
        if (alpha)
          alpha[pixelIndex] = trns && idx < trns.length ? trns[idx] : 255;
      } else if (colorType === 0) {
        let rawVal;
        let g;
        if (bitDepth < 8) {
          const perByte = 8 / bitDepth;
          const mask = (1 << bitDepth) - 1;
          const byteVal = data[rowStart + Math.floor(px / perByte)];
          const shift = 8 - bitDepth * ((px % perByte) + 1);
          rawVal = (byteVal >> shift) & mask;
          g = Math.round((rawVal * 255) / mask);
        } else if (bitDepth === 8) {
          rawVal = data[rowStart + px];
          g = rawVal;
        } else {
          rawVal = data.readUInt16BE(rowStart + px * 2);
          g = data[rowStart + px * 2];
        }
        rgb[rOff] = g;
        rgb[rOff + 1] = g;
        rgb[rOff + 2] = g;
        if (alpha && trnsGray >= 0) {
          alpha[pixelIndex] = rawVal === trnsGray ? 0 : 255;
        }
      } else if (colorType === 4) {
        const p = rowStart + px * 2 * sampleBytes;
        const g = data[p];
        rgb[rOff] = g;
        rgb[rOff + 1] = g;
        rgb[rOff + 2] = g;
        alpha[pixelIndex] = data[p + sampleBytes];
      } else if (colorType === 2) {
        const p = rowStart + px * 3 * sampleBytes;
        rgb[rOff] = data[p];
        rgb[rOff + 1] = data[p + sampleBytes];
        rgb[rOff + 2] = data[p + 2 * sampleBytes];
        if (alpha && hasRgbTrns) {
          const rv = bitDepth === 16 ? data.readUInt16BE(p) : data[p];
          const gv =
            bitDepth === 16
              ? data.readUInt16BE(p + sampleBytes)
              : data[p + sampleBytes];
          const bv =
            bitDepth === 16
              ? data.readUInt16BE(p + 2 * sampleBytes)
              : data[p + 2 * sampleBytes];
          alpha[pixelIndex] = rv === tR && gv === tG && bv === tB ? 0 : 255;
        }
      } else {
        const p = rowStart + px * 4 * sampleBytes;
        rgb[rOff] = data[p];
        rgb[rOff + 1] = data[p + sampleBytes];
        rgb[rOff + 2] = data[p + 2 * sampleBytes];
        alpha[pixelIndex] = data[p + 3 * sampleBytes];
      }
    }
  }
}

function trimTransparentBounds(parsed) {
  if (!parsed || !parsed.alpha) return parsed;
  const { width, height, rgb, alpha } = parsed;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      if (alpha[rowOff + x] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return parsed;

  minX = Math.max(0, minX - 2);
  minY = Math.max(0, minY - 2);
  maxX = Math.min(width - 1, maxX + 2);
  maxY = Math.min(height - 1, maxY + 2);

  const newW = maxX - minX + 1;
  const newH = maxY - minY + 1;
  if (newW === width && newH === height) return parsed;

  const newRgb = Buffer.alloc(newW * newH * 3);
  const newAlpha = Buffer.alloc(newW * newH);

  for (let y = 0; y < newH; y += 1) {
    const srcRow = (minY + y) * width + minX;
    const dstRow = y * newW;
    rgb.copy(newRgb, dstRow * 3, srcRow * 3, (srcRow + newW) * 3);
    alpha.copy(newAlpha, dstRow, srcRow, srcRow + newW);
  }

  return { width: newW, height: newH, rgb: newRgb, alpha: newAlpha };
}

function parsePngForPdf(buf, debugLabel = '', trimTransparent = false) {
  const pngSig = '89504e470d0a1a0a';
  if (
    !Buffer.isBuffer(buf) ||
    buf.length < 24 ||
    buf.subarray(0, 8).toString('hex') !== pngSig
  ) {
    return null;
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];
  let palette = null;
  let trns = null;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) break;

    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
    } else if (type === 'PLTE') {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      trns = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (
    !width ||
    !height ||
    ![1, 2, 4, 8, 16].includes(bitDepth) ||
    ![0, 1].includes(interlace) ||
    ![0, 2, 3, 4, 6].includes(colorType)
  ) {
    if (debugLabel) {
      console.warn(
        `[ReceiptPDF] Unsupported PNG format for ${debugLabel}: colorType=${colorType}, bitDepth=${bitDepth}, interlace=${interlace}`,
      );
    }
    return null;
  }

  if (colorType === 3 && (!palette || palette.length < 3)) return null;

  const channelMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelMap[colorType];
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const pixelCount = width * height;
  const rgb = Buffer.alloc(pixelCount * 3);
  const needsAlpha =
    colorType === 4 ||
    colorType === 6 ||
    Boolean(trns && [0, 2, 3].includes(colorType));
  const alpha = needsAlpha ? Buffer.alloc(pixelCount, 255) : null;

  if (interlace === 0) {
    const block = unfilterPngBlock(
      inflated,
      0,
      width,
      height,
      channels,
      bitDepth,
    );
    decodeScanlinePixels({
      data: block.data,
      stride: block.stride,
      passW: width,
      passH: height,
      colorType,
      bitDepth,
      palette,
      trns,
      fullW: width,
      rgb,
      alpha,
    });
  } else {
    const adam7 = [
      [0, 0, 8, 8],
      [4, 0, 8, 8],
      [0, 4, 4, 8],
      [2, 0, 4, 4],
      [0, 2, 2, 4],
      [1, 0, 2, 2],
      [0, 1, 1, 2],
    ];
    let passOffset = 0;
    for (const [startCol, startRow, colInc, rowInc] of adam7) {
      const passW = Math.ceil((width - startCol) / colInc);
      const passH = Math.ceil((height - startRow) / rowInc);
      if (passW <= 0 || passH <= 0) continue;
      const block = unfilterPngBlock(
        inflated,
        passOffset,
        passW,
        passH,
        channels,
        bitDepth,
      );
      passOffset = block.nextOffset;
      decodeScanlinePixels({
        data: block.data,
        stride: block.stride,
        passW,
        passH,
        colorType,
        bitDepth,
        palette,
        trns,
        fullW: width,
        rgb,
        alpha,
        startCol,
        startRow,
        colInc,
        rowInc,
      });
    }
  }

  let result = { width, height, rgb, alpha };
  if (trimTransparent) {
    result = trimTransparentBounds(result);
  }

  return {
    type: 'png',
    width: result.width,
    height: result.height,
    rgbCompressed: zlib.deflateSync(result.rgb),
    smaskCompressed: result.alpha ? zlib.deflateSync(result.alpha) : null,
  };
}

function parseJpegForPdf(buf) {
  if (
    !Buffer.isBuffer(buf) ||
    buf.length < 4 ||
    buf[0] !== 0xff ||
    buf[1] !== 0xd8
  ) {
    return null;
  }
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (
      [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
        0xcf,
      ].includes(marker) &&
      offset + 8 <= buf.length
    ) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      const components = buf[offset + 7];
      const colorSpace =
        components === 1
          ? '/DeviceGray'
          : components === 4
            ? '/DeviceCMYK'
            : '/DeviceRGB';
      return {
        type: 'jpeg',
        width,
        height,
        colorSpace,
        jpegBuffer: buf,
      };
    }
    offset += segLen;
  }
  return null;
}

function parseImageBufferForPdf(buf, debugLabel = '', trimTransparent = false) {
  return (
    parsePngForPdf(buf, debugLabel, trimTransparent) || parseJpegForPdf(buf)
  );
}

function findFileCaseInsensitive(dirPath, targetName) {
  try {
    if (!fs.existsSync(dirPath)) return null;
    const exact = path.join(dirPath, targetName);
    if (fs.existsSync(exact)) return exact;
    const lowerTarget = targetName.toLowerCase();
    const entries = fs.readdirSync(dirPath);
    const match = entries.find(entry => entry.toLowerCase() === lowerTarget);
    return match ? path.join(dirPath, match) : null;
  } catch (_) {
    return null;
  }
}

async function fetchRemoteAssetIntoCache(cacheKey) {
  if (imageCache.has(cacheKey) || remoteFetchInFlight.has(cacheKey)) return;
  const cfg = ASSET_CONFIG[cacheKey];
  if (!cfg || !cfg.remoteUrls?.length) return;

  remoteFetchInFlight.add(cacheKey);
  try {
    for (const url of cfg.remoteUrls) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) continue;
        const ctype = String(
          res.headers.get('content-type') || '',
        ).toLowerCase();
        if (ctype.includes('text/html')) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const xobj = parseImageBufferForPdf(buf, url, cfg.trimTransparent);
        if (xobj) {
          imageCache.set(cacheKey, xobj);
          console.log(
            `[ReceiptPDF] Loaded "${cacheKey}" from remote URL ${url} (${xobj.width}x${xobj.height})`,
          );
          return;
        }
      } catch (_) {
        // Try next remote candidate
      }
    }
    console.warn(
      `[ReceiptPDF] Could not fetch "${cacheKey}" from any remote URL.`,
    );
  } finally {
    remoteFetchInFlight.delete(cacheKey);
  }
}

function loadImageXObject(cacheKey) {
  if (imageCache.has(cacheKey)) return imageCache.get(cacheKey);
  const cfg = ASSET_CONFIG[cacheKey];
  if (!cfg) return null;

  const roots = [
    path.resolve(__dirname, '../../frontend/images'),
    path.resolve(__dirname, '../public/images'),
    path.resolve(__dirname, '../assets/images'),
    path.resolve(process.cwd(), 'frontend/images'),
    path.resolve(process.cwd(), 'images'),
  ];

  for (const root of roots) {
    for (const name of cfg.fileNames) {
      const fullPath = findFileCaseInsensitive(root, name);
      if (!fullPath) continue;
      try {
        const xobj = parseImageBufferForPdf(
          fs.readFileSync(fullPath),
          fullPath,
          cfg.trimTransparent,
        );
        if (xobj) {
          imageCache.set(cacheKey, xobj);
          console.log(
            `[ReceiptPDF] Loaded "${cacheKey}" from disk ${fullPath} (${xobj.width}x${xobj.height})`,
          );
          return xobj;
        }
      } catch (err) {
        console.warn(`[ReceiptPDF] Failed reading ${fullPath}:`, err.message);
      }
    }
  }

  // Trigger non-blocking remote preload so subsequent PDFs have the asset cached
  fetchRemoteAssetIntoCache(cacheKey).catch(() => {});
  return null;
}

// Preload logo and signature immediately on server boot
loadImageXObject('logo');
loadImageXObject('signature');

function buildPdf(booking) {
  const pages = [];
  let commands = [];
  let y = 38;

  const logoXObject = loadImageXObject('logo');
  const sigXObject = loadImageXObject('signature');

  const client = booking.user || booking.clientDetails || {};
  const pkg = booking.package || {};
  const total = Number(booking.price || 0);
  const travelCharge = Number(booking.travelCharge || 0);
  const extraDaysCount = Number(booking.extraDaysCount || 0);
  const extraDayRate = Number(booking.extraDayRate || 0);
  const extraDaysCharge = Number(booking.extraDaysCharge || 0);
  const totalDays =
    Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length > 0
      ? booking.eventDateKeys.length
      : Array.isArray(booking.eventSchedule) && booking.eventSchedule.length > 0
        ? booking.eventSchedule.length
        : 1;

  const hasTravelDistance =
    booking.travelDistanceKm !== undefined &&
    booking.travelDistanceKm !== null &&
    Number.isFinite(Number(booking.travelDistanceKm));
  const travelDistanceKm = hasTravelDistance
    ? Number(booking.travelDistanceKm)
    : null;
  const basePackagePrice =
    booking.basePackagePrice !== undefined && booking.basePackagePrice !== null
      ? Number(booking.basePackagePrice)
      : Math.max(total - travelCharge - extraDaysCharge, 0);

  const amountPaid =
    booking.amountPaid !== undefined && booking.amountPaid !== null
      ? Number(booking.amountPaid)
      : booking.paymentStatus === 'paid'
        ? total
        : Math.max(total - Number(booking.balanceDue || 0), 0);
  const balance =
    booking.balanceDue !== undefined && booking.balanceDue !== null
      ? Number(booking.balanceDue)
      : Math.max(total - amountPaid, 0);

  const rawReceiptId = String(
    booking._id || booking.id || booking.razorpayPaymentId || 'RRS-RECEIPT',
  );
  const shortReceiptCode = formatShortReceiptCode(rawReceiptId);

  const paymentStatus =
    balance <= 0
      ? 'FULLY PAID'
      : amountPaid > 0
        ? 'PARTIALLY PAID'
        : 'PAYMENT PENDING';
  const statusPalette =
    balance <= 0
      ? {
          text: COLORS.paidText,
          bg: COLORS.paidBg,
          border: COLORS.paidBorder,
        }
      : amountPaid > 0
        ? {
            text: COLORS.partialText,
            bg: COLORS.partialBg,
            border: COLORS.partialBorder,
          }
        : {
            text: COLORS.pendingText,
            bg: COLORS.pendingBg,
            border: COLORS.pendingBorder,
          };

  const issuedAt = formatDateTime(new Date());
  const location = booking.eventLocation || {};
  const venue = buildCleanVenue(location, booking.venue);

  function addText(value, x, top, size = 9, font = 'F1', color = COLORS.ink) {
    const baseline = PAGE_HEIGHT - top - size * 0.85;
    commands.push(
      `BT /${font} ${size} Tf ${color[0]} ${color[1]} ${color[2]} rg 1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm (${escapePdf(value)}) Tj ET`,
    );
  }

  function addTextRight(
    value,
    rightX,
    top,
    size = 9,
    font = 'F1',
    color = COLORS.ink,
  ) {
    const w = measureTextWidth(value, size, font);
    addText(value, rightX - w, top, size, font, color);
  }

  function addTextCenter(
    value,
    centerX,
    top,
    size = 9,
    font = 'F1',
    color = COLORS.ink,
  ) {
    const w = measureTextWidth(value, size, font);
    addText(value, centerX - w / 2, top, size, font, color);
  }

  function drawRupeeSign(x, top, size = 9, font = 'F1', color = COLORS.ink) {
    const isBold = font === 'F2' || font === 'F3';
    const baseY = PAGE_HEIGHT - top - size * 0.85;
    const h = size * 0.71;
    const w = size * 0.52;
    const strokeW = Math.max(0.55, size * (isBold ? 0.092 : 0.072));

    const px = fx => (x + fx * w).toFixed(2);
    const py = fy => (baseY + fy * h).toFixed(2);

    commands.push(
      [
        'q',
        `${color[0]} ${color[1]} ${color[2]} RG`,
        `${strokeW.toFixed(2)} w`,
        '1 J 1 j',
        `${px(0.05)} ${py(0.96)} m ${px(0.96)} ${py(0.96)} l`,
        `${px(0.05)} ${py(0.66)} m ${px(0.92)} ${py(0.66)} l`,
        `${px(0.24)} ${py(0.96)} m`,
        `${px(0.58)} ${py(0.96)} ${px(0.72)} ${py(0.84)} ${px(0.72)} ${py(0.66)} c`,
        `${px(0.72)} ${py(0.45)} ${px(0.5)} ${py(0.37)} ${px(0.14)} ${py(0.37)} c`,
        `${px(0.74)} ${py(0.01)} l`,
        'S',
        'Q',
      ].join(' '),
    );
  }

  function measureMoneyWidth(value, size = 9, font = 'F1') {
    return (
      size * 0.62 + measureTextWidth(formatAmountNumber(value), size, font)
    );
  }

  function addMoneyText(
    value,
    x,
    top,
    size = 9,
    font = 'F1',
    color = COLORS.ink,
  ) {
    drawRupeeSign(x, top, size, font, color);
    addText(formatAmountNumber(value), x + size * 0.62, top, size, font, color);
  }

  function addMoneyTextRight(
    value,
    rightX,
    top,
    size = 9,
    font = 'F1',
    color = COLORS.ink,
  ) {
    const totalW = measureMoneyWidth(value, size, font);
    addMoneyText(value, rightX - totalW, top, size, font, color);
  }

  function addLine(x1, top1, x2, top2, color = COLORS.divider, width = 0.6) {
    const y1 = PAGE_HEIGHT - top1;
    const y2 = PAGE_HEIGHT - top2;
    commands.push(
      `q ${color[0]} ${color[1]} ${color[2]} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`,
    );
  }

  function addRect(
    x,
    top,
    width,
    height,
    fillColor,
    strokeColor = null,
    lineWidth = 0.7,
  ) {
    const bottom = PAGE_HEIGHT - top - height;
    const parts = ['q'];
    if (fillColor)
      parts.push(`${fillColor[0]} ${fillColor[1]} ${fillColor[2]} rg`);
    if (strokeColor) {
      parts.push(
        `${strokeColor[0]} ${strokeColor[1]} ${strokeColor[2]} RG ${lineWidth} w`,
      );
    }
    parts.push(
      `${x.toFixed(2)} ${bottom.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re`,
    );
    parts.push(fillColor && strokeColor ? 'B' : fillColor ? 'f' : 'S');
    parts.push('Q');
    commands.push(parts.join(' '));
  }

  function addRoundedRect(
    x,
    top,
    width,
    height,
    radius = 6,
    fillColor = null,
    strokeColor = null,
    lineWidth = 0.75,
  ) {
    const r = Math.min(radius, width / 2, height / 2);
    const k = r * 0.55228475;
    const b = PAGE_HEIGHT - top - height;
    const t = b + height;
    const l = x;
    const ri = x + width;

    const pathOps = [
      `${(l + r).toFixed(2)} ${b.toFixed(2)} m`,
      `${(ri - r).toFixed(2)} ${b.toFixed(2)} l`,
      `${(ri - r + k).toFixed(2)} ${b.toFixed(2)} ${ri.toFixed(2)} ${(b + r - k).toFixed(2)} ${ri.toFixed(2)} ${(b + r).toFixed(2)} c`,
      `${ri.toFixed(2)} ${(t - r).toFixed(2)} l`,
      `${ri.toFixed(2)} ${(t - r + k).toFixed(2)} ${(ri - r + k).toFixed(2)} ${t.toFixed(2)} ${(ri - r).toFixed(2)} ${t.toFixed(2)} c`,
      `${(l + r).toFixed(2)} ${t.toFixed(2)} l`,
      `${(l + r - k).toFixed(2)} ${t.toFixed(2)} ${l.toFixed(2)} ${(t - r + k).toFixed(2)} ${l.toFixed(2)} ${(t - r).toFixed(2)} c`,
      `${l.toFixed(2)} ${(b + r).toFixed(2)} l`,
      `${l.toFixed(2)} ${(b + r - k).toFixed(2)} ${(l + r - k).toFixed(2)} ${b.toFixed(2)} ${(l + r).toFixed(2)} ${b.toFixed(2)} c`,
      'h',
    ];

    const parts = ['q'];
    if (fillColor)
      parts.push(`${fillColor[0]} ${fillColor[1]} ${fillColor[2]} rg`);
    if (strokeColor) {
      parts.push(
        `${strokeColor[0]} ${strokeColor[1]} ${strokeColor[2]} RG ${lineWidth} w`,
      );
    }
    parts.push(...pathOps);
    parts.push(fillColor && strokeColor ? 'B' : fillColor ? 'f' : 'S');
    parts.push('Q');
    commands.push(parts.join(' '));
  }

  function drawImageFitLeft(alias, imgObj, leftX, top, maxWidth, maxHeight) {
    if (!imgObj) return { width: 0, height: 0 };
    const aspect = imgObj.width / imgObj.height;
    let drawW = maxWidth;
    let drawH = drawW / aspect;
    if (drawH > maxHeight) {
      drawH = maxHeight;
      drawW = drawH * aspect;
    }
    const offsetY = (maxHeight - drawH) / 2;
    const bottomY = PAGE_HEIGHT - (top + offsetY) - drawH;
    commands.push(
      `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${leftX.toFixed(2)} ${bottomY.toFixed(2)} cm /${alias} Do Q`,
    );
    return { width: drawW, height: drawH };
  }

  function drawImageFit(alias, imgObj, rightX, top, maxWidth, maxHeight) {
    if (!imgObj) return 0;
    const aspect = imgObj.width / imgObj.height;
    let drawW = maxWidth;
    let drawH = drawW / aspect;
    if (drawH > maxHeight) {
      drawH = maxHeight;
      drawW = drawH * aspect;
    }
    const drawX = rightX - drawW;
    const bottomY = PAGE_HEIGHT - top - drawH;
    commands.push(
      `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${bottomY.toFixed(2)} cm /${alias} Do Q`,
    );
    return drawH;
  }

  function drawStatusPill(rightX, top, label, palette) {
    const fontSize = 7.6;
    const textW = measureTextWidth(label, fontSize, 'F2');
    const pillW = textW + 18;
    const pillH = 18;
    const pillX = rightX - pillW;
    addRoundedRect(
      pillX,
      top,
      pillW,
      pillH,
      9,
      palette.bg,
      palette.border,
      0.7,
    );
    addTextCenter(
      label,
      pillX + pillW / 2,
      top + 5.2,
      fontSize,
      'F2',
      palette.text,
    );
  }

  const startPage = (isContinuation = false) => {
    commands = [];
    pages.push(commands);

    addRoundedRect(
      18,
      18,
      PAGE_WIDTH - 36,
      PAGE_HEIGHT - 36,
      8,
      null,
      COLORS.espresso,
      1.4,
    );
    addRoundedRect(
      23,
      23,
      PAGE_WIDTH - 46,
      PAGE_HEIGHT - 46,
      5,
      null,
      COLORS.gold,
      0.7,
    );

    y = 36;

    const hasLogo = Boolean(logoXObject);
    // 1.5x logo size (63pt on Page 1 vs 42pt; 45pt on continuation vs 30pt)
    const logoMaxH = isContinuation ? 45 : 63;
    const logoMaxW = isContinuation ? 68 : 95;
    let textX = LEFT;

    if (hasLogo) {
      const drawn = drawImageFitLeft(
        'ImLogo',
        logoXObject,
        LEFT,
        y,
        logoMaxW,
        logoMaxH,
      );
      textX = LEFT + drawn.width + 12;
    }

    if (isContinuation) {
      addText('RADHA RANI STUDIO', textX, y + 10, 13, 'F3', COLORS.espresso);
      addText(
        `Payment Receipt (${shortReceiptCode}) - Continued`,
        textX,
        y + 26,
        8.2,
        'F1',
        COLORS.muted,
      );
      y += 53;
      addLine(LEFT, y, RIGHT, y, COLORS.gold, 1);
      y += 16;
      return;
    }

    addText('RADHA RANI STUDIO', textX, y + 8, 18.5, 'F3', COLORS.espresso);
    addText(
      'Wedding Photography & Cinematography',
      textX,
      y + 30,
      9.5,
      'F4',
      COLORS.goldDark,
    );
    addText(
      '37A, Vishukiya, Ratanpura, Mau, Uttar Pradesh 221706',
      textX,
      y + 44,
      7.8,
      'F1',
      COLORS.muted,
    );

    addTextRight('PAYMENT RECEIPT', RIGHT, y + 2, 12.5, 'F3', COLORS.espresso);
    drawStatusPill(RIGHT, y + 20, paymentStatus, statusPalette);
    addTextRight(
      `Receipt No: ${shortReceiptCode}`,
      RIGHT,
      y + 43,
      8,
      'F2',
      COLORS.ink,
    );
    addTextRight(`Issued: ${issuedAt}`, RIGHT, y + 54, 7.6, 'F1', COLORS.muted);

    y += 74;
    addLine(LEFT, y, RIGHT, y, COLORS.gold, 1.1);
    y += 14;
  };

  function ensureSpace(height) {
    if (y + height > PAGE_HEIGHT - 58) startPage(true);
  }

  function addSectionHeader(title) {
    ensureSpace(26);
    y += 6;
    addText(title.toUpperCase(), LEFT, y, 8.2, 'F2', COLORS.goldDark);
    addLine(LEFT, y + 12, RIGHT, y + 12, COLORS.border, 0.7);
    y += 18;
  }

  startPage(false);

  addText(
    'Thank you for choosing Radha Rani Studio. Please retain this official receipt for your event records.',
    LEFT,
    y,
    8.6,
    'F4',
    COLORS.muted,
  );
  y += 16;

  // Hero Amount Received Summary Card
  const heroH = 60;
  addRoundedRect(
    LEFT,
    y,
    CONTENT_WIDTH,
    heroH,
    7,
    COLORS.cream,
    COLORS.border,
    0.8,
  );
  addRect(LEFT, y + 6, 3.5, heroH - 12, COLORS.gold);

  addText('TOTAL AMOUNT RECEIVED', LEFT + 16, y + 10, 7.6, 'F2', COLORS.muted);
  addMoneyText(amountPaid, LEFT + 16, y + 23, 19.5, 'F3', COLORS.espresso);

  const dividerX = RIGHT - 188;
  addLine(dividerX, y + 11, dividerX, y + heroH - 11, COLORS.border, 0.7);

  addText('TOTAL PACKAGE', dividerX + 14, y + 11, 7.2, 'F2', COLORS.muted);
  addMoneyTextRight(total, RIGHT - 14, y + 10, 9.2, 'F2', COLORS.ink);

  addLine(dividerX + 14, y + 30, RIGHT - 14, y + 30, COLORS.divider, 0.5);

  addText('REMAINING BALANCE', dividerX + 14, y + 37, 7.2, 'F2', COLORS.muted);
  addMoneyTextRight(
    balance,
    RIGHT - 14,
    y + 36,
    9.8,
    'F2',
    balance <= 0 ? COLORS.paidText : COLORS.goldDark,
  );

  y += heroH + 14;

  // Side-by-Side Detail Cards
  const cardGap = 14;
  const cardW = (CONTENT_WIDTH - cardGap) / 2;
  const cardPad = 12;
  const innerCardW = cardW - cardPad * 2;

  const clientName = client.name || 'Customer';
  const clientEmail = client.email || 'Not provided';
  const clientPhone = client.phoneNumber || 'Not provided';
  const packageName = pkg.name || booking.packageName || 'Photography Package';

  const rawDateLines = buildScheduleDisplayLines(booking);
  const eventDateLines = [];
  rawDateLines.forEach(entry => {
    wrapTextByWidth(entry, innerCardW - 38, 8.2, 'F2').forEach(line => {
      eventDateLines.push(line);
    });
  });

  const clientNameLines = wrapTextByWidth(clientName, innerCardW, 10.2, 'F2');
  const clientEmailLines = wrapTextByWidth(
    clientEmail,
    innerCardW - 38,
    8.2,
    'F1',
  );
  const clientIdLines = wrapTextByWidth(
    rawReceiptId,
    innerCardW - 38,
    7.6,
    'F1',
  );

  const pkgNameLines = wrapTextByWidth(packageName, innerCardW, 10.2, 'F2');
  const venueLines = wrapTextByWidth(venue, innerCardW - 38, 8.2, 'F1');

  const leftCardContentH =
    26 +
    clientNameLines.length * 13 +
    8 +
    clientEmailLines.length * 11 +
    15 +
    clientIdLines.length * 10 +
    14;
  const rightCardContentH =
    26 +
    pkgNameLines.length * 13 +
    8 +
    eventDateLines.length * 11 +
    5 +
    venueLines.length * 11 +
    14;
  const cardH = Math.max(leftCardContentH, rightCardContentH, 104);

  ensureSpace(cardH + 14);

  const leftCardX = LEFT;
  addRoundedRect(
    leftCardX,
    y,
    cardW,
    cardH,
    6,
    COLORS.cream,
    COLORS.border,
    0.75,
  );
  addText(
    'CLIENT DETAILS',
    leftCardX + cardPad,
    y + 10,
    7.4,
    'F2',
    COLORS.goldDark,
  );
  addLine(
    leftCardX + cardPad,
    y + 21,
    leftCardX + cardW - cardPad,
    y + 21,
    COLORS.divider,
    0.5,
  );

  let ly = y + 28;
  clientNameLines.forEach(line => {
    addText(line, leftCardX + cardPad, ly, 10.2, 'F2', COLORS.espresso);
    ly += 13;
  });
  ly += 4;

  addText('Email:', leftCardX + cardPad, ly, 8.1, 'F2', COLORS.muted);
  clientEmailLines.forEach((line, idx) => {
    addText(
      line,
      leftCardX + cardPad + 36,
      ly + idx * 11,
      8.2,
      'F1',
      COLORS.ink,
    );
  });
  ly += clientEmailLines.length * 11 + 4;

  addText('Mobile:', leftCardX + cardPad, ly, 8.1, 'F2', COLORS.muted);
  addText(clientPhone, leftCardX + cardPad + 36, ly, 8.2, 'F1', COLORS.ink);
  ly += 15;

  addText('Ref ID:', leftCardX + cardPad, ly, 7.6, 'F2', COLORS.muted);
  clientIdLines.forEach((line, idx) => {
    addText(
      line,
      leftCardX + cardPad + 36,
      ly + idx * 10,
      7.5,
      'F1',
      COLORS.subtle,
    );
  });

  const rightCardX = LEFT + cardW + cardGap;
  addRoundedRect(
    rightCardX,
    y,
    cardW,
    cardH,
    6,
    COLORS.cream,
    COLORS.border,
    0.75,
  );
  addText(
    'BOOKING DETAILS',
    rightCardX + cardPad,
    y + 10,
    7.4,
    'F2',
    COLORS.goldDark,
  );
  addLine(
    rightCardX + cardPad,
    y + 21,
    rightCardX + cardW - cardPad,
    y + 21,
    COLORS.divider,
    0.5,
  );

  let ry = y + 28;
  pkgNameLines.forEach(line => {
    addText(line, rightCardX + cardPad, ry, 10.2, 'F2', COLORS.espresso);
    ry += 13;
  });
  ry += 4;

  addText(
    totalDays > 1 ? 'Dates:' : 'Date:',
    rightCardX + cardPad,
    ry,
    8.1,
    'F2',
    COLORS.muted,
  );
  eventDateLines.forEach((line, idx) => {
    addText(
      line,
      rightCardX + cardPad + 36,
      ry + idx * 11,
      8.2,
      'F2',
      COLORS.ink,
    );
  });
  ry += eventDateLines.length * 11 + 5;

  addText('Venue:', rightCardX + cardPad, ry, 8.1, 'F2', COLORS.muted);
  venueLines.forEach((line, idx) => {
    addText(
      line,
      rightCardX + cardPad + 36,
      ry + idx * 11,
      8.2,
      'F1',
      COLORS.ink,
    );
  });

  y += cardH + 14;

  // Payment Summary Ledger Table
  addSectionHeader('Payment Summary');

  const ledgerRows = [];
  const hasItemizedExtras =
    extraDaysCharge > 0 || travelCharge > 0 || hasTravelDistance;

  if (hasItemizedExtras) {
    const daysSuffix =
      totalDays > 1
        ? ` (${booking.includedDays || totalDays} day${(booking.includedDays || totalDays) > 1 ? 's' : ''} incl.)`
        : '';
    ledgerRows.push({
      label: `Base Package - ${packageName}${daysSuffix}`,
      amount: basePackagePrice,
    });

    if (extraDaysCharge > 0) {
      const rateNote =
        extraDayRate > 0
          ? ` x Rs. ${formatAmountNumber(extraDayRate).replace(/\.00$/, '')}`
          : '';
      ledgerRows.push({
        label: `Additional Coverage (${extraDaysCount} extra day${extraDaysCount > 1 ? 's' : ''}${rateNote})`,
        amount: extraDaysCharge,
      });
    }

    if (travelCharge > 0) {
      const travelNote = hasTravelDistance
        ? `Travel Cost (${travelDistanceKm} km one-way)`
        : 'Travel Cost';
      ledgerRows.push({
        label: travelNote,
        amount: travelCharge,
      });
    } else if (hasTravelDistance) {
      ledgerRows.push({
        label: `Travel Cost (Free within 25 km; ${travelDistanceKm} km one-way)`,
        amount: 0,
      });
    }

    ledgerRows.push({
      label: 'Total Booking Price',
      amount: total,
      bold: true,
    });
  } else {
    const daysNote = totalDays > 1 ? ` (${totalDays} Days)` : '';
    ledgerRows.push({
      label: `Photography Package - ${packageName}${daysNote}`,
      amount: total,
    });
  }

  ledgerRows.push({
    label: 'Total Amount Received',
    amount: amountPaid,
    bold: true,
    valueColor: COLORS.paidText,
  });

  ensureSpace(24);
  addRect(LEFT, y, CONTENT_WIDTH, 22, COLORS.espresso);
  addText('DESCRIPTION', LEFT + 12, y + 7, 7.8, 'F2', COLORS.white);
  addTextRight('AMOUNT', RIGHT - 12, y + 7, 7.8, 'F2', COLORS.white);
  y += 22;

  ledgerRows.forEach((row, index) => {
    ensureSpace(24);
    if (index % 2 === 1) {
      addRect(LEFT, y, CONTENT_WIDTH, 23, COLORS.cream);
    }
    addText(
      row.label,
      LEFT + 12,
      y + 7.5,
      8.8,
      row.bold ? 'F2' : 'F1',
      row.bold ? COLORS.espresso : COLORS.ink,
    );
    addMoneyTextRight(
      row.amount,
      RIGHT - 12,
      y + 7.5,
      8.8,
      'F2',
      row.valueColor || COLORS.ink,
    );
    addLine(LEFT, y + 23, RIGHT, y + 23, COLORS.divider, 0.5);
    y += 23;
  });

  ensureSpace(28);
  addRect(LEFT, y, CONTENT_WIDTH, 26, COLORS.creamDeep, COLORS.border, 0.7);
  addText(
    'REMAINING BALANCE DUE',
    LEFT + 12,
    y + 8.5,
    8.6,
    'F2',
    COLORS.espresso,
  );
  addMoneyTextRight(
    balance,
    RIGHT - 12,
    y + 8,
    10.2,
    'F3',
    balance <= 0 ? COLORS.paidText : COLORS.goldDark,
  );
  y += 34;

  // Payment History 4-Column Table
  const entries = Array.isArray(booking.paymentEntries)
    ? booking.paymentEntries
    : [];

  if (entries.length) {
    addSectionHeader('Payment History');

    const colNumX = LEFT + 10;
    const colDateX = LEFT + 32;
    const colMethodX = LEFT + 130;
    const colRefX = LEFT + 225;

    ensureSpace(22);
    addRect(LEFT, y, CONTENT_WIDTH, 20, COLORS.creamDeep, COLORS.border, 0.6);
    addText('#', colNumX, y + 6.5, 7.5, 'F2', COLORS.espresso);
    addText('DATE', colDateX, y + 6.5, 7.5, 'F2', COLORS.espresso);
    addText('METHOD', colMethodX, y + 6.5, 7.5, 'F2', COLORS.espresso);
    addText('REFERENCE ID', colRefX, y + 6.5, 7.5, 'F2', COLORS.espresso);
    addTextRight('AMOUNT', RIGHT - 10, y + 6.5, 7.5, 'F2', COLORS.espresso);
    y += 20;

    entries.forEach((entry, index) => {
      const method = String(entry.method || 'payment')
        .replace(/_/g, ' ')
        .toUpperCase();
      const reference = entry.referenceId || '-';
      const refLines = wrapTextByWidth(reference, 185, 8, 'F1');
      const rowH = Math.max(21, refLines.length * 10 + 10);

      ensureSpace(rowH);
      if (index % 2 === 1) {
        addRect(LEFT, y, CONTENT_WIDTH, rowH, COLORS.cream);
      }

      addText(String(index + 1), colNumX, y + 6.5, 8.2, 'F1', COLORS.muted);
      addText(
        formatShortDate(entry.paidAt),
        colDateX,
        y + 6.5,
        8.2,
        'F1',
        COLORS.ink,
      );
      addText(method, colMethodX, y + 6.5, 8, 'F2', COLORS.espresso);
      refLines.forEach((line, idx) => {
        addText(line, colRefX, y + 6.5 + idx * 10, 8, 'F1', COLORS.muted);
      });
      addMoneyTextRight(
        entry.amount,
        RIGHT - 10,
        y + 6.5,
        8.4,
        'F2',
        COLORS.ink,
      );
      addLine(LEFT, y + rowH, RIGHT, y + rowH, COLORS.divider, 0.5);
      y += rowH;
    });

    y += 14;
  }

  // Bottom Sign-Off & Terms Block (1.5x signature: 222x78pt vs previous 148x52pt)
  const sigMaxW = 222;
  const sigMaxH = 78;
  const bottomBlockHeight = 122;
  const targetBottomY = PAGE_HEIGHT - 58 - bottomBlockHeight;

  if (y + bottomBlockHeight > PAGE_HEIGHT - 58) {
    startPage(true);
  } else if (y < targetBottomY) {
    y = targetBottomY;
  }

  addLine(LEFT, y, RIGHT, y, COLORS.gold, 0.9);
  const signRowTop = y + 10;

  addText(
    'TERMS & STUDIO CONTACT',
    LEFT,
    signRowTop,
    7.6,
    'F2',
    COLORS.goldDark,
  );
  const noteLines = wrapTextByWidth(
    'Please contact Radha Rani Studio if any detail needs correction. Event schedule, coverage timings, and venue logistics should be confirmed directly with the studio.',
    255,
    7.8,
    'F1',
  );
  let noteY = signRowTop + 13;
  noteLines.forEach(line => {
    addText(line, LEFT, noteY, 7.8, 'F1', COLORS.muted);
    noteY += 10.5;
  });
  noteY += 6;
  addText(
    '+91 7458006822  |  radharanistudio2026@gmail.com',
    LEFT,
    noteY,
    8.1,
    'F2',
    COLORS.espresso,
  );
  addText(
    'https://radharanistudio.in',
    LEFT,
    noteY + 12,
    8,
    'F1',
    COLORS.goldDark,
  );

  let sigCaptionY = signRowTop + 72;
  if (sigXObject) {
    const drawnH = drawImageFit(
      'ImSig',
      sigXObject,
      RIGHT - 2,
      signRowTop - 2,
      sigMaxW,
      sigMaxH,
    );
    sigCaptionY = Math.max(signRowTop - 2 + drawnH + 4, signRowTop + 72);
  } else {
    addTextRight(
      'Prashant',
      RIGHT - 16,
      signRowTop + 26,
      22,
      'F4',
      COLORS.espresso,
    );
  }

  addLine(RIGHT - 226, sigCaptionY, RIGHT, sigCaptionY, COLORS.border, 0.8);
  addTextRight('Prashant', RIGHT, sigCaptionY + 6, 8.6, 'F2', COLORS.espresso);
  addTextRight(
    'Authorized Signatory, Radha Rani Studio',
    RIGHT,
    sigCaptionY + 17,
    7.5,
    'F1',
    COLORS.muted,
  );

  // Build PDF Object Table
  const objects = [];
  let nextObjId = 7;

  let logoObj = null;
  if (logoXObject) {
    const rgbId = nextObjId++;
    const maskId =
      logoXObject.type === 'png' && logoXObject.smaskCompressed
        ? nextObjId++
        : null;
    logoObj = { rgbId, maskId, xobj: logoXObject };
  }

  let sigObj = null;
  if (sigXObject) {
    const rgbId = nextObjId++;
    const maskId =
      sigXObject.type === 'png' && sigXObject.smaskCompressed
        ? nextObjId++
        : null;
    sigObj = { rgbId, maskId, xobj: sigXObject };
  }

  const pageObjectIds = pages.map((_, index) => nextObjId + index * 2);

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[5] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>';
  objects[6] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>';

  const streamEnd = Buffer.from('\nendstream', 'ascii');
  [logoObj, sigObj].filter(Boolean).forEach(imgEntry => {
    if (imgEntry.xobj.type === 'jpeg') {
      const jpgHeader = Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${imgEntry.xobj.width} /Height ${imgEntry.xobj.height} /ColorSpace ${imgEntry.xobj.colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgEntry.xobj.jpegBuffer.length} >>\nstream\n`,
        'ascii',
      );
      objects[imgEntry.rgbId] = Buffer.concat([
        jpgHeader,
        imgEntry.xobj.jpegBuffer,
        streamEnd,
      ]);
      return;
    }

    const smaskBuf = imgEntry.xobj.smaskCompressed;
    const maskPart =
      imgEntry.maskId && smaskBuf ? ` /SMask ${imgEntry.maskId} 0 R` : '';
    const rgbHeader = Buffer.from(
      `<< /Type /XObject /Subtype /Image /Width ${imgEntry.xobj.width} /Height ${imgEntry.xobj.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${maskPart} /Length ${imgEntry.xobj.rgbCompressed.length} >>\nstream\n`,
      'ascii',
    );
    objects[imgEntry.rgbId] = Buffer.concat([
      rgbHeader,
      imgEntry.xobj.rgbCompressed,
      streamEnd,
    ]);

    if (imgEntry.maskId && smaskBuf) {
      const maskHeader = Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${imgEntry.xobj.width} /Height ${imgEntry.xobj.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${smaskBuf.length} >>\nstream\n`,
        'ascii',
      );
      objects[imgEntry.maskId] = Buffer.concat([
        maskHeader,
        smaskBuf,
        streamEnd,
      ]);
    }
  });

  pages.forEach((pageCommands, index) => {
    const pageId = pageObjectIds[index];
    const streamId = pageId + 1;
    const leftFooter = `Page ${index + 1} of ${pages.length}`;
    const rightFooter = 'Radha Rani Studio  |  Official Payment Receipt';
    const rightFooterW = measureTextWidth(rightFooter, 7.5, 'F1');

    pageCommands.push(
      `q ${COLORS.divider[0]} ${COLORS.divider[1]} ${COLORS.divider[2]} RG 0.5 w ${LEFT} 45 m ${RIGHT} 45 l S Q`,
      `BT /F1 7.5 Tf ${COLORS.subtle[0]} ${COLORS.subtle[1]} ${COLORS.subtle[2]} rg 1 0 0 1 ${LEFT} 32 Tm (${escapePdf(leftFooter)}) Tj ET`,
      `BT /F1 7.5 Tf ${COLORS.subtle[0]} ${COLORS.subtle[1]} ${COLORS.subtle[2]} rg 1 0 0 1 ${(RIGHT - rightFooterW).toFixed(2)} 32 Tm (${escapePdf(rightFooter)}) Tj ET`,
    );

    const stream = `${pageCommands.join('\n')}\n`;
    const length = Buffer.byteLength(stream, 'ascii');

    const xobjs = [];
    if (logoObj && stream.includes('/ImLogo Do'))
      xobjs.push(`/ImLogo ${logoObj.rgbId} 0 R`);
    if (sigObj && stream.includes('/ImSig Do'))
      xobjs.push(`/ImSig ${sigObj.rgbId} 0 R`);
    const xobjDict = xobjs.length ? ` /XObject << ${xobjs.join(' ')} >>` : '';

    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xobjDict} >> /Contents ${streamId} 0 R >>`;
    objects[streamId] = `<< /Length ${length} >>\nstream\n${stream}endstream`;
  });

  const parts = [Buffer.from('%PDF-1.4\n%RRS\n', 'ascii')];
  const offsets = [0];
  let byteLength = parts[0].length;

  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = byteLength;
    const objBody = Buffer.isBuffer(objects[id])
      ? objects[id]
      : Buffer.from(objects[id], 'ascii');
    const chunk = Buffer.concat([
      Buffer.from(`${id} 0 obj\n`, 'ascii'),
      objBody,
      Buffer.from('\nendobj\n', 'ascii'),
    ]);
    parts.push(chunk);
    byteLength += chunk.length;
  }

  const xrefOffset = byteLength;
  let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `${xref}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  parts.push(Buffer.from(trailer, 'ascii'));

  return Buffer.concat(parts);
}

module.exports = buildPdf;
