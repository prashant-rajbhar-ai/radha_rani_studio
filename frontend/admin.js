(() => {
  const API = "https://radha-rani-studio.onrender.com/api/v1";
  const DEFAULT_ADVANCE_PERCENTAGE = 10;
  const CEREMONY_CHOICES = [
    "Haldi",
    "Mehndi",
    "Tilak",
    "Wedding",
    "Reception",
    "Pre-Wedding",
    "Event Day",
  ];
  const CALENDAR_MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const $ = (id) => document.getElementById(id);
  const loginPanel = $("login-panel");
  const dashboard = $("dashboard");
  const state = {
    page: 1,
    pages: 1,
    bookings: [],
    packages: [],
    managedPackages: [],
    offlineTravel: null,
    bookedDateKeys: new Set(),
    offlineSchedule: [],
    waConversations: [],
    waActiveId: "",
    waActiveName: "",
  };

  let offlineTravelTimer = null;
  let offlineTravelSeq = 0;
  let waPollTimer = null;

  // Calendar modal state (mirrors index.html / script.js)
  let calendarViewDate = new Date();
  let calendarDraftSchedule = [];
  let calendarMaxSelectableDates = 4;
  let resolveCalendarSelection = null;

  const roundMoney = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;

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

  function dateToISO(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function isoToLocalDate(key) {
    const [y, m, d] = String(key).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  }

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

  function getPackageDayRule(pkg) {
    if (!pkg) return { includedDays: 1, extraDayRate: 0, maxDays: 4 };
    const includedDays = Math.max(1, Number(pkg.includedDays) || 1);
    const maxDays = Math.min(4, Math.max(1, Number(pkg.maxDays) || 4));
    return {
      includedDays: Math.min(includedDays, maxDays),
      extraDayRate: Math.max(0, Number(pkg.extraDayRate) || 0),
      maxDays,
    };
  }

  const OFFLINE_CLOUD_PLANS = {
    none: { days: 0, price: 0, label: "No Cloud Service" },
    "7d": { days: 7, price: 0, label: "7-Day Free Client Preview + 7-Day Guest QR" },
    "90d": { days: 90, price: 1499, label: "3 Months Cloud + 100 QR Cards" },
    "180d": { days: 180, price: 1999, label: "6 Months Cloud + 100 QR Cards" },
    "365d": { days: 365, price: 2999, label: "12 Months Cloud + 100 QR Cards" },
  };

  function getSelectedOfflineCloudPlan(pkg = getSelectedOfflinePackage()) {
    const section = $("offline-cloud-plan-section");
    const radios = Array.from(
      document.querySelectorAll('input[name="offlineCloudPlan"]'),
    );

    if (!pkg?.cloudServiceEligible) {
      section?.classList.add("hidden");

      const noneRadio = radios.find((radio) => radio.value === "none");
      if (noneRadio) noneRadio.checked = true;

      return {
        plan: "none",
        ...OFFLINE_CLOUD_PLANS.none,
      };
    }

    section?.classList.remove("hidden");

    const selected = radios.find((radio) => radio.checked);
    const planKey =
      selected && OFFLINE_CLOUD_PLANS[selected.value] ? selected.value : "7d";

    return {
      plan: planKey,
      ...OFFLINE_CLOUD_PLANS[planKey],
    };
  }

  function getSelectedOfflinePackage() {
    return state.packages.find(
      (item) => item._id === $("offline-package").value,
    );
  }

  function formatIsoDate(value, monthStyle = "short") {
    if (!value) return "—";
    const match = String(value)
      .slice(0, 10)
      .match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      const localDate = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
      );
      return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: monthStyle,
        year: "numeric",
      }).format(localDate);
    }
    return monthStyle === "long" ? formatReceiptLongDate(value) : date(value);
  }

  function getBookingScheduleEntries(booking) {
    if (
      Array.isArray(booking?.eventSchedule) &&
      booking.eventSchedule.length > 0
    ) {
      return booking.eventSchedule.map((item) => ({
        dateKey: String(item.dateKey || item.date || "").slice(0, 10),
        eventLabel: String(item.eventLabel || "").trim(),
      }));
    }
    if (
      Array.isArray(booking?.eventDateKeys) &&
      booking.eventDateKeys.length > 0
    ) {
      return booking.eventDateKeys.map((key) => ({
        dateKey: String(key || "").slice(0, 10),
        eventLabel: "",
      }));
    }
    if (booking?.eventDate) {
      return [{ dateKey: String(booking.eventDate), eventLabel: "" }];
    }
    return [];
  }

  function formatScheduleLine(entry, monthStyle = "short") {
    const dateStr = formatIsoDate(entry.dateKey, monthStyle);
    const label = String(entry.eventLabel || "").trim();
    const showLabel =
      label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
    return showLabel ? `${dateStr} (${label})` : dateStr;
  }

  async function fetchBookedDateKeys() {
    try {
      const res = await fetch(`${API}/bookings/booked-dates`);
      const payload = await res.json().catch(() => ({}));
      const cloudPlans = payload?.data?.cloudPlans || payload?.cloudPlans;
      const freePlan = cloudPlans?.['7d'];
      if (freePlan) {
        OFFLINE_CLOUD_PLANS['7d'].label = freePlan.label;
        const option = document
          .querySelector('input[name="offlineCloudPlan"][value="7d"]')
          ?.closest('.payment-choice-option');
        const title = option?.querySelector('strong');
        const description = option?.querySelector('small');
        if (title) title.textContent = `${freePlan.label} — ₹0`;
        if (description) {
          description.textContent = Number(freePlan.guestDays) > 0
            ? '7-day client gallery and 7-day guest QR photo access.'
            : 'Client-only online preview for 7 days.';
        }
      }

      const rawList = payload?.data?.bookedDates || payload?.bookedDates || [];
      if (Array.isArray(rawList)) {
        state.bookedDateKeys = new Set(
          rawList
            .map((item) =>
              typeof item === "string"
                ? item.slice(0, 10)
                : String(item?.dateKey || item?.date || "").slice(0, 10),
            )
            .filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)),
        );
      }
    } catch (err) {
      console.warn("Could not load booked dates:", err);
    }
  }

  function setOfflineDateFeedback(message = "") {
    const el = $("offline-date-feedback");
    if (el) el.textContent = message;
  }

  /* --------------------------------------------------------------------------
     Branded Multi-Date Calendar Picker (exact match to index.html / script.js)
     -------------------------------------------------------------------------- */
  const eventDateOverlay = $("event-date-overlay");
  const eventDateTitle = $("event-date-title");
  const eventDateSelectedLabel = $("event-date-selected-label");
  const eventDateMonth = $("event-date-month");
  const eventDateYear = $("event-date-year");
  const eventDateDays = $("event-date-days");
  const eventSelectedDatesList = $("event-selected-dates-list");
  const eventCeremonySelect = $("event-ceremony-select");

  function sortCalendarDraft() {
    calendarDraftSchedule.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }

  function updateCalendarSelectedLabel() {
    if (!eventDateSelectedLabel) return;
    if (calendarDraftSchedule.length === 0) {
      eventDateSelectedLabel.textContent =
        calendarMaxSelectableDates === 1 ? "Select a date" : "Select date(s)";
      return;
    }
    if (calendarDraftSchedule.length === 1) {
      eventDateSelectedLabel.textContent =
        calendarDraftSchedule[0].dateObj.toLocaleDateString("en-IN", {
          weekday: "short",
          month: "short",
          day: "numeric",
        });
      return;
    }
    eventDateSelectedLabel.textContent = `${calendarDraftSchedule.length} dates selected`;
  }

  function renderCalendarSelectedChips() {
    if (!eventSelectedDatesList) return;
    sortCalendarDraft();
    eventSelectedDatesList.replaceChildren();

    calendarDraftSchedule.forEach((entry, idx) => {
      const chip = document.createElement("div");
      chip.className = "event-selected-date-chip";

      const formatted = entry.dateObj.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

      const dateSpan = document.createElement("span");
      dateSpan.append(makeText("strong", "", formatted));

      const rightControls = document.createElement("div");
      rightControls.style.display = "flex";
      rightControls.style.alignItems = "center";
      rightControls.style.gap = "6px";

      const select = document.createElement("select");
      select.setAttribute("aria-label", `Ceremony for ${formatted}`);
      CEREMONY_CHOICES.forEach((choice) => {
        const option = document.createElement("option");
        option.value = choice;
        option.textContent = choice;
        if (choice === entry.eventLabel) option.selected = true;
        select.append(option);
      });
      select.addEventListener("change", (e) => {
        calendarDraftSchedule[idx].eventLabel = e.target.value;
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "event-remove-date-btn";
      removeBtn.setAttribute("aria-label", `Remove ${formatted}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        calendarDraftSchedule = calendarDraftSchedule.filter(
          (item) => item.dateKey !== entry.dateKey,
        );
        updateCalendarSelectedLabel();
        renderCalendarSelectedChips();
        renderEventCalendar();
      });

      rightControls.append(select, removeBtn);
      chip.append(dateSpan, rightControls);
      eventSelectedDatesList.append(chip);
    });
  }

  function toggleCalendarDate(dateObj) {
    const key = dateToISO(dateObj);
    if (state.bookedDateKeys.has(key) || key < todayIndia()) return;

    const existingIndex = calendarDraftSchedule.findIndex(
      (item) => item.dateKey === key,
    );
    if (existingIndex >= 0) {
      calendarDraftSchedule.splice(existingIndex, 1);
    } else {
      const chosenCeremony = eventCeremonySelect?.value || "Wedding";
      const newEntry = {
        dateKey: key,
        dateObj: new Date(dateObj.getTime()),
        eventLabel: chosenCeremony,
      };

      if (calendarMaxSelectableDates === 1) {
        calendarDraftSchedule = [newEntry];
      } else if (calendarDraftSchedule.length >= calendarMaxSelectableDates) {
        if (eventDateSelectedLabel) {
          eventDateSelectedLabel.textContent = `Max ${calendarMaxSelectableDates} dates allowed`;
        }
        return;
      } else {
        calendarDraftSchedule.push(newEntry);
      }
    }

    sortCalendarDraft();
    updateCalendarSelectedLabel();
    renderCalendarSelectedChips();
    renderEventCalendar();
  }

  function renderEventCalendar() {
    if (!eventDateMonth || !eventDateYear || !eventDateDays) return;
    const todayKey = todayIndia();
    const todayYear = Number(todayKey.slice(0, 4));

    eventDateMonth.innerHTML = CALENDAR_MONTH_NAMES.map(
      (name, index) => `<option value="${index}">${name}</option>`,
    ).join("");
    const yearOptions = [];
    for (let year = todayYear; year <= todayYear + 10; year++) {
      yearOptions.push(`<option value="${year}">${year}</option>`);
    }
    eventDateYear.innerHTML = yearOptions.join("");
    eventDateMonth.value = String(calendarViewDate.getMonth());
    eventDateYear.value = String(calendarViewDate.getFullYear());

    eventDateDays.replaceChildren();
    const firstWeekday = new Date(
      calendarViewDate.getFullYear(),
      calendarViewDate.getMonth(),
      1,
    ).getDay();
    const daysInMonth = new Date(
      calendarViewDate.getFullYear(),
      calendarViewDate.getMonth() + 1,
      0,
    ).getDate();

    for (let blank = 0; blank < firstWeekday; blank++) {
      const empty = document.createElement("span");
      empty.className = "event-date-empty";
      empty.setAttribute("aria-hidden", "true");
      eventDateDays.append(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(
        calendarViewDate.getFullYear(),
        calendarViewDate.getMonth(),
        day,
      );
      const dateKey = dateToISO(d);
      const isBooked = state.bookedDateKeys.has(dateKey);
      const isPicked = calendarDraftSchedule.some(
        (item) => item.dateKey === dateKey,
      );

      const button = document.createElement("button");
      button.type = "button";
      button.className = "event-date-day";
      button.textContent = String(day);
      button.setAttribute(
        "aria-label",
        d.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "long",
          year: "numeric",
        }),
      );

      if (dateKey < todayKey) {
        button.disabled = true;
        button.classList.add("is-past");
      } else if (isBooked) {
        button.disabled = true;
        button.classList.add("is-booked");
        button.title = "Already booked";
      }

      if (isPicked) {
        button.classList.add("is-selected");
        button.setAttribute("aria-pressed", "true");
      }

      button.addEventListener("click", () => toggleCalendarDate(d));
      eventDateDays.append(button);
    }
    updateCalendarSelectedLabel();
  }

  function openAdminCalendarPicker(maxDates = 4, initialSchedule = []) {
    if (!eventDateOverlay) return Promise.resolve(null);
    calendarMaxSelectableDates = maxDates;
    if (eventDateTitle) {
      eventDateTitle.textContent =
        maxDates === 1
          ? "SELECT DATE (1 MAX)"
          : `SELECT DATES (UP TO ${maxDates})`;
    }

    calendarDraftSchedule = initialSchedule
      .filter((item) => !state.bookedDateKeys.has(item.dateKey))
      .slice(0, maxDates)
      .map((item) => ({
        dateKey: item.dateKey,
        dateObj: isoToLocalDate(item.dateKey),
        eventLabel: item.eventLabel || "Wedding",
      }));

    if (calendarDraftSchedule.length > 0) {
      const first = calendarDraftSchedule[0].dateObj;
      calendarViewDate = new Date(first.getFullYear(), first.getMonth(), 1);
    } else {
      const todayObj = isoToLocalDate(todayIndia());
      calendarViewDate = new Date(
        todayObj.getFullYear(),
        todayObj.getMonth(),
        1,
      );
    }

    renderCalendarSelectedChips();
    renderEventCalendar();
    eventDateOverlay.classList.remove("hidden");
    eventDateOverlay.setAttribute("aria-hidden", "false");

    // Refresh booked dates in the background without delaying the modal
    fetchBookedDateKeys().then(() => {
      calendarDraftSchedule = calendarDraftSchedule.filter(
        (item) => !state.bookedDateKeys.has(item.dateKey),
      );
      renderCalendarSelectedChips();
      renderEventCalendar();
    });

    return new Promise((resolve) => {
      resolveCalendarSelection = resolve;
    });
  }

  function closeAdminCalendarPicker(result = null) {
    eventDateOverlay?.classList.add("hidden");
    eventDateOverlay?.setAttribute("aria-hidden", "true");
    if (resolveCalendarSelection) {
      resolveCalendarSelection(result);
      resolveCalendarSelection = null;
    }
  }

  function renderOfflineScheduleSummary() {
    const triggerText = $("offline-date-trigger-text");
    const limitBadge = $("offline-date-limit-badge");
    const summaryEl = $("offline-schedule-summary");
    const pkg = getSelectedOfflinePackage();
    const maxDays = pkg ? getPackageDayRule(pkg).maxDays : 4;

    state.offlineSchedule.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    if (limitBadge) {
      limitBadge.textContent = `${state.offlineSchedule.length}/${maxDays} max`;
    }

    if (triggerText) {
      if (state.offlineSchedule.length === 0) {
        triggerText.textContent =
          maxDays === 1 ? "Select event date…" : "Select event date(s)…";
      } else if (state.offlineSchedule.length === 1) {
        triggerText.textContent = formatScheduleLine(
          state.offlineSchedule[0],
          "short",
        );
      } else {
        triggerText.textContent = `${state.offlineSchedule.length} dates selected (click to edit)`;
      }
    }

    if (!summaryEl) return;
    summaryEl.replaceChildren();
    if (state.offlineSchedule.length === 0) {
      summaryEl.hidden = true;
      return;
    }

    summaryEl.hidden = false;
    state.offlineSchedule.forEach((entry) => {
      const pill = document.createElement("span");
      pill.className = "offline-summary-pill";
      pill.append(
        makeText("strong", "", formatIsoDate(entry.dateKey, "short")),
        makeText("em", "", entry.eventLabel || "Wedding"),
      );
      summaryEl.append(pill);
    });
  }

  eventDateMonth?.addEventListener("change", () => {
    calendarViewDate.setMonth(Number(eventDateMonth.value));
    renderEventCalendar();
  });
  eventDateYear?.addEventListener("change", () => {
    calendarViewDate.setFullYear(Number(eventDateYear.value));
    renderEventCalendar();
  });
  $("event-date-prev")?.addEventListener("click", () => {
    const todayObj = isoToLocalDate(todayIndia());
    const previous = new Date(
      calendarViewDate.getFullYear(),
      calendarViewDate.getMonth() - 1,
      1,
    );
    if (
      previous.getFullYear() < todayObj.getFullYear() ||
      (previous.getFullYear() === todayObj.getFullYear() &&
        previous.getMonth() < todayObj.getMonth())
    )
      return;
    calendarViewDate = previous;
    renderEventCalendar();
  });
  $("event-date-next")?.addEventListener("click", () => {
    const todayYear = Number(todayIndia().slice(0, 4));
    if (
      calendarViewDate.getFullYear() >= todayYear + 10 &&
      calendarViewDate.getMonth() === 11
    )
      return;
    calendarViewDate = new Date(
      calendarViewDate.getFullYear(),
      calendarViewDate.getMonth() + 1,
      1,
    );
    renderEventCalendar();
  });
  $("event-date-edit")?.addEventListener("click", () =>
    eventDateMonth?.focus(),
  );
  $("event-date-cancel")?.addEventListener("click", () =>
    closeAdminCalendarPicker(null),
  );
  $("event-date-confirm")?.addEventListener("click", () => {
    if (calendarDraftSchedule.length === 0) {
      if (eventDateSelectedLabel) {
        eventDateSelectedLabel.textContent = "Select at least one date";
      }
      return;
    }
    sortCalendarDraft();
    closeAdminCalendarPicker(
      calendarDraftSchedule.map((item) => ({
        dateKey: item.dateKey,
        date: item.dateKey,
        eventLabel: item.eventLabel,
      })),
    );
  });
  eventDateOverlay?.addEventListener("click", (event) => {
    if (event.target === eventDateOverlay) closeAdminCalendarPicker(null);
  });

  /* --------------------------------------------------------------------------
     Booking financials & receipt formatting
     -------------------------------------------------------------------------- */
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

  function openAdminPrintReceipt(booking, existingWin = null) {
    const client =
      booking.user && typeof booking.user === "object"
        ? booking.user
        : booking.clientDetails || {};
    const pkg = booking.package || {};
    const packageName =
      pkg.name || booking.packageName || "Photography Package";
    const total = Number(booking.price || 0);
    const travelCharge = Number(booking.travelCharge || 0);
    const extraDaysCount = Number(booking.extraDaysCount || 0);
    const extraDayRate = Number(booking.extraDayRate || 0);
    const extraDaysCharge = Number(booking.extraDaysCharge || 0);
    const hasTravelDistance =
      booking.travelDistanceKm !== undefined &&
      booking.travelDistanceKm !== null &&
      Number.isFinite(Number(booking.travelDistanceKm));
    const basePrice =
      booking.basePackagePrice !== undefined &&
      booking.basePackagePrice !== null
        ? Number(booking.basePackagePrice)
        : Math.max(total - travelCharge - extraDaysCharge, 0);
    const paid = collectedAmount(booking);
    const balance = outstandingBalance(booking);

    const scheduleEntries = getBookingScheduleEntries(booking);
    const totalDays = scheduleEntries.length || 1;
    const scheduleLines = scheduleEntries.length
      ? scheduleEntries.map((entry) =>
          formatScheduleLine(entry, totalDays > 1 ? "short" : "long"),
        )
      : [formatReceiptLongDate(booking.eventDate)];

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

    const printWin =
      existingWin && !existingWin.closed
        ? existingWin
        : window.open("", "_blank", "width=840,height=1060");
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

    const logoUrl = `${new URL("images/favicon-transparent.png", window.location.href).href}?v=2`;
    const signatureUrl = `${new URL("images/signature - Edited.png", window.location.href).href}?v=2`;

    const ledgerRows = [];
    const hasItemizedExtras =
      extraDaysCharge > 0 || travelCharge > 0 || hasTravelDistance;

    if (hasItemizedExtras) {
      const daysSuffix =
        totalDays > 1
          ? ` (${booking.includedDays || totalDays} day${(booking.includedDays || totalDays) > 1 ? "s" : ""} incl.)`
          : "";
      ledgerRows.push({
        label: `Base Package - ${packageName}${daysSuffix}`,
        amount: formatReceiptMoney(basePrice),
      });
      if (extraDaysCharge > 0) {
        const rateNote =
          extraDayRate > 0 ? ` × ${formatReceiptMoney(extraDayRate)}` : "";
        ledgerRows.push({
          label: `Additional Coverage (${extraDaysCount || 1} extra day${extraDaysCount > 1 ? "s" : ""}${rateNote})`,
          amount: formatReceiptMoney(extraDaysCharge),
        });
      }
      if (travelCharge > 0) {
        ledgerRows.push({
          label: hasTravelDistance
            ? `Travel Cost (${booking.travelDistanceKm} km one-way)`
            : "Travel Cost",
          amount: formatReceiptMoney(travelCharge),
        });
      } else if (hasTravelDistance) {
        ledgerRows.push({
          label: `Travel Cost (Free within 25 km; ${booking.travelDistanceKm} km one-way)`,
          amount: formatReceiptMoney(0),
        });
      }
      ledgerRows.push({
        label: "Total Booking Price",
        amount: formatReceiptMoney(total),
        strong: true,
      });
    } else {
      const daysNote = totalDays > 1 ? ` (${totalDays} Days)` : "";
      ledgerRows.push({
        label: `Photography Package - ${packageName}${daysNote}`,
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

    printWin.document.open();
    printWin.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt - ${esc(shortCode)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #ffffff; color: #29211a; font-family: "Open Sans", "Segoe UI", Arial, sans-serif; }
    body { padding: 6.5mm; }
    .receipt-paper { display: flex; width: 100%; min-height: 282mm; padding: 4.5px; border: 1.5px solid #312418; border-radius: 8px; background: #ffffff; }
    .receipt-frame-inner { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: space-between; gap: 18px; width: 100%; padding: 9mm 10mm 7mm; border: 0.9px solid #e1a932; border-radius: 5px; background: #ffffff; }
    .receipt-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 14px; border-bottom: 1.5px solid #e1a932; }
    .receipt-brand { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
    .receipt-brand img { width: 69px; height: 69px; flex: 0 0 69px; object-fit: contain; }
    .receipt-brand-copy p { margin: 0; line-height: 1.3; }
    .receipt-studio-name { font-family: Georgia, "Times New Roman", serif; font-size: 21px; font-weight: 700; letter-spacing: 0.04em; color: #312418; }
    .receipt-studio-tagline { margin-top: 2px; font-family: Georgia, "Times New Roman", serif; font-style: italic; font-size: 13px; color: #a87515; }
    .receipt-studio-address { margin-top: 3px; font-size: 11px; color: #74695d; }
    .receipt-meta { text-align: right; flex: 0 0 auto; }
    .receipt-meta h2 { margin: 0 0 6px; font-family: Georgia, "Times New Roman", serif; font-size: 15px; font-weight: 700; letter-spacing: 0.05em; color: #312418; }
    .receipt-status-pill { display: inline-block; padding: 3px 11px; border-radius: 999px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; margin-bottom: 6px; }
    .receipt-status-pill.is-paid { background: #eaf5ed; border: 1px solid #c6e4ce; color: #24603c; }
    .receipt-status-pill.is-partial { background: #fef7e6; border: 1px solid #eed8a6; color: #9e680f; }
    .receipt-status-pill.is-pending { background: #fff1ef; border: 1px solid #efc4bf; color: #8d2822; }
    .receipt-meta-code, .receipt-meta-issued { margin: 2px 0 0; font-size: 11px; line-height: 1.35; }
    .receipt-meta-code { color: #29211a; }
    .receipt-meta-issued { color: #74695d; }
    .receipt-note { margin: 12px 0 14px; font-family: Georgia, "Times New Roman", serif; font-style: italic; font-size: 12.5px; color: #74695d; }
    .receipt-hero-card { display: grid; grid-template-columns: 1fr 240px; align-items: center; gap: 16px; padding: 14px 16px 14px 20px; border: 1px solid #e6dccc; border-left: 4px solid #e1a932; border-radius: 8px; background: #fdfaf4; margin-bottom: 16px; }
    .receipt-hero-primary { display: flex; flex-direction: column; gap: 4px; }
    .receipt-eyebrow { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; color: #74695d; }
    .receipt-hero-primary strong { font-family: Georgia, "Times New Roman", serif; font-size: 27px; color: #312418; line-height: 1.15; }
    .receipt-hero-metrics { padding-left: 14px; border-left: 1px solid #e6dccc; display: flex; flex-direction: column; gap: 8px; }
    .receipt-hero-metric { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 11px; }
    .receipt-hero-metric + .receipt-hero-metric { padding-top: 8px; border-top: 1px solid #ece6dd; }
    .receipt-hero-metric span { font-weight: 700; letter-spacing: 0.04em; color: #74695d; white-space: nowrap; }
    .receipt-hero-metric strong { font-size: 13px; color: #29211a; white-space: nowrap; }
    .receipt-hero-metric strong.is-paid { color: #24603c; }
    .receipt-hero-metric strong.is-due { color: #a87515; }
    .receipt-cards-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
    .receipt-info-card { padding: 12px 14px; border: 1px solid #e6dccc; border-radius: 7px; background: #fdfaf4; }
    .receipt-info-card h3 { margin: 0 0 8px; padding-bottom: 6px; border-bottom: 1px solid #ece6dd; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; color: #a87515; }
    .receipt-card-heading { margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #312418; line-height: 1.3; }
    .receipt-card-list { margin: 0; display: flex; flex-direction: column; gap: 5px; }
    .receipt-card-list > div { display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 6px; font-size: 11.5px; line-height: 1.4; }
    .receipt-card-list dt { font-weight: 700; color: #74695d; }
    .receipt-card-list dd { margin: 0; color: #29211a; overflow-wrap: anywhere; }
    .receipt-card-list dd.receipt-event-date { font-weight: 700; }
    .receipt-card-list dd.receipt-ref-id { font-size: 10.5px; color: #8c8276; }
    .receipt-section { margin-bottom: 16px; }
    .receipt-section-title { margin: 0 0 8px; padding-bottom: 5px; border-bottom: 1px solid #e6dccc; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #a87515; }
    .receipt-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .receipt-table th, .receipt-table td { padding: 7px 10px; text-align: left; border-bottom: 1px solid #ece6dd; vertical-align: top; }
    .receipt-table th.is-right, .receipt-table td.is-right { text-align: right; white-space: nowrap; }
    .receipt-ledger-table thead th { background: #312418; color: #ffffff; font-size: 10.5px; letter-spacing: 0.06em; border-bottom: 0; }
    .receipt-ledger-table tbody tr:nth-child(even) { background: #fdfaf4; }
    .receipt-ledger-table tbody td.is-strong { font-weight: 700; color: #312418; }
    .receipt-ledger-table tbody td.is-paid-value { font-weight: 700; color: #24603c; }
    .receipt-balance-row td { background: #f7f1e5; border-top: 1px solid #e6dccc; border-bottom: 1px solid #e6dccc; font-weight: 700; color: #312418; padding: 9px 10px; }
    .receipt-balance-row td.is-right { font-family: Georgia, "Times New Roman", serif; font-size: 14px; }
    .receipt-balance-row td.is-paid { color: #24603c; }
    .receipt-balance-row td.is-due { color: #a87515; }
    .receipt-history-table thead th { background: #f7f1e5; color: #312418; font-size: 10.5px; letter-spacing: 0.05em; border-top: 1px solid #e6dccc; border-bottom: 1px solid #e6dccc; }
    .receipt-history-table tbody tr:nth-child(even) { background: #fdfaf4; }
    .receipt-history-table .col-num { width: 28px; color: #74695d; }
    .receipt-history-table td.col-method { font-weight: 700; color: #312418; }
    .receipt-history-table td.col-ref { color: #74695d; overflow-wrap: anywhere; }
    .receipt-history-table td.col-amount { font-weight: 700; }
    .receipt-signoff-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding-top: 14px; border-top: 1.2px solid #e1a932; }
    .receipt-terms-col { flex: 1 1 auto; max-width: 340px; }
    .receipt-terms-col h4 { margin: 0 0 6px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.07em; color: #a87515; }
    .receipt-terms-col p { margin: 0; font-size: 11px; line-height: 1.45; color: #74695d; }
    .receipt-contact-line { margin-top: 8px !important; font-weight: 700; color: #312418 !important; }
    .receipt-site-line { margin-top: 2px !important; color: #a87515 !important; }
    .receipt-signature-block { flex: 0 0 220px; display: flex; flex-direction: column; align-items: flex-end; text-align: right; gap: 3px; }
    .receipt-signature-img { width: 142px; max-width: 100%; height: auto; max-height: 54px; object-fit: contain; }
    .receipt-signature-rule { width: 100%; height: 1px; background: #e6dccc; margin: 2px 0 3px; }
    .receipt-signature-block strong { font-size: 12.5px; color: #312418; }
    .receipt-signature-caption { color: #74695d; font-size: 10.5px; }
    .receipt-page-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; padding-top: 8px; border-top: 1px solid #ece6dd; font-size: 10.5px; color: #93887c; }
  </style>
</head>
<body>
  <div class="receipt-paper">
    <div class="receipt-frame-inner">
      <div class="receipt-body-top">
        <header class="receipt-header">
          <div class="receipt-brand">
            <img src="${esc(logoUrl)}" alt="Radha Rani Studio logo" onerror="if(!this.dataset.r2){this.dataset.r2='1';this.src='https://media.radharanistudio.in/images/favicon-transparent.png?v=2';}else{this.style.display='none';}" />
            <div class="receipt-brand-copy">
              <p class="receipt-studio-name">RADHA RANI STUDIO</p>
              <p class="receipt-studio-tagline">Wedding Photography &amp; Cinematography</p>
              <p class="receipt-studio-address">37A, Vishukiya, Ratanpura, Mau, Uttar Pradesh 221706</p>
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
              <div><dt>Email:</dt><dd>${esc(client.email || "Not provided")}</dd></div>
              <div><dt>Mobile:</dt><dd>${esc(client.phoneNumber || "Not provided")}</dd></div>
              <div><dt>Ref ID:</dt><dd class="receipt-ref-id">${esc(rawReceiptId)}</dd></div>
            </dl>
          </div>

          <div class="receipt-info-card">
            <h3>BOOKING DETAILS</h3>
            <p class="receipt-card-heading">${esc(packageName)}</p>
            <dl class="receipt-card-list">
              <div>
                <dt>${scheduleLines.length > 1 ? "Dates:" : "Date:"}</dt>
                <dd class="receipt-event-date">${scheduleLines.map((line) => `<div>${esc(line)}</div>`).join("")}</dd>
              </div>
              <div><dt>Venue:</dt><dd>${esc(venue)}</dd></div>
            </dl>
          </div>
        </div>

        <section class="receipt-section">
          <h3 class="receipt-section-title">PAYMENT SUMMARY</h3>
          <table class="receipt-table receipt-ledger-table">
            <thead>
              <tr><th>DESCRIPTION</th><th class="is-right">AMOUNT</th></tr>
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
            <p>Please contact Radha Rani Studio if any detail needs correction. Event schedule, coverage timings, and venue logistics should be confirmed directly with the studio.</p>
            <p class="receipt-contact-line">+91 7458006822 &nbsp;|&nbsp; radharanistudio2026@gmail.com</p>
            <p class="receipt-site-line">https://radharanistudio.in</p>
          </div>
          <div class="receipt-signature-block">
            <img src="${esc(signatureUrl)}" alt="Authorized Signature" class="receipt-signature-img" onerror="if(!this.dataset.r2){this.dataset.r2='1';this.src='https://media.radharanistudio.in/images/signature%20-%20Edited.png?v=2';}else{this.style.display='none';}" />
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
    window.onload = function () { setTimeout(function () { window.print(); }, 300); };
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

  function getBookingLifecycle(booking) {
    if (
      booking.paymentStatus === "cancelled" ||
      booking.bookingStatus === "cancelled"
    ) {
      return "cancelled";
    }

    // An unverified or failed payment is not a confirmed booking.
    if (["pending", "failed"].includes(booking.paymentStatus)) {
      return "not_confirmed";
    }

    return booking.bookingStatus || "confirmed";
  }

  function openCancellationAdminModal(booking, action) {
    const modal = $("cancellation-admin-modal");
    const form = $("cancellation-admin-form");
    const reasonWrap = $("cancellation-admin-reason-wrap");
    const refundWrap = $("cancellation-admin-refund-wrap");
    const referenceWrap = $("cancellation-admin-reference-wrap");
    const noteWrap = $("cancellation-admin-note-wrap");
    const reasonInput = $("cancellation-admin-reason");
    const refundInput = $("cancellation-admin-refund");
    const noteInput = $("cancellation-admin-note");
    const client = booking.user || booking.clientDetails || {};
    const latest = Array.isArray(booking.cancellationRequests)
      ? booking.cancellationRequests[booking.cancellationRequests.length - 1]
      : null;
    const paid =
      Number(
        booking.amountPaid ??
          (booking.paymentStatus === "paid" ? booking.price : 0),
      ) || 0;

    form.reset();
    $("cancellation-admin-booking-id").value = booking._id;
    $("cancellation-admin-action").value = action;
    const requestSummary =
      action === "approve" || action === "reject"
        ? ` · Reason: ${latest?.reason || "Not supplied"}${latest?.note ? ` · ${latest.note}` : ""}`
        : "";
    $("cancellation-admin-context").textContent =
      `${client.name || "Customer"} · ${booking.package?.name || "Package"} · Paid ${money(paid)}${requestSummary}`;
    $("cancellation-admin-feedback").textContent = "";
    $("cancellation-admin-refund").max = paid.toFixed(2);
    refundInput.value = "0";

    reasonWrap.hidden = action !== "cancel";
    reasonInput.required = action === "cancel";
    refundWrap.hidden = !["approve", "cancel"].includes(action);
    refundInput.required = !refundWrap.hidden;
    referenceWrap.hidden = action !== "mark_refunded";
    noteWrap.hidden = action === "mark_refund_processing";
    noteInput.required = action === "reject" || action === "cancel";

    if (action === "approve" || action === "reject") {
      reasonInput.value = latest?.reason || "";
      reasonInput.readOnly = true;
      $("cancellation-admin-title").textContent =
        action === "approve"
          ? "Approve cancellation request"
          : "Reject cancellation request";
    } else {
      reasonInput.readOnly = false;
      $("cancellation-admin-title").textContent =
        {
          cancel: "Cancel booking",
          mark_refund_processing: "Update refund status",
          mark_refunded: "Confirm refund completed",
        }[action] || "Manage cancellation";
    }

    $("submit-cancellation-admin").textContent =
      {
        approve: "Approve & Cancel Booking",
        reject: "Reject Request",
        cancel: "Confirm Cancellation",
        mark_refund_processing: "Mark Processing",
        mark_refunded: "Mark Refunded",
      }[action] || "Confirm";
    if (action === "mark_refunded") {
      noteInput.required = false;
      $("cancellation-admin-reference").required = false;
    } else {
      $("cancellation-admin-reference").required = false;
    }
    modal.hidden = false;
    if (action === "cancel") reasonInput.focus();
    else if (action === "reject") noteInput.focus();
    else if (action === "approve" || action === "cancel") refundInput.focus();
  }

  function closeCancellationAdminModal() {
    $("cancellation-admin-modal").hidden = true;
    $("cancellation-admin-form").reset();
    $("cancellation-admin-feedback").textContent = "";
  }

  async function submitCancellationAdminAction(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const bookingId = $("cancellation-admin-booking-id").value;
    const action = $("cancellation-admin-action").value;
    const submit = $("submit-cancellation-admin");
    const payload = {
      action,
      cancellationReason: String(
        $("cancellation-admin-reason").value || "",
      ).trim(),
      refundAmount: Number($("cancellation-admin-refund").value || 0),
      refundReference: String(
        $("cancellation-admin-reference").value || "",
      ).trim(),
      adminNote: String($("cancellation-admin-note").value || "").trim(),
    };
    submit.disabled = true;
    submit.textContent = "Saving…";
    $("cancellation-admin-feedback").textContent =
      "Updating cancellation record…";
    try {
      const response = await api(
        `/bookings/admin/${encodeURIComponent(bookingId)}/cancellation`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      );
      closeCancellationAdminModal();
      await refresh();
      setFeedback(response.message || "Cancellation updated.");
      if (response.notification?.reason === "email_failed") {
        setFeedback(
          `${response.message || "Cancellation updated."} Customer email notification could not be sent; check Mailtrap configuration.`,
        );
      }
    } catch (error) {
      $("cancellation-admin-feedback").textContent =
        error.message || "Unable to update cancellation.";
    } finally {
      submit.disabled = false;
      submit.textContent =
        {
          approve: "Approve & Cancel Booking",
          reject: "Reject Request",
          cancel: "Confirm Cancellation",
          mark_refund_processing: "Mark Processing",
          mark_refunded: "Mark Refunded",
        }[action] || "Confirm";
    }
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

      // Show the MongoDB booking _id directly under the customer details.
      // This is the same ID used as the wedding folder name in R2.
      const bookingId = String(booking._id || "").trim();
      if (bookingId) {
        const bookingIdRow = document.createElement("div");
        bookingIdRow.style.cssText =
          "display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:6px;";

        const bookingIdText = makeText(
          "span",
          "",
          `ID: ${bookingId}`,
        );
        bookingIdText.style.cssText =
          "color:#77736d;font-size:10px;font-family:monospace;letter-spacing:0;user-select:text;";
        bookingIdRow.append(bookingIdText);

        const copyBookingIdButton = document.createElement("button");
        copyBookingIdButton.type = "button";
        copyBookingIdButton.textContent = "Copy ID";
        copyBookingIdButton.setAttribute(
          "aria-label",
          `Copy booking ID ${bookingId}`,
        );
        copyBookingIdButton.style.cssText =
          "padding:3px 7px;border:1px solid #ded9cf;border-radius:5px;background:#fff;color:#625c51;font-size:10px;line-height:1.2;cursor:pointer;";
        copyBookingIdButton.addEventListener("click", async () => {
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(bookingId);
            } else {
              const fallback = document.createElement("textarea");
              fallback.value = bookingId;
              fallback.style.position = "fixed";
              fallback.style.opacity = "0";
              document.body.append(fallback);
              fallback.select();
              const copied = document.execCommand("copy");
              fallback.remove();
              if (!copied) throw new Error("Copy command was unavailable.");
            }
            copyBookingIdButton.textContent = "Copied";
            window.setTimeout(() => {
              copyBookingIdButton.textContent = "Copy ID";
            }, 1400);
          } catch (error) {
            copyBookingIdButton.textContent = "Select ID";
          }
        });
        bookingIdRow.append(copyBookingIdButton);
        clientBlock.append(bookingIdRow);
      }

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

      const scheduleEntries = getBookingScheduleEntries(booking);
      const datesStack = document.createElement("div");
      datesStack.className = "event-dates-stack";
      if (scheduleEntries.length) {
        scheduleEntries.forEach((entry) => {
          const line = document.createElement("span");
          line.className = "event-date-line";
          line.textContent = formatIsoDate(entry.dateKey, "short");
          if (
            entry.eventLabel &&
            !/^event day$/i.test(entry.eventLabel) &&
            !/^day \d+$/i.test(entry.eventLabel)
          ) {
            line.append(makeText("span", "event-date-tag", entry.eventLabel));
          }
          datesStack.append(line);
        });
      } else {
        datesStack.textContent = "—";
      }
      addCell(row, datesStack, "event-dates-cell");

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
      const extraDaysCharge = Number(booking.extraDaysCharge || 0);
      if (travelCharge > 0 || extraDaysCharge > 0) {
        const basePrice =
          booking.basePackagePrice !== undefined &&
          booking.basePackagePrice !== null
            ? Number(booking.basePackagePrice)
            : Math.max(
                (Number(booking.price) || 0) - travelCharge - extraDaysCharge,
                0,
              );
        const parts = [`Pkg ${money(basePrice)}`];
        if (extraDaysCharge > 0)
          parts.push(`Extra days ${money(extraDaysCharge)}`);
        if (travelCharge > 0) parts.push(`Travel ${money(travelCharge)}`);
        priceBlock.append(
          makeText("small", "payment-choice-note", parts.join(" + ")),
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
      const bookingLifecycle = getBookingLifecycle(booking);
      const lifecycleLabel = bookingLifecycle.replace(/_/g, " ");
      const lifecycleClass =
        bookingLifecycle === "cancelled"
          ? "status-cancelled"
          : bookingLifecycle === "cancellation_requested"
            ? "status-partially_paid"
            : bookingLifecycle === "not_confirmed"
              ? "status-failed"
              : "status-paid";

      paymentBlock.append(
        makeText("span", `status ${lifecycleClass}`, lifecycleLabel),
      );

      const latestCancellationRequest = Array.isArray(
        booking.cancellationRequests,
      )
        ? booking.cancellationRequests[booking.cancellationRequests.length - 1]
        : null;
      if (
        bookingLifecycle === "cancellation_requested" &&
        latestCancellationRequest
      ) {
        paymentBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            `Requested: ${date(latestCancellationRequest.requestedAt)} · ${latestCancellationRequest.reason}`,
          ),
        );
      }
      if (
        bookingLifecycle === "cancelled" &&
        Number(booking.refundAmount || 0) > 0
      ) {
        paymentBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            `Refund ${money(booking.refundAmount)} · ${String(booking.refundStatus || "pending").replace(/_/g, " ")}`,
          ),
        );
      }
      if (bookingLifecycle === "cancelled" && booking.cancellationReason) {
        paymentBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            `Reason: ${booking.cancellationReason}`,
          ),
        );
      }
      if (booking.initialPaymentChoice) {
        const advPct = booking.advancePercentage || DEFAULT_ADVANCE_PERCENTAGE;
        paymentBlock.append(
          makeText(
            "small",
            "payment-choice-note",
            booking.initialPaymentChoice === "full"
              ? "Full payment chosen"
              : `${advPct}% advance chosen`,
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
        const studioChatBtn = document.createElement("button");
        studioChatBtn.type = "button";
        studioChatBtn.className = "contact-btn-link";
        studioChatBtn.textContent = "Reply via Studio WA";
        studioChatBtn.addEventListener("click", () =>
          openWhatsappInbox(whatsappNumber, client.name || ""),
        );
        contactActions.append(callLink, whatsappLink, studioChatBtn);
      }
      if (contactActions.childElementCount) contactCell.append(contactActions);
      else contactCell.textContent = "No contact details";
      row.append(contactCell);

      const actionCell = document.createElement("td");
      const actionStack = document.createElement("div");
      actionStack.className = "row-actions";
      if (bookingLifecycle === "cancellation_requested") {
        const requestReason =
          latestCancellationRequest?.reason ||
          "Customer requested cancellation";
        actionStack.append(
          makeText("small", "cancellation-request-summary", requestReason),
        );
        const approveButton = document.createElement("button");
        approveButton.type = "button";
        approveButton.className = "table-action-btn cancellation-approve-btn";
        approveButton.textContent = "Approve Cancellation";
        approveButton.addEventListener("click", () =>
          openCancellationAdminModal(booking, "approve"),
        );
        const rejectButton = document.createElement("button");
        rejectButton.type = "button";
        rejectButton.className = "table-action-btn cancellation-reject-btn";
        rejectButton.textContent = "Reject Request";
        rejectButton.addEventListener("click", () =>
          openCancellationAdminModal(booking, "reject"),
        );
        actionStack.append(approveButton, rejectButton);
      } else if (
        bookingLifecycle === "confirmed" &&
        !["failed", "cancelled", "pending"].includes(paymentStatus) &&
        !booking.pendingBalanceOrderId
      ) {
        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.className = "table-action-btn cancellation-reject-btn";
        cancelButton.textContent = "Cancel Booking";
        cancelButton.addEventListener("click", () =>
          openCancellationAdminModal(booking, "cancel"),
        );
        actionStack.append(cancelButton);
      } else if (
        bookingLifecycle === "cancelled" &&
        Number(booking.refundAmount || 0) > 0 &&
        ["pending", "processing"].includes(booking.refundStatus)
      ) {
        if (booking.refundStatus === "pending") {
          const processingButton = document.createElement("button");
          processingButton.type = "button";
          processingButton.className = "table-action-btn";
          processingButton.textContent = "Mark Refund Processing";
          processingButton.addEventListener("click", () =>
            openCancellationAdminModal(booking, "mark_refund_processing"),
          );
          actionStack.append(processingButton);
        }
        const refundedButton = document.createElement("button");
        refundedButton.type = "button";
        refundedButton.className = "table-action-btn cancellation-approve-btn";
        refundedButton.textContent = "Mark Refunded";
        refundedButton.addEventListener("click", () =>
          openCancellationAdminModal(booking, "mark_refunded"),
        );
        actionStack.append(refundedButton);
      }
      const isReceiptEligible = !["pending", "failed", "cancelled"].includes(
        paymentStatus,
      );

      if (
        bookingLifecycle === "confirmed" &&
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
        printButton.addEventListener("click", async () => {
          const win = window.open("", "_blank");
          if (win) {
            win.document.title = "Loading Receipt…";
            win.document.body.innerHTML =
              '<p style="font-family:sans-serif;padding:24px;color:#312418;">Loading official PDF receipt…</p>';
          }
          printButton.disabled = true;
          printButton.textContent = "Opening PDF…";
          try {
            const res = await fetch(
              `${API}/bookings/${encodeURIComponent(booking._id)}/receipt.pdf`,
              { headers: { Authorization: `Bearer ${token()}` } },
            );
            if (!res.ok) throw new Error(`PDF HTTP ${res.status}`);
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            if (win && !win.closed) {
              win.location.replace(url);
              window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            } else {
              window.open(url, "_blank");
              window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
          } catch (err) {
            console.warn("Falling back to admin HTML receipt:", err);
            openAdminPrintReceipt(booking, win);
          } finally {
            printButton.disabled = false;
            printButton.textContent = "Print receipt";
          }
        });
        actionStack.append(printButton);
      }

      if (bookingLifecycle === "confirmed") {
        const guestBtn = document.createElement("button");
        guestBtn.type = "button";
        guestBtn.className = "table-action-btn";

        guestBtn.textContent = booking.guestAccessApproved
          ? "Download Guest QR"
          : "Start Guest Sharing";

        guestBtn.addEventListener("click", async () => {
          guestBtn.disabled = true;
          guestBtn.textContent = "Preparing QR...";

          try {
            // CASE 1: Guest sharing is already active.
            // Download directly without another API request.
            if (booking.guestAccessApproved && booking.guestAccessCode) {
              const guestUrl = `${window.location.origin}/g/${encodeURIComponent(
                booking.guestAccessCode,
              )}`;

              await window.downloadGuestQrPng(
                guestUrl,
                booking.clientDetails?.name || "Wedding",
              );

              setFeedback("Guest QR download initiated successfully.");
              return;
            }

            // CASE 2: Guest sharing has not been activated.
            const result = await api(
              `/galleries/admin/${encodeURIComponent(booking._id)}/guest-access`,
              {
                method: "PATCH",
                body: JSON.stringify({
                  approved: true,
                  publishGallery: !booking.galleryPublishedAt,
                }),
              },
            );

            const code = result.data?.guestAccessCode;

            if (!code) {
              throw new Error(
                "Guest access code was not returned by the server.",
              );
            }

            // Update local booking data.
            booking.guestAccessApproved = true;
            booking.guestAccessCode = code;
            booking.guestAccessExpiresAt = result.data.guestAccessExpiresAt;

            setFeedback(
              `Guest sharing activated successfully. Click Download Guest QR to download. Expiry: ${date(booking.guestAccessExpiresAt)}.`,
            );
          } catch (err) {
            setFeedback(`QR error: ${err.message}`);
            console.error("Guest QR error:", err);
          } finally {
            guestBtn.disabled = false;
            guestBtn.textContent = booking.guestAccessApproved
              ? "Download Guest QR"
              : "Start Guest Sharing";
          }
        });

        actionStack.append(guestBtn);
      }

      // Append actions to the Actions table cell.
      actionCell.append(actionStack);

      // Append the completed booking row to the table.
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
    if ($("booking-lifecycle-filter")?.value)
      params.set("bookingStatus", $("booking-lifecycle-filter").value);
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
      await Promise.all([
        loadSummary(),
        loadBookings(),
        loadWaConversations({ silent: true }),
        loadPackagesForManagement(),
      ]);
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

  let editingPackageId = "";

  function splitLines(value) {
    return String(value || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function escapeAdminText(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  }

  function packageRowMarkup(pkg) {
    const status = pkg.active ? "Active" : "Inactive";
    return `
      <tr>
        <td><div class="package-name-cell"><strong>${escapeAdminText(pkg.name)}</strong><span>${escapeAdminText(pkg.displayTitle || pkg.name)}</span></div></td>
        <td>${money(pkg.price)}</td>
        <td>${Number(pkg.includedDays || 1)} included / ${Number(pkg.maxDays || 1)} max</td>
        <td>${pkg.cloudServiceEligible ? "Eligible" : "Not eligible"}</td>
        <td><span class="package-status ${pkg.active ? "is-active" : "is-inactive"}">${status}</span></td>
        <td>${Number(pkg.displayOrder || 0)}</td>
        <td><div class="package-row-actions">
          <button type="button" data-package-action="edit" data-id="${escapeAdminText(pkg._id)}">Edit</button>
          <button type="button" data-package-action="toggle" data-id="${escapeAdminText(pkg._id)}">${pkg.active ? "Deactivate" : "Activate"}</button>
          <button type="button" class="danger" data-package-action="delete" data-id="${escapeAdminText(pkg._id)}">Delete</button>
        </div></td>
      </tr>`;
  }

  async function loadPackagesForManagement() {
    const tbody = $("package-management-rows");
    if (tbody)
      tbody.innerHTML =
        '<tr><td colspan="7" class="empty-state">Loading packages…</td></tr>';
    const response = await api("/packages/admin/all");
    state.managedPackages = response.data?.packages || [];
    if ($("package-result-count")) {
      $("package-result-count").textContent =
        `${state.managedPackages.length} package(s)`;
    }
    if (tbody) {
      tbody.innerHTML = state.managedPackages.length
        ? state.managedPackages.map(packageRowMarkup).join("")
        : '<tr><td colspan="7" class="empty-state">No packages yet. Add your first package.</td></tr>';
    }
    // Keep offline booking options in sync with active catalogue entries.
    state.packages = state.managedPackages.filter((pkg) => pkg.active);
    renderOfflinePackageOptions();
  }

  function renderOfflinePackageOptions() {
    const select = $("offline-package");
    if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">Select photography package</option>';
    state.packages.forEach((pkg) => {
      const option = document.createElement("option");
      option.value = pkg._id;
      option.textContent = `${pkg.displayTitle || pkg.name} — ${money(pkg.price)}`;
      select.append(option);
    });
    if (state.packages.some((pkg) => pkg._id === selected))
      select.value = selected;
  }

  function closePackageEditor() {
    $("package-editor-modal").hidden = true;
    $("package-editor-form").reset();
    editingPackageId = "";
    setFeedback("", "package-editor-feedback");
  }

  function openPackageEditor(pkg = null) {
    editingPackageId = pkg?._id || "";
    $("package-editor-form").reset();
    $("package-editor-title").textContent = pkg
      ? "Edit Package"
      : "Add Package";
    $("save-package-btn").textContent = pkg ? "Save Changes" : "Create Package";
    $("package-id").value = pkg?._id || "";
    $("package-name").value = pkg?.name || "";
    $("package-display-title").value =
      pkg?.displayTitle || (pkg?.name || "").replace(/\s*package\s*$/i, "");
    $("package-display-subtitle").value = pkg?.displaySubtitle || "Package";
    $("package-price").value = pkg?.price ?? "";
    $("package-description").value = pkg?.description || "";
    $("package-image-cover").value = pkg?.imageCover || "";
    $("package-images").value = (pkg?.images || []).join("\n");
    $("package-features").value = (pkg?.features || []).join("\n");
    $("package-excluded-features").value = (pkg?.excludedFeatures || []).join(
      "\n",
    );
    $("package-price-label").value = pkg?.priceLabel || "Starting from";
    $("package-badge-text").value = pkg?.badgeText || "";
    $("package-highlight-feature").value = pkg?.highlightFeature || "";
    $("package-included-days").value = pkg?.includedDays ?? 1;
    $("package-max-days").value = pkg?.maxDays ?? 1;
    $("package-extra-day-rate").value = pkg?.extraDayRate ?? 0;
    $("package-display-order").value = pkg?.displayOrder ?? 50;
    $("package-cloud-eligible").checked = Boolean(pkg?.cloudServiceEligible);
    $("package-active").checked = pkg ? Boolean(pkg.active) : true;
    setFeedback("", "package-editor-feedback");
    $("package-editor-modal").hidden = false;
    $("package-name").focus();
  }

  async function savePackage(event) {
    event.preventDefault();
    const includedDays = Number($("package-included-days").value);
    const maxDays = Number($("package-max-days").value);
    if (includedDays > maxDays) {
      setFeedback(
        "Included event days cannot exceed maximum event days.",
        "package-editor-feedback",
      );
      return;
    }
    const payload = {
      name: $("package-name").value.trim(),
      displayTitle: $("package-display-title").value.trim(),
      displaySubtitle: $("package-display-subtitle").value.trim(),
      price: Number($("package-price").value),
      description: $("package-description").value.trim(),
      imageCover: $("package-image-cover").value.trim(),
      images: splitLines($("package-images").value),
      features: splitLines($("package-features").value),
      excludedFeatures: splitLines($("package-excluded-features").value),
      priceLabel: $("package-price-label").value.trim(),
      badgeText: $("package-badge-text").value.trim(),
      highlightFeature: $("package-highlight-feature").value.trim(),
      includedDays,
      maxDays,
      extraDayRate: Number($("package-extra-day-rate").value),
      displayOrder: Number($("package-display-order").value),
      cloudServiceEligible: $("package-cloud-eligible").checked,
      active: $("package-active").checked,
    };
    const saveButton = $("save-package-btn");
    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    try {
      await api(
        editingPackageId ? `/packages/${editingPackageId}` : "/packages",
        {
          method: editingPackageId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      );
      closePackageEditor();
      await loadPackagesForManagement();
      // Clear the homepage package cache for the next booking/session reload.
      setFeedback(
        "Package saved successfully. Homepage and booking data now use the updated MongoDB record.",
      );
    } catch (error) {
      setFeedback(error.message, "package-editor-feedback");
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = editingPackageId
        ? "Save Changes"
        : "Create Package";
    }
  }

  async function handlePackageAction(event) {
    const button = event.target.closest("button[data-package-action]");
    if (!button) return;
    const pkg = (state.managedPackages || []).find(
      (item) => item._id === button.dataset.id,
    );
    if (!pkg) return;
    const action = button.dataset.packageAction;
    if (action === "edit") return openPackageEditor(pkg);
    if (action === "toggle") {
      const verb = pkg.active ? "deactivate" : "activate";
      if (!window.confirm(`Are you sure you want to ${verb} ${pkg.name}?`))
        return;
      try {
        await api(`/packages/${pkg._id}`, {
          method: "PATCH",
          body: JSON.stringify({ active: !pkg.active }),
        });
        await loadPackagesForManagement();
        setFeedback(`${pkg.name} ${pkg.active ? "deactivated" : "activated"}.`);
      } catch (error) {
        setFeedback(error.message, "package-management-feedback");
      }
      return;
    }
    if (action === "delete") {
      if (
        !window.confirm(
          `Delete ${pkg.name}? If bookings already use it, the backend will deactivate it to preserve booking history.`,
        )
      )
        return;
      try {
        const result = await api(`/packages/${pkg._id}`, { method: "DELETE" });
        await loadPackagesForManagement();
        setFeedback(result.message || `${pkg.name} deleted successfully.`);
      } catch (error) {
        setFeedback(error.message, "package-management-feedback");
      }
    }
  }

  $("add-package-btn")?.addEventListener("click", () => openPackageEditor());
  $("close-package-editor")?.addEventListener("click", closePackageEditor);
  $("cancel-package-editor")?.addEventListener("click", closePackageEditor);
  $("package-editor-modal")?.addEventListener("click", (event) => {
    if (event.target === $("package-editor-modal")) closePackageEditor();
  });
  $("package-editor-form")?.addEventListener("submit", savePackage);
  $("package-management-rows")?.addEventListener("click", handlePackageAction);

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
      option.textContent = `${pkg.displayTitle || pkg.name} — ${money(pkg.price)}`;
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
        return { amount: roundMoney(parsed), isManual: true };
      }
    }
    if (state.offlineTravel?.available) {
      return {
        amount: roundMoney(state.offlineTravel.travelCharge || 0),
        isManual: false,
      };
    }
    return { amount: 0, isManual: false };
  }

  function getEffectiveOfflineExtraDaysCharge(pkg) {
    const rawManual = String(
      $("offline-extra-days-charge")?.value ?? "",
    ).trim();
    if (rawManual !== "") {
      const parsed = Number(rawManual);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return roundMoney(parsed);
      }
    }
    if (!pkg) return 0;
    const rule = getPackageDayRule(pkg);
    const totalDays = Math.max(1, state.offlineSchedule.length || 1);
    const extraDays = Math.max(totalDays - (rule.includedDays || 1), 0);
    return roundMoney(extraDays * (rule.extraDayRate || 0));
  }

  function updateOfflinePricePreview() {
    const isDemo = Boolean($("offline-is-demo")?.checked);
    const pkg = getSelectedOfflinePackage();
    const { amount: travelCharge, isManual } = getEffectiveOfflineTravel();
    const travelPreviewEl = $("offline-travel-preview");
    if (travelPreviewEl) {
      if (isDemo) {
        travelPreviewEl.textContent = money(0);
      } else if (
        !isManual &&
        state.offlineTravel &&
        !state.offlineTravel.available
      ) {
        travelPreviewEl.textContent = "Outside range";
      } else {
        travelPreviewEl.textContent = money(travelCharge);
      }
    }

    if (!pkg) {
      getSelectedOfflineCloudPlan(null);
      $("offline-package-price").textContent = "—";
      $("offline-cloud-preview").textContent = "—";
      $("offline-initial-payment-amount").textContent = "—";
      $("offline-balance-due").textContent = "—";
      return;
    }

    const basePrice = roundMoney(pkg.price || 0);
    const extraDaysCharge = getEffectiveOfflineExtraDaysCharge(pkg);
    const cloudPlan = getSelectedOfflineCloudPlan(pkg);

    const packageSubtotal = isDemo
      ? 0
      : roundMoney(basePrice + extraDaysCharge);

    const totalPrice = isDemo
      ? 0
      : roundMoney(packageSubtotal + travelCharge + cloudPlan.price);

    const cloudPreview = $("offline-cloud-preview");
    if (cloudPreview) {
      cloudPreview.textContent = money(isDemo ? 0 : cloudPlan.price);
    }
    const advPct = Number(
      state.offlineTravel?.pricing?.advancePercentage ??
        DEFAULT_ADVANCE_PERCENTAGE,
    );
    const advance = roundMoney((totalPrice * advPct) / 100);
    const paymentChoice = $("offline-payment-choice").value || "advance";
    const initialPaymentAmount =
      paymentChoice === "full" ? totalPrice : advance;

    $("offline-package-price").textContent = money(packageSubtotal);
    $("offline-initial-payment-label").textContent = isDemo
      ? "Demo booking — no payment"
      : paymentChoice === "full"
        ? "Full payment received now"
        : `${advPct}% advance received now`;
    $("offline-initial-payment-amount").textContent =
      money(initialPaymentAmount);
    $("offline-balance-due").textContent = money(
      Math.max(roundMoney(totalPrice - initialPaymentAmount), 0),
    );
  }

  function updateOfflineDemoMode() {
    const isDemo = Boolean($("offline-is-demo")?.checked);
    const paymentChoice = $("offline-payment-choice");
    const paymentMethod = $("offline-payment-method");
    const policyCheckbox = document.querySelector(
      '#offline-booking-form [name="advancePolicyAccepted"]',
    );
    if (paymentChoice) {
      paymentChoice.required = !isDemo;
      paymentChoice.disabled = isDemo;
    }
    if (paymentMethod) {
      paymentMethod.required = !isDemo;
      paymentMethod.disabled = isDemo;
    }
    if (policyCheckbox) {
      policyCheckbox.required = !isDemo;
      policyCheckbox.disabled = isDemo;
      if (isDemo) policyCheckbox.checked = false;
    }
    const notice = $("offline-demo-notice");
    if (notice) notice.hidden = !isDemo;
    updateOfflinePricePreview();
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
            packageId: $("offline-package")?.value || undefined,
            dayCount: Math.max(1, state.offlineSchedule.length || 1),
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
    closeAdminCalendarPicker(null);
    state.offlineTravel = null;
    state.offlineSchedule = [];
    $("offline-booking-modal").hidden = true;
    $("offline-booking-form").reset();
    updateOfflineDemoMode();
    setFeedback("", "offline-booking-feedback");
    setOfflineDateFeedback("");
    renderOfflineScheduleSummary();
    setOfflineTravelStatus(
      "",
      "Enter a 6-digit PIN code to auto-calculate travel cost (free up to 25 km, ₹12.50/km each way beyond 25 km).",
    );
    updateOfflinePricePreview();
  }

  async function openOfflineModal() {
    clearTimeout(offlineTravelTimer);
    state.offlineTravel = null;
    state.offlineSchedule = [];
    setFeedback("", "offline-booking-feedback");
    setOfflineDateFeedback("");
    $("offline-booking-form").reset();
    updateOfflineDemoMode();
    $("offline-payment-choice").value = "advance";
    renderOfflineScheduleSummary();
    setOfflineTravelStatus(
      "",
      "Enter a 6-digit PIN code to auto-calculate travel cost (free up to 25 km, ₹12.50/km each way beyond 25 km).",
    );
    $("offline-booking-modal").hidden = false;
    try {
      await Promise.all([loadPackagesForOfflineForm(), fetchBookedDateKeys()]);
      renderOfflineScheduleSummary();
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

  /* --------------------------------------------------------------------------
     WhatsApp Cloud API Inbox
     -------------------------------------------------------------------------- */
  function normalizeWaDigits(raw = "") {
    const digits = String(raw).replace(/\D/g, "");
    if (!digits) return "";
    return digits.startsWith("91") ? digits : `91${digits.replace(/^0/, "")}`;
  }

  function formatWaTime(value) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  }

  function updateWaUnreadBadge(totalUnread) {
    const badge = $("wa-unread-badge");
    if (!badge) return;
    const count = Number(totalUnread) || 0;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count <= 0;
  }

  function renderWaConversations() {
    const list = $("wa-conversation-list");
    if (!list) return;
    const term = String($("wa-search-input")?.value || "")
      .trim()
      .toLowerCase();
    const filtered = state.waConversations.filter((conv) =>
      `${conv.customerName} ${conv.waId} ${conv.lastMessage}`
        .toLowerCase()
        .includes(term),
    );

    list.replaceChildren();
    if (!filtered.length) {
      list.append(
        makeText(
          "p",
          "wa-empty",
          term
            ? "No matching WhatsApp chats."
            : "No incoming WhatsApp messages yet.",
        ),
      );
      return;
    }

    filtered.forEach((conv) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `wa-conv-item${conv.waId === state.waActiveId ? " is-active" : ""}`;

      const top = document.createElement("div");
      top.className = "wa-conv-top";
      top.append(
        makeText("span", "wa-conv-name", conv.customerName || `+${conv.waId}`),
        makeText("span", "wa-conv-time", formatWaTime(conv.lastMessageAt)),
      );

      const bottom = document.createElement("div");
      bottom.className = "wa-conv-bottom";
      const prefix = conv.lastDirection === "outbound" ? "You: " : "";
      bottom.append(
        makeText(
          "span",
          "wa-conv-preview",
          `${prefix}${conv.lastMessage || ""}`,
        ),
      );
      if (conv.unreadCount > 0) {
        bottom.append(
          makeText("span", "wa-unread-badge", String(conv.unreadCount)),
        );
      }

      btn.append(top, bottom);
      btn.addEventListener("click", () =>
        selectWaConversation(conv.waId, conv.customerName),
      );
      list.append(btn);
    });
  }

  async function loadWaConversations({ silent = false } = {}) {
    try {
      const response = await api("/whatsapp/admin/conversations");
      state.waConversations = response.data?.conversations || [];
      updateWaUnreadBadge(response.totalUnread || 0);
      renderWaConversations();
    } catch (error) {
      if (!silent) setFeedback(error.message, "wa-reply-feedback");
    }
  }

  async function selectWaConversation(
    waId,
    displayName = "",
    { silent = false } = {},
  ) {
    const cleanId = normalizeWaDigits(waId);
    if (!cleanId) return;

    const msgBox = $("wa-messages");
    const wasNearBottom =
      msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 60;

    state.waActiveId = cleanId;
    state.waActiveName = displayName || `+${cleanId}`;
    $("wa-inbox-layout")?.classList.add("is-thread-open");
    $("wa-mobile-back").hidden = false;
    $("wa-active-name").textContent = state.waActiveName;
    $("wa-active-meta").textContent = `+${cleanId}`;
    if (!silent) {
      setFeedback("", "wa-reply-feedback");
      msgBox.replaceChildren(makeText("p", "wa-empty", "Loading messages…"));
    }
    renderWaConversations();

    try {
      const response = await api(
        `/whatsapp/admin/conversations/${encodeURIComponent(cleanId)}/messages`,
      );
      const data = response.data || {};
      const messages = data.messages || [];

      const windowPill = $("wa-window-pill");
      if (windowPill) {
        windowPill.hidden = false;
        windowPill.classList.remove("is-open", "is-closed");
        if (data.canReplyFreeform) {
          windowPill.textContent = "24h reply window open";
          windowPill.classList.add("is-open");
        } else {
          windowPill.textContent = "24h window closed";
          windowPill.classList.add("is-closed");
        }
      }

      $("wa-reply-input").disabled = false;
      $("wa-send-btn").disabled = false;

      msgBox.replaceChildren();
      if (!messages.length) {
        msgBox.append(
          makeText(
            "p",
            "wa-empty",
            "No WhatsApp messages recorded for this number yet. Once this customer messages your studio WhatsApp number, their chat will appear here.",
          ),
        );
      } else
        messages.forEach((msg) => {
          const isOut = msg.direction === "outbound";
          const bubble = document.createElement("div");
          bubble.className = `wa-bubble ${isOut ? "wa-bubble-outbound" : "wa-bubble-inbound"}`;

          const mediaUrl = String(msg.mediaUrl || "").trim();
          const mime = String(msg.mediaMimeType || "").toLowerCase();
          const msgType = String(msg.type || "text").toLowerCase();
          const isImage =
            msgType === "image" ||
            mime.startsWith("image/") ||
            /\.(jpe?g|png|webp|gif)(\?|$)/i.test(mediaUrl);
          const isVideo =
            msgType === "video" ||
            mime.startsWith("video/") ||
            /\.(mp4|3gp|mov|webm)(\?|$)/i.test(mediaUrl);
          const isAudio =
            msgType === "audio" ||
            mime.startsWith("audio/") ||
            /\.(ogg|mp3|m4a|wav|aac)(\?|$)/i.test(mediaUrl);

          if (mediaUrl && isImage) {
            const img = document.createElement("img");
            img.className = "wa-media-img";
            img.src = mediaUrl;
            img.alt =
              msg.body && msg.body !== "[image message]"
                ? msg.body
                : "WhatsApp image";
            img.loading = "lazy";
            img.addEventListener("click", () =>
              openWaImageLightbox(mediaUrl, img.alt),
            );
            bubble.append(img);
          } else if (mediaUrl && isVideo) {
            const video = document.createElement("video");
            video.className = "wa-media-video";
            video.src = mediaUrl;
            video.controls = true;
            video.preload = "metadata";
            bubble.append(video);
          } else if (mediaUrl && isAudio) {
            const audio = document.createElement("audio");
            audio.className = "wa-media-audio";
            audio.src = mediaUrl;
            audio.controls = true;
            audio.preload = "metadata";
            bubble.append(audio);
          } else if (mediaUrl) {
            const fileLink = document.createElement("a");
            fileLink.className = "wa-media-file-link";
            fileLink.href = mediaUrl;
            fileLink.target = "_blank";
            fileLink.rel = "noopener noreferrer";
            fileLink.textContent =
              msg.body && !/^\[.*\]$/.test(msg.body)
                ? `📎 ${msg.body}`
                : "📎 Open attachment";
            bubble.append(fileLink);
          }

          const hasCaption =
            msg.body &&
            !(
              mediaUrl &&
              (isImage || isVideo || isAudio) &&
              /^\[(image|video|audio|document|media) message\]$/i.test(
                msg.body.trim(),
              )
            );

          if (hasCaption) {
            const captionEl = document.createElement("div");
            captionEl.className = mediaUrl ? "wa-media-caption" : "";
            captionEl.append(document.createTextNode(msg.body));
            bubble.append(captionEl);
          }

          const senderTag = isOut
            ? msg.senderType === "bot"
              ? "Auto-bot · "
              : "Admin · "
            : "";
          bubble.append(
            makeText(
              "span",
              "wa-bubble-meta",
              `${senderTag}${formatWaTime(msg.timestamp)}`,
            ),
          );
          msgBox.append(bubble);
        });

      if (!silent) {
        await loadWaConversations({ silent: true });
      }
    } catch (error) {
      if (!silent) setFeedback(error.message, "wa-reply-feedback");
    }
  }

  async function openWhatsappInbox(prefillPhone = "", prefillName = "") {
    setFeedback("", "wa-reply-feedback");
    $("whatsapp-inbox-modal").hidden = false;
    await loadWaConversations();

    if (prefillPhone) {
      await selectWaConversation(prefillPhone, prefillName);
    } else if (state.waActiveId) {
      await selectWaConversation(state.waActiveId, state.waActiveName);
    }

    clearInterval(waPollTimer);
    waPollTimer = window.setInterval(() => {
      if ($("whatsapp-inbox-modal").hidden) return;
      loadWaConversations({ silent: true });
      if (state.waActiveId) {
        selectWaConversation(state.waActiveId, state.waActiveName, {
          silent: true,
        });
      }
    }, 12000);
  }

  function openWaImageLightbox(url, altText = "WhatsApp image") {
    if (!url) return;
    let overlay = $("wa-image-lightbox");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "wa-image-lightbox";
      overlay.className = "admin-modal-overlay wa-lightbox-overlay";
      overlay.hidden = true;

      const dialog = document.createElement("div");
      dialog.className = "wa-lightbox-dialog";

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "modal-close-btn wa-lightbox-close";
      closeBtn.setAttribute("aria-label", "Close preview");
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", closeWaImageLightbox);

      const img = document.createElement("img");
      img.id = "wa-lightbox-img";
      img.className = "wa-lightbox-img";

      const openOrig = document.createElement("a");
      openOrig.id = "wa-lightbox-open-orig";
      openOrig.className = "wa-lightbox-orig-link";
      openOrig.target = "_blank";
      openOrig.rel = "noopener noreferrer";
      openOrig.textContent = "Open original in new tab ↗";

      dialog.append(closeBtn, img, openOrig);
      overlay.append(dialog);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeWaImageLightbox();
      });
      document.body.append(overlay);
    }

    $("wa-lightbox-img").src = url;
    $("wa-lightbox-img").alt = altText;
    $("wa-lightbox-open-orig").href = url;
    overlay.hidden = false;
  }

  function closeWaImageLightbox() {
    const overlay = $("wa-image-lightbox");
    if (overlay) overlay.hidden = true;
  }

  function closeWhatsappInbox() {
    clearInterval(waPollTimer);
    waPollTimer = null;
    $("whatsapp-inbox-modal").hidden = true;
    setFeedback("", "wa-reply-feedback");
  }

  /* --------------------------------------------------------------------------
     Event listeners
     -------------------------------------------------------------------------- */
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
  const homepageQrBtn = $("download-homepage-qr-btn");

  homepageQrBtn.addEventListener("click", async () => {
    const originalText = homepageQrBtn.textContent;

    try {
      homepageQrBtn.disabled = true;
      homepageQrBtn.textContent = "Preparing QR...";

      if (typeof window.downloadHomepageQrPng !== "function") {
        throw new Error("Homepage QR generator is not loaded.");
      }

      await window.downloadHomepageQrPng();

      setFeedback("Homepage QR downloaded successfully.", "dashboard-feedback");
    } catch (error) {
      console.error("Homepage QR download failed:", error);
      setFeedback(
        "Unable to download homepage QR. Please try again.",
        "dashboard-feedback",
      );
    } finally {
      homepageQrBtn.disabled = false;
      homepageQrBtn.textContent = originalText;
    }
  });

  $("logout-btn").addEventListener("click", () => {
    closeWhatsappInbox();
    ["token", "userRole", "userName", "userEmail"].forEach((key) =>
      localStorage.removeItem(key),
    );
    $("admin-password").value = "";
    showLogin("You have been logged out.");
  });

  [
    "status-filter",
    "source-filter",
    "booking-lifecycle-filter",
    "from-date",
    "to-date",
  ].forEach((id) => {
    $(id).addEventListener("change", () => {
      state.page = 1;
      loadBookings().catch((error) => setFeedback(error.message));
    });
  });
  $("clear-filters").addEventListener("click", () => {
    $("status-filter").value = "";
    $("booking-lifecycle-filter").value = "";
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
        ...getBookingScheduleEntries(booking).flatMap((entry) => [
          entry.dateKey,
          formatIsoDate(entry.dateKey, "short"),
          entry.eventLabel,
        ]),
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
  $("close-cancellation-admin-modal")?.addEventListener(
    "click",
    closeCancellationAdminModal,
  );
  $("cancel-cancellation-admin")?.addEventListener(
    "click",
    closeCancellationAdminModal,
  );
  $("cancellation-admin-modal")?.addEventListener("click", (event) => {
    if (event.target === $("cancellation-admin-modal"))
      closeCancellationAdminModal();
  });
  $("cancellation-admin-form")?.addEventListener(
    "submit",
    submitCancellationAdminAction,
  );
  $("close-offline-modal").addEventListener("click", closeOfflineModal);
  $("cancel-offline-booking").addEventListener("click", closeOfflineModal);
  $("offline-booking-modal").addEventListener("click", (event) => {
    if (event.target === $("offline-booking-modal")) closeOfflineModal();
  });

  $("offline-open-calendar-btn")?.addEventListener("click", async () => {
    setOfflineDateFeedback("");
    const pkg = getSelectedOfflinePackage();
    const maxDays = pkg ? getPackageDayRule(pkg).maxDays : 4;
    const pickedSchedule = await openAdminCalendarPicker(
      maxDays,
      state.offlineSchedule,
    );
    if (!pickedSchedule) return;
    state.offlineSchedule = pickedSchedule;
    renderOfflineScheduleSummary();
    updateOfflinePricePreview();
  });

  $("offline-package").addEventListener("change", () => {
    const pkg = getSelectedOfflinePackage();
    const maxDays = pkg ? getPackageDayRule(pkg).maxDays : 4;
    if (state.offlineSchedule.length > maxDays) {
      setOfflineDateFeedback(
        `This package allows up to ${maxDays} date(s). Re-open the calendar to adjust your selection.`,
      );
    } else {
      setOfflineDateFeedback("");
    }
    renderOfflineScheduleSummary();
    if (pkg?.cloudServiceEligible) {
      const defaultPlan = document.querySelector(
        'input[name="offlineCloudPlan"][value="7d"]',
      );

      if (defaultPlan) defaultPlan.checked = true;
    }

    getSelectedOfflineCloudPlan(pkg);
    updateOfflinePricePreview();
  });

  $("offline-payment-choice").addEventListener(
    "change",
    updateOfflinePricePreview,
  );
  document
    .querySelectorAll('input[name="offlineCloudPlan"]')
    .forEach((radio) => {
      radio.addEventListener("change", updateOfflinePricePreview);
    });
  $("offline-is-demo")?.addEventListener("change", updateOfflineDemoMode);
  $("offline-travel-charge")?.addEventListener(
    "input",
    updateOfflinePricePreview,
  );
  $("offline-extra-days-charge")?.addEventListener(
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

    if (state.offlineSchedule.length === 0) {
      setOfflineDateFeedback("Please select at least one event date.");
      $("offline-open-calendar-btn")?.focus();
      return;
    }

    const selectedPkg = getSelectedOfflinePackage();
    const maxDays = selectedPkg ? getPackageDayRule(selectedPkg).maxDays : 4;
    if (state.offlineSchedule.length > maxDays) {
      setOfflineDateFeedback(
        `This package allows up to ${maxDays} date(s). Open the calendar and remove extra dates before saving.`,
      );
      return;
    }

    state.offlineSchedule.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    const submitButton = $("save-offline-booking");
    submitButton.disabled = true;
    setFeedback(
      `Saving offline booking and reserving ${state.offlineSchedule.length > 1 ? `${state.offlineSchedule.length} dates` : "the date"}…`,
      "offline-booking-feedback",
    );

    const formData = new FormData(event.currentTarget);
    const selectedCloudPlan = getSelectedOfflineCloudPlan(selectedPkg);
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
      isDemo: Boolean($("offline-is-demo")?.checked),
      cloudPlan: selectedCloudPlan.plan,
      cloudRetentionDays: selectedCloudPlan.days,
      eventDate: state.offlineSchedule[0].dateKey,
      eventDates: state.offlineSchedule.map((item) => item.dateKey),
      eventSchedule: state.offlineSchedule.map((item) => ({
        dateKey: item.dateKey,
        eventLabel: item.eventLabel,
      })),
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

    const rawExtraDaysOverride = String(
      formData.get("extraDaysCharge") ?? "",
    ).trim();
    if (rawExtraDaysOverride !== "") {
      payload.extraDaysCharge = Number(rawExtraDaysOverride);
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

  $("whatsapp-inbox-btn")?.addEventListener("click", () => openWhatsappInbox());
  $("close-wa-modal")?.addEventListener("click", closeWhatsappInbox);
  $("wa-refresh-btn")?.addEventListener("click", () => {
    loadWaConversations();
    if (state.waActiveId)
      selectWaConversation(state.waActiveId, state.waActiveName);
  });
  $("wa-mobile-back")?.addEventListener("click", () => {
    $("wa-inbox-layout")?.classList.remove("is-thread-open");
  });
  $("wa-search-input")?.addEventListener("input", renderWaConversations);
  $("whatsapp-inbox-modal")?.addEventListener("click", (event) => {
    if (event.target === $("whatsapp-inbox-modal")) closeWhatsappInbox();
  });
  $("wa-reply-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.waActiveId) return;
    const input = $("wa-reply-input");
    const text = String(input.value || "").trim();
    if (!text) return;

    const sendBtn = $("wa-send-btn");
    sendBtn.disabled = true;
    sendBtn.textContent = "Sending…";
    setFeedback("", "wa-reply-feedback");

    try {
      await api(
        `/whatsapp/admin/conversations/${encodeURIComponent(state.waActiveId)}/reply`,
        {
          method: "POST",
          body: JSON.stringify({
            text,
            customerName: state.waActiveName,
          }),
        },
      );
      input.value = "";
      await selectWaConversation(state.waActiveId, state.waActiveName, {
        silent: true,
      });
      await loadWaConversations({ silent: true });
      input.focus();
    } catch (error) {
      setFeedback(error.message, "wa-reply-feedback");
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = "Send";
    }
  });

  document.addEventListener("keydown", (event) => {
    if ($("wa-image-lightbox") && !$("wa-image-lightbox").hidden) {
      closeWaImageLightbox();
      return;
    }
    if (event.key !== "Escape") return;
    if (eventDateOverlay && !eventDateOverlay.classList.contains("hidden")) {
      closeAdminCalendarPicker(null);
      return;
    }
    if (!$("whatsapp-inbox-modal").hidden) {
      closeWhatsappInbox();
      return;
    }
    if (!$("offline-booking-modal").hidden) closeOfflineModal();
    if (!$("payment-modal").hidden) closePaymentModal();
  });

  if (token() && localStorage.getItem("userRole") === "admin") {
    showDashboard();
    refresh();
  } else showLogin();
})();
