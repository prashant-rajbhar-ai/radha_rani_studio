(() => {
  const R2_BASE = "https://media.radharanistudio.in";

  // Fallback showcase from your existing R2 images/ folder.
  // Once you upload files into R2 `photos/` or `videos/`, those load automatically.
  const DEFAULT_PHOTOS = [
    {
      title: "Bridal Portrait",
      category: "Wedding",
      url: `${R2_BASE}/images/image1.webp`,
    },
    {
      title: "Wedding Rituals",
      category: "Wedding",
      url: `${R2_BASE}/images/image2.webp`,
    },
    {
      title: "Couple Moment",
      category: "Wedding",
      url: `${R2_BASE}/images/image3.webp`,
    },
    {
      title: "Candid Smile",
      category: "Candid",
      url: `${R2_BASE}/images/image4.webp`,
    },
    {
      title: "Golden Hour Portrait",
      category: "Pre-Wedding",
      url: `${R2_BASE}/images/image5.webp`,
    },
    {
      title: "Traditional Elegance",
      category: "Wedding",
      url: `${R2_BASE}/images/image6.webp`,
    },
    {
      title: "Celebration Lights",
      category: "Candid",
      url: `${R2_BASE}/images/image7.webp`,
    },
    {
      title: "Couple Story",
      category: "Pre-Wedding",
      url: `${R2_BASE}/images/image8.webp`,
    },
    {
      title: "Sacred Vows",
      category: "Wedding",
      url: `${R2_BASE}/images/image9.webp`,
    },
    {
      title: "Evening Reception",
      category: "Wedding",
      url: `${R2_BASE}/images/image10.webp`,
    },
    {
      title: "Joyful Moments",
      category: "Candid",
      url: `${R2_BASE}/images/image11.webp`,
    },
    {
      title: "Romantic Pre-Wedding",
      category: "Pre-Wedding",
      url: `${R2_BASE}/images/slide-2-image.webp`,
    },
    {
      title: "Studio Highlight",
      category: "Wedding",
      url: `${R2_BASE}/images/slide-3-image.webp`,
    },
    {
      title: "Grand Celebration",
      category: "Wedding",
      url: `${R2_BASE}/images/slide-4-image.webp`,
    },
    {
      title: "Aerial Drone View",
      category: "Drone",
      url: `${R2_BASE}/images/slide-drone-image.webp`,
    },
    {
      title: "Birthday Celebration",
      category: "Small Events",
      url: `${R2_BASE}/images/birthday_image.jpg`,
    },
  ];

  const DEFAULT_VIDEOS = [
    {
      title: "Cinematic Wedding Highlight",
      category: "Wedding Films",
      url: `${R2_BASE}/images/video1.mp4`,
      webmUrl: `${R2_BASE}/images/video1.webm`,
      posterUrl: `${R2_BASE}/images/video-thumb-1.png`,
    },
    {
      title: "Wedding Story Teaser",
      category: "Wedding Films",
      url: `${R2_BASE}/images/video2.mp4`,
      webmUrl: `${R2_BASE}/images/video2.webm`,
      posterUrl: `${R2_BASE}/images/video-thumb-2.png`,
    },
  ];

  const galleryType =
    document.body.dataset.galleryType === "videos" ? "videos" : "photos";
  const isVideo = galleryType === "videos";
  const PAGE_SIZE = isVideo ? 12 : 24;

  const filterTabsEl = document.getElementById("pg-filter-tabs");
  const countEl = document.getElementById("pg-count");
  const statusBanner = document.getElementById("pg-status-banner");
  const gridEl = document.getElementById("pg-grid");
  const loadMoreWrap = document.getElementById("pg-load-more-wrap");
  const loadMoreBtn = document.getElementById("pg-load-more");

  const lightbox = document.getElementById("pg-lightbox");
  const lightboxMedia = document.getElementById("pg-lightbox-media");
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

        const touch = event.touches[0];
        const target = event.target;

        // Ignore interactive elements
        if (
          target instanceof Element &&
          target.closest("button, a, input, select, textarea")
        ) {
          startX = null;
          startY = null;
          return;
        }

        // Preserve native video playback controls
        const video =
          target instanceof Element ? target.closest("video") : null;

        if (video) {
          const rect = video.getBoundingClientRect();
          const controlsZone = Math.min(72, rect.height * 0.22);

          // Ignore gestures starting in the bottom controls area
          if (touch.clientY >= rect.bottom - controlsZone) {
            startX = null;
            startY = null;
            return;
          }
        }

        startX = touch.clientX;
        startY = touch.clientY;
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

        if (
          Math.abs(deltaX) < 55 ||
          Math.abs(deltaX) < Math.abs(deltaY) * 1.2
        ) {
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

  const lightboxTitle = document.getElementById("pg-lightbox-title");
  const lightboxCounter = document.getElementById("pg-lightbox-counter");

  let allItems = [];
  let filteredItems = [];
  let activeCategory = "all";
  let visibleCount = PAGE_SIZE;
  let lightboxIndex = 0;

  function showStatus(message, type = "info") {
    statusBanner.textContent = message;
    statusBanner.className = `booking-feedback is-visible is-${type}`;
  }

  function clearStatus() {
    statusBanner.textContent = "";
    statusBanner.className = "booking-feedback";
  }

  function renderCategoryTabs(items) {
    const categories = Array.from(
      new Set(items.map((item) => item.category).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));

    filterTabsEl.replaceChildren();
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = `pg-filter-tab${activeCategory === "all" ? " is-active" : ""}`;
    allBtn.dataset.category = "all";
    allBtn.textContent = isVideo ? "All Videos" : "All Photos";
    filterTabsEl.append(allBtn);

    categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pg-filter-tab${activeCategory === cat ? " is-active" : ""}`;
      btn.dataset.category = cat;
      btn.textContent = cat;
      filterTabsEl.append(btn);
    });

    filterTabsEl.querySelectorAll(".pg-filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.category;
        visibleCount = PAGE_SIZE;
        filterTabsEl
          .querySelectorAll(".pg-filter-tab")
          .forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        applyFilterAndRender();
      });
    });
  }

  function buildPhotoCard(item, index) {
    const article = document.createElement("article");
    article.className = "pg-photo-card";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pg-photo-btn";
    btn.setAttribute("aria-label", `View ${item.title}`);

    const img = document.createElement("img");
    img.src = item.url;
    img.alt = `${item.title} — Radha Rani Studio`;
    img.loading = "lazy";
    img.decoding = "async";

    const overlay = document.createElement("div");
    overlay.className = "pg-photo-overlay";
    const badge = document.createElement("span");
    badge.className = "pg-card-badge";
    badge.textContent = item.category;
    overlay.append(badge);

    btn.append(img, overlay);
    btn.addEventListener("click", () => openLightbox(index));
    article.append(btn);
    return article;
  }

  function buildVideoCard(item, index) {
    const article = document.createElement("article");
    article.className = "pg-video-card";

    const thumbBtn = document.createElement("button");
    thumbBtn.type = "button";
    thumbBtn.className = "pg-video-thumb-btn";
    thumbBtn.setAttribute("aria-label", `Play ${item.title}`);

    if (item.posterUrl) {
      const poster = document.createElement("img");
      poster.src = item.posterUrl;
      poster.alt = `${item.title} — Radha Rani Studio`;
      poster.loading = "lazy";
      thumbBtn.append(poster);
    } else {
      const preview = document.createElement("video");
      preview.src = `${item.url}#t=0.8`;
      preview.preload = "metadata";
      preview.muted = true;
      preview.playsInline = true;
      thumbBtn.append(preview);
    }

    const playCircle = document.createElement("span");
    playCircle.className = "pg-play-circle";
    playCircle.innerHTML =
      '<i class="fa-solid fa-play" aria-hidden="true"></i>';
    thumbBtn.append(playCircle);
    thumbBtn.addEventListener("click", () => openLightbox(index));

    const meta = document.createElement("div");
    meta.className = "pg-video-meta";
    const titleEl = document.createElement("h3");
    titleEl.className = "pg-video-title";
    titleEl.textContent = item.title;
    titleEl.title = item.title;
    const badge = document.createElement("span");
    badge.className = "pg-card-badge";
    badge.textContent = item.category;

    meta.append(titleEl, badge);
    article.append(thumbBtn, meta);
    return article;
  }

  function applyFilterAndRender() {
    filteredItems =
      activeCategory === "all"
        ? allItems
        : allItems.filter((item) => item.category === activeCategory);

    const unit = isVideo ? "video" : "photo";
    countEl.textContent = `${filteredItems.length} ${unit}${filteredItems.length === 1 ? "" : "s"}`;

    gridEl.replaceChildren();
    if (!filteredItems.length) {
      loadMoreWrap.classList.add("hidden");
      showStatus(
        isVideo
          ? "No videos found in this category yet."
          : "No photos found in this category yet.",
        "info",
      );
      return;
    }

    clearStatus();
    const slice = filteredItems.slice(0, visibleCount);
    const fragment = document.createDocumentFragment();
    slice.forEach((item, idx) => {
      fragment.append(
        isVideo ? buildVideoCard(item, idx) : buildPhotoCard(item, idx),
      );
    });
    gridEl.append(fragment);

    loadMoreWrap.classList.toggle(
      "hidden",
      visibleCount >= filteredItems.length,
    );
  }

  function renderLightboxItem() {
    const item = filteredItems[lightboxIndex];
    if (!item) return;

    lightboxMedia.replaceChildren();
    if (isVideo) {
      const video = document.createElement("video");
      if (item.posterUrl) video.poster = item.posterUrl;
      video.controls = true;
      video.autoplay = true;
      video.playsInline = true;

      if (item.webmUrl) {
        const webmSource = document.createElement("source");
        webmSource.src = item.webmUrl;
        webmSource.type = "video/webm";
        video.append(webmSource);
      }
      const mp4Source = document.createElement("source");
      mp4Source.src = item.url;
      mp4Source.type = "video/mp4";
      video.append(mp4Source);

      lightboxMedia.append(video);
    } else {
      const img = document.createElement("img");
      img.src = item.url;
      img.alt = `${item.title} — Radha Rani Studio`;
      lightboxMedia.append(img);
    }

    lightboxTitle.textContent = `${item.title} · ${item.category}`;
    lightboxCounter.textContent = `${lightboxIndex + 1} / ${filteredItems.length}`;
  }

  function openLightbox(index) {
    lightboxIndex = index;
    renderLightboxItem();
    lightbox.classList.remove("hidden");
    document.body.classList.add("no-scroll");
  }

  function closeLightbox() {
    lightbox.classList.add("hidden");
    lightboxMedia.replaceChildren();
    document.body.classList.remove("no-scroll");
  }

  document
    .getElementById("pg-lightbox-close")
    ?.addEventListener("click", closeLightbox);
  document.getElementById("pg-lightbox-prev")?.addEventListener("click", () => {
    if (!filteredItems.length) return;
    lightboxIndex =
      (lightboxIndex - 1 + filteredItems.length) % filteredItems.length;
    renderLightboxItem();
  });
  document.getElementById("pg-lightbox-next")?.addEventListener("click", () => {
    if (!filteredItems.length) return;
    lightboxIndex = (lightboxIndex + 1) % filteredItems.length;
    renderLightboxItem();
  });

  // Enable swipe navigation for photos and videos
  enableSwipeNavigation(
    lightboxMedia,
    document.getElementById("pg-lightbox-prev"),
    document.getElementById("pg-lightbox-next"),
  );

  lightbox?.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  document.addEventListener("keydown", (e) => {
    if (lightbox.classList.contains("hidden")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft")
      document.getElementById("pg-lightbox-prev")?.click();
    if (e.key === "ArrowRight")
      document.getElementById("pg-lightbox-next")?.click();
  });

  loadMoreBtn?.addEventListener("click", () => {
    visibleCount += PAGE_SIZE;
    applyFilterAndRender();
  });

  async function initGallery() {
    const defaults = isVideo ? DEFAULT_VIDEOS : DEFAULT_PHOTOS;
    allItems = defaults;
    renderCategoryTabs(allItems);
    applyFilterAndRender();

    try {
      const response = await fetch(`/api/public-media?type=${galleryType}`);
      if (!response.ok) return;
      const data = await response.json().catch(() => null);
      if (Array.isArray(data?.items) && data.items.length > 0) {
        allItems = data.items;
        renderCategoryTabs(allItems);
        applyFilterAndRender();
      }
    } catch (_) {
      // Falls back smoothly to DEFAULT_PHOTOS / DEFAULT_VIDEOS
    }
  }

  initGallery();
})();
