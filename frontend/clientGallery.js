const API_BASE = "https://radha-rani-studio.onrender.com/api/v1";
const LOGIN_API_URL = `${API_BASE}/users/login`;
const GALLERIES_API_URL = `${API_BASE}/galleries/client`;
const TOKEN_STORAGE_KEY = "radhaRaniClientToken";
const USER_STORAGE_KEY = "radhaRaniClientUser";

let allGalleries = [];
let activeGalleryIndex = 0;
let activeMediaFilter = "all";
let visibleItems = [];
let lightboxIndex = 0;

const lookupCard = document.getElementById("gallery-lookup-card");
const lookupForm = document.getElementById("gallery-lookup-form");
const lookupEmailInput = document.getElementById("gallery-lookup-email");
const lookupPasswordInput = document.getElementById("gallery-lookup-password");
const statusBanner = document.getElementById("gallery-status-banner");
const controlsSection = document.getElementById("gallery-controls");
const mediaGrid = document.getElementById("gallery-media-grid");
const clientBadge = document.getElementById("gallery-client-badge");
const logoutBtn = document.getElementById("gallery-logout-btn");

function showStatus(message, type = "info") {
  statusBanner.textContent = message;
  statusBanner.className = `booking-feedback is-visible is-${type}`;
}

function clearStatus() {
  statusBanner.textContent = "";
  statusBanner.className = "booking-feedback";
}

function getStoredToken() {
  for (const key of [TOKEN_STORAGE_KEY, "token", "jwt", "authToken"]) {
    const val = localStorage.getItem(key) || sessionStorage.getItem(key) || "";
    if (val) return val.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

function getStoredUser() {
  for (const key of [USER_STORAGE_KEY, "user", "currentUser", "clientUser"]) {
    const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      return parsed?.data?.user || parsed?.user || parsed;
    } catch (_) {
      // ignore non-JSON
    }
  }
  return null;
}

function saveSession(token, user) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  }
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  }
}

function clearSession() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(USER_STORAGE_KEY);
  allGalleries = [];
  visibleItems = [];
  controlsSection.classList.add("hidden");
  mediaGrid.innerHTML = "";
  clientBadge.textContent = "";
  clientBadge.classList.add("hidden");
  logoutBtn.classList.add("hidden");
  lookupCard.classList.remove("hidden");
  clearStatus();
}

function formatExpiryInfo(expiresAt, retentionMonths, weddingDateKey) {
  const expiryDate = new Date(expiresAt);
  const weddingStart = new Date(`${weddingDateKey}T00:00:00+05:30`);

  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const today = new Date(`${todayKey}T00:00:00+05:30`);
  const beforeWedding = today < weddingStart;

  const daysLeft = Math.max(
    0,
    Math.floor(
      (Date.UTC(
        expiryDate.getUTCFullYear(),
        expiryDate.getUTCMonth(),
        expiryDate.getUTCDate(),
      ) -
        Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate(),
        )) /
        86400000,
    ),
  );

  const formattedExpiry = expiryDate.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const formattedWedding = weddingStart.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  return {
    daysLeft,
    beforeWedding,
    label: beforeWedding
      ? `${retentionMonths}-Month Plan • Access active • ${daysLeft} days until expiry after wedding`
      : `${retentionMonths}-Month Plan • Available until ${formattedExpiry} (${daysLeft} days left)`,
    labelBeforeWedding:
      `${retentionMonths}-Month Plan • Access active • ` +
      `${retentionMonths === 12 ? "365" : retentionMonths * 30}-day countdown starts ${formattedWedding}`,
  };
}

function renderAlbumSwitcher() {
  const switcher = document.getElementById("gallery-album-switcher");
  if (allGalleries.length <= 1) {
    switcher.innerHTML = "";
    return;
  }
  switcher.innerHTML = allGalleries
    .map(
      (gal, idx) => `
        <button
          type="button"
          class="album-pill ${idx === activeGalleryIndex ? "is-active" : ""}"
          data-album-index="${idx}"
        >
          ${gal.title}
        </button>
      `,
    )
    .join("");

  switcher.querySelectorAll(".album-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeGalleryIndex = Number(btn.dataset.albumIndex);
      renderActiveGallery();
    });
  });
}

