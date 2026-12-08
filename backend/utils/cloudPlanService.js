'use strict';

// Set FREE_GUEST_QR_ENABLED=false in Render to disable free guest QR
// entitlements for new 7-day bookings. Existing booking entitlements remain
// stored on their booking records and are not changed by this setting.
const FREE_GUEST_QR_ENABLED =
  String(process.env.FREE_GUEST_QR_ENABLED || 'true').toLowerCase() !== 'false';

const CLOUD_PLANS = Object.freeze({
  none: {
    days: 0,
    price: 0,
    enabled: false,
    guestDays: 0,
    qrCardsIncluded: 0,
    label: 'No Cloud Service',
  },
  '7d': {
    days: 7,
    price: 0,
    enabled: true,
    guestDays: FREE_GUEST_QR_ENABLED ? 7 : 0,
    qrCardsIncluded: 0,
    label: FREE_GUEST_QR_ENABLED
      ? '7-Day Free Client Preview + 7-Day Guest QR'
      : '7-Day Free Client Preview',
  },
  '90d': {
    days: 90,
    price: 1499,
    enabled: true,
    guestDays: 15,
    qrCardsIncluded: 100,
    label: '3 Months Cloud + 100 QR Cards + 15-Day Guest QR',
  },
  '180d': {
    days: 180,
    price: 1999,
    enabled: true,
    guestDays: 15,
    qrCardsIncluded: 100,
    label: '6 Months Cloud + 100 QR Cards + 15-Day Guest QR',
  },
  '365d': {
    days: 365,
    price: 2999,
    enabled: true,
    guestDays: 15,
    qrCardsIncluded: 100,
    label: '12 Months Cloud + 100 QR Cards + 15-Day Guest QR',
  },
});

function isCloudEligiblePackage(packageConfig) {
  return Boolean(packageConfig && packageConfig.cloudServiceEligible === true);
}

function resolveCloudSelection(packageConfig, requestedPlan, requestedDays) {
  if (!isCloudEligiblePackage(packageConfig)) {
    return {
      cloudPlan: 'none',
      cloudServiceEnabled: false,
      cloudRetentionDays: 0,
      cloudAddonCharge: 0,
      guestAccessDays: 0,
      qrCardsIncluded: 0,
      label: CLOUD_PLANS.none.label,
    };
  }

  let planKey = String(requestedPlan || '').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(CLOUD_PLANS, planKey)) {
    const daysNum = Number(requestedDays);
    if (daysNum === 0) planKey = 'none';
    else if (daysNum === 7) planKey = '7d';
    else if (daysNum === 90) planKey = '90d';
    else if (daysNum === 180) planKey = '180d';
    else if (daysNum === 365) planKey = '365d';
    else planKey = '7d';
  }

  const chosen = CLOUD_PLANS[planKey];
  return {
    cloudPlan: planKey,
    cloudServiceEnabled: chosen.enabled,
    cloudRetentionDays: chosen.days,
    cloudAddonCharge: chosen.price,
    guestAccessDays: chosen.guestDays,
    qrCardsIncluded: chosen.qrCardsIncluded,
    label: chosen.label,
  };
}

module.exports = {
  CLOUD_PLANS,
  isCloudEligiblePackage,
  resolveCloudSelection,
};
