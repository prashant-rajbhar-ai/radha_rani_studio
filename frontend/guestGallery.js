const GUEST_GALLERY_API =
  "https://radha-rani-studio.onrender.com/api/v1/galleries/guest";

const codeForm = document.getElementById("guest-code-form");
const codeInput = document.getElementById("guest-code-input");
const statusBanner = document.getElementById("guest-status-banner");
const metaSection = document.getElementById("guest-gallery-meta");
const photosGrid = document.getElementById("guest-photos-grid");

let guestPhotos = [];
let lightboxIndex = 0;

function showGuestStatus(message, type = "info") {
  statusBanner.textContent = message;
  statusBanner.className = `booking-feedback is-visible is-${type}`;
}

function clearGuestStatus() {
  statusBanner.textContent = "";
  statusBanner.className = "booking-feedback";
}

function formatGuestExpiry(expiresAt, daysRemaining, weddingDateKey) {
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

  if (beforeWedding) {
    return `Guest access active • 15-day download period starts ${formattedWedding}`;
  }

  return `Guest access ends ${formattedExpiry} (${daysRemaining} days left)`;
}

function renderGuestPhotos(data) {
  guestPhotos = data.photos || [];
  metaSection.classList.remove("hidden");
  document.getElementById("guest-album-title").textContent =
    data.title || "Wedding Guest Photos";
  document.getElementById("guest-photo-count").textContent =
    `${guestPhotos.length} photo${guestPhotos.length === 1 ? "" : "s"} available to download`;

  const pill = document.getElementById("guest-expiry-pill");
  const daysLeft = Number(data.daysRemaining ?? 0);
  document.getElementById("guest-expiry-text").textContent = formatGuestExpiry(
    data.guestAccessExpiresAt,
    daysLeft,
    data.weddingDateKey,
  );
  const weddingStart = new Date(`${data.weddingDateKey}T00:00:00+05:30`);

  pill.classList.toggle(
    "is-expiring-soon",
    Date.now() >= weddingStart.getTime() && daysLeft <= 5,
  );

  if (!guestPhotos.length) {
    photosGrid.innerHTML = "";
    showGuestStatus(
      "No guest photos have been uploaded to this folder yet.",
      "info",
    );
    return;
  }

  clearGuestStatus();
  photosGrid.innerHTML = guestPhotos
    .map(
      (item, idx) => `
        <article class="media-card">
          <button type="button" class="media-thumb-btn" data-index="${idx}">
            <img src="${item.previewUrl}" alt="${item.fileName}" loading="lazy" />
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

  photosGrid.querySelectorAll(".media-thumb-btn").forEach((btn) => {
    btn.addEventListener("click", () =>
      openLightbox(Number(btn.dataset.index)),
    );
  });
}

async function loadGuestGallery(rawCode) {
  const code = String(rawCode || "")
    .trim()
    .toUpperCase();
  if (!code) return;

  codeInput.value = code;
  showGuestStatus("Checking gallery access and loading photos...", "info");

  try {
    const res = await fetch(`${GUEST_GALLERY_API}/${encodeURIComponent(code)}`);
    const payload = await res.json().catch(() => ({}));

    if (!res.ok) {
      metaSection.classList.add("hidden");
      photosGrid.innerHTML = "";
      showGuestStatus(
        payload.message ||
          "This guest photo gallery is currently unavailable or private to the client.",
        "error",
      );
      return;
    }

    renderGuestPhotos(payload.data || {});
  } catch (err) {
    metaSection.classList.add("hidden");
    photosGrid.innerHTML = "";
    showGuestStatus("Could not connect to the gallery server.", "error");
  }
}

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

function openLightbox(idx) {
  lightboxIndex = idx;
  renderLightbox();
  lightbox.classList.remove("hidden");
  document.body.classList.add("no-scroll");
}

function closeLightbox() {
  lightbox.classList.add("hidden");
  lightboxWrapper.innerHTML = "";
  document.body.classList.remove("no-scroll");
}

function renderLightbox() {
  const item = guestPhotos[lightboxIndex];
  if (!item) return;
  lightboxWrapper.innerHTML = `<img src="${item.previewUrl}" alt="${item.fileName}" />`;
  document.getElementById("lightbox-filename").textContent = item.fileName;
  const dl = document.getElementById("lightbox-download");
  dl.href = item.downloadUrl;
  dl.setAttribute("download", item.fileName);
}

document
  .getElementById("lightbox-close")
  .addEventListener("click", closeLightbox);
document.getElementById("lightbox-prev").addEventListener("click", () => {
  lightboxIndex = (lightboxIndex - 1 + guestPhotos.length) % guestPhotos.length;
  renderLightbox();
});
document.getElementById("lightbox-next").addEventListener("click", () => {
  lightboxIndex = (lightboxIndex + 1) % guestPhotos.length;
  renderLightbox();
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

codeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  loadGuestGallery(codeInput.value);
});

const initialCode = new URLSearchParams(window.location.search).get("code");
if (initialCode) {
  loadGuestGallery(initialCode);
}
