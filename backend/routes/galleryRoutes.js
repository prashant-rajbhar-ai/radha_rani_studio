const crypto = require('crypto');
const path = require('path');
const express = require('express');
const {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectsCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const Booking = require('../models/bookingModel');
const { protect, restrictTo } = require('../controllers/authController');
const { CLOUD_PLANS } = require('../utils/cloudPlanService');

const router = express.Router();

const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const BUCKET =
  process.env.R2_CLIENT_GALLERY_BUCKET || 'radha-rani-client-galleries';
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);
const ALLOWED_ALBUMS = new Set(['photos', 'videos', 'reels']);
const ALLOWED_RETENTION_DAYS = new Set([0, 7, 90, 180, 365]);

function isCloudEligibleBooking(booking) {
  // A finalized cancellation revokes client and guest access to this gallery.
  // A pending cancellation request does not, because the booking is still active.
  if (
    booking.bookingStatus === 'cancelled' ||
    booking.paymentStatus === 'cancelled'
  ) {
    return false;
  }
  if (booking.cloudServiceEnabled === false) return false;
  if (Number(booking.cloudRetentionDays) === 0) return false;
  return booking.package?.cloudServiceEligible === true;
}

function getBookingGalleryPrefix(booking) {
  if (
    booking.galleryFolderPrefix &&
    String(booking.galleryFolderPrefix).trim()
  ) {
    return `${String(booking.galleryFolderPrefix)
      .trim()
      .replace(/^\/+|\/+$/g, '')}/`;
  }
  const refDate = booking.eventDate
    ? new Date(booking.eventDate)
    : new Date(booking.createdAt || Date.now());
  const year = Number.isNaN(refDate.getTime())
    ? '2026'
    : String(refDate.getFullYear());
  return `weddings/${year}/${String(booking._id)}/`;
}

function getIndiaDateKey(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const get = type => parts.find(part => part.type === type)?.value;

  return `${get('year')}-${get('month')}-${get('day')}`;
}

function getBookingWeddingDateKey(booking) {
  const scheduledEvents = (
    Array.isArray(booking.eventSchedule) ? booking.eventSchedule : []
  )
    .filter(event => /^\d{4}-\d{2}-\d{2}$/.test(String(event.dateKey || '')))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const weddingEvent = scheduledEvents.find(event =>
    /wedding/i.test(String(event.eventLabel || '')),
  );

  const weddingDateKey =
    weddingEvent?.dateKey ||
    scheduledEvents[scheduledEvents.length - 1]?.dateKey ||
    booking.eventDateKey ||
    getIndiaDateKey(booking.eventDate);

  if (!weddingDateKey || !/^\d{4}-\d{2}-\d{2}$/.test(weddingDateKey)) {
    throw new Error('A valid wedding date is required.');
  }

  return weddingDateKey;
}

function getExpiryFromWeddingDate(booking, days) {
  const weddingDateKey = getBookingWeddingDateKey(booking);
  const [year, month, day] = weddingDateKey.split('-').map(Number);

  // Calculate expiry at the end of the specified day in IST.
  const expiryDate = new Date(Date.UTC(year, month - 1, day + days));
  const expiryDateKey = expiryDate.toISOString().slice(0, 10);

  return new Date(`${expiryDateKey}T23:59:59.999+05:30`);
}

function getGuestAccessExpiryFromWeddingDate(booking, days) {
  return getExpiryFromWeddingDate(booking, days);
}

function getEligibleGuestAccessDays(booking, effectiveCloudDays) {
  const cloudDays = Number(effectiveCloudDays);
  const planDays = cloudDays === 7 ? 7 : cloudDays >= 90 ? 15 : 0;
  const storedDays = Math.max(0, Number(booking.guestAccessDays) || 0);

  // Keep a previously stored entitlement even when the free-plan switch is
  // later disabled. For older bookings created before guestAccessDays was
  // populated, fall back to the currently configured plan entitlement.
  const configuredDays =
    cloudDays === 7
      ? Math.max(0, Number(CLOUD_PLANS['7d']?.guestDays) || 0)
      : cloudDays >= 90
        ? 15
        : 0;
  const entitledDays = storedDays > 0 ? storedDays : configuredDays;

  return planDays > 0 && entitledDays > 0
    ? Math.min(planDays, entitledDays)
    : 0;
}