function renderActiveGallery() {
  const gallery = allGalleries[activeGalleryIndex];
  if (!gallery) return;

  controlsSection.classList.remove("hidden");
  document.getElementById("active-gallery-title").textContent = gallery.title;
  document.getElementById("active-gallery-meta").textContent =
    `${gallery.items.length} media file${gallery.items.length === 1 ? "" : "s"}` +
    (gallery.clientName ? ` • Prepared for ${gallery.clientName}` : "");

  const expiry = formatExpiryInfo(
    gallery.expiresAt,
    gallery.retentionMonths,
    gallery.weddingDateKey,
  );
  const retentionPill = document.getElementById("active-gallery-retention");
  document.getElementById("active-gallery-expiry-text").textContent =
    expiry.beforeWedding ? expiry.labelBeforeWedding : expiry.label;
  retentionPill.classList.toggle("is-expiring-soon", expiry.daysLeft <= 14);

  renderAlbumSwitcher();

  visibleItems = (gallery.items || []).filter((item) => {
    if (activeMediaFilter === "all") return true;
    if (activeMediaFilter === "reels") return item.album === "reels";
    return item.mediaType === activeMediaFilter;
  });

  if (visibleItems.length === 0) {
    mediaGrid.innerHTML = "";
    showStatus("No photos, videos, or reels match this filter yet.", "info");
    return;
  }

  clearStatus();
  mediaGrid.innerHTML = visibleItems
    .map(
      (item, idx) => `
        <article class="media-card">
          <button type="button" class="media-thumb-btn" data-item-index="${idx}">
            ${
              item.mediaType === "video"
                ? `<video src="${item.previewUrl}" preload="metadata" muted></video>
                   <span class="media-video-badge"><i class="fa-solid fa-play"></i> ${item.album === "reels" ? "Reel" : "Video"}</span>`
                : `<img src="${item.previewUrl}" alt="${item.fileName}" loading="lazy" />`
            }
          </button>
          <div class="media-card-footer">
            <span class="media-filename" title="${item.fileName}">${item.fileName}</span>
            <a
              href="${item.downloadUrl}"
              download="${item.fileName}"
              target="_blank"
              rel="noopener noreferrer"
              class="media-download-link"
              title="Download ${item.fileName}"
            >
              <i class="fa-solid fa-download"></i>
            </a>
          </div>
        </article>
      `,
    )
    .join("");

  mediaGrid.querySelectorAll(".media-thumb-btn").forEach((btn) => {
    btn.addEventListener("click", () =>
      openLightbox(Number(btn.dataset.itemIndex)),
    );
  });
}

async function loadGalleriesWithAuth(token, fallbackEmail = "") {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const query = fallbackEmail
    ? `?email=${encodeURIComponent(fallbackEmail)}`
    : "";

  const res = await fetch(`${GALLERIES_API_URL}${query}`, {
    headers,
    credentials: "include",
  });
  const payload = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearSession();
    throw new Error("Session expired or invalid. Please sign in again.");
  }
  if (!res.ok) {
    throw new Error(payload.message || "Could not load your gallery.");
  }

  allGalleries = payload?.data?.galleries || [];
  logoutBtn.classList.remove("hidden");

  if (allGalleries.length === 0) {
    controlsSection.classList.add("hidden");
    mediaGrid.innerHTML = "";
    lookupCard.classList.add("hidden");
    showStatus(
      "No active gallery was found for your account, or its cloud retention window has ended.",
      "info",
    );
    return;
  }

  lookupCard.classList.add("hidden");
  activeGalleryIndex = 0;
  renderActiveGallery();
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const email = lookupEmailInput.value.trim().toLowerCase();
  const password = lookupPasswordInput.value;

  if (!email || !password) return;
  showStatus("Verifying your email and password...", "info");

  const endpoints = [`${API_BASE}/users/login`, `${API_BASE}/auth/login`];

  try {
    let payload = {};
    let lastError = "Invalid email or password.";
    let loggedIn = false;

    for (const url of endpoints) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      payload = await res.json().catch(() => ({}));
      if (res.ok) {
        loggedIn = true;
        break;
      }
      lastError = payload.message || lastError;
      if (res.status !== 404) break;
    }

    if (!loggedIn) {
      throw new Error(lastError);
    }

    const token =
      payload?.token || payload?.data?.token || payload?.accessToken || "";
    const user = payload?.data?.user || payload?.user || { email };
    saveSession(token, user);

    clientBadge.textContent = user.email || email;
    clientBadge.classList.remove("hidden");
    lookupPasswordInput.value = "";

    await loadGalleriesWithAuth(token, user.email || email);
  } catch (err) {
    lookupCard.classList.remove("hidden");
    showStatus(
      err.message === "Failed to fetch"
        ? "Could not reach the server. Please check if Render is awake or check your login route."
        : err.message,
      "error",
    );
  }
}

