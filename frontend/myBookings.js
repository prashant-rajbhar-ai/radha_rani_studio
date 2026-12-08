"use strict";

const API_BASE = "https://radha-rani-studio.onrender.com/api/v1/users";
const BOOKING_API_BASE =
  "https://radha-rani-studio.onrender.com/api/v1/bookings";

const loginSection = document.getElementById("login-section");
const dashboardSection = document.getElementById("dashboard-section");
const loginForm = document.getElementById("bookings-login-form");
const loginStatus = document.getElementById("login-status");
const loginSubmitBtn = document.getElementById("login-submit-btn");
const toggleLoginPasswordBtn = document.getElementById("toggle-login-password");

const navLogoutBtn = document.getElementById("nav-logout-btn");
const navGalleryLink = document.getElementById("nav-gallery-link");
const clientIdentityLabel = document.getElementById("client-identity-label");
const refreshBookingsBtn = document.getElementById("refresh-bookings-btn");
const dashboardStatus = document.getElementById("dashboard-status");

const summaryTotalCount = document.getElementById("summary-total-count");
const summaryTotalPaid = document.getElementById("summary-total-paid");
const summaryTotalDue = document.getElementById("summary-total-due");

const bookingsLoading = document.getElementById("bookings-loading");
const bookingsEmpty = document.getElementById("bookings-empty");
const bookingsList = document.getElementById("bookings-list");
const cancellationModal = document.getElementById("cancellation-request-modal");
const cancellationForm = document.getElementById("cancellation-request-form");
const cancellationSubmitBtn = document.getElementById("cancellation-request-submit");
let activeCancellationBookingId = "";

const CLOUD_PLAN_LABELS = {
  none: "No Cloud Service (Offline Delivery Only)",
  "7d": "7-Day Free Client Preview",
  "90d": "3 Months Cloud + 100 QR Cards + 15-Day Guest QR",
  "180d": "6 Months Cloud + 100 QR Cards + 15-Day Guest QR",
  "365d": "12 Months Cloud + 100 QR Cards + 15-Day Guest QR",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInr(amount) {
  const num = Number(amount);
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0)}`;
}

function formatShortDate(value) {
  if (!value) return "—";
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return str;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatShortCode(rawId) {
  const clean = String(rawId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  return clean ? `RRS-${clean.slice(-8)}` : "RRS-BOOKING";
}

function formatLocation(loc) {
  if (!loc || typeof loc !== "object") return "To be confirmed with studio";
  const parts = [
    loc.venueName,
    loc.addressLine,
    loc.locality,
    loc.district,
    loc.state,
    loc.pinCode ? `PIN ${loc.pinCode}` : "",
    loc.landmark ? `Near ${loc.landmark}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "To be confirmed with studio";
}

function getScheduleChips(booking) {
  if (Array.isArray(booking.eventSchedule) && booking.eventSchedule.length) {
    return booking.eventSchedule.map((item) => {
      const dateText = formatShortDate(item.dateKey || item.date);
      const label = String(item.eventLabel || "").trim();
      const showLabel =
        label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
      return showLabel ? `${dateText} · ${label}` : dateText;
    });
  }
  if (Array.isArray(booking.eventDateKeys) && booking.eventDateKeys.length) {
    return booking.eventDateKeys.map((key) => formatShortDate(key));
  }
  return [formatShortDate(booking.eventDate)];
}

function setBanner(el, message, type = "") {
  if (!el) return;
  el.textContent = message || "";
  el.classList.remove("is-success", "is-error", "is-info");
  el.classList.toggle("hidden", !message);
  if (message && type) el.classList.add(`is-${type}`);
}

function updateGalleryNavHref() {
  if (!navGalleryLink) return;
  const email = String(localStorage.getItem("userEmail") || "").trim();
  navGalleryLink.href = email
    ? `./clientGallery.html?email=${encodeURIComponent(email)}`
    : "./clientGallery.html";
}

function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("userRole");
  localStorage.removeItem("userName");
  localStorage.removeItem("userEmail");
  localStorage.removeItem("userPhone");
}