function getEffectiveCloudExpiry(booking) {
  const rawDays =
    booking.cloudRetentionDays !== undefined &&
    booking.cloudRetentionDays !== null
      ? Number(booking.cloudRetentionDays)
      : 7;

  if (rawDays <= 0) return null;

  try {
    // Client gallery retention always starts from the wedding date.
    return getExpiryFromWeddingDate(booking, rawDays);
  } catch (error) {
    // Legacy fallback for bookings without a valid wedding date.
    if (booking.cloudExpiresAt) {
      return new Date(booking.cloudExpiresAt);
    }

    const anchor = booking.galleryPublishedAt
      ? new Date(booking.galleryPublishedAt)
      : booking.eventDate
        ? new Date(booking.eventDate)
        : new Date(booking.createdAt || Date.now());

    return new Date(anchor.getTime() + rawDays * 86400000);
  }
}

async function listSignedAlbum(prefix, albumName, expiresIn = 3600) {
  const response = await r2Client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: prefix,
    }),
  );

  const files = (response.Contents || []).filter(
    obj => obj.Key && !obj.Key.endsWith('/') && (obj.Size || 0) > 0,
  );

  return Promise.all(
    files.map(async obj => {
      const fileName = path.basename(obj.Key);
      const ext = path.extname(fileName).toLowerCase();
      const mediaType = VIDEO_EXTS.has(ext) ? 'video' : 'image';

      const [previewUrl, downloadUrl] = await Promise.all([
        getSignedUrl(
          r2Client,
          new GetObjectCommand({ Bucket: BUCKET, Key: obj.Key }),
          { expiresIn },
        ),
        getSignedUrl(
          r2Client,
          new GetObjectCommand({
            Bucket: BUCKET,
            Key: obj.Key,
            ResponseContentDisposition: `attachment; filename="${fileName.replace(/"/g, '')}"`,
          }),
          { expiresIn },
        ),
      ]);

      return {
        key: obj.Key,
        fileName,
        mediaType,
        album: albumName,
        sizeBytes: obj.Size || 0,
        previewUrl,
        downloadUrl,
      };
    }),
  );
}

async function deletePrefixFromR2(prefix) {
  let continuationToken;
  do {
    const listed = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
    );
    const keys = (listed.Contents || []).map(item => item.Key).filter(Boolean);
    if (keys.length > 0) {
      await r2Client.send(
        new DeleteObjectsCommand({
          Bucket: BUCKET,
          Delete: {
            Objects: keys.map(Key => ({ Key })),
            Quiet: true,
          },
        }),
      );
    }
    continuationToken = listed.IsTruncated
      ? listed.NextContinuationToken
      : undefined;
  } while (continuationToken);
}

router.get('/guest/:code', async (req, res) => {
  try {
    const code = String(req.params.code || '')
      .trim()
      .toUpperCase();
    if (!code) {
      return res
        .status(400)
        .json({ status: 'fail', message: 'Gallery code is required.' });
    }

    const booking = await Booking.findOne({ guestAccessCode: code }).populate(
      'package',
      'name cloudServiceEligible',
    );
    if (!booking) {
      return res
        .status(404)
        .json({ status: 'fail', message: 'Invalid gallery code.' });
    }

    if (!isCloudEligibleBooking(booking) || !booking.guestAccessApproved) {
      return res.status(403).json({
        status: 'fail',
        reason: 'not_approved',
        message: 'Guest photo sharing has not been enabled for this event yet.',
      });
    }

    const now = Date.now();
    const expiresMs = booking.guestAccessExpiresAt
      ? new Date(booking.guestAccessExpiresAt).getTime()
      : 0;

    if (!expiresMs || now > expiresMs) {
      return res.status(403).json({
        status: 'fail',
        reason: 'expired',
        message:
          'The guest photo window has ended. This gallery is now private to the client.',
      });
    }

    const basePrefix = getBookingGalleryPrefix(booking);
    const allPhotos = await listSignedAlbum(
      `${basePrefix}photos/`,
      'photos',
      3600,
    );
    const photosOnly = allPhotos.filter(item => {
      const ext = path.extname(item.fileName).toLowerCase();
      return item.mediaType === 'image' && IMAGE_EXTS.has(ext);
    });

    return res.status(200).json({
      status: 'success',
      data: {
        title: booking.package?.name
          ? `${booking.package.name} — Guest Photos`
          : 'Wedding Guest Photos',
        guestAccessExpiresAt: booking.guestAccessExpiresAt,
        daysRemaining: Math.max(0, Math.ceil((expiresMs - now) / 86400000)),
        photos: photosOnly,
      },
    });
  } catch (err) {
    console.error('Error loading guest gallery:', err);
    return res
      .status(500)
      .json({ status: 'error', message: 'Could not load guest gallery.' });
  }
});