/* Lightbox Controls */
const lightbox = document.getElementById("gallery-lightbox");
const lightboxWrapper = document.getElementById("lightbox-media-wrapper");

function enableSwipeNavigation(mediaElement, previousButton, nextButton) {
  let startX = null;
  let startY = null;

  mediaElement?.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1) {
        startX = null;
        startY = null;
        return;
      }

      const target = event.target;

      // Do not interfere with video or interactive controls
      if (
        target instanceof Element &&
        target.closest("video, button, a, input, select, textarea")
      ) {
        startX = null;
        startY = null;
        return;
      }

      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
    },
    { passive: true },
  );

  mediaElement?.addEventListener(
    "touchend",
    (event) => {
      if (startX === null || startY === null) return;

      const touch = event.changedTouches[0];

      if (!touch) {
        startX = null;
        startY = null;
        return;
      }

      const deltaX = touch.clientX - startX;
      const deltaY = touch.clientY - startY;

      startX = null;
      startY = null;

      // Ignore short swipes and vertical movements
      if (Math.abs(deltaX) < 55 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) {
        return;
      }

      if (deltaX < 0) {
        nextButton?.click();
      } else {
        previousButton?.click();
      }
    },
    { passive: true },
  );

  mediaElement?.addEventListener(
    "touchcancel",
    () => {
      startX = null;
      startY = null;
    },
    { passive: true },
  );
}

function openLightbox(index) {
  lightboxIndex = index;
  renderLightboxItem();
  lightbox.classList.remove("hidden");
  document.body.classList.add("no-scroll");
}

function closeLightbox() {
  lightbox.classList.add("hidden");
  lightboxWrapper.innerHTML = "";
  document.body.classList.remove("no-scroll");
}

function renderLightboxItem() {
  const item = visibleItems[lightboxIndex];
  if (!item) return;

  lightboxWrapper.innerHTML =
    item.mediaType === "video"
      ? `<video src="${item.previewUrl}" controls autoplay playsinline></video>`
      : `<img src="${item.previewUrl}" alt="${item.fileName}" />`;

  document.getElementById("lightbox-filename").textContent = item.fileName;
  const dl = document.getElementById("lightbox-download");
  dl.href = item.downloadUrl;
  dl.setAttribute("download", item.fileName);
}

document
  .getElementById("lightbox-close")
  .addEventListener("click", closeLightbox);
document.getElementById("lightbox-prev").addEventListener("click", () => {
  lightboxIndex =
    (lightboxIndex - 1 + visibleItems.length) % visibleItems.length;
  renderLightboxItem();
});
document.getElementById("lightbox-next").addEventListener("click", () => {
  lightboxIndex = (lightboxIndex + 1) % visibleItems.length;
  renderLightboxItem();
});

// Enable mobile and tablet swipe navigation
enableSwipeNavigation(
  lightboxWrapper,
  document.getElementById("lightbox-prev"),
  document.getElementById("lightbox-next"),
);

lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox) closeLightbox();
});
document.addEventListener("keydown", (e) => {
  if (lightbox.classList.contains("hidden")) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") document.getElementById("lightbox-prev").click();
  if (e.key === "ArrowRight") document.getElementById("lightbox-next").click();
});

/* Filter Tabs, Login & Logout */
document.querySelectorAll(".filter-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document
      .querySelectorAll(".filter-tab")
      .forEach((t) => t.classList.remove("is-active"));
    tab.classList.add("is-active");
    activeMediaFilter = tab.dataset.filter;
    renderActiveGallery();
  });
});

lookupForm.addEventListener("submit", handleLoginSubmit);
logoutBtn.addEventListener("click", clearSession);

/* Boot */
(async function bootClientGallery() {
  const token = getStoredToken();
  const user = getStoredUser();
  const queryEmail = new URLSearchParams(window.location.search).get("email");
  const email = (user?.email || queryEmail || "").trim().toLowerCase();

  if (email) {
    lookupEmailInput.value = email;
  }

  if (!token) {
    lookupCard.classList.remove("hidden");
    return;
  }

  if (email) {
    clientBadge.textContent = email;
    clientBadge.classList.remove("hidden");
  }

  showStatus("Verifying session and loading your cloud gallery...", "info");
  try {
    await loadGalleriesWithAuth(token, email);
  } catch (err) {
    lookupCard.classList.remove("hidden");
    showStatus(err.message, "error");
  }
})();