function syncAuthView() {
  const token = localStorage.getItem("token");
  const name = localStorage.getItem("userName") || "Client";
  const email = localStorage.getItem("userEmail") || "";

  updateGalleryNavHref();

  if (!token) {
    loginSection?.classList.remove("hidden");
    dashboardSection?.classList.add("hidden");
    navLogoutBtn?.classList.add("hidden");
    return false;
  }

  loginSection?.classList.add("hidden");
  dashboardSection?.classList.remove("hidden");
  navLogoutBtn?.classList.remove("hidden");
  if (clientIdentityLabel) {
    clientIdentityLabel.textContent = email ? `${name} (${email})` : name;
  }
  return true;
}

function renderSummary(bookings) {
  const active = bookings.filter((b) =>
    b.paymentStatus !== "cancelled" && b.bookingStatus !== "cancelled",
  );
  const totalPaid = active.reduce(
    (sum, b) => sum + Number(b.amountPaid || 0),
    0,
  );
  const totalDue = active.reduce((sum, b) => {
    const due =
      b.balanceDue !== undefined && b.balanceDue !== null
        ? Number(b.balanceDue)
        : Math.max(Number(b.price || 0) - Number(b.amountPaid || 0), 0);
    return sum + Math.max(due, 0);
  }, 0);

  if (summaryTotalCount) summaryTotalCount.textContent = String(active.length);
  if (summaryTotalPaid) summaryTotalPaid.textContent = formatInr(totalPaid);
  if (summaryTotalDue) summaryTotalDue.textContent = formatInr(totalDue);
}