router.get('/client', protect, async (req, res) => {
  try {
    const email = String(req.user?.email || req.query.email || '')
      .trim()
      .toLowerCase();
    if (!email) {
      return res.status(400).json({
        status: 'fail',
        message: 'Authenticated client email is required.',
      });
    }

    const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const emailRegex = new RegExp(`^${escapedEmail}$`, 'i');

    const filter = {
      paymentStatus: { $in: ['partially_paid', 'paid'] },
      $or: [
        { 'clientDetails.email': emailRegex },
        ...(req.user?._id ? [{ user: req.user._id }] : []),
      ],
    };

    const bookings = await Booking.find(filter)
      .populate('package', 'name cloudServiceEligible')
      .sort({ eventDate: -1 });

    const galleries = [];

    for (const booking of bookings) {
      if (!isCloudEligibleBooking(booking)) continue;

      const retentionDays =
        booking.cloudRetentionDays !== undefined &&
        booking.cloudRetentionDays !== null
          ? Number(booking.cloudRetentionDays)
          : 7;
      if (retentionDays <= 0) continue;

      const retentionMonths =
        retentionDays >= 30 ? Math.max(1, Math.round(retentionDays / 30)) : 0;
      const expiresAt = getEffectiveCloudExpiry(booking);

      if (Date.now() > expiresAt.getTime()) continue;

      const basePrefix = getBookingGalleryPrefix(booking);
      const [photos, videos, reels] = await Promise.all([
        listSignedAlbum(`${basePrefix}photos/`, 'photos', 3600),
        listSignedAlbum(`${basePrefix}videos/`, 'videos', 3600),
        listSignedAlbum(`${basePrefix}reels/`, 'reels', 3600),
      ]);

      galleries.push({
        bookingId: String(booking._id),
        folderPrefix: basePrefix,
        title: booking.package?.name || 'Wedding Gallery',
        clientName: booking.clientDetails?.name || req.user?.name || '',
        weddingDateKey: getBookingWeddingDateKey(booking),
        guestAccessCode: booking.guestAccessCode || '',
        guestAccessApproved: Boolean(booking.guestAccessApproved),
        guestAccessDays: booking.guestAccessDays || 0,
        guestAccessExpiresAt: booking.guestAccessExpiresAt || null,
        retentionDays,
        retentionMonths,
        expiresAt,
        items: [...photos, ...videos, ...reels],
      });
    }

    return res.status(200).json({ status: 'success', data: { galleries } });
  } catch (err) {
    console.error('Error loading client gallery:', err);
    return res
      .status(500)
      .json({ status: 'error', message: 'Could not load client gallery.' });
  }
});

router.post(
  '/admin/:bookingId/upload-url',
  protect,
  restrictTo('admin'),
  async (req, res) => {
    try {
      const booking = await Booking.findById(req.params.bookingId);
      if (!booking) {
        return res
          .status(404)
          .json({ status: 'fail', message: 'Booking not found.' });
      }

      if (!isCloudEligibleBooking(booking)) {
        return res.status(400).json({
          status: 'fail',
          message:
            'Cloud gallery uploads are only available for Standard and Premium bookings with cloud enabled.',
        });
      }

      const album = ALLOWED_ALBUMS.has(
        String(req.body.album || '').toLowerCase(),
      )
        ? String(req.body.album).toLowerCase()
        : 'photos';
      const fileName = String(req.body.fileName || '').trim();
      const contentType =
        String(req.body.contentType || '').trim() || 'application/octet-stream';

      if (!fileName) {
        return res
          .status(400)
          .json({ status: 'fail', message: 'fileName is required.' });
      }

      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const basePrefix = getBookingGalleryPrefix(booking);
      const objectKey = `${basePrefix}${album}/${Date.now()}-${safeName}`;

      const uploadUrl = await getSignedUrl(
        r2Client,
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: objectKey,
          ContentType: contentType,
        }),
        { expiresIn: 900 },
      );

      return res.status(200).json({
        status: 'success',
        data: { uploadUrl, objectKey, album },
      });
    } catch (err) {
      console.error('Error creating R2 upload URL:', err);
      return res
        .status(500)
        .json({ status: 'error', message: 'Could not create upload URL.' });
    }
  },
);

