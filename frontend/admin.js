(() => {
  const API = "https://radha-rani-studio.onrender.com/api/v1";
  const $ = (id) => document.getElementById(id);
  const loginPanel = $("login-panel");
  const dashboard = $("dashboard");
  const state = {
    page: 1,
    pages: 1,
    bookings: [],
    packages: [],
    offlineTravel: null,
  };
  let offlineTravelTimer = null;
  let offlineTravelSeq = 0;

  const money = (value) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);
  const date = (value) =>
    value
      ? new Intl.DateTimeFormat("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }).format(new Date(value))
      : "—";
  const todayIndia = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

  function token() {
    return localStorage.getItem("token");
  }
  function setFeedback(message, target = "dashboard-feedback") {
    const element = $(target);
    if (element) element.textContent = message || "";
  }
  function showLogin(message = "") {
    loginPanel.hidden = false;
    dashboard.hidden = true;
    setFeedback(message, "login-feedback");
  }
  function showDashboard() {
    loginPanel.hidden = true;
    dashboard.hidden = false;
  }

  async function api(path, options = {}) {
    const headers = {
      Authorization: `Bearer ${token()}`,
      ...(options.headers || {}),
    };
    if (options.body && !headers["Content-Type"])
      headers["Content-Type"] = "application/json";
    const response = await fetch(`${API}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401)
      throw new Error("Your session has expired. Please sign in again.");
    if (response.status === 403)
      throw new Error("This account does not have administrator access.");
    if (!response.ok)
      throw new Error(data.message || "Unable to complete the request.");
    return data;
  }

  function collectedAmount(booking) {
    if (booking.amountPaid !== undefined && booking.amountPaid !== null)
      return Number(booking.amountPaid) || 0;
    return booking.paymentStatus === "paid" ? Number(booking.price) || 0 : 0;
  }

  function outstandingBalance(booking) {
    if (booking.balanceDue !== undefined && booking.balanceDue !== null)
      return Number(booking.balanceDue) || 0;
    return booking.paymentStatus === "paid"
      ? 0
      : Math.max((Number(booking.price) || 0) - collectedAmount(booking), 0);
  }

  function buildWhatsappNotice(receiptWhatsapp, phoneNumber = "") {
    if (!receiptWhatsapp) return "";
    if (receiptWhatsapp.sent) {
      return ` PDF receipt sent on WhatsApp${phoneNumber ? ` to ${phoneNumber}` : ""}.`;
    }
    if (receiptWhatsapp.reason === "disabled") {
      return " WhatsApp receipt automation is currently paused.";
    }
    if (receiptWhatsapp.reason === "no_phone") {
      return " No valid phone number was available for WhatsApp.";
    }
    return " WhatsApp receipt delivery failed. You can retry from the booking row.";
  }

  function formatReceiptMoney(value) {
    const amount = Number(value);
    return `₹${new Intl.NumberFormat("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(amount) ? amount : 0)}`;
  }

  function formatReceiptLongDate(value) {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "long",
      year: "numeric",
    }).format(d);
  }

  function formatReceiptShortDate(value) {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  }

  function formatReceiptDateTime(value) {
    const d = value ? new Date(value) : new Date();
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(Number.isNaN(d.getTime()) ? new Date() : d);
  }

  function formatShortReceiptCode(rawId) {
    const clean = String(rawId || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase();
    return clean ? `RRS-${clean.slice(-8)}` : "RRS-RECEIPT";
  }

  function buildCleanReceiptVenue(loc, fallbackVenue) {
    const rawParts = [
      loc.venueName,
      loc.addressLine,
      loc.locality,
      loc.district,
      loc.state,
      loc.pinCode ? `PIN ${loc.pinCode}` : "",
      loc.landmark ? `Landmark: ${loc.landmark}` : "",
      loc.country || (loc.venueName ? "India" : ""),
    ].filter(Boolean);

    const seen = new Set();
    const deduped = [];
    rawParts
      .join(", ")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach((part) => {
        const key = part.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(part);
        }
      });

    return (
      deduped.join(", ") || fallbackVenue || "To be confirmed with the studio"
    );
  }

  function openAdminPrintReceipt(booking) {
    const client =
      booking.user && typeof booking.user === "object"
        ? booking.user
        : booking.clientDetails || {};
    const pkg = booking.package || {};
    const packageName =
      pkg.name || booking.packageName || "Photography Package";
    const total = Number(booking.price || 0);
    const travelCharge = Number(booking.travelCharge || 0);
    const hasTravelDistance =
      booking.travelDistanceKm !== undefined &&
      booking.travelDistanceKm !== null &&
      Number.isFinite(Number(booking.travelDistanceKm));
    const basePrice =
      booking.basePackagePrice !== undefined &&
      booking.basePackagePrice !== null
        ? Number(booking.basePackagePrice)
        : Math.max(total - travelCharge, 0);
    const paid = collectedAmount(booking);
    const balance = outstandingBalance(booking);

    const statusText =
      balance <= 0
        ? "FULLY PAID"
        : paid > 0
          ? "PARTIALLY PAID"
          : "PAYMENT PENDING";
    const statusClass =
      balance <= 0 ? "is-paid" : paid > 0 ? "is-partial" : "is-pending";

    const rawReceiptId = String(
      booking._id || booking.id || booking.razorpayPaymentId || "RRS-RECEIPT",
    );
    const shortCode = formatShortReceiptCode(rawReceiptId);
    const issuedAt = formatReceiptDateTime(new Date());
    const venue = buildCleanReceiptVenue(
      booking.eventLocation || {},
      booking.venue,
    );

    const printWin = window.open("", "_blank", "width=840,height=1060");
    if (!printWin) {
      setFeedback(
        "Please allow pop-ups in your browser to print the A4 receipt.",
      );
      return;
    }

    const esc = (v) =>
      String(v ?? "—")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const logoUrl = new URL(
      "images/favicon-transparent.png",
      window.location.href,
    ).href;
    const signatureUrl = new URL(
      "images/signature - Edited.png",
      window.location.href,
    ).href;

    const ledgerRows = [];
    if (travelCharge > 0) {
      ledgerRows.push({
        label: `Base Package - ${packageName}`,
        amount: formatReceiptMoney(basePrice),
      });
      ledgerRows.push({
        label: hasTravelDistance
          ? `Travel Cost (${booking.travelDistanceKm} km one-way)`
          : "Travel Cost",
        amount: formatReceiptMoney(travelCharge),
      });
      ledgerRows.push({
        label: "Total Booking Price",
        amount: formatReceiptMoney(total),
        strong: true,
      });
    } else if (hasTravelDistance) {
      ledgerRows.push({
        label: `Base Package - ${packageName}`,
        amount: formatReceiptMoney(basePrice),
      });
      ledgerRows.push({
        label: `Travel Cost (Free within 25 km; ${booking.travelDistanceKm} km one-way)`,
        amount: formatReceiptMoney(0),
      });
      ledgerRows.push({
        label: "Total Booking Price",
        amount: formatReceiptMoney(total),
        strong: true,
      });
    } else {
      ledgerRows.push({
        label: `Photography Package - ${packageName}`,
        amount: formatReceiptMoney(total),
      });
    }

    ledgerRows.push({
      label: "Total Amount Received",
      amount: formatReceiptMoney(paid),
      strong: true,
      paid: true,
    });

    const ledgerHtml = ledgerRows
      .map(
        (row) => `
          <tr>
            <td class="${row.strong ? "is-strong" : ""}">${esc(row.label)}</td>
            <td class="is-right ${row.paid ? "is-paid-value" : "is-strong"}">${esc(row.amount)}</td>
          </tr>
        `,
      )
      .join("");

    const historyEntries =
      Array.isArray(booking.paymentEntries) && booking.paymentEntries.length > 0
        ? booking.paymentEntries
        : paid > 0
          ? [
              {
                paidAt: booking.updatedAt || booking.createdAt || new Date(),
                method:
                  booking.paymentMethod ||
                  (booking.bookingSource === "offline"
                    ? "offline"
                    : "razorpay"),
                referenceId:
                  booking.razorpayPaymentId || booking.paymentReference || "—",
                amount: paid,
              },
            ]
          : [];

    const historySectionHtml = historyEntries.length
      ? `
        <section class="receipt-section">
          <h3 class="receipt-section-title">PAYMENT HISTORY</h3>
          <table class="receipt-table receipt-history-table">
            <thead>
              <tr>
                <th class="col-num">#</th>
                <th>DATE</th>
                <th>METHOD</th>
                <th>REFERENCE ID</th>
                <th class="is-right">AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              ${historyEntries
                .map((entry, idx) => {
                  const method = String(entry.method || "payment")
                    .replace(/_/g, " ")
                    .toUpperCase();
                  return `
                    <tr>
                      <td class="col-num">${idx + 1}</td>
                      <td>${esc(formatReceiptShortDate(entry.paidAt))}</td>
                      <td class="col-method">${esc(method)}</td>
                      <td class="col-ref">${esc(entry.referenceId || "—")}</td>
                      <td class="is-right col-amount">${esc(formatReceiptMoney(entry.amount))}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </section>
      `
      : "";

    printWin.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt - ${esc(shortCode)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #29211a;
      font-family: "Open Sans", "Segoe UI", Arial, sans-serif;
    }
    body {
      padding: 6.5mm;
    }
    .receipt-paper {
      display: flex;
      width: 100%;
      min-height: 282mm;
      padding: 4.5px;
      border: 1.5px solid #312418;
      border-radius: 8px;
      background: #ffffff;
    }
    .receipt-frame-inner {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 18px;
      width: 100%;
      padding: 9mm 10mm 7mm;
      border: 0.9px solid #e1a932;
      border-radius: 5px;
      background: #ffffff;
    }
    .receipt-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 1.5px solid #e1a932;
    }
    .receipt-brand {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      min-width: 0;
    }
    .receipt-brand img {
      width: 46px;
      height: 46px;
      flex: 0 0 46px;
      object-fit: contain;
    }
    .receipt-brand-copy p {
      margin: 0;
      line-height: 1.3;
    }
    .receipt-studio-name {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: #312418;
    }
    .receipt-studio-tagline {
      margin-top: 2px;
      font-family: Georgia, "Times New Roman", serif;
      font-style: italic;
      font-size: 13px;
      color: #a87515;
    }
    .receipt-studio-address {
      margin-top: 3px;
      font-size: 11px;
      color: #74695d;
    }
    .receipt-meta {
      text-align: right;
      flex: 0 0 auto;
    }
    .receipt-meta h2 {
      margin: 0 0 6px;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: #312418;
    }
    .receipt-status-pill {
      display: inline-block;
      padding: 3px 11px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      margin-bottom: 6px;
    }
    .receipt-status-pill.is-paid {
      background: #eaf5ed;
      border: 1px solid #c6e4ce;
      color: #24603c;
    }
    .receipt-status-pill.is-partial {
      background: #fef7e6;
      border: 1px solid #eed8a6;
      color: #9e680f;
    }
    .receipt-status-pill.is-pending {
      background: #fff1ef;
      border: 1px solid #efc4bf;
      color: #8d2822;
    }
    .receipt-meta-code,
    .receipt-meta-issued {
      margin: 2px 0 0;
      font-size: 11px;
      line-height: 1.35;
    }
    .receipt-meta-code {
      color: #29211a;
    }
    .receipt-meta-issued {
      color: #74695d;
    }
    .receipt-note {
      margin: 12px 0 14px;
      font-family: Georgia, "Times New Roman", serif;
      font-style: italic;
      font-size: 12.5px;
      color: #74695d;
    }
    .receipt-hero-card {
      display: grid;
      grid-template-columns: 1fr 240px;
      align-items: center;
      gap: 16px;
      padding: 14px 16px 14px 20px;
      border: 1px solid #e6dccc;
      border-left: 4px solid #e1a932;
      border-radius: 8px;
      background: #fdfaf4;
      margin-bottom: 16px;
    }
    .receipt-hero-primary {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .receipt-eyebrow {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #74695d;
    }
    .receipt-hero-primary strong {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 27px;
      color: #312418;
      line-height: 1.15;
    }
    .receipt-hero-metrics {
      padding-left: 14px;
      border-left: 1px solid #e6dccc;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .receipt-hero-metric {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
    }
    .receipt-hero-metric + .receipt-hero-metric {
      padding-top: 8px;
      border-top: 1px solid #ece6dd;
    }
    .receipt-hero-metric span {
      font-weight: 700;
      letter-spacing: 0.04em;
      color: #74695d;
      white-space: nowrap;
    }
    .receipt-hero-metric strong {
      font-size: 13px;
      color: #29211a;
      white-space: nowrap;
    }
    .receipt-hero-metric strong.is-paid {
      color: #24603c;
    }
    .receipt-hero-metric strong.is-due {
      color: #a87515;
    }
    .receipt-cards-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 16px;
    }
    .receipt-info-card {
      padding: 12px 14px;
      border: 1px solid #e6dccc;
      border-radius: 7px;
      background: #fdfaf4;
    }
    .receipt-info-card h3 {
      margin: 0 0 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid #ece6dd;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #a87515;
    }
    .receipt-card-heading {
      margin: 0 0 8px;
      font-size: 14px;
      font-weight: 700;
      color: #312418;
      line-height: 1.3;
    }
    .receipt-card-list {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .receipt-card-list > div {
      display: grid;
      grid-template-columns: 46px minmax(0, 1fr);
      gap: 6px;
      font-size: 11.5px;
      line-height: 1.4;
    }
    .receipt-card-list dt {
      font-weight: 700;
      color: #74695d;
    }
    .receipt-card-list dd {
      margin: 0;
      color: #29211a;
      overflow-wrap: anywhere;
    }
    .receipt-card-list dd.receipt-event-date {
      font-weight: 700;
    }
    .receipt-card-list dd.receipt-ref-id {
      font-size: 10.5px;
      color: #8c8276;
    }
    .receipt-section {
      margin-bottom: 16px;
    }
    .receipt-section-title {
      margin: 0 0 8px;
      padding-bottom: 5px;
      border-bottom: 1px solid #e6dccc;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #a87515;
    }
    .receipt-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .receipt-table th,
    .receipt-table td {
      padding: 7px 10px;
      text-align: left;
      border-bottom: 1px solid #ece6dd;
      vertical-align: top;
    }
    .receipt-table th.is-right,
    .receipt-table td.is-right {
      text-align: right;
      white-space: nowrap;
    }
    .receipt-ledger-table thead th {
      background: #312418;
      color: #ffffff;
      font-size: 10.5px;
      letter-spacing: 0.06em;
      border-bottom: 0;
    }
    .receipt-ledger-table tbody tr:nth-child(even) {
      background: #fdfaf4;
    }
    .receipt-ledger-table tbody td.is-strong {
      font-weight: 700;
      color: #312418;
    }
    .receipt-ledger-table tbody td.is-paid-value {
      font-weight: 700;
      color: #24603c;
    }
    .receipt-balance-row td {
      background: #f7f1e5;
      border-top: 1px solid #e6dccc;
      border-bottom: 1px solid #e6dccc;
      font-weight: 700;
      color: #312418;
      padding: 9px 10px;
    }
    .receipt-balance-row td.is-right {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 14px;
    }
    .receipt-balance-row td.is-paid {
      color: #24603c;
    }
    .receipt-balance-row td.is-due {
      color: #a87515;
    }
    .receipt-history-table thead th {
      background: #f7f1e5;
      color: #312418;
      font-size: 10.5px;
      letter-spacing: 0.05em;
      border-top: 1px solid #e6dccc;
      border-bottom: 1px solid #e6dccc;
    }
    .receipt-history-table tbody tr:nth-child(even) {
      background: #fdfaf4;
    }
    .receipt-history-table .col-num {
      width: 28px;
      color: #74695d;
    }
    .receipt-history-table td.col-method {
      font-weight: 700;
      color: #312418;
    }
    .receipt-history-table td.col-ref {
      color: #74695d;
      overflow-wrap: anywhere;
    }
    .receipt-history-table td.col-amount {
      font-weight: 700;
    }
    .receipt-signoff-row {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      padding-top: 14px;
      border-top: 1.2px solid #e1a932;
    }
    .receipt-terms-col {
      flex: 1 1 auto;
      max-width: 340px;
    }
    .receipt-terms-col h4 {
      margin: 0 0 6px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.07em;
      color: #a87515;
    }
    .receipt-terms-col p {
      margin: 0;
      font-size: 11px;
      line-height: 1.45;
      color: #74695d;
    }
    .receipt-contact-line {
      margin-top: 8px !important;
      font-weight: 700;
      color: #312418 !important;
    }
    .receipt-site-line {
      margin-top: 2px !important;
      color: #a87515 !important;
    }
    .receipt-signature-block {
      flex: 0 0 220px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      text-align: right;
      gap: 3px;
    }
    .receipt-signature-img {
      width: 142px;
      max-width: 100%;
      height: auto;
      max-height: 54px;
      object-fit: contain;
    }
    .receipt-signature-rule {
      width: 100%;
      height: 1px;
      background: #e6dccc;
      margin: 2px 0 3px;
    }
    .receipt-signature-block strong {
      font-size: 12.5px;
      color: #312418;
    }
    .receipt-signature-caption {
      color: #74695d;
      font-size: 10.5px;
    }
    .receipt-page-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #ece6dd;
      font-size: 10.5px;
      color: #93887c;
    }
  </style>
</head>
<body>
  <div class="receipt-paper">
    <div class="receipt-frame-inner">
      <div class="receipt-body-top">
        <header class="receipt-header">
          <div class="receipt-brand">
            <img src="${esc(logoUrl)}" alt="Radha Rani Studio logo" onerror="this.style.display='none'" />
            <div class="receipt-brand-copy">
              <p class="receipt-studio-name">RADHA RANI STUDIO</p>
              <p class="receipt-studio-tagline">Wedding Photography &amp; Cinematography</p>
              <p class="receipt-studio-address">Vishukiya, Ratanpura, Mau, Uttar Pradesh 221706</p>
            </div>
          </div>

          <div class="receipt-meta">
            <h2>PAYMENT RECEIPT</h2>
            <span class="receipt-status-pill ${statusClass}">${esc(statusText)}</span>
            <p class="receipt-meta-code">Receipt No: <strong>${esc(shortCode)}</strong></p>
            <p class="receipt-meta-issued">Issued: ${esc(issuedAt)}</p>
          </div>
        </header>

        <p class="receipt-note">
          Thank you for choosing Radha Rani Studio. Please retain this official receipt for your event records.
        </p>

        <div class="receipt-hero-card">
          <div class="receipt-hero-primary">
            <span class="receipt-eyebrow">TOTAL AMOUNT RECEIVED</span>
            <strong>${esc(formatReceiptMoney(paid))}</strong>
          </div>
          <div class="receipt-hero-metrics">
            <div class="receipt-hero-metric">
              <span>TOTAL PACKAGE</span>
              <strong>${esc(formatReceiptMoney(total))}</strong>
            </div>
            <div class="receipt-hero-metric">
              <span>REMAINING BALANCE</span>
              <strong class="${balance <= 0 ? "is-paid" : "is-due"}">${esc(formatReceiptMoney(balance))}</strong>
            </div>
          </div>
        </div>

        <div class="receipt-cards-grid">
          <div class="receipt-info-card">
            <h3>CLIENT DETAILS</h3>
            <p class="receipt-card-heading">${esc(client.name || "Customer")}</p>
            <dl class="receipt-card-list">
              <div>
                <dt>Email:</dt>
                <dd>${esc(client.email || "Not provided")}</dd>
              </div>
              <div>
                <dt>Mobile:</dt>
                <dd>${esc(client.phoneNumber || "Not provided")}</dd>
              </div>
              <div>
                <dt>Ref ID:</dt>
                <dd class="receipt-ref-id">${esc(rawReceiptId)}</dd>
              </div>
            </dl>
          </div>

          <div class="receipt-info-card">
            <h3>BOOKING DETAILS</h3>
            <p class="receipt-card-heading">${esc(packageName)}</p>
            <dl class="receipt-card-list">
              <div>
                <dt>Date:</dt>
                <dd class="receipt-event-date">${esc(formatReceiptLongDate(booking.eventDate))}</dd>
              </div>
              <div>
                <dt>Venue:</dt>
                <dd>${esc(venue)}</dd>
              </div>
            </dl>
          </div>
        </div>

        <section class="receipt-section">
          <h3 class="receipt-section-title">PAYMENT SUMMARY</h3>
          <table class="receipt-table receipt-ledger-table">
            <thead>
              <tr>
                <th>DESCRIPTION</th>
                <th class="is-right">AMOUNT</th>
              </tr>
            </thead>
            <tbody>${ledgerHtml}</tbody>
            <tfoot>
              <tr class="receipt-balance-row">
                <td>REMAINING BALANCE DUE</td>
                <td class="is-right ${balance <= 0 ? "is-paid" : "is-due"}">${esc(formatReceiptMoney(balance))}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        ${historySectionHtml}
      </div>

      <div class="receipt-body-bottom">
        <div class="receipt-signoff-row">
          <div class="receipt-terms-col">
            <h4>TERMS &amp; STUDIO CONTACT</h4>
            <p>
              Please contact Radha Rani Studio if any detail needs correction.
              Event schedule, coverage timings, and venue logistics should be
              confirmed directly with the studio.
            </p>
            <p class="receipt-contact-line">
              +91 7458006822 &nbsp;|&nbsp; radharanistudio2026@gmail.com
            </p>
            <p class="receipt-site-line">https://radharanistudio.in</p>
          </div>

          <div class="receipt-signature-block">
            <img src="${esc(signatureUrl)}" alt="Authorized Signature" class="receipt-signature-img" onerror="this.style.display='none'" />
            <div class="receipt-signature-rule"></div>
            <strong>Prashant</strong>
            <span class="receipt-signature-caption">Authorized Signatory, Radha Rani Studio</span>
          </div>
        </div>

        <footer class="receipt-page-footer">
          <span>Page 1 of 1</span>
          <span>Radha Rani Studio &nbsp;|&nbsp; Official Payment Receipt</span>
        </footer>
      </div>
    </div>
  </div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 300);
    };
  </script>
</body>
</html>`);
    printWin.document.close();
  }

  async function loadSummary() {
    const response = await api("/bookings/admin/summary");
    const d = response.data || {};
    $("stat-total").textContent = d.totalBookings || 0;
    $("stat-collected").textContent = money(d.amountCollected);
    $("stat-balance").textContent = money(d.balanceOutstanding);
    $("stat-full").textContent = d.fullyPaidBookings || 0;
    $("stat-partial").textContent = d.partiallyPaidBookings || 0;
    $("stat-upcoming").textContent = d.upcomingBookings || 0;
  }

  function addCell(row, content, className) {
    const cell = document.createElement("td");
    if (className) cell.className = className;
    if (content instanceof Node) cell.append(content);
    else cell.textContent = content;
    row.append(cell);
    return cell;
  }

  function makeText(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = content;
    return element;
  }

  function renderBookings(bookings) {
    const tbody = $("booking-rows");
    tbody.replaceChildren();
    if (!bookings.length) {
      const row = document.createElement("tr");
      const cell = addCell(
        row,
        "No bookings match these filters.",
        "empty-state",
      );
      cell.colSpan = 11;
      tbody.append(row);
      return;
    }

    bookings.forEach((booking) => {
      const row = document.createElement("tr");
      const client = booking.user || booking.clientDetails || {};
      const pkg = booking.package || {};
      const clientBlock = document.createElement("div");
      clientBlock.append(
        makeText("span", "client-name", client.name || "Unknown client"),
        makeText("span", "client-email", client.email || "No email recorded"),
        makeText(
          "span",
          "client-phone",
          client.phoneNumber || "No phone recorded",
        ),
      );
      addCell(row, clientBlock);

      const source = booking.bookingSource || "online";
      addCell(
        row,
        makeText(
          "span",
          `source-badge source-${source}`,
          source === "offline" ? "Offline" : "Online",
        ),
      );
      addCell(row, pkg.name || "Package unavailable");
      addCell(row, date(booking.eventDate));

      const eventLocation = booking.eventLocation || {};
      const locationBlock = document.createElement("div");
      locationBlock.className = "event-location-block";
      locationBlock.append(
        makeText(
          "strong",
          "event-location-name",
          eventLocation.venueName || "Address not recorded",
        ),
      );
      const addressLines = [
        eventLocation.addressLine,
        eventLocation.locality,
        eventLocation.district,
        eventLocation.state,
        eventLocation.pinCode ? `PIN ${eventLocation.pinCode}` : "",
        eventLocation.landmark ? `Landmark: ${eventLocation.landmark}` : "",
        eventLocation.country || (eventLocation.venueName ? "India" : ""),
      ].filter(Boolean);
      if (addressLines.length)
        locationBlock.append(
          makeText("span", "event-location-address", addressLines.join(", ")),
        );
      addCell(row, locationBlock, "event-location-cell");

      const priceBlock = document.createElement("div");
      priceBlock.append(makeText("span", "", money(booking.price)));
      const travelCharge = Number(booking.travelCharge || 0);
      if (travelCharge > 0) {
        const basePrice =
          booking.basePackagePrice !== undefined &&
          booking.basePackagePrice !== null
            ? Number(booking.basePackagePrice)
            : Math.max((Number(booking.price) || 0) - travelCharge, 0);
        priceBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            `Pkg ${money(basePrice)} + Travel ${money(travelCharge)}`,
          ),
        );
      }
      addCell(row, priceBlock);

      addCell(row, money(collectedAmount(booking)));
      addCell(row, money(outstandingBalance(booking)));

      const paymentStatus = booking.paymentStatus || "pending";
      const statusLabel = paymentStatus.replace(/_/g, " ");
      const paymentBlock = document.createElement("div");
      paymentBlock.append(
        makeText("span", `status status-${paymentStatus}`, statusLabel),
      );
      if (booking.initialPaymentChoice) {
        paymentBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            booking.initialPaymentChoice === "full"
              ? "Full payment chosen"
              : "20% advance chosen",
          ),
        );
      }
      addCell(row, paymentBlock);

      const contactCell = document.createElement("td");
      const contactActions = document.createElement("div");
      contactActions.className = "contact-actions";
      if (client.email) {
        const emailLink = document.createElement("a");
        emailLink.className = "contact-link";
        emailLink.href = `mailto:${encodeURIComponent(client.email)}?subject=${encodeURIComponent("Radha Rani Studio booking")}`;
        emailLink.textContent = "Email client ↗";
        contactActions.append(emailLink);
      }
      if (client.phoneNumber) {
        const phoneDigits = String(client.phoneNumber).replace(/\D/g, "");
        const whatsappNumber = phoneDigits.startsWith("91")
          ? phoneDigits
          : `91${phoneDigits.replace(/^0/, "")}`;
        const callLink = document.createElement("a");
        callLink.className = "contact-link";
        callLink.href = `tel:+${whatsappNumber}`;
        callLink.textContent = "Call client";
        const whatsappLink = document.createElement("a");
        whatsappLink.className = "contact-link";
        whatsappLink.href = `https://wa.me/${whatsappNumber}`;
        whatsappLink.target = "_blank";
        whatsappLink.rel = "noopener noreferrer";
        whatsappLink.textContent = "WhatsApp ↗";
        contactActions.append(callLink, whatsappLink);
      }
      if (contactActions.childElementCount) contactCell.append(contactActions);
      else contactCell.textContent = "No contact details";
      row.append(contactCell);

      const actionCell = document.createElement("td");
      const actionStack = document.createElement("div");
      actionStack.className = "row-actions";
      const isReceiptEligible = !["pending", "failed", "cancelled"].includes(
        paymentStatus,
      );

      if (
        outstandingBalance(booking) > 0 &&
        paymentStatus === "partially_paid"
      ) {
        const paymentButton = document.createElement("button");
        paymentButton.type = "button";
        paymentButton.className = "table-action-btn";
        paymentButton.textContent = "Record payment";
        paymentButton.addEventListener("click", () =>
          openPaymentModal(booking),
        );
        actionStack.append(paymentButton);
      }

      if (client.email && isReceiptEligible) {
        const emailGroup = document.createElement("div");
        emailGroup.className = "receipt-action-group";
        const emailLabel =
          booking.receiptEmailStatus === "sent"
            ? "Resend email PDF"
            : "Email PDF receipt";
        const receiptButton = document.createElement("button");
        receiptButton.type = "button";
        receiptButton.className = "table-action-btn";
        receiptButton.textContent = emailLabel;
        receiptButton.addEventListener("click", async () => {
          receiptButton.disabled = true;
          receiptButton.textContent = "Sending PDF…";
          try {
            const result = await api(
              `/bookings/admin/${encodeURIComponent(booking._id)}/email-receipt`,
              { method: "POST" },
            );
            setFeedback(
              result.message || `PDF receipt emailed to ${client.email}.`,
            );
            await loadBookings();
          } catch (error) {
            setFeedback(error.message);
            receiptButton.disabled = false;
            receiptButton.textContent = emailLabel;
          }
        });
        emailGroup.append(receiptButton);

        if (
          booking.receiptEmailStatus === "sent" &&
          booking.receiptEmailSentAt
        ) {
          emailGroup.append(
            makeText(
              "small",
              "payment-choice-note receipt-note-sent",
              `Emailed ${date(booking.receiptEmailSentAt)}`,
            ),
          );
        } else if (booking.receiptEmailStatus === "failed") {
          const errNote = makeText(
            "small",
            "payment-choice-note receipt-note-error",
            "Email failed — retry available",
          );
          if (booking.receiptEmailLastError)
            errNote.title = booking.receiptEmailLastError;
          emailGroup.append(errNote);
        }
        actionStack.append(emailGroup);
      } else if (!client.email) {
        actionStack.append(
          makeText("small", "payment-choice-note", "No email recorded"),
        );
      }

      if (client.phoneNumber && isReceiptEligible) {
        const waGroup = document.createElement("div");
        waGroup.className = "receipt-action-group";
        const waLabel =
          booking.receiptWhatsappStatus === "sent"
            ? "Resend WhatsApp PDF"
            : "WhatsApp PDF receipt";
        const waButton = document.createElement("button");
        waButton.type = "button";
        waButton.className = "table-action-btn table-action-btn-whatsapp";
        waButton.textContent = waLabel;
        waButton.addEventListener("click", async () => {
          waButton.disabled = true;
          waButton.textContent = "Sending WhatsApp…";
          try {
            const result = await api(
              `/bookings/admin/${encodeURIComponent(booking._id)}/whatsapp-receipt`,
              { method: "POST" },
            );
            setFeedback(
              result.message ||
                `PDF receipt sent on WhatsApp to ${client.phoneNumber}.`,
            );
            await loadBookings();
          } catch (error) {
            setFeedback(error.message);
            waButton.disabled = false;
            waButton.textContent = waLabel;
          }
        });
        waGroup.append(waButton);

        if (
          booking.receiptWhatsappStatus === "sent" &&
          booking.receiptWhatsappSentAt
        ) {
          waGroup.append(
            makeText(
              "small",
              "payment-choice-note receipt-note-sent",
              `WhatsApp sent ${date(booking.receiptWhatsappSentAt)}`,
            ),
          );
        } else if (booking.receiptWhatsappStatus === "failed") {
          const waErrNote = makeText(
            "small",
            "payment-choice-note receipt-note-error",
            "WhatsApp failed — retry available",
          );
          if (booking.receiptWhatsappLastError)
            waErrNote.title = booking.receiptWhatsappLastError;
          waGroup.append(waErrNote);
        } else if (booking.receiptWhatsappStatus === "disabled") {
          waGroup.append(
            makeText(
              "small",
              "payment-choice-note",
              "WhatsApp automation paused",
            ),
          );
        }
        actionStack.append(waGroup);
      } else if (!client.phoneNumber) {
        actionStack.append(
          makeText("small", "payment-choice-note", "No phone recorded"),
        );
      }

      if (isReceiptEligible) {
        const printButton = document.createElement("button");
        printButton.type = "button";
        printButton.className = "table-action-btn table-action-btn-print";
        printButton.textContent = "Print receipt";
        printButton.addEventListener("click", () =>
          openAdminPrintReceipt(booking),
        );
        actionStack.append(printButton);
      }

      if (actionStack.childElementCount) actionCell.append(actionStack);
      else actionCell.textContent = paymentStatus === "paid" ? "Complete" : "—";
      row.append(actionCell);
      tbody.append(row);
    });
  }

  async function loadBookings() {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: "50",
    });
    if ($("status-filter").value)
      params.set("paymentStatus", $("status-filter").value);
    if ($("source-filter").value)
      params.set("bookingSource", $("source-filter").value);
    if ($("from-date").value) params.set("from", $("from-date").value);
    if ($("to-date").value) params.set("to", $("to-date").value);
    const response = await api(`/bookings/admin/all?${params}`);
    state.pages = response.pages || 1;
    state.bookings = response.data?.bookings || [];
    renderBookings(state.bookings);
    $("result-count").textContent =
      `${response.total || 0} booking${response.total === 1 ? "" : "s"}`;
    $("page-label").textContent = `Page ${state.page} of ${state.pages}`;
    $("prev-page").disabled = state.page <= 1;
    $("next-page").disabled = state.page >= state.pages;
  }

  async function refresh() {
    setFeedback("");
    $("refresh-btn").disabled = true;
    try {
      await Promise.all([loadSummary(), loadBookings()]);
      $("last-updated").textContent =
        `Updated ${new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit" }).format(new Date())}`;
    } catch (error) {
      if (/session has expired|administrator access/i.test(error.message)) {
        localStorage.removeItem("token");
        localStorage.removeItem("userRole");
        showLogin(error.message);
      } else setFeedback(error.message);
    } finally {
      $("refresh-btn").disabled = false;
    }
  }

  async function loadPackagesForOfflineForm() {
    if (state.packages.length) return;
    $("offline-package").innerHTML =
      '<option value="">Loading packages…</option>';
    const response = await api("/packages");
    state.packages = response.data?.packages || [];
    $("offline-package").innerHTML =
      '<option value="">Select photography package</option>';
    state.packages.forEach((pkg) => {
      const option = document.createElement("option");
      option.value = pkg._id;
      option.textContent = `${pkg.name} — ${money(pkg.price)}`;
      $("offline-package").append(option);
    });
  }

  function setOfflineTravelStatus(type, message) {
    const el = $("offline-travel-status");
    if (!el) return;
    el.textContent = message;
    el.classList.remove("is-free", "is-chargeable", "is-unavailable");
    if (type) el.classList.add(`is-${type}`);
  }

  function getEffectiveOfflineTravel() {
    const rawManual = String($("offline-travel-charge")?.value ?? "").trim();
    if (rawManual !== "") {
      const parsed = Number(rawManual);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return { amount: parsed, isManual: true };
      }
    }
    if (state.offlineTravel?.available) {
      return {
        amount: Number(state.offlineTravel.travelCharge || 0),
        isManual: false,
      };
    }
    return { amount: 0, isManual: false };
  }

  function updateOfflinePricePreview() {
    const pkg = state.packages.find(
      (item) => item._id === $("offline-package").value,
    );
    const { amount: travelCharge, isManual } = getEffectiveOfflineTravel();
    const travelPreviewEl = $("offline-travel-preview");
    if (travelPreviewEl) {
      if (!isManual && state.offlineTravel && !state.offlineTravel.available) {
        travelPreviewEl.textContent = "Outside range";
      } else {
        travelPreviewEl.textContent = money(travelCharge);
      }
    }

    if (!pkg) {
      $("offline-package-price").textContent = "—";
      $("offline-initial-payment-amount").textContent = "—";
      $("offline-balance-due").textContent = "—";
      return;
    }
    const basePrice = Number(pkg.price) || 0;
    const totalPrice = basePrice + travelCharge;
    const advance = Math.round((totalPrice * 0.2 + Number.EPSILON) * 100) / 100;
    const paymentChoice = $("offline-payment-choice").value || "advance";
    const initialPaymentAmount =
      paymentChoice === "full" ? totalPrice : advance;
    $("offline-package-price").textContent = money(basePrice);
    $("offline-initial-payment-label").textContent =
      paymentChoice === "full"
        ? "Full payment received now"
        : "20% advance received now";
    $("offline-initial-payment-amount").textContent =
      money(initialPaymentAmount);
    $("offline-balance-due").textContent = money(
      Math.max(totalPrice - initialPaymentAmount, 0),
    );
  }

  function scheduleOfflineLocationCheck() {
    clearTimeout(offlineTravelTimer);
    const pinCode = String($("offline-pincode")?.value || "").trim();
    if (!/^[1-9][0-9]{5}$/.test(pinCode)) {
      state.offlineTravel = null;
      setOfflineTravelStatus(
        "",
        "Enter a 6-digit PIN code to auto-calculate travel cost (free up to 25 km, ₹12.50/km each way beyond 25 km).",
      );
      updateOfflinePricePreview();
      return;
    }

    offlineTravelTimer = window.setTimeout(async () => {
      const seq = ++offlineTravelSeq;
      setOfflineTravelStatus("", "Checking travel distance for this location…");
      try {
        const response = await fetch(`${API}/bookings/check-location`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pinCode,
            locality: String($("offline-locality")?.value || "").trim(),
            district: String($("offline-district")?.value || "").trim(),
            state: String($("offline-state")?.value || "").trim(),
          }),
        });
        const payload = await response.json().catch(() => ({}));
        if (seq !== offlineTravelSeq) return;
        if (!response.ok || !payload?.data) {
          throw new Error(payload?.message || "Unable to verify location.");
        }
        state.offlineTravel = payload.data;
        if (!payload.data.available) {
          setOfflineTravelStatus(
            "unavailable",
            `${payload.data.message} Enter a manual travel cost below if you want to override for an offline booking.`,
          );
        } else if (payload.data.tier === "free") {
          setOfflineTravelStatus("free", payload.data.message);
        } else {
          setOfflineTravelStatus("chargeable", payload.data.message);
        }
      } catch (error) {
        if (seq !== offlineTravelSeq) return;
        state.offlineTravel = null;
        setOfflineTravelStatus("unavailable", error.message);
      } finally {
        updateOfflinePricePreview();
      }
    }, 450);
  }

  function closeOfflineModal() {
    clearTimeout(offlineTravelTimer);
    state.offlineTravel = null;
    $("offline-booking-modal").hidden = true;
    $("offline-booking-form").reset();
    setFeedback("", "offline-booking-feedback");
    setOfflineTravelStatus(
      "",
      "Enter a 6-digit PIN code to auto-calculate travel cost (free up to 25 km, ₹12.50/km each way beyond 25 km).",
    );
    updateOfflinePricePreview();
  }

  async function openOfflineModal() {
    clearTimeout(offlineTravelTimer);
    state.offlineTravel = null;
    setFeedback("", "offline-booking-feedback");
    $("offline-booking-form").reset();
    $("offline-event-date").min = todayIndia();
    $("offline-payment-choice").value = "advance";
    setOfflineTravelStatus(
      "",
      "Enter a 6-digit PIN code to auto-calculate travel cost (free up to 25 km, ₹12.50/km each way beyond 25 km).",
    );
    $("offline-booking-modal").hidden = false;
    try {
      await loadPackagesForOfflineForm();
      updateOfflinePricePreview();
      $("offline-customer-name").focus();
    } catch (error) {
      setFeedback(error.message, "offline-booking-feedback");
    }
  }

  function openPaymentModal(booking) {
    const due = outstandingBalance(booking);
    $("record-payment-form").reset();
    $("payment-booking-id").value = booking._id;
    $("record-payment-amount").value = due.toFixed(2);
    $("record-payment-amount").max = due.toFixed(2);
    $("payment-modal-context").textContent =
      `${(booking.user || booking.clientDetails || {}).name || "Customer"} · Remaining balance ${money(due)}`;
    setFeedback("", "record-payment-feedback");
    $("payment-modal").hidden = false;
    $("record-payment-amount").focus();
  }

  function closePaymentModal() {
    $("payment-modal").hidden = true;
    $("record-payment-form").reset();
    setFeedback("", "record-payment-feedback");
  }

  $("admin-login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    setFeedback("Signing in…", "login-feedback");
    try {
      const response = await fetch(`${API}/users/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: $("admin-email").value.trim(),
          password: $("admin-password").value,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Sign in failed.");
      if (data.data?.user?.role !== "admin")
        throw new Error(
          "This account is not an administrator. Ask the site owner to grant admin access.",
        );
      localStorage.setItem("token", data.token);
      localStorage.setItem("userRole", data.data.user.role);
      localStorage.setItem("userName", data.data.user.name || "Administrator");
      showDashboard();
      await refresh();
    } catch (error) {
      setFeedback(error.message, "login-feedback");
    } finally {
      button.disabled = false;
    }
  });

  $("refresh-btn").addEventListener("click", refresh);
  $("logout-btn").addEventListener("click", () => {
    ["token", "userRole", "userName", "userEmail"].forEach((key) =>
      localStorage.removeItem(key),
    );
    $("admin-password").value = "";
    showLogin("You have been logged out.");
  });

  ["status-filter", "source-filter", "from-date", "to-date"].forEach((id) => {
    $(id).addEventListener("change", () => {
      state.page = 1;
      loadBookings().catch((error) => setFeedback(error.message));
    });
  });
  $("clear-filters").addEventListener("click", () => {
    $("status-filter").value = "";
    $("source-filter").value = "";
    $("from-date").value = "";
    $("to-date").value = "";
    $("search-input").value = "";
    state.page = 1;
    loadBookings().catch((error) => setFeedback(error.message));
  });
  $("search-input").addEventListener("input", () => {
    const term = $("search-input").value.trim().toLowerCase();
    const filtered = state.bookings.filter((booking) => {
      const client = booking.user || booking.clientDetails || {};
      const location = booking.eventLocation || {};
      const values = [
        client.name,
        client.email,
        client.phoneNumber,
        booking.package?.name,
        booking.bookingSource,
        location.venueName,
        location.addressLine,
        location.locality,
        location.district,
        location.state,
        location.pinCode,
        location.landmark,
      ];
      return values.some((value) =>
        String(value || "")
          .toLowerCase()
          .includes(term),
      );
    });
    renderBookings(filtered);
  });
  $("prev-page").addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      refresh();
    }
  });
  $("next-page").addEventListener("click", () => {
    if (state.page < state.pages) {
      state.page += 1;
      refresh();
    }
  });

  $("add-offline-booking-btn").addEventListener("click", openOfflineModal);
  $("close-offline-modal").addEventListener("click", closeOfflineModal);
  $("cancel-offline-booking").addEventListener("click", closeOfflineModal);
  $("offline-booking-modal").addEventListener("click", (event) => {
    if (event.target === $("offline-booking-modal")) closeOfflineModal();
  });
  $("offline-package").addEventListener("change", updateOfflinePricePreview);
  $("offline-payment-choice").addEventListener(
    "change",
    updateOfflinePricePreview,
  );
  $("offline-travel-charge")?.addEventListener(
    "input",
    updateOfflinePricePreview,
  );
  [
    "offline-pincode",
    "offline-locality",
    "offline-district",
    "offline-state",
  ].forEach((id) => {
    $(id)?.addEventListener(
      id === "offline-state" ? "change" : "input",
      scheduleOfflineLocationCheck,
    );
  });

  $("offline-booking-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    const submitButton = $("save-offline-booking");
    submitButton.disabled = true;
    setFeedback(
      "Saving offline booking and reserving the date…",
      "offline-booking-feedback",
    );
    const formData = new FormData(event.currentTarget);
    const eventLocation = {
      venueName: String(formData.get("venueName") || "").trim(),
      addressLine: String(formData.get("addressLine") || "").trim(),
      locality: String(formData.get("locality") || "").trim(),
      district: String(formData.get("district") || "").trim(),
      state: String(formData.get("state") || "").trim(),
      pinCode: String(formData.get("pinCode") || "").trim(),
      landmark: String(formData.get("landmark") || "").trim(),
      country: "India",
    };
    const payload = {
      customerName: String(formData.get("customerName") || "").trim(),
      phoneNumber: String(formData.get("phoneNumber") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      packageId: String(formData.get("packageId") || ""),
      eventDate: String(formData.get("eventDate") || ""),
      eventLocation,
      paymentMethod: String(formData.get("paymentMethod") || ""),
      paymentChoice: String(formData.get("paymentChoice") || "advance"),
      paymentReference: String(formData.get("paymentReference") || "").trim(),
      adminNotes: String(formData.get("adminNotes") || "").trim(),
      advancePolicyAccepted: formData.get("advancePolicyAccepted") === "on",
    };
    const rawTravelOverride = String(formData.get("travelCharge") ?? "").trim();
    if (rawTravelOverride !== "") {
      payload.travelCharge = Number(rawTravelOverride);
    }

    try {
      const response = await api("/bookings/admin/offline", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      closeOfflineModal();
      state.page = 1;
      await refresh();
      const emailNotice = response.receiptEmail?.sent
        ? ` A PDF receipt was emailed to ${response.receiptEmail.email}.`
        : response.receiptEmail?.reason === "no_customer_email"
          ? " No customer email was supplied, so no email receipt was sent."
          : response.receiptEmail
            ? " The booking was saved, but the receipt email could not be sent. Use Resend email PDF after checking SMTP settings."
            : "";
      const whatsappNotice = buildWhatsappNotice(
        response.receiptWhatsapp,
        payload.phoneNumber,
      );
      setFeedback(
        `${response.message || "Offline booking saved and the selected initial payment has been recorded."}${emailNotice}${whatsappNotice}`,
      );
    } catch (error) {
      setFeedback(error.message, "offline-booking-feedback");
    } finally {
      submitButton.disabled = false;
    }
  });

  $("close-payment-modal").addEventListener("click", closePaymentModal);
  $("cancel-record-payment").addEventListener("click", closePaymentModal);
  $("payment-modal").addEventListener("click", (event) => {
    if (event.target === $("payment-modal")) closePaymentModal();
  });
  $("record-payment-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    const submitButton = event.currentTarget.querySelector(
      'button[type="submit"]',
    );
    submitButton.disabled = true;
    setFeedback("Saving payment…", "record-payment-feedback");
    const formData = new FormData(event.currentTarget);
    const payload = {
      amount: Number(formData.get("amount")),
      paymentMethod: String(formData.get("paymentMethod") || ""),
      referenceId: String(formData.get("referenceId") || "").trim(),
      note: String(formData.get("note") || "").trim(),
    };
    try {
      const response = await api(
        `/bookings/admin/${encodeURIComponent($("payment-booking-id").value)}/payments`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      closePaymentModal();
      await refresh();
      const updatedBooking = response.data?.booking || {};
      const customerPhone =
        updatedBooking.clientDetails?.phoneNumber ||
        updatedBooking.user?.phoneNumber ||
        "";
      const emailNotice = response.receiptEmail?.sent
        ? ` Updated PDF receipt emailed to ${response.receiptEmail.email}.`
        : response.receiptEmail?.reason === "no_customer_email"
          ? " No customer email is recorded for this booking."
          : response.receiptEmail
            ? " Payment was saved, but email delivery failed. You can retry from the booking row."
            : "";
      const whatsappNotice = buildWhatsappNotice(
        response.receiptWhatsapp,
        customerPhone,
      );
      setFeedback(
        `Payment recorded successfully. The outstanding balance has been updated.${emailNotice}${whatsappNotice}`,
      );
    } catch (error) {
      setFeedback(error.message, "record-payment-feedback");
    } finally {
      submitButton.disabled = false;
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!$("offline-booking-modal").hidden) closeOfflineModal();
      if (!$("payment-modal").hidden) closePaymentModal();
    }
  });

  if (token() && localStorage.getItem("userRole") === "admin") {
    showDashboard();
    refresh();
  } else showLogin();
})();