function buildBookingCard(booking) {
  const bookingId = String(booking._id || booking.id || "");
  const shortCode = formatShortCode(bookingId);
  const packageName = booking.package?.name || "Photography Package";
  const totalPrice = Number(booking.price || 0);
  const basePackagePrice =
    booking.basePackagePrice !== undefined && booking.basePackagePrice !== null
      ? Number(booking.basePackagePrice)
      : totalPrice;
  const extraDaysCharge = Number(booking.extraDaysCharge || 0);
  const travelCharge = Number(booking.travelCharge || 0);
  const cloudAddonCharge = Number(booking.cloudAddonCharge || 0);
  const amountPaid = Number(booking.amountPaid || 0);
  const balanceDue =
    booking.balanceDue !== undefined && booking.balanceDue !== null
      ? Math.max(Number(booking.balanceDue), 0)
      : Math.max(totalPrice - amountPaid, 0);

  const bookingStatus =
    booking.paymentStatus === "cancelled"
      ? "cancelled"
      : booking.bookingStatus || "confirmed";
  const isCancelled =
    bookingStatus === "cancelled" || booking.paymentStatus === "cancelled";
  const isCancellationPending = bookingStatus === "cancellation_requested";
  const latestCancellationRequest = Array.isArray(booking.cancellationRequests)
    ? booking.cancellationRequests[booking.cancellationRequests.length - 1]
    : null;
  const canRequestCancellation =
    !booking.isDemo &&
    bookingStatus === "confirmed" &&
    ["paid", "partially_paid"].includes(booking.paymentStatus);
  const isPaid =
    !isCancelled && (booking.paymentStatus === "paid" || balanceDue <= 0);
  const canPayBalance =
    !isCancelled &&
    !isCancellationPending &&
    booking.paymentStatus === "partially_paid" &&
    balanceDue > 0;
  const canDownloadReceipt = booking.paymentStatus !== "cancelled" && amountPaid > 0;
  const hasCloudGallery =
    !isCancelled &&
    booking.cloudServiceEnabled !== false &&
    Number(booking.cloudRetentionDays || 0) > 0;

  const statusText = isCancelled
    ? "CANCELLED"
    : isCancellationPending
      ? "CANCELLATION PENDING"
      : isPaid
        ? "FULLY PAID"
        : "PARTIALLY PAID";
  const statusClass = isCancelled
    ? "is-cancelled"
    : isCancellationPending
      ? "is-cancellation-pending"
      : isPaid
        ? "is-paid"
        : "is-partial";

  const scheduleChips = getScheduleChips(booking)
    .map((label) => `<span class="date-chip">${escapeHtml(label)}</span>`)
    .join("");

  const cloudPlanKey = String(booking.cloudPlan || "").toLowerCase();
  const cloudLabel =
    cloudPlanKey === "7d" && Number(booking.guestAccessDays) > 0
      ? "7-Day Free Client Preview + 7-Day Guest QR"
      : CLOUD_PLAN_LABELS[cloudPlanKey] ||
        (Number(booking.cloudRetentionDays || 0) > 0
          ? `${booking.cloudRetentionDays}-Day Cloud Gallery`
          : CLOUD_PLAN_LABELS.none);

  const entries = Array.isArray(booking.paymentEntries)
    ? booking.paymentEntries
    : [];
  const historyMarkup = entries.length
    ? `
      <div class="history-block">
        <p class="history-title">Payment History</p>
        <div class="history-table-wrap">
          <table class="history-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Method</th>
                <th>Reference</th>
                <th class="col-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${entries
                .map((entry) => {
                  const method = String(entry.method || "payment")
                    .replace(/_/g, " ")
                    .toUpperCase();
                  return `
                    <tr>
                      <td>${escapeHtml(formatShortDate(entry.paidAt))}</td>
                      <td>${escapeHtml(method)}</td>
                      <td>${escapeHtml(entry.referenceId || "—")}</td>
                      <td class="col-right">${escapeHtml(formatInr(entry.amount))}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `
    : "";

  const cancellationRequestMarkup = isCancellationPending
    ? `<div class="cancellation-state-note is-pending"><strong>Cancellation request submitted</strong><span>Your event date remains reserved while the studio reviews your request.</span></div>`
    : latestCancellationRequest?.status === "rejected"
      ? `<div class="cancellation-state-note is-rejected"><strong>Previous cancellation request was not approved</strong><span>${escapeHtml(latestCancellationRequest.adminNote || "Your booking remains confirmed. Contact the studio if you need assistance.")}</span></div>`
      : isCancelled
        ? `<div class="cancellation-state-note is-cancelled"><strong>Booking cancelled</strong><span>Refund status: ${escapeHtml(String(booking.refundStatus || "not_applicable").replace(/_/g, " "))}${Number(booking.refundAmount || 0) > 0 ? ` · ${escapeHtml(formatInr(booking.refundAmount))}` : ""}</span></div>`
        : "";

  const card = document.createElement("article");
  card.className = "booking-card";
  card.dataset.bookingId = bookingId;

  card.innerHTML = `
    <div class="booking-card-top">
      <div class="booking-title-group">
        <h2>${escapeHtml(packageName)}</h2>
        <p class="booking-ref">Booking Ref: <strong>${escapeHtml(shortCode)}</strong></p>
      </div>
      <span class="status-pill ${statusClass}">${statusText}</span>
    </div>

    <div class="booking-card-body">
      <dl class="detail-list">
        <div class="detail-item">
          <dt>Event Date(s)</dt>
          <dd><div class="date-chip-list">${scheduleChips}</div></dd>
        </div>
        <div class="detail-item">
          <dt>Event Venue</dt>
          <dd>${escapeHtml(formatLocation(booking.eventLocation))}</dd>
        </div>
        <div class="detail-item">
          <dt>Cloud Gallery &amp; QR Option</dt>
          <dd>${escapeHtml(cloudLabel)}</dd>
        </div>
      </dl>

      <div class="finance-box">
        <div class="finance-row">
          <span>Base Package</span>
          <strong>${escapeHtml(formatInr(basePackagePrice))}</strong>
        </div>
        ${
          extraDaysCharge > 0
            ? `<div class="finance-row">
                <span>Extra Days (${escapeHtml(booking.extraDaysCount || 1)})</span>
                <strong>${escapeHtml(formatInr(extraDaysCharge))}</strong>
              </div>`
            : ""
        }
        ${
          travelCharge > 0
            ? `<div class="finance-row">
                <span>Travel Cost${booking.travelDistanceKm ? ` (${escapeHtml(booking.travelDistanceKm)} km)` : ""}</span>
                <strong>${escapeHtml(formatInr(travelCharge))}</strong>
              </div>`
            : ""
        }
        ${
          cloudAddonCharge > 0
            ? `<div class="finance-row">
                <span>Cloud &amp; QR Cards Add-on</span>
                <strong>${escapeHtml(formatInr(cloudAddonCharge))}</strong>
              </div>`
            : ""
        }
        <div class="finance-row is-total">
          <span>Total Booking Price</span>
          <strong>${escapeHtml(formatInr(totalPrice))}</strong>
        </div>
        <div class="finance-row">
          <span>Amount Paid</span>
          <strong class="text-paid">${escapeHtml(formatInr(amountPaid))}</strong>
        </div>
        <div class="finance-row is-balance">
          <span>Remaining Balance</span>
          <strong class="${balanceDue > 0 ? "text-due" : "text-paid"}">${escapeHtml(formatInr(balanceDue))}</strong>
        </div>
      </div>
    </div>

    ${historyMarkup}
    ${cancellationRequestMarkup}

    <div class="booking-card-actions">
      <div class="action-buttons">
        ${
          canPayBalance
            ? `<button type="button" class="btn-pay js-pay-balance" data-booking-id="${escapeHtml(bookingId)}" data-package-name="${escapeHtml(packageName)}" data-balance="${balanceDue}">
                <i class="fa-solid fa-credit-card" aria-hidden="true"></i>
                Pay Remaining Balance (${escapeHtml(formatInr(balanceDue))})
              </button>`
            : ""
        }
        ${
          canDownloadReceipt
            ? `<button type="button" class="btn-outline js-download-receipt" data-booking-id="${escapeHtml(bookingId)}">
                <i class="fa-solid fa-file-arrow-down" aria-hidden="true"></i>
                Download PDF Receipt
              </button>`
            : ""
        }
        ${
          canRequestCancellation
            ? `<button type="button" class="btn-cancel-booking js-request-cancellation" data-booking-id="${escapeHtml(bookingId)}" data-package-name="${escapeHtml(packageName)}" data-event-date="${escapeHtml(getScheduleChips(booking).join(", "))}">
                <i class="fa-solid fa-calendar-xmark" aria-hidden="true"></i>
                Request Cancellation
              </button>`
            : ""
        }
        ${
          hasCloudGallery
            ? `<a href="${escapeHtml(navGalleryLink?.href || "./clientGallery.html")}" class="btn-outline">
                <i class="fa-regular fa-images" aria-hidden="true"></i>
                View Client Gallery
              </a>`
            : ""
        }
      </div>
      <span class="card-inline-feedback" aria-live="polite"></span>
    </div>
  `;

  return card;
}

async function loadMyBookings() {
  const token = localStorage.getItem("token");
  if (!token) return;

  setBanner(dashboardStatus, "");
  bookingsEmpty?.classList.add("hidden");
  bookingsLoading?.classList.remove("hidden");
  if (bookingsList) bookingsList.innerHTML = "";

  try {
    const res = await fetch(`${BOOKING_API_BASE}/my-bookings`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401 || res.status === 403) {
      clearSession();
      syncAuthView();
      setBanner(
        loginStatus,
        "Your session expired. Please sign in again.",
        "error",
      );
      return;
    }

    if (!res.ok) {
      throw new Error(data.message || "Could not load your bookings.");
    }

    const bookings = Array.isArray(data?.data?.bookings)
      ? data.data.bookings
      : [];

    renderSummary(bookings);

    if (bookings.length === 0) {
      bookingsEmpty?.classList.remove("hidden");
      return;
    }

    bookings.forEach((booking) => {
      bookingsList?.appendChild(buildBookingCard(booking));
    });
  } catch (err) {
    setBanner(
      dashboardStatus,
      err.message || "Unable to load bookings right now. Please try again.",
      "error",
    );
  } finally {
    bookingsLoading?.classList.add("hidden");
  }
}

async function handleDownloadReceipt(button) {
  const token = localStorage.getItem("token");
  const bookingId = button.dataset.bookingId;
  const card = button.closest(".booking-card");
  const feedbackEl = card?.querySelector(".card-inline-feedback");

  if (!token || !bookingId) return;

  const originalHtml = button.innerHTML;
  button.disabled = true;
  button.textContent = "Preparing PDF…";
  if (feedbackEl) {
    feedbackEl.textContent = "";
    feedbackEl.className = "card-inline-feedback";
  }

  try {
    const res = await fetch(
      `${BOOKING_API_BASE}/${encodeURIComponent(bookingId)}/receipt.pdf`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || "Could not download receipt.");
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Radha-Rani-Studio-Receipt-${bookingId.slice(-12)}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    if (feedbackEl) {
      feedbackEl.textContent = "PDF receipt downloaded.";
      feedbackEl.classList.add("is-success");
    }
  } catch (err) {
    if (feedbackEl) {
      feedbackEl.textContent = err.message || "Receipt download failed.";
      feedbackEl.classList.add("is-error");
    }
  } finally {
    button.disabled = false;
    button.innerHTML = originalHtml;
  }
}

async function handlePayRemainingBalance(button) {
  const token = localStorage.getItem("token");
  const bookingId = button.dataset.bookingId;
  const packageName = button.dataset.packageName || "Wedding Booking";
  const card = button.closest(".booking-card");
  const feedbackEl = card?.querySelector(".card-inline-feedback");

  if (!token || !bookingId) return;

  const originalHtml = button.innerHTML;
  button.disabled = true;
  button.textContent = "Starting payment…";
  let razorpayOpened = false;

  if (feedbackEl) {
    feedbackEl.textContent = "Creating secure Razorpay order…";
    feedbackEl.className = "card-inline-feedback";
  }

  try {
    const orderRes = await fetch(
      `${BOOKING_API_BASE}/${encodeURIComponent(bookingId)}/balance-order`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      },
    );

    const orderData = await orderRes.json().catch(() => ({}));
    if (orderRes.status === 401 || orderRes.status === 403) {
      clearSession();
      syncAuthView();
      setBanner(
        loginStatus,
        "Your session expired. Please sign in again to complete payment.",
        "error",
      );
      return;
    }

    if (!orderRes.ok) {
      throw new Error(
        orderData.message || "Could not start remaining balance payment.",
      );
    }

    const options = {
      key: orderData.key_id,
      amount: orderData.order.amount,
      currency: orderData.order.currency,
      name: "Radha Rani Studio",
      description: `Remaining balance for ${packageName}`,
      image: "https://media.radharanistudio.in/images/favicon-transparent.png",
      order_id: orderData.order.id,
      handler: async function (response) {
        if (feedbackEl) {
          feedbackEl.textContent = "Payment received. Verifying securely…";
          feedbackEl.className = "card-inline-feedback";
        }
        try {
          const verifyRes = await fetch(
            `${BOOKING_API_BASE}/${encodeURIComponent(bookingId)}/verify-balance`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            },
          );

          const verifyData = await verifyRes.json().catch(() => ({}));
          if (!verifyRes.ok) {
            throw new Error(
              verifyData.message ||
                "Payment verification failed. Please contact Radha Rani Studio before retrying.",
            );
          }

          setBanner(
            dashboardStatus,
            verifyData.message ||
              "Remaining balance paid! Your updated PDF receipt has been emailed and is ready to download below.",
            "success",
          );
          await loadMyBookings();
        } catch (verifyErr) {
          setBanner(dashboardStatus, verifyErr.message, "error");
          if (feedbackEl) {
            feedbackEl.textContent = verifyErr.message;
            feedbackEl.classList.add("is-error");
          }
          button.disabled = false;
          button.innerHTML = originalHtml;
        }
      },
      modal: {
        ondismiss: function () {
          if (feedbackEl) {
            feedbackEl.textContent =
              "Payment window closed. No balance payment was processed.";
            feedbackEl.className = "card-inline-feedback";
          }
          button.disabled = false;
          button.innerHTML = originalHtml;
        },
      },
      prefill: {
        name: localStorage.getItem("userName") || "",
        email: localStorage.getItem("userEmail") || "",
        contact: localStorage.getItem("userPhone") || "",
      },
      theme: {
        color: "#312418",
      },
    };

    const rzp = new Razorpay(options);
    razorpayOpened = true;
    rzp.open();
  } catch (err) {
    if (feedbackEl) {
      feedbackEl.textContent =
        err.message || "Unable to initiate balance payment.";
      feedbackEl.classList.add("is-error");
    }
    setBanner(dashboardStatus, err.message, "error");
  } finally {
    if (!razorpayOpened) {
      button.disabled = false;
      button.innerHTML = originalHtml;
    }
  }
}

function openCancellationModal(button) {
  activeCancellationBookingId = button.dataset.bookingId || "";
  const dateLabel = button.dataset.eventDate || "";
  const context = document.getElementById("cancellation-booking-context");
  if (context) context.textContent = `${button.dataset.packageName || "Your booking"}${dateLabel ? ` · ${dateLabel}` : ""}`;
  cancellationForm?.reset();
  setBanner(document.getElementById("cancellation-request-feedback"), "");
  cancellationModal?.classList.remove("hidden");
  cancellationModal?.setAttribute("aria-hidden", "false");
}

function closeCancellationModal() {
  cancellationModal?.classList.add("hidden");
  cancellationModal?.setAttribute("aria-hidden", "true");
  activeCancellationBookingId = "";
}

async function submitCancellationRequest(event) {
  event.preventDefault();
  const token = localStorage.getItem("token");
  if (!token || !activeCancellationBookingId) return;
  if (!cancellationForm?.reportValidity()) return;

  cancellationSubmitBtn.disabled = true;
  cancellationSubmitBtn.textContent = "Submitting…";
  const feedback = document.getElementById("cancellation-request-feedback");
  setBanner(feedback, "Sending your cancellation request…", "info");
  const formData = new FormData(cancellationForm);

  try {
    const response = await fetch(
      `${BOOKING_API_BASE}/${encodeURIComponent(activeCancellationBookingId)}/cancellation-requests`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reason: String(formData.get("reason") || "").trim(),
          note: String(formData.get("note") || "").trim(),
        }),
      },
    );
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
      clearSession();
      closeCancellationModal();
      syncAuthView();
      setBanner(loginStatus, "Your session expired. Please sign in again.", "error");
      return;
    }
    if (!response.ok) throw new Error(data.message || "Unable to submit cancellation request.");

    closeCancellationModal();
    setBanner(
      dashboardStatus,
      data.message || "Cancellation request submitted. Your booking remains reserved until review.",
      "success",
    );
    await loadMyBookings();
  } catch (error) {
    setBanner(feedback, error.message || "Cancellation request failed.", "error");
  } finally {
    cancellationSubmitBtn.disabled = false;
    cancellationSubmitBtn.textContent = "Submit Request";
  }
}

// Event delegation for booking card buttons
bookingsList?.addEventListener("click", (event) => {
  const cancellationBtn = event.target.closest(".js-request-cancellation");
  if (cancellationBtn) {
    openCancellationModal(cancellationBtn);
    return;
  }

  const payBtn = event.target.closest(".js-pay-balance");
  if (payBtn) {
    handlePayRemainingBalance(payBtn);
    return;
  }

  const receiptBtn = event.target.closest(".js-download-receipt");
  if (receiptBtn) {
    handleDownloadReceipt(receiptBtn);
  }
});

document.getElementById("cancellation-modal-close")?.addEventListener("click", closeCancellationModal);
document.getElementById("cancellation-modal-cancel")?.addEventListener("click", closeCancellationModal);
cancellationModal?.addEventListener("click", (event) => {
  if (event.target === cancellationModal) closeCancellationModal();
});
cancellationForm?.addEventListener("submit", submitCancellationRequest);

// Login form handler
loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setBanner(loginStatus, "");

  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;

  if (loginSubmitBtn) {
    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = "Signing in…";
  }

  try {
    const res = await fetch(`${API_BASE}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.token) {
      throw new Error(
        data.message || "Incorrect email or password. Please try again.",
      );
    }

    localStorage.setItem("token", data.token);
    if (data.data?.user?.role) {
      localStorage.setItem("userRole", data.data.user.role);
    }
    if (data.data?.user?.name) {
      localStorage.setItem("userName", data.data.user.name);
    }
    localStorage.setItem("userEmail", data.data?.user?.email || email);
    if (data.data?.user?.phoneNumber) {
      localStorage.setItem("userPhone", data.data.user.phoneNumber);
    }

    loginForm.reset();
    if (syncAuthView()) {
      await loadMyBookings();
    }
  } catch (err) {
    setBanner(loginStatus, err.message, "error");
  } finally {
    if (loginSubmitBtn) {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.textContent = "Sign In";
    }
  }
});

toggleLoginPasswordBtn?.addEventListener("click", () => {
  const input = document.getElementById("login-password");
  if (!input) return;
  const hidden = input.type === "password";
  input.type = hidden ? "text" : "password";
  toggleLoginPasswordBtn.setAttribute("aria-pressed", String(hidden));
  toggleLoginPasswordBtn.setAttribute(
    "aria-label",
    hidden ? "Hide password" : "Show password",
  );
  const icon = toggleLoginPasswordBtn.querySelector("i");
  if (icon) {
    icon.classList.toggle("fa-eye", !hidden);
    icon.classList.toggle("fa-eye-slash", hidden);
  }
});

navLogoutBtn?.addEventListener("click", () => {
  clearSession();
  syncAuthView();
  setBanner(loginStatus, "You have been logged out.", "info");
});

refreshBookingsBtn?.addEventListener("click", () => {
  loadMyBookings();
});

// Initialize page
if (syncAuthView()) {
  loadMyBookings();
}