router.patch(
  '/admin/:bookingId/guest-access',
  protect,
  restrictTo('admin'),
  async (req, res) => {
    try {
      const booking = await Booking.findById(req.params.bookingId);
      if (!booking) {
        return res
          .status(404)
          .json({ status: 'fail', message: 'Booking not found.' });
      }

      if (!isCloudEligibleBooking(booking)) {
        return res.status(400).json({
          status: 'fail',
          message:
            'Cloud gallery settings are only available for Standard and Premium bookings with cloud enabled.',
        });
      }

      if (typeof req.body.folderPrefix === 'string') {
        booking.galleryFolderPrefix = req.body.folderPrefix.trim();
      }

      if (req.body.cloudRetentionDays !== undefined) {
        const chosenDays = Number(req.body.cloudRetentionDays);
        if (ALLOWED_RETENTION_DAYS.has(chosenDays)) {
          booking.cloudRetentionDays = chosenDays;
          booking.cloudServiceEnabled = chosenDays > 0;
          if (chosenDays === 0) {
            // Opting out revokes guest access. Switching between eligible
            // cloud durations does not automatically revoke an active QR.
            booking.guestAccessApproved = false;
            booking.guestAccessDays = 0;
            booking.guestAccessExpiresAt = null;
          } else {
            // Do not grant free guest QR to a booking created while the free
            // guest feature is disabled. Preserve any existing 7-day grant.
            booking.guestAccessDays =
              chosenDays === 7
                ? Math.min(7, Math.max(0, Number(booking.guestAccessDays) || 0))
                : 15;
            if (booking.guestAccessApproved) {
              booking.guestAccessExpiresAt = getGuestAccessExpiryFromWeddingDate(
                booking,
                booking.guestAccessDays,
              );
            }
          }
        }
      }

      const effectiveDays =
        booking.cloudRetentionDays !== undefined &&
        booking.cloudRetentionDays !== null
          ? Number(booking.cloudRetentionDays)
          : 7;

      if (req.body.publishGallery && effectiveDays > 0) {
        booking.galleryPublishedAt = new Date();
        booking.cloudExpiresAt = getEffectiveCloudExpiry(booking);
      }

      if (req.body.approved !== undefined) {
        const approved = Boolean(req.body.approved);

        const days = approved
          ? getEligibleGuestAccessDays(booking, effectiveDays)
          : 0;

        if (approved && days <= 0) {
          return res.status(400).json({
            status: 'fail',
            message:
              'Guest QR access is not included in this cloud plan. Choose the free 7-day preview or a paid cloud plan.',
          });
        }

        let guestExpiry = null;

        if (approved) {
          try {
            // Both free and paid guest windows begin from the wedding date.
            guestExpiry = getGuestAccessExpiryFromWeddingDate(booking, days);
          } catch (error) {
            return res.status(400).json({
              status: 'fail',
              message: error.message,
            });
          }

          if (guestExpiry.getTime() <= Date.now()) {
            return res.status(400).json({
              status: 'fail',
              message: `The ${days}-day guest sharing period has already ended.`,
            });
          }

          if (!booking.guestAccessCode) {
            booking.guestAccessCode = `RRS${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          }
        }

        booking.guestAccessApproved = approved;
        booking.guestAccessDays = days;
        booking.guestAccessExpiresAt = guestExpiry;
      }

      await booking.save();

      return res.status(200).json({
        status: 'success',
        data: {
          bookingId: String(booking._id),
          folderPrefix: getBookingGalleryPrefix(booking),
          weddingDateKey: getBookingWeddingDateKey(booking),
          cloudPlan: booking.cloudPlan || '7d',
          cloudServiceEnabled: booking.cloudServiceEnabled !== false,
          cloudRetentionDays: effectiveDays,
          cloudExpiresAt:
            effectiveDays > 0 ? getEffectiveCloudExpiry(booking) : null,
          guestAccessCode: booking.guestAccessCode || '',
          guestAccessApproved: Boolean(booking.guestAccessApproved),
          guestAccessDays: booking.guestAccessDays || 0,
          guestAccessExpiresAt: booking.guestAccessExpiresAt || null,
          guestUrl: booking.guestAccessCode
            ? `https://radharanistudio.in/g/${booking.guestAccessCode}`
            : '',
        },
      });
    } catch (err) {
      console.error('Error updating gallery settings:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Could not update gallery settings.',
      });
    }
  },
);

router.post(
  '/admin/cleanup-expired',
  protect,
  restrictTo('admin'),
  async (req, res) => {
    try {
      const now = new Date();
      const candidates = await Booking.find({
        paymentStatus: { $in: ['partially_paid', 'paid'] },
      });

      const deletedPrefixes = [];
      for (const booking of candidates) {
        const expiresAt = getEffectiveCloudExpiry(booking);
        if (now > expiresAt) {
          const prefix = getBookingGalleryPrefix(booking);
          await deletePrefixFromR2(prefix);
          deletedPrefixes.push(prefix);
        }
      }

      return res.status(200).json({
        status: 'success',
        data: { deletedCount: deletedPrefixes.length, deletedPrefixes },
      });
    } catch (err) {
      console.error('Cleanup error:', err);
      return res
        .status(500)
        .json({ status: 'error', message: 'Cleanup failed.' });
    }
  },
);

module.exports = router;
