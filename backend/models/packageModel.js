const mongoose = require('mongoose');
const slugify = require('slugify');

const packageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'A photography package must have a name'],
      unique: true,
      trim: true,
      maxlength: [50, 'A package name must have less or equal to 50 characters']
    },
    slug: String,
    price: {
      type: Number,
      required: [true, 'A package must have a price'],
      min: [1, 'A package price must be greater than zero']
    },
    // Retained as an optional legacy field for backwards compatibility.
    // The homepage, admin editor and WhatsApp package list do not use it.
    summary: {
      type: String,
      trim: true,
      default: '',
      maxlength: [240, 'Package summary must be 240 characters or fewer']
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Package description must be 2000 characters or fewer']
    },
    catalogueVersion: { type: Number, default: 2 },
    // Homepage presentation fields. These are stored in MongoDB so the card
    // never needs a matching hardcoded HTML block.
    displayTitle: { type: String, trim: true, maxlength: 50, default: '' },
    displaySubtitle: { type: String, trim: true, maxlength: 40, default: 'Package' },
    priceLabel: { type: String, trim: true, maxlength: 40, default: 'Starting from' },
    badgeText: { type: String, trim: true, maxlength: 35, default: '' },
    highlightFeature: { type: String, trim: true, maxlength: 100, default: '' },
    displayOrder: { type: Number, min: 0, max: 9999, default: 0 },
    features: { type: [String], default: [] },
    excludedFeatures: { type: [String], default: [] },
    imageCover: {
      type: String,
      required: [true, 'A package must have a cover image'],
      trim: true
    },
    images: { type: [String], default: [] },
    // Booking rules are package-specific, not inferred from package names.
    includedDays: { type: Number, min: 1, max: 4, default: 1 },
    extraDayRate: { type: Number, min: 0, default: 0 },
    maxDays: { type: Number, min: 1, max: 4, default: 4 },
    cloudServiceEligible: { type: Boolean, default: false },
    active: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

// One-time compatibility defaults for records created before the dynamic
// catalogue fields existed. catalogueVersion prevents these defaults from
// overwriting intentional empty arrays after an administrator edits a package.
packageSchema.pre('init', function (raw) {
  const legacy = Number(raw.catalogueVersion || 0) < 2;
  if (!legacy) return;

  const name = String(raw.name || '').toLowerCase();
  const smallOrBasic = name.includes('small') || name.includes('basic');
  const standardOrPremium = name.includes('standard') || name.includes('premium');

  if (raw.displayTitle == null) raw.displayTitle = String(raw.name || '').replace(/\s*package\s*$/i, '');
  if (raw.displaySubtitle == null) raw.displaySubtitle = 'Package';
  if (raw.priceLabel == null) raw.priceLabel = 'Starting from';
  if (raw.badgeText == null) raw.badgeText = name.includes('standard') ? 'Most Popular' : '';
  if (raw.highlightFeature == null) raw.highlightFeature = standardOrPremium ? '🎁 Free Pendrive Included' : '';

  // The original Mongoose schema defaulted features to [], while the original
  // homepage held the actual inclusions. Restore those four known legacy cards
  // only for records that have not yet been migrated.
  if (raw.features == null || (Array.isArray(raw.features) && raw.features.length === 0)) {
    if (name.includes('small')) {
      raw.features = [
        'Birthday Party Coverage', '1 Photographer',
        '2-3 Hours Coverage', '50-80 Edited Photos',
      ];
    } else if (name.includes('basic')) {
      raw.features = [
        'Single Event', '1 Photographer + 1 Videographer',
        'Traditional Coverage',
      ];
    } else if (name.includes('standard')) {
      raw.features = [
        'Full Wedding Coverage', 'Candid + Traditional',
        'Cinematic Video', 'Album Included',
        'All Data Delivered in Pendrive',
      ];
    } else if (name.includes('premium')) {
      raw.features = [
        '2–3 Days Coverage', 'Drone Included 🚁', 'Full Cinematic Film',
        'All Data Delivered in Pendrive', 'Premium Album', 'Instagram Reels',
      ];
    }
  }

  if (raw.excludedFeatures == null || (Array.isArray(raw.excludedFeatures) && raw.excludedFeatures.length === 0)) {
    if (name.includes('small') || name.includes('basic')) {
      raw.excludedFeatures = [
        'All Data Delivered in Pendrive',
        'Cinematic Video',
        'Album',
      ];
    } else if (name.includes('standard')) {
      raw.excludedFeatures = ['Drone Coverage'];
    }
  }

  if (!raw.imageCover) {
    if (name.includes('small')) raw.imageCover = 'https://media.radharanistudio.in/images/birthday_image.jpg';
    else if (name.includes('basic')) raw.imageCover = 'https://media.radharanistudio.in/images/image8.webp';
    else if (name.includes('standard')) raw.imageCover = 'https://media.radharanistudio.in/images/image3.webp';
    else if (name.includes('premium')) raw.imageCover = 'https://media.radharanistudio.in/images/slide-drone-image.webp';
  }

  if (raw.displayOrder == null) {
    raw.displayOrder = name.includes('small') ? 10 : name.includes('basic') ? 20 : name.includes('standard') ? 30 : name.includes('premium') ? 40 : 100;
  }
  if (raw.includedDays == null) raw.includedDays = smallOrBasic ? 1 : 4;
  if (raw.extraDayRate == null) raw.extraDayRate = 0;
  if (raw.maxDays == null) raw.maxDays = smallOrBasic ? 1 : 4;
  if (raw.cloudServiceEligible == null) raw.cloudServiceEligible = standardOrPremium;

  raw.catalogueVersion = 2;
});

// DOCUMENT MIDDLEWARE: Create a slug for clean URLs before saving
packageSchema.pre('save', function(next) {
  this.slug = slugify(this.name, { lower: true });
  next();
});

const Package = mongoose.model('Package', packageSchema);

module.exports = Package;