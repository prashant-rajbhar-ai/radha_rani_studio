const Package = require('./../models/packageModel');
const Booking = require('./../models/bookingModel');
const catchAsync = require('./../utils/catchAsync');
const AppError = require('./../utils/appError');

const EDITABLE_FIELDS = [
  'name', 'price', 'description', 'displayTitle',
  'displaySubtitle', 'priceLabel', 'badgeText', 'highlightFeature',
  'displayOrder', 'features', 'excludedFeatures', 'imageCover', 'images',
  'includedDays', 'extraDayRate', 'maxDays', 'cloudServiceEligible', 'active',
];

function lines(value) {
  if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(Boolean);
  return String(value || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean);
}

function cleanPackageInput(body = {}) {
  const clean = {};
  EDITABLE_FIELDS.forEach(field => {
    if (Object.prototype.hasOwnProperty.call(body, field)) clean[field] = body[field];
  });
  if (Object.prototype.hasOwnProperty.call(clean, 'features')) clean.features = lines(clean.features);
  if (Object.prototype.hasOwnProperty.call(clean, 'excludedFeatures')) clean.excludedFeatures = lines(clean.excludedFeatures);
  if (Object.prototype.hasOwnProperty.call(clean, 'images')) clean.images = lines(clean.images);
  if (Object.prototype.hasOwnProperty.call(clean, 'name')) clean.name = String(clean.name || '').trim();
  if (Object.prototype.hasOwnProperty.call(clean, 'imageCover')) clean.imageCover = String(clean.imageCover || '').trim();
  if (Object.prototype.hasOwnProperty.call(clean, 'price')) clean.price = Number(clean.price);
  if (Object.prototype.hasOwnProperty.call(clean, 'displayOrder')) clean.displayOrder = Number(clean.displayOrder || 0);
  if (Object.prototype.hasOwnProperty.call(clean, 'includedDays')) clean.includedDays = Number(clean.includedDays);
  if (Object.prototype.hasOwnProperty.call(clean, 'extraDayRate')) clean.extraDayRate = Number(clean.extraDayRate);
  if (Object.prototype.hasOwnProperty.call(clean, 'maxDays')) clean.maxDays = Number(clean.maxDays);
  if (Object.prototype.hasOwnProperty.call(clean, 'cloudServiceEligible')) clean.cloudServiceEligible = clean.cloudServiceEligible === true || clean.cloudServiceEligible === 'true';
  if (Object.prototype.hasOwnProperty.call(clean, 'active')) clean.active = clean.active === true || clean.active === 'true';
  return clean;
}


exports.getAllPackages = catchAsync(async (req, res) => {
  // Public API deliberately exposes active packages only.
  const packages = await Package.find({ active: { $ne: false } }).sort({ displayOrder: 1, price: 1, createdAt: 1 });
  res.status(200).json({ status: 'success', results: packages.length, data: { packages } });
});

exports.getAllAdminPackages = catchAsync(async (req, res) => {
  const packages = await Package.find({}).sort({ displayOrder: 1, price: 1, createdAt: 1 });
  res.status(200).json({ status: 'success', results: packages.length, data: { packages } });
});

exports.getPackage = catchAsync(async (req, res, next) => {
  const pkg = await Package.findOne({ _id: req.params.id, active: { $ne: false } });
  if (!pkg) return next(new AppError('No active package found with that ID.', 404));
  res.status(200).json({ status: 'success', data: { package: pkg } });
});

exports.createPackage = catchAsync(async (req, res, next) => {
  const payload = cleanPackageInput(req.body);
  if (payload.includedDays && payload.maxDays && payload.includedDays > payload.maxDays) {
    return next(new AppError('Included event days cannot exceed maximum event days.', 400));
  }
  if (payload.name && await Package.exists({ name: payload.name })) {
    return next(new AppError('A package with this database name already exists.', 409));
  }
  const newPackage = await Package.create(payload);
  res.status(201).json({ status: 'success', data: { package: newPackage } });
});

exports.updatePackage = catchAsync(async (req, res, next) => {
  const pkg = await Package.findById(req.params.id);
  if (!pkg) return next(new AppError('No package found with that ID.', 404));
  const payload = cleanPackageInput(req.body);

  // Keep populated historical booking references stable. Use displayTitle for
  // customer-facing renames when a package has already been booked.
  if (payload.name && payload.name !== pkg.name) {
    const used = await Booking.exists({ package: pkg._id });
    if (used) return next(new AppError('This package is already referenced by bookings. Its database name cannot be changed; update its display title instead.', 409));
    if (await Package.exists({ name: payload.name, _id: { $ne: pkg._id } })) {
      return next(new AppError('Another package already uses this database name.', 409));
    }
  }

  const nextIncluded = payload.includedDays ?? pkg.includedDays;
  const nextMax = payload.maxDays ?? pkg.maxDays;
  if (nextIncluded > nextMax) return next(new AppError('Included event days cannot exceed maximum event days.', 400));

  Object.assign(pkg, payload);
  // Summary was not part of the original package cards. Clear the legacy field
  // on edit so it remains blank in MongoDB as well as hidden in the UI.
  pkg.summary = '';
  // Persist the one-time catalogue migration marker so intentionally empty
  // feature lists are not repopulated with legacy defaults on later reads.
  pkg.catalogueVersion = 2;
  await pkg.save();
  res.status(200).json({ status: 'success', data: { package: pkg } });
});

exports.deletePackage = catchAsync(async (req, res, next) => {
  const pkg = await Package.findById(req.params.id);
  if (!pkg) return next(new AppError('No package found with that ID.', 404));

  const bookingCount = await Booking.countDocuments({ package: pkg._id });
  if (bookingCount > 0) {
    pkg.active = false;
    await pkg.save();
    return res.status(200).json({
      status: 'success',
      message: `Package deactivated because it is referenced by ${bookingCount} existing booking(s). Historical bookings remain intact.`,
      data: { package: pkg, deactivated: true, bookingCount },
    });
  }

  await Package.findByIdAndDelete(pkg._id);
  return res.status(204).json({ status: 'success', data: null });
});
