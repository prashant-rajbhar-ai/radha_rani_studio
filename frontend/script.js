"use strict";

const body = document.querySelector("body");
const hamburger = document.querySelector(".hamburger");
const navShadow = document.querySelector(".nav-shadow");
const bar1 = document.querySelector(".bar1");
const bar2 = document.querySelector(".bar2");
const bar3 = document.querySelector(".bar3");

const mobileNav = document.querySelector(".mobileNav");
const mobilelinks = document.querySelectorAll(".mobileNavLinks");

// For Adding functionality in Mobile Navbar
hamburger.addEventListener("click", () => {
  bar1.classList.toggle("animateBar1");
  bar2.classList.toggle("animateBar2");
  bar3.classList.toggle("animateBar3");
  mobileNav.classList.toggle("openDrawer");
  navShadow?.classList.toggle("nav-shadow");
});

//NOTES 1 - Take notes from this section
mobilelinks.forEach((link) => {
  link.addEventListener("click", (e) => {
    bar1.classList.remove("animateBar1");
    bar2.classList.remove("animateBar2");
    bar3.classList.remove("animateBar3");
    mobileNav.classList.remove("openDrawer");
  });
});

// //////////////////////////////////////////

const modal = document.querySelector(".modal");
const overlay = document.querySelector(".modal-overlay");
const btnCloseModal = document.querySelector(".close-modal");
const btnsOpenModal = document.querySelectorAll(".show-modal");

const openModal = function (e) {
  if (e) e.preventDefault();
  if (typeof switchAuthForm === "function") switchAuthForm("login");
  modal.classList.remove("hidden");
  overlay.classList.remove("hidden");
  body.classList.add("no-scroll");
};

const closeModal = function () {
  modal.classList.add("hidden");
  overlay.classList.add("hidden");
  body.classList.remove("no-scroll");
};

for (let i = 0; i < btnsOpenModal.length; i++)
  btnsOpenModal[i].addEventListener("click", openModal);
btnCloseModal.addEventListener("click", closeModal);
overlay.addEventListener("click", closeModal);

document.addEventListener("keydown", function (e) {
  // console.log(e.key);
  if (e.key === "Escape" && !modal.classList.contains("hidden")) {
    closeModal();
  }
});

// LOGIC FOR PLAYING VIDEO IN A DIV
// VIDEO SYSTEM (FINAL VERSION)

// Select all video containers
const videoContainers = document.querySelectorAll(".section-video .video");

videoContainers.forEach((container) => {
  const video = container.querySelector("video");
  const playBtn = container.querySelector(".custom-play-btn");

  // Hide controls initially
  video.controls = false;

  //PLAY BUTTON CLICK
  playBtn.addEventListener("click", (e) => {
    e.stopPropagation();

    const sources = video.querySelectorAll("source");

    //Ensure video is loaded (important for lazy loading)
    if (video.readyState === 0) {
      sources.forEach((source) => {
        if (!source.src) {
          source.src = source.dataset.src;
        }
      });
      video.load();
    }

    //Pause all other videos (pro UX)
    document.querySelectorAll(".section-video video").forEach((v) => {
      if (v !== video) {
        v.pause();
        v.controls = false;

        const otherBtn = v.closest(".video").querySelector(".custom-play-btn");

        otherBtn.style.opacity = "1";
        otherBtn.style.pointerEvents = "auto";
      }
    });

    //Play current video safely
    video.play().catch((err) => {
      console.log("Play failed:", err);
    });

    video.controls = true;
    playBtn.style.opacity = "0";
    playBtn.style.pointerEvents = "none";
  });

  // CLICK ON VIDEO → Pause
  video.addEventListener("click", () => {
    if (!video.paused) {
      video.pause();
      video.controls = false;
      playBtn.style.opacity = "1";
      playBtn.style.pointerEvents = "auto";
    }
  });

  // WHEN VIDEO ENDS → Reset
  video.addEventListener("ended", () => {
    video.controls = false;
    playBtn.style.opacity = "1";
    playBtn.style.pointerEvents = "auto";
  });
});

///////////////////////////////////////////////////////////
// LAZY LOADING VIDEO

const videoTargets = document.querySelectorAll(".lazy-video");

const loadVideo = function (entries, observer) {
  const [entry] = entries;

  if (!entry.isIntersecting) return;

  const video = entry.target;
  const sources = video.querySelectorAll("source");

  // Load sources
  sources.forEach((source) => {
    if (!source.src) {
      source.src = source.dataset.src;
    }
  });

  video.load();

  observer.unobserve(video);
};

const videoObserver = new IntersectionObserver(loadVideo, {
  root: null,
  threshold: 0,
  rootMargin: "200px",
});

videoTargets.forEach((video) => videoObserver.observe(video));

/////////////////////////////////////////////////////////////
// Smooth scroll

// Smooth scroll (only intercept in-page #section links)
function handleSectionSmoothScroll(e) {
  const link = e.target.closest("a.nav__link");
  if (!link) return;
  const id = link.getAttribute("href");
  if (!id || !id.startsWith("#") || id.length <= 1) return;

  const target = document.querySelector(id);
  if (!target) return;

  e.preventDefault();
  target.scrollIntoView({ behavior: "smooth" });
}

document
  .querySelector(".updated-navbar")
  ?.addEventListener("click", handleSectionSmoothScroll);

document
  .querySelector(".mobileNav")
  ?.addEventListener("click", handleSectionSmoothScroll);

/////////////////////////////////////////////////////////////////
// Reveal sections
const allSection = document.querySelectorAll(".section");
const revealSection = function (entries, observer) {
  console.log(entries);
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    entry.target.classList.remove("section--hidden");
    observer.unobserve(entry.target);
  });
};

const sectionObserver = new IntersectionObserver(revealSection, {
  root: null,
  threshold: 0,
  rootMargin: "0px",
});

allSection.forEach(function (section) {
  sectionObserver.observe(section);
  section.classList.add("section--hidden");
});

///////////////////////////////////////////////////////////
// Lazy loading images
const imgTagets = document.querySelectorAll("img[data-src]");
const loadImg = function (entries, observer) {
  const [entry] = entries;

  if (!entry.isIntersecting) return;

  // Replace src with data-src
  entry.target.src = entry.target.dataset.src;

  entry.target.addEventListener("load", function () {
    entry.target.classList.remove("lazy-img");
  });

  observer.unobserve(entry.target);
};

const imgObserver = new IntersectionObserver(loadImg, {
  root: null,
  threshold: 0,
  rootMargin: "200px",
});

imgTagets.forEach((img) => imgObserver.observe(img));

///////////////////////////////////////////////
/// Slider

const createSlider = function (
  containerSelector,
  slideSelector,
  gap = 0,
  effect = "slide",
  seamlessLoop = false,
  visibleCount = 1,
) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  if (container._sliderController) {
    container._sliderController.abort();
  }

  container
    .querySelectorAll('[data-slider-clone="true"]')
    .forEach((clone) => clone.remove());

  const controller = new AbortController();
  const { signal } = controller;
  container._sliderController = controller;

  const originalSlides = Array.from(container.querySelectorAll(slideSelector));

  if (!originalSlides.length) return;

  const originalCount = originalSlides.length;
  const slideParent = originalSlides[0].parentElement;
  if (!slideParent) return;

  const requestedVisibleCount = Math.max(1, Number(visibleCount) || 1);

  const cloneCount =
    seamlessLoop && effect !== "fade" && originalCount > requestedVisibleCount
      ? requestedVisibleCount
      : 0;

  const useSeamlessLoop = cloneCount > 0;

  let slides = originalSlides;

  if (useSeamlessLoop) {
    const createClone = (slide) => {
      const clone = slide.cloneNode(true);

      clone.dataset.sliderClone = "true";
      clone.setAttribute("aria-hidden", "true");

      return clone;
    };

    const leadingClones = originalSlides.slice(-cloneCount).map(createClone);

    const trailingClones = originalSlides.slice(0, cloneCount).map(createClone);

    leadingClones.forEach((clone) => {
      slideParent.insertBefore(clone, originalSlides[0]);
    });

    trailingClones.forEach((clone) => {
      slideParent.appendChild(clone);
    });

    slides = [...leadingClones, ...originalSlides, ...trailingClones];
  }

  const btnLeft =
    container.querySelector(".gtrbtn .btn1 .special-btn") ||
    container.querySelector(".fa-chevron-left");

  const btnRight =
    container.querySelector(".gtrbtn .btn2 .special-btn") ||
    container.querySelector(".fa-chevron-right");
  const dotContainer = container.querySelector(".dots");

  let curSlide = useSeamlessLoop ? cloneCount : 0;
  let waitingForLoopReset = false;

  const getDotIndex = (slide) =>
    useSeamlessLoop
      ? (slide - cloneCount + originalCount) % originalCount
      : slide;

  const createDots = function () {
    if (!dotContainer) return;

    dotContainer.innerHTML = "";

    originalSlides.forEach((_, index) => {
      dotContainer.insertAdjacentHTML(
        "beforeend",
        `<button type="button" class="dots__dot" data-slide="${index}"></button>`,
      );
    });
  };

  const activateDot = function (slide) {
    if (!dotContainer) return;

    dotContainer
      .querySelectorAll(".dots__dot")
      .forEach((dot) => dot.classList.remove("dots__dot--active"));

    const activeDot = dotContainer.querySelector(
      `.dots__dot[data-slide="${getDotIndex(slide)}"]`,
    );

    activeDot?.classList.add("dots__dot--active");
  };

  const activateSlide = function (slide) {
    slides.forEach((item) => item.classList.remove("active"));
    slides[slide]?.classList.add("active");
  };

  const goToSlide = function (slide) {
    slides.forEach((item, index) => {
      if (effect === "fade") {
        item.style.transform = "translateX(0)";
      } else {
        const offset = index - slide;

        item.style.transform = `translateX(calc(${100 * offset}% + ${gap * offset}px))`;
      }
    });
  };

  const moveToSlide = function (slide) {
    if (waitingForLoopReset) return;

    curSlide = slide;

    waitingForLoopReset =
      useSeamlessLoop &&
      (curSlide < cloneCount || curSlide >= cloneCount + originalCount);

    goToSlide(curSlide);
    activateDot(curSlide);
    activateSlide(curSlide);
  };

  const nextSlide = function () {
    moveToSlide(
      useSeamlessLoop ? curSlide + 1 : (curSlide + 1) % originalCount,
    );
  };

  const prevSlide = function () {
    moveToSlide(
      useSeamlessLoop
        ? curSlide - 1
        : (curSlide - 1 + originalCount) % originalCount,
    );
  };

  // Seamlessly reset from duplicate slides to original slides
  if (useSeamlessLoop) {
    slideParent.addEventListener(
      "transitionend",
      (event) => {
        if (
          !waitingForLoopReset ||
          event.propertyName !== "transform" ||
          event.target !== slides[curSlide]
        ) {
          return;
        }

        const realSlide =
          curSlide < cloneCount
            ? curSlide + originalCount
            : curSlide - originalCount;

        waitingForLoopReset = false;

        const previousTransitions = slides.map((item) => item.style.transition);

        slides.forEach((item) => {
          item.style.transition = "none";
        });

        curSlide = realSlide;

        goToSlide(curSlide);
        activateDot(curSlide);
        activateSlide(curSlide);

        // Apply the reset without showing a reverse animation
        void slideParent.offsetWidth;

        slides.forEach((item, index) => {
          item.style.transition = previousTransitions[index];
        });
      },
      { signal },
    );
  }

  goToSlide(curSlide);
  createDots();
  activateDot(curSlide);
  activateSlide(curSlide);

  btnRight?.addEventListener("click", nextSlide, { signal });
  btnLeft?.addEventListener("click", prevSlide, { signal });

  dotContainer?.addEventListener(
    "click",
    (event) => {
      const dot =
        event.target instanceof Element
          ? event.target.closest(".dots__dot")
          : null;

      if (!dot || !dotContainer.contains(dot)) return;

      const selectedSlide = Number(dot.dataset.slide);

      if (
        !Number.isInteger(selectedSlide) ||
        selectedSlide < 0 ||
        selectedSlide >= originalCount
      ) {
        return;
      }

      moveToSlide(useSeamlessLoop ? selectedSlide + cloneCount : selectedSlide);
    },
    { signal },
  );

  // Touch swipe navigation
  let startX = null;
  let startY = null;

  container.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1) {
        startX = null;
        startY = null;
        return;
      }

      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
    },
    { passive: true, signal },
  );

  container.addEventListener(
    "touchend",
    (event) => {
      if (startX === null || startY === null) return;

      const touch = event.changedTouches[0];

      const initialX = startX;
      const initialY = startY;

      startX = null;
      startY = null;

      if (!touch) return;

      const deltaX = touch.clientX - initialX;
      const deltaY = touch.clientY - initialY;

      if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        if (deltaX < 0) nextSlide();
        else prevSlide();
      }
    },
    { passive: true, signal },
  );

  container.addEventListener(
    "touchcancel",
    () => {
      startX = null;
      startY = null;
    },
    { passive: true, signal },
  );
};

// Initialize Hero slider
createSlider(".main-section", ".slides", 0, "fade");

// Initialize Feedback slider
const FEEDBACKS_ENDPOINT =
  "https://radha-rani-studio.onrender.com/api/v1/feedbacks";

function escapeFeedbackHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
const R2_IMAGES_BASE = "https://media.radharanistudio.in/images";

function buildFeedbackSlideMarkup(item, index) {
  const rating = Math.min(5, Math.max(1, Number(item.rating) || 5));
  const starsHtml = Array.from({ length: 5 }, (_, i) =>
    i < rating
      ? '<i class="fa-solid fa-star"></i>'
      : '<i class="fa-regular fa-star"></i>',
  ).join("");

  const mainImages = [
    `${R2_IMAGES_BASE}/image3.webp`,
    `${R2_IMAGES_BASE}/image10.webp`,
    `${R2_IMAGES_BASE}/image5.webp`,
    `${R2_IMAGES_BASE}/image6.webp`,
    `${R2_IMAGES_BASE}/image8.webp`,
  ];
  const mainImg = mainImages[index % mainImages.length];

  return `
    <div class="feed">
      <div class="feed-description">
        <div class="separator"><span>-</span>//<span>-</span></div>
        <p>${escapeFeedbackHtml(item.quote)}</p>
        <div class="stars">${starsHtml}</div>
        <h6 class="client-info">— ${escapeFeedbackHtml(item.clientName)}, ${escapeFeedbackHtml(item.locationLabel)}</h6>
      </div>
      <div class="main-image feed-image">
        <img src="${mainImg}" alt="Wedding photography by Radha Rani Studio" loading="lazy" />
      </div>
      <div class="image3 feed-image"><img src="${R2_IMAGES_BASE}/image3.webp" alt="" loading="lazy" /></div>
      <div class="image4 feed-image"><img src="${R2_IMAGES_BASE}/image4.webp" alt="" loading="lazy" /></div>
      <div class="image10 feed-image"><img src="${R2_IMAGES_BASE}/image10.webp" alt="" loading="lazy" /></div>
      <div class="image11 feed-image"><img src="${R2_IMAGES_BASE}/image11.webp" alt="" loading="lazy" /></div>
      <div class="image6 feed-image"><img src="${R2_IMAGES_BASE}/image6.webp" alt="" loading="lazy" /></div>
      <div class="image9 feed-image"><img src="${R2_IMAGES_BASE}/image9.webp" alt="" loading="lazy" /></div>
    </div>
  `;
}

function updateSchemaRatings(feedbackList) {
  const schemaEl = document.getElementById("studio-schema");
  if (!schemaEl || !Array.isArray(feedbackList) || !feedbackList.length) return;

  try {
    const schema = JSON.parse(schemaEl.textContent);
    const ratings = feedbackList.map((item) =>
      Math.min(5, Math.max(1, Number(item.rating) || 5)),
    );
    const avg = ratings.reduce((sum, val) => sum + val, 0) / ratings.length;

    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: avg.toFixed(1),
      reviewCount: String(ratings.length),
      bestRating: "5",
      worstRating: "1",
    };
    schemaEl.textContent = JSON.stringify(schema);
  } catch (err) {
    console.warn("Could not update schema ratings:", err);
  }
}

async function initDynamicFeedbackSection() {
  const track = document.querySelector(".feedbacks-track");
  const dots = document.querySelector(".feedbacks .dots");
  if (!track) return;

  try {
    const res = await fetch(FEEDBACKS_ENDPOINT);
    const payload = await res.json().catch(() => ({}));
    const list = payload?.data?.feedbacks;

    if (res.ok && Array.isArray(list) && list.length > 0) {
      if (dots) dots.innerHTML = "";
      // Show only the 5 latest approved feedbacks on homepage
      const homepageFeedbacks = list.slice(0, 5);

      track.innerHTML = homepageFeedbacks
        .map((item, index) => buildFeedbackSlideMarkup(item, index))
        .join("");
      updateSchemaRatings(list);
    }
  } catch (err) {
    console.warn("Falling back to default feedback slides:", err);
  }

  createSlider(".feedbacks", ".feed", 20, "slide", true);
}

initDynamicFeedbackSection();

const clientFeedbackForm = document.getElementById("client-feedback-form");
const feedbackSubmitStatus = document.getElementById("feedback-submit-status");

if (clientFeedbackForm) {
  clientFeedbackForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (feedbackSubmitStatus) {
      feedbackSubmitStatus.textContent = "";
      feedbackSubmitStatus.className = "contact-form-feedback";
    }

    const submitBtn = clientFeedbackForm.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Submitting...";
    }

    try {
      const payload = {
        clientName: document
          .getElementById("feedback-client-name")
          .value.trim(),
        locationLabel: document
          .getElementById("feedback-location")
          .value.trim(),
        rating: Number(document.getElementById("feedback-rating").value),
        quote: document.getElementById("feedback-quote").value.trim(),
      };

      const res = await fetch(FEEDBACKS_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Could not submit your feedback.");
      }

      clientFeedbackForm.reset();
      if (feedbackSubmitStatus) {
        feedbackSubmitStatus.textContent =
          data.message || "Thank you! Your feedback has been saved.";
        feedbackSubmitStatus.classList.add("is-visible", "is-success");
      }

      // Reload feedbacks from MongoDB so the new review appears immediately
      const track = document.querySelector(".feedbacks-track");
      const dots = document.querySelector(".feedbacks .dots");
      const refreshRes = await fetch(FEEDBACKS_ENDPOINT);
      const refreshData = await refreshRes.json().catch(() => ({}));
      const updatedList = refreshData?.data?.feedbacks;
      if (
        track &&
        refreshRes.ok &&
        Array.isArray(updatedList) &&
        updatedList.length > 0
      ) {
        if (dots) dots.innerHTML = "";
        const homepageFeedbacks = updatedList.slice(0, 5);

        track.innerHTML = homepageFeedbacks
          .map((item, index) => buildFeedbackSlideMarkup(item, index))
          .join("");
        createSlider(".feedbacks", ".feed", 20, "slide", true);
      }
    } catch (err) {
      if (feedbackSubmitStatus) {
        feedbackSubmitStatus.textContent = err.message;
        feedbackSubmitStatus.classList.add("is-visible", "is-error");
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Feedback";
      }
    }
  });
}

// Reinitialize when switching between desktop and mobile layouts
let tariffVisibleCount = null;

function initializeTariffSlider() {
  const wrapper = document.querySelector(".tariff_wrapper");
  if (!wrapper) return;

  const cards = wrapper.querySelectorAll(":scope > .col");
  if (!cards.length) return;

  // Desktop: 3 cards
  // Tablet and mobile: 1 card
  const visibleCount = window.innerWidth <= 840 ? 1 : 3;

  tariffVisibleCount = visibleCount;

  const navigation = document.querySelector(".tariff .gtrbtn");
  const dots = document.querySelector(".tariff .dots");

  const needsNavigation = cards.length > visibleCount;

  if (navigation) navigation.hidden = !needsNavigation;
  if (dots) dots.hidden = !needsNavigation;

  createSlider(".tariff", ".col", 60, "slide", true, visibleCount);
}

window.addEventListener("resize", () => {
  const newVisibleCount = window.innerWidth <= 840 ? 1 : 3;

  if (newVisibleCount !== tariffVisibleCount) {
    initializeTariffSlider();
  }
});

////////////////////////////////////////////
// Contact form submission

const contactForm = document.getElementById("contact-form");
const contactFormFeedback = document.getElementById("contact-form-feedback");

const CONTACT_API_ENDPOINT =
  "https://radha-rani-studio.onrender.com/api/v1/contact";

function setContactFormFeedback(message, type = "") {
  if (!contactFormFeedback) return;

  contactFormFeedback.textContent = message;
  contactFormFeedback.classList.toggle("is-visible", Boolean(message));
  contactFormFeedback.classList.toggle("is-success", type === "success");
  contactFormFeedback.classList.toggle("is-error", type === "error");
}

if (contactForm) {
  contactForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    setContactFormFeedback("");

    const submitButton = contactForm.querySelector('button[type="submit"]');

    const originalButtonText = submitButton
      ? submitButton.textContent
      : "Submit";

    const formData = new FormData(contactForm);

    const payload = {
      name: String(formData.get("name") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      message: String(formData.get("message") || "").trim(),
    };

    if (!payload.name || !payload.email || !payload.message) {
      setContactFormFeedback(
        "Please enter your name, email address, and message.",
        "error",
      );
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute("aria-busy", "true");
      submitButton.textContent = "Sending...";
    }

    try {
      const response = await fetch(CONTACT_API_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || result.status !== "success") {
        throw new Error(
          result.message || "We couldn't send your enquiry. Please try again.",
        );
      }

      contactForm.reset();

      setContactFormFeedback(
        result.message || "Thank you! Your enquiry has been received.",
        "success",
      );
    } catch (error) {
      console.error("Contact form submission error:", error);

      setContactFormFeedback(
        error.message ||
          "We couldn't send your message right now. Please try again.",
        "error",
      );
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.removeAttribute("aria-busy");
        submitButton.textContent = originalButtonText;
      }
    }
  });
}

////////////////////////////////////////////

// BACKEND AUTHENTICATION INTEGRATION

const API_BASE = "https://radha-rani-studio.onrender.com/api/v1/users";
const BOOKING_API_BASE = API_BASE.replace(/\/users\/?$/, "/bookings");
const AUTH_OTP_API_BASE = API_BASE.replace(/\/users\/?$/, "/auth");

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const showRegisterLink = document.getElementById("show-register");
const showLoginLink = document.getElementById("show-login");

const loginFeedback = document.getElementById("login-feedback");
const registerFeedback = document.getElementById("register-feedback");
const authSuccessOverlay = document.getElementById("auth-success-overlay");
const authSuccessTitle = document.getElementById("auth-success-title");
const authSuccessDescription = document.getElementById(
  "auth-success-description",
);
const authSuccessClose = document.getElementById("auth-success-close");
const authSuccessContinue = document.getElementById("auth-success-continue");

const desktopLoginButton = document.getElementById("desktop-login-button");
const desktopAccountTrigger = document.getElementById(
  "desktop-account-trigger",
);
const desktopAccountName = document.getElementById("desktop-account-name");
const desktopAccountMenu = document.getElementById("desktop-account-menu");
const mobileLoginLink = document.getElementById("mobile-login-link");
const mobileAccountLinks = document.getElementById("mobile-account-links");
const mobileAccountTrigger = document.getElementById("mobile-account-trigger");
const mobileAccountActions = document.getElementById("mobile-account-actions");
const mobileAccountName = document.getElementById("mobile-account-name");

function getClientGalleryUrl() {
  const email = String(localStorage.getItem("userEmail") || "").trim();
  return email
    ? `./clientGallery.html?email=${encodeURIComponent(email)}`
    : "./clientGallery.html";
}

function renderAccountNavigation() {
  const token = localStorage.getItem("token");
  const storedName = localStorage.getItem("userName");
  const name = (storedName || "Account").trim() || "Account";
  const galleryUrl = getClientGalleryUrl();

  if (desktopAccountName) desktopAccountName.textContent = name;
  if (mobileAccountName) mobileAccountName.textContent = name;

  document
    .querySelectorAll('a[data-account-action="gallery"]')
    .forEach((link) => {
      link.setAttribute("href", galleryUrl);
    });

  desktopLoginButton?.classList.toggle("hidden", Boolean(token));
  desktopAccountTrigger?.classList.toggle("hidden", !token);
  mobileLoginLink?.classList.toggle("hidden", Boolean(token));
  mobileAccountLinks?.classList.toggle("hidden", !token);
}

function closeAccountMenu() {
  desktopAccountMenu?.classList.add("hidden");
  desktopAccountTrigger?.setAttribute("aria-expanded", "false");
}

renderAccountNavigation();

const forgotPasswordForm = document.getElementById("forgot-password-form");
const showForgotPasswordLink = document.getElementById("show-forgot-password");
const backToLoginLink = document.getElementById("back-to-login");
const forgotFeedback = document.getElementById("forgot-feedback");
const sendForgotOtpBtn = document.getElementById("send-forgot-otp");
const forgotResetFields = document.getElementById("forgot-reset-fields");
const forgotOtpInput = document.getElementById("forgot-otp");

const switchAuthForm = (target) => {
  const mode =
    target === true
      ? "register"
      : target === false
        ? "login"
        : String(target || "login");

  loginForm?.classList.toggle("hidden", mode !== "login");
  registerForm?.classList.toggle("hidden", mode !== "register");
  forgotPasswordForm?.classList.toggle("hidden", mode !== "forgot");
  clearAuthFeedback();
};

function setAuthFeedback(element, message, type = "error") {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("is-error", type === "error");
  element.classList.toggle("is-success", type === "success");
  element.classList.toggle("is-visible", Boolean(message));
}

function showDuplicateAccountActions(prefillEmail = "") {
  if (!registerFeedback) return;
  let actionRow = document.getElementById("duplicate-account-actions");
  if (!actionRow) {
    actionRow = document.createElement("div");
    actionRow.id = "duplicate-account-actions";
    actionRow.className = "inline-auth-actions";

    const loginAction = document.createElement("button");
    loginAction.type = "button";
    loginAction.className = "inline-login-action";
    loginAction.textContent = "Go to Login";
    loginAction.addEventListener("click", () => {
      const targetEmail = actionRow.dataset.email || "";
      switchAuthForm("login");
      const loginEmailInput = document.getElementById("email");
      if (loginEmailInput && targetEmail) loginEmailInput.value = targetEmail;
      loginEmailInput?.focus();
    });

    const forgotAction = document.createElement("button");
    forgotAction.type = "button";
    forgotAction.className = "inline-login-action";
    forgotAction.textContent = "Forgot Password?";
    forgotAction.addEventListener("click", () => {
      const targetEmail = actionRow.dataset.email || "";
      switchAuthForm("forgot");
      const forgotEmailInput = document.getElementById("forgot-email");
      if (forgotEmailInput && targetEmail) forgotEmailInput.value = targetEmail;
      forgotEmailInput?.focus();
    });

    actionRow.append(loginAction, forgotAction);
    registerFeedback.insertAdjacentElement("afterend", actionRow);
  }

  actionRow.dataset.email = prefillEmail || "";
  actionRow.classList.add("is-visible");
}

function clearAuthFeedback() {
  setAuthFeedback(loginFeedback, "");
  setAuthFeedback(registerFeedback, "");
  setAuthFeedback(forgotFeedback, "");
  const duplicateActions = document.getElementById("duplicate-account-actions");
  if (duplicateActions) duplicateActions.classList.remove("is-visible");
  const passwordMessage = document.getElementById("password-match-message");
  if (passwordMessage) {
    passwordMessage.textContent = "";
    passwordMessage.classList.remove("is-error", "is-success", "is-visible");
  }
  const forgotPasswordMessage = document.getElementById(
    "forgot-password-match-message",
  );
  if (forgotPasswordMessage) {
    forgotPasswordMessage.textContent = "";
    forgotPasswordMessage.classList.remove(
      "is-error",
      "is-success",
      "is-visible",
    );
  }
}

function showAuthSuccess(title, description) {
  if (!authSuccessOverlay) return;
  authSuccessTitle.textContent = title;
  authSuccessDescription.textContent = description;
  authSuccessOverlay.classList.remove("hidden");
  document.body.classList.add("no-scroll");
  authSuccessContinue?.focus();
}

function closeAuthSuccess() {
  authSuccessOverlay?.classList.add("hidden");
  if (
    modal?.classList.contains("hidden") &&
    overlay?.classList.contains("hidden")
  ) {
    document.body.classList.remove("no-scroll");
  }
}

showRegisterLink?.addEventListener("click", (e) => {
  e.preventDefault();
  switchAuthForm("register");
});

showLoginLink?.addEventListener("click", (e) => {
  e.preventDefault();
  switchAuthForm("login");
});

showForgotPasswordLink?.addEventListener("click", (e) => {
  e.preventDefault();
  const typedLoginEmail = document.getElementById("email")?.value.trim() || "";
  switchAuthForm("forgot");
  const forgotEmailInput = document.getElementById("forgot-email");
  if (forgotEmailInput && typedLoginEmail && !forgotEmailInput.value) {
    forgotEmailInput.value = typedLoginEmail;
  }
  forgotEmailInput?.focus();
});

backToLoginLink?.addEventListener("click", (e) => {
  e.preventDefault();
  switchAuthForm("login");
  document.getElementById("email")?.focus();
});

authSuccessClose?.addEventListener("click", closeAuthSuccess);
authSuccessContinue?.addEventListener("click", closeAuthSuccess);
authSuccessOverlay?.addEventListener("click", (e) => {
  if (e.target === authSuccessOverlay) closeAuthSuccess();
});

// DUAL-CHANNEL OTP (EMAIL + WHATSAPP) FOR REGISTRATION
const sendRegisterEmailOtpBtn = document.getElementById(
  "send-register-email-otp",
);
const sendRegisterWhatsappOtpBtn = document.getElementById(
  "send-register-whatsapp-otp",
);
const registerEmailOtpRow = document.getElementById("register-email-otp-row");
const registerWhatsappOtpRow = document.getElementById(
  "register-whatsapp-otp-row",
);
const registerEmailOtpInput = document.getElementById("register-email-otp");
const registerWhatsappOtpInput = document.getElementById(
  "register-whatsapp-otp",
);

const otpCooldownTimers = new Map();

function startOtpCooldown(button, seconds = 30, resetLabel = "") {
  if (!button) return;
  const existing = otpCooldownTimers.get(button);
  if (existing) clearInterval(existing);

  const originalLabel =
    resetLabel || button.dataset.label || button.textContent.trim();
  button.dataset.label = originalLabel;
  let remaining = seconds;
  button.disabled = true;
  button.textContent = `${remaining}s`;

  const timer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(timer);
      otpCooldownTimers.delete(button);
      button.disabled = false;
      button.textContent = originalLabel;
    } else {
      button.textContent = `${remaining}s`;
    }
  }, 1000);

  otpCooldownTimers.set(button, timer);
}

sendRegisterEmailOtpBtn?.addEventListener("click", async () => {
  clearAuthFeedback();
  const email = document.getElementById("register-email").value.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthFeedback(
      registerFeedback,
      "Please enter a valid email address before requesting an OTP.",
    );
    document.getElementById("register-email").focus();
    return;
  }

  sendRegisterEmailOtpBtn.disabled = true;
  sendRegisterEmailOtpBtn.textContent = "Sending...";

  try {
    const response = await fetch(`${AUTH_OTP_API_BASE}/send-email-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data.error || data.message || "Failed to send email OTP.";
      if (
        response.status === 409 ||
        /already exists|already registered/i.test(msg)
      ) {
        setAuthFeedback(registerFeedback, msg, "error");
        showDuplicateAccountActions(email);
        sendRegisterEmailOtpBtn.disabled = false;
        sendRegisterEmailOtpBtn.textContent = "Send OTP";
        return;
      }
      throw new Error(msg);
    }

    registerEmailOtpRow?.classList.remove("hidden");
    registerEmailOtpInput?.focus();
    setAuthFeedback(
      registerFeedback,
      "Verification code sent to your email address.",
      "success",
    );
    startOtpCooldown(sendRegisterEmailOtpBtn, 30, "Send OTP");
  } catch (error) {
    sendRegisterEmailOtpBtn.disabled = false;
    sendRegisterEmailOtpBtn.textContent = "Send OTP";
    setAuthFeedback(registerFeedback, error.message, "error");
  }
});

sendRegisterWhatsappOtpBtn?.addEventListener("click", async () => {
  clearAuthFeedback();
  const submittedPhoneNumber = document
    .getElementById("register-phone")
    .value.trim();
  const compactPhoneNumber = submittedPhoneNumber.replace(/[\s()-]/g, "");
  const indianMobileNumber = compactPhoneNumber.startsWith("+91")
    ? compactPhoneNumber.slice(3)
    : compactPhoneNumber;

  if (!/^[6-9]\d{9}$/.test(indianMobileNumber)) {
    setAuthFeedback(
      registerFeedback,
      "Please enter a valid 10-digit Indian WhatsApp number first.",
    );
    document.getElementById("register-phone").focus();
    return;
  }

  sendRegisterWhatsappOtpBtn.disabled = true;
  sendRegisterWhatsappOtpBtn.textContent = "Sending...";

  try {
    const response = await fetch(`${AUTH_OTP_API_BASE}/send-whatsapp-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: indianMobileNumber }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data.error || data.message || "Failed to send WhatsApp OTP.";
      if (
        response.status === 409 ||
        /already exists|already registered/i.test(msg)
      ) {
        setAuthFeedback(registerFeedback, msg, "error");
        showDuplicateAccountActions(
          document.getElementById("register-email")?.value.trim() || "",
        );
        sendRegisterWhatsappOtpBtn.disabled = false;
        sendRegisterWhatsappOtpBtn.textContent = "Send OTP";
        return;
      }
      throw new Error(msg);
    }

    registerWhatsappOtpRow?.classList.remove("hidden");
    registerWhatsappOtpInput?.focus();
    setAuthFeedback(
      registerFeedback,
      "Verification code sent to your WhatsApp.",
      "success",
    );
    startOtpCooldown(sendRegisterWhatsappOtpBtn, 30, "Send OTP");
  } catch (error) {
    sendRegisterWhatsappOtpBtn.disabled = false;
    sendRegisterWhatsappOtpBtn.textContent = "Send OTP";
    setAuthFeedback(registerFeedback, error.message, "error");
  }
});

// FORGOT PASSWORD (SEND 6-DIGIT EMAIL CODE + RESET PASSWORD)
sendForgotOtpBtn?.addEventListener("click", async () => {
  setAuthFeedback(forgotFeedback, "");
  const email = document.getElementById("forgot-email")?.value.trim() || "";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthFeedback(
      forgotFeedback,
      "Please enter your registered email address first.",
    );
    document.getElementById("forgot-email")?.focus();
    return;
  }

  sendForgotOtpBtn.disabled = true;
  sendForgotOtpBtn.textContent = "Sending...";

  try {
    const response = await fetch(`${API_BASE}/forgotPassword`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data.message || "Could not send password reset code. Please try again.",
      );
    }

    forgotResetFields?.classList.remove("hidden");
    forgotOtpInput?.focus();
    setAuthFeedback(
      forgotFeedback,
      data.message ||
        "A 6-digit password reset code has been sent to your email.",
      "success",
    );
    startOtpCooldown(sendForgotOtpBtn, 30, "Send Code");
  } catch (error) {
    sendForgotOtpBtn.disabled = false;
    sendForgotOtpBtn.textContent = "Send Code";
    setAuthFeedback(forgotFeedback, error.message, "error");
  }
});

// LOGIN
loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthFeedback(loginFeedback, "");

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  const submitButton = loginForm.querySelector('button[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
  }

  try {
    const response = await fetch(`${API_BASE}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setAuthFeedback(
        loginFeedback,
        data.message || "Incorrect email or password. Please try again.",
        "error",
      );
      return;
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
    renderAccountNavigation();

    loginForm.reset();
    closeModal();
    showAuthSuccess("Welcome back!", "You are signed in to Radha Rani Studio.");
  } catch (error) {
    console.error("Login error:", error);
    setAuthFeedback(
      loginFeedback,
      "We couldn't connect to the server. Please check your connection and try again.",
      "error",
    );
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.removeAttribute("aria-busy");
    }
  }
});

// REGISTRATION
registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthFeedback();

  const name = document.getElementById("register-name").value.trim();
  const email = document.getElementById("register-email").value.trim();
  const submittedPhoneNumber = document
    .getElementById("register-phone")
    .value.trim();
  const compactPhoneNumber = submittedPhoneNumber.replace(/[\s()-]/g, "");
  const indianMobileNumber = compactPhoneNumber.startsWith("+91")
    ? compactPhoneNumber.slice(3)
    : compactPhoneNumber;
  const phoneNumber = `+91${indianMobileNumber}`;
  const emailOtp = String(registerEmailOtpInput?.value || "").trim();
  const whatsappOtp = String(registerWhatsappOtpInput?.value || "").trim();
  const password = document.getElementById("register-password").value;
  const passwordConfirm = document.getElementById(
    "register-password-confirm",
  ).value;
  const passwordMessage = document.getElementById("password-match-message");

  if (!/^[6-9]\d{9}$/.test(indianMobileNumber)) {
    setAuthFeedback(
      registerFeedback,
      "Please enter a valid 10-digit Indian mobile number. You may include +91.",
    );
    document.getElementById("register-phone").focus();
    return;
  }

  if (!/^\d{6}$/.test(emailOtp)) {
    registerEmailOtpRow?.classList.remove("hidden");
    setAuthFeedback(
      registerFeedback,
      "Click 'Send OTP' next to your email and enter the 6-digit code.",
    );
    registerEmailOtpInput?.focus();
    return;
  }

  if (!/^\d{6}$/.test(whatsappOtp)) {
    registerWhatsappOtpRow?.classList.remove("hidden");
    setAuthFeedback(
      registerFeedback,
      "Click 'Send OTP' next to your WhatsApp number and enter the 6-digit code.",
    );
    registerWhatsappOtpInput?.focus();
    return;
  }

  if (password !== passwordConfirm) {
    if (passwordMessage) {
      passwordMessage.textContent =
        "Passwords do not match. Please check both fields.";
      passwordMessage.classList.add("is-error", "is-visible");
      passwordMessage.classList.remove("is-success");
    }
    document.getElementById("register-password-confirm").focus();
    return;
  }

  if (passwordMessage) {
    passwordMessage.textContent = "";
    passwordMessage.classList.remove("is-error", "is-success", "is-visible");
  }

  const submitButton = registerForm.querySelector('button[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
  }

  try {
    const otpVerifyResponse = await fetch(
      `${AUTH_OTP_API_BASE}/verify-dual-otp`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          phone: indianMobileNumber,
          emailOtp,
          whatsappOtp,
        }),
      },
    );

    const otpVerifyData = await otpVerifyResponse.json().catch(() => ({}));
    if (!otpVerifyResponse.ok) {
      setAuthFeedback(
        registerFeedback,
        otpVerifyData.error ||
          otpVerifyData.message ||
          "Email or WhatsApp OTP verification failed.",
      );
      return;
    }

    if (otpVerifyData.token) {
      localStorage.setItem("verifiedOtpToken", otpVerifyData.token);
    }

    const response = await fetch(`${API_BASE}/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        phoneNumber,
        password,
        passwordConfirm,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const backendMessage = String(data.message || "");
      const isDuplicate =
        response.status === 409 ||
        /E11000|duplicate key|dup key|already exists/i.test(backendMessage);

      if (isDuplicate) {
        const friendlyMessage = /phoneNumber|mobile|whatsapp/i.test(
          backendMessage,
        )
          ? "An account with this WhatsApp / mobile number already exists. Please log in or reset your password."
          : backendMessage && !/E11000|dup key/i.test(backendMessage)
            ? backendMessage
            : "An account with this email address already exists. Please log in or reset your password.";
        setAuthFeedback(registerFeedback, friendlyMessage, "error");
        showDuplicateAccountActions(email);
      } else {
        setAuthFeedback(
          registerFeedback,
          data.message ||
            "We couldn't create your account. Please review your details and try again.",
        );
      }
      return;
    }

    localStorage.setItem("token", data.token);
    localStorage.setItem("userRole", data.data.user.role);
    localStorage.setItem("userName", data.data.user.name || name);
    localStorage.setItem("userEmail", data.data.user.email || email);
    localStorage.setItem(
      "userPhone",
      data.data.user.phoneNumber || phoneNumber,
    );
    renderAccountNavigation();

    registerForm.reset();
    registerEmailOtpRow?.classList.add("hidden");
    registerWhatsappOtpRow?.classList.add("hidden");
    switchAuthForm("login");
    closeModal();
    showAuthSuccess(
      "Account created!",
      "Your email and WhatsApp are verified and your Radha Rani Studio account is ready.",
    );
  } catch (error) {
    console.error("Registration error:", error);
    setAuthFeedback(
      registerFeedback,
      "We couldn't connect to the server. Please check your connection and try again.",
    );
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.removeAttribute("aria-busy");
    }
  }
});

// Account menu interactions. These actions do not change booking/payment code.
// Account menu interactions. These actions do not change booking/payment code.
desktopAccountTrigger?.addEventListener("click", () => {
  const isOpen = !desktopAccountMenu?.classList.contains("hidden");
  desktopAccountMenu?.classList.toggle("hidden", isOpen);
  desktopAccountTrigger.setAttribute("aria-expanded", String(!isOpen));
});

document.addEventListener("click", (event) => {
  if (!event.target.closest("#desktop-account-control")) closeAccountMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeAccountMenu();
});

document.querySelectorAll('[data-account-action="gallery"]').forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeAccountMenu();
    mobileNav?.classList.remove("openDrawer");
    bar1?.classList.remove("animateBar1");
    bar2?.classList.remove("animateBar2");
    bar3?.classList.remove("animateBar3");

    window.location.assign(getClientGalleryUrl());
  });
});

document.querySelectorAll('[data-account-action="logout"]').forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    localStorage.removeItem("token");
    localStorage.removeItem("userRole");
    localStorage.removeItem("userName");
    localStorage.removeItem("userEmail");
    localStorage.removeItem("userPhone");
    closeAccountMenu();
    renderAccountNavigation();
    mobileNav?.classList.remove("openDrawer");
    bar1?.classList.remove("animateBar1");
    bar2?.classList.remove("animateBar2");
    bar3?.classList.remove("animateBar3");
  });
});

window.addEventListener("storage", (event) => {
  if (["token", "userName", "userRole", "userEmail"].includes(event.key)) {
    renderAccountNavigation();
  }
});

////////////////////////////////////////////
// LIVE RAZORPAY FRONTEND GATEWAY CHECKOUT

// Custom branded multi-date ceremony calendar. Returns primary YYYY-MM-DD or null if cancelled.
const eventDateOverlay = document.getElementById("event-date-overlay");
const eventDateSelectedLabel = document.getElementById(
  "event-date-selected-label",
);
const eventDateMonth = document.getElementById("event-date-month");
const eventDateYear = document.getElementById("event-date-year");
const eventDateDays = document.getElementById("event-date-days");
const eventSelectedDatesList = document.getElementById(
  "event-selected-dates-list",
);
const eventCeremonySelect = document.getElementById("event-ceremony-select");

let calendarViewDate = new Date();
let calendarSelectedDate = null;
let resolveEventDate = null;
let prefilledEventDate = null;

let selectedEventSchedule = [];
let bookedDateKeysSet = new Set();
let lastResolvedSchedule = [];

let maxSelectableDates = 4;

function getMaxDatesForPackage(packageConfig = {}) {
  const maxDays = Number(packageConfig?.maxDays);
  return Number.isFinite(maxDays) && maxDays > 0 ? Math.min(maxDays, 4) : 4;
}

const ceremonyChoices = [
  "Haldi",
  "Mehndi",
  "Tilak",
  "Wedding",
  "Reception",
  "Pre-Wedding",
  "Event Day",
];

const calendarMonthNames = [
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
const calendarToday = new Date();
calendarToday.setHours(0, 0, 0, 0);

function dateToISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function fetchBookedDateKeys() {
  try {
    const res = await fetch(`${BOOKING_API_BASE}/booked-dates`);
    const data = await res.json().catch(() => ({}));
    const cloudPlans = data?.cloudPlans || data?.data?.cloudPlans;
    const freePlan = cloudPlans?.['7d'];
    if (freePlan) {
      const option = document
        .querySelector('input[name="cloudPlan"][value="7d"]')
        ?.closest('.payment-choice-option');
      const title = option?.querySelector('strong');
      const description = option?.querySelector('small');
      if (title) title.textContent = `${freePlan.label} — ₹0`;
      if (description) {
        description.textContent = Number(freePlan.guestDays) > 0
          ? '7-day client gallery + 7-day guest QR photo access. No printed QR cards.'
          : 'Client-only online preview for 7 days. No guest QR link or printed cards.';
      }
      CLOUD_PLAN_CONFIG['7d'].label = freePlan.label;
    }

    const rawList =
      data?.bookedDates || data?.data?.bookedDates || data?.data?.dates || [];
    if (Array.isArray(rawList)) {
      bookedDateKeysSet = new Set(
        rawList
          .map((item) =>
            typeof item === "string"
              ? item.slice(0, 10)
              : String(item?.dateKey || item?.date || "").slice(0, 10),
          )
          .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)),
      );
    }
  } catch (err) {
    console.warn("Could not load booked dates:", err);
  }
}

function sortEventSchedule() {
  selectedEventSchedule.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

function updateSelectedDateLabel() {
  if (!eventDateSelectedLabel) return;
  if (selectedEventSchedule.length === 0) {
    eventDateSelectedLabel.textContent = "Select date(s)";
    return;
  }
  if (selectedEventSchedule.length === 1) {
    eventDateSelectedLabel.textContent =
      selectedEventSchedule[0].dateObj.toLocaleDateString("en-IN", {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    return;
  }
  eventDateSelectedLabel.textContent = `${selectedEventSchedule.length} dates selected`;
}

function renderSelectedDatesList() {
  if (!eventSelectedDatesList) return;
  sortEventSchedule();
  eventSelectedDatesList.innerHTML = "";

  selectedEventSchedule.forEach((entry, idx) => {
    const chip = document.createElement("div");
    chip.className = "event-selected-date-chip";

    const formatted = entry.dateObj.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const optionsMarkup = ceremonyChoices
      .map(
        (label) =>
          `<option value="${escapeFeedbackHtml(label)}" ${label === entry.eventLabel ? "selected" : ""}>${escapeFeedbackHtml(label)}</option>`,
      )
      .join("");

    chip.innerHTML = `
      <span><strong>${escapeFeedbackHtml(formatted)}</strong></span>
      <div style="display:flex;align-items:center;gap:6px;">
        <select aria-label="Ceremony for ${escapeFeedbackHtml(formatted)}">${optionsMarkup}</select>
        <button type="button" class="event-remove-date-btn" aria-label="Remove ${escapeFeedbackHtml(formatted)}">&times;</button>
      </div>
    `;

    chip.querySelector("select")?.addEventListener("change", (e) => {
      selectedEventSchedule[idx].eventLabel = e.target.value;
    });

    chip
      .querySelector(".event-remove-date-btn")
      ?.addEventListener("click", () => {
        selectedEventSchedule = selectedEventSchedule.filter(
          (item) => item.dateKey !== entry.dateKey,
        );
        calendarSelectedDate =
          selectedEventSchedule.length > 0
            ? new Date(selectedEventSchedule[0].dateObj.getTime())
            : null;
        updateSelectedDateLabel();
        renderSelectedDatesList();
        renderEventCalendar();
      });

    eventSelectedDatesList.appendChild(chip);
  });
}

function toggleScheduleDate(dateObj) {
  const key = dateToISO(dateObj);
  if (bookedDateKeysSet.has(key) || dateObj < calendarToday) return;

  const existingIndex = selectedEventSchedule.findIndex(
    (item) => item.dateKey === key,
  );
  if (existingIndex >= 0) {
    selectedEventSchedule.splice(existingIndex, 1);
  } else {
    const chosenCeremony = eventCeremonySelect?.value || "Wedding";
    const newEntry = {
      dateKey: key,
      dateObj: new Date(dateObj.getTime()),
      eventLabel: chosenCeremony,
    };

    if (maxSelectableDates === 1) {
      selectedEventSchedule = [newEntry];
    } else if (selectedEventSchedule.length >= maxSelectableDates) {
      if (eventDateSelectedLabel) {
        eventDateSelectedLabel.textContent = `Max ${maxSelectableDates} dates allowed`;
      }
      return;
    } else {
      selectedEventSchedule.push(newEntry);
    }
  }

  sortEventSchedule();
  calendarSelectedDate =
    selectedEventSchedule.length > 0
      ? new Date(selectedEventSchedule[0].dateObj.getTime())
      : null;

  updateSelectedDateLabel();
  renderSelectedDatesList();
  renderEventCalendar();
}

function renderEventCalendar() {
  if (!eventDateMonth || !eventDateYear || !eventDateDays) return;
  eventDateMonth.innerHTML = calendarMonthNames
    .map((name, index) => `<option value="${index}">${name}</option>`)
    .join("");
  const currentYear = calendarToday.getFullYear();
  const yearOptions = [];
  for (let year = currentYear; year <= currentYear + 10; year++) {
    yearOptions.push(`<option value="${year}">${year}</option>`);
  }
  eventDateYear.innerHTML = yearOptions.join("");
  eventDateMonth.value = String(calendarViewDate.getMonth());
  eventDateYear.value = String(calendarViewDate.getFullYear());

  eventDateDays.innerHTML = "";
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
    eventDateDays.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(
      calendarViewDate.getFullYear(),
      calendarViewDate.getMonth(),
      day,
    );
    const dateKey = dateToISO(date);
    const isBooked = bookedDateKeysSet.has(dateKey);
    const isPicked = selectedEventSchedule.some(
      (item) => item.dateKey === dateKey,
    );

    const button = document.createElement("button");
    button.type = "button";
    button.className = "event-date-day";
    button.textContent = String(day);
    button.setAttribute(
      "aria-label",
      date.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    );

    if (date < calendarToday) {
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

    button.addEventListener("click", () => toggleScheduleDate(date));
    eventDateDays.appendChild(button);
  }
  updateSelectedDateLabel();
}

async function selectEventDate(maxDates = 4) {
  if (!eventDateOverlay) {
    return Promise.resolve(null);
  }
  maxSelectableDates = maxDates;

  if (prefilledEventDate && prefilledEventDate >= calendarToday) {
    const prefillKey = dateToISO(prefilledEventDate);
    if (!bookedDateKeysSet.has(prefillKey)) {
      selectedEventSchedule = [
        {
          dateKey: prefillKey,
          dateObj: new Date(prefilledEventDate.getTime()),
          eventLabel: eventCeremonySelect?.value || "Wedding",
        },
      ];
      calendarSelectedDate = new Date(prefilledEventDate.getTime());
    } else {
      selectedEventSchedule = [];
      calendarSelectedDate = null;
    }
    calendarViewDate = new Date(
      prefilledEventDate.getFullYear(),
      prefilledEventDate.getMonth(),
      1,
    );
  } else {
    selectedEventSchedule = [];
    calendarSelectedDate = null;
    calendarViewDate = new Date(Math.max(Date.now(), calendarToday.getTime()));
    calendarViewDate.setDate(1);
  }

  renderSelectedDatesList();
  renderEventCalendar();
  eventDateOverlay.classList.remove("hidden");
  eventDateOverlay.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");

  // Sync booked dates in the background without delaying the modal
  fetchBookedDateKeys().then(() => {
    selectedEventSchedule = selectedEventSchedule.filter(
      (item) => !bookedDateKeysSet.has(item.dateKey),
    );
    renderSelectedDatesList();
    renderEventCalendar();
  });

  return new Promise((resolve) => {
    resolveEventDate = resolve;
  });
}

function closeEventDatePicker(value = null) {
  eventDateOverlay?.classList.add("hidden");
  eventDateOverlay?.setAttribute("aria-hidden", "true");
  if (
    typeof closeAuthSuccess === "function" &&
    authSuccessOverlay?.classList.contains("hidden") &&
    modal?.classList.contains("hidden") &&
    overlay?.classList.contains("hidden")
  ) {
    document.body.classList.remove("no-scroll");
  } else if (
    !authSuccessOverlay ||
    authSuccessOverlay.classList.contains("hidden")
  ) {
    document.body.classList.remove("no-scroll");
  }
  if (resolveEventDate) {
    resolveEventDate(value);
    resolveEventDate = null;
  }
}

eventDateMonth?.addEventListener("change", () => {
  calendarViewDate.setMonth(Number(eventDateMonth.value));
  renderEventCalendar();
});
eventDateYear?.addEventListener("change", () => {
  calendarViewDate.setFullYear(Number(eventDateYear.value));
  renderEventCalendar();
});
document.getElementById("event-date-prev")?.addEventListener("click", () => {
  const previous = new Date(
    calendarViewDate.getFullYear(),
    calendarViewDate.getMonth() - 1,
    1,
  );
  if (
    previous.getFullYear() < calendarToday.getFullYear() ||
    (previous.getFullYear() === calendarToday.getFullYear() &&
      previous.getMonth() < calendarToday.getMonth())
  )
    return;
  calendarViewDate = previous;
  renderEventCalendar();
});
document.getElementById("event-date-next")?.addEventListener("click", () => {
  if (
    calendarViewDate.getFullYear() >= calendarToday.getFullYear() + 10 &&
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
document
  .getElementById("event-date-edit")
  ?.addEventListener("click", () => eventDateMonth?.focus());
document
  .getElementById("event-date-cancel")
  ?.addEventListener("click", () => closeEventDatePicker(null));
document.getElementById("event-date-confirm")?.addEventListener("click", () => {
  if (selectedEventSchedule.length === 0) {
    eventDateSelectedLabel.textContent = "Select at least one date";
    return;
  }
  sortEventSchedule();
  lastResolvedSchedule = selectedEventSchedule.map((item) => ({
    dateKey: item.dateKey,
    date: item.dateKey,
    eventLabel: item.eventLabel,
  }));
  closeEventDatePicker(lastResolvedSchedule[0].dateKey);
});
eventDateOverlay?.addEventListener("click", (event) => {
  if (event.target === eventDateOverlay) closeEventDatePicker(null);
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    eventDateOverlay &&
    !eventDateOverlay.classList.contains("hidden")
  ) {
    closeEventDatePicker(null);
  }
});

// Booking flow with branded inline feedback. Payment/order API logic is preserved.
// Event venue address form. The address belongs to this booking, not the customer profile.
const PACKAGE_API_BASE = API_BASE.replace(/\/users\/?$/, "/packages");
const eventLocationOverlay = document.getElementById("event-location-overlay");
const eventLocationForm = document.getElementById("event-location-form");
const eventLocationFeedback = document.getElementById(
  "event-location-feedback",
);
const eventLocationSubmitBtn = document.getElementById("event-location-submit");
const travelStatusBox = document.getElementById("travel-status-box");
const travelBasePriceEl = document.getElementById("travel-base-price");
const travelCostValueEl = document.getElementById("travel-cost-value");
const travelTotalPriceEl = document.getElementById("travel-total-price");
const advanceChoiceNoteEl = document.getElementById(
  "payment-choice-advance-note",
);
const fullChoiceNoteEl = document.getElementById("payment-choice-full-note");

const travelExplanationEl = document.getElementById("travel-explanation");

let cachedPackages = null;
let activeBookingPackage = null;
let activeLocationCheck = null;
let locationCheckDebounceTimer = null;
let locationCheckSequence = 0;
let resolveEventLocation = null;

function formatInr(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

function escapePackageHTML(value) {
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

function safePackageImage(value) {
  const url = String(value || "").trim();
  return /^(https?:\/\/|\/|\.\.\/)/i.test(url) ? url : "";
}

function renderHomepagePackageSchema(packages) {
  const schemaEl = document.getElementById("studio-schema");
  if (!schemaEl) return;
  try {
    const schema = JSON.parse(schemaEl.textContent);
    const catalog = schema.hasOfferCatalog || {};
    const prices = packages
      .map((pkg) => Number(pkg.price))
      .filter(Number.isFinite);
    if (prices.length) {
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      schema.priceRange =
        minPrice === maxPrice
          ? formatInr(minPrice)
          : `${formatInr(minPrice)} - ${formatInr(maxPrice)}`;
    }
    catalog.itemListElement = packages.map((pkg) => ({
      "@type": "Offer",
      name: pkg.name,
      description: pkg.description || "",
      price: String(pkg.price),
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
    }));
    schema.hasOfferCatalog = catalog;
    schemaEl.textContent = JSON.stringify(schema);
  } catch (error) {
    console.warn("Could not update package structured data:", error);
  }
}

function renderHomepagePackages(packages) {
  const wrapper = document.querySelector(".tariff_wrapper");
  if (!wrapper) return;

  if (!packages.length) {
    wrapper.innerHTML =
      '<p class="package-load-message">Our packages are being updated. Please contact us for details.</p>';
    return;
  }

  const featuredIndex = packages.findIndex((pkg) =>
    /most popular/i.test(String(pkg.badgeText || "")),
  );
  const activeIndex = featuredIndex >= 0 ? featuredIndex : 0;

  wrapper.innerHTML = packages
    .map((pkg, index) => {
      const title =
        pkg.displayTitle ||
        String(pkg.name || "").replace(/\s*package\s*$/i, "");
      const subtitle = pkg.displaySubtitle || "Package";
      const image = safePackageImage(pkg.imageCover);
      const includes = Array.isArray(pkg.features) ? pkg.features : [];
      const excludes = Array.isArray(pkg.excludedFeatures)
        ? pkg.excludedFeatures
        : [];
      const badge = pkg.badgeText
        ? `<span class="badge">${escapePackageHTML(pkg.badgeText)}</span>`
        : "";
      const highlight = pkg.highlightFeature
        ? `<div class="highlight-feature">${escapePackageHTML(pkg.highlightFeature)}</div>`
        : "";
      const featureMarkup = [
        ...includes.map(
          (feature) => `<li class="yes">${escapePackageHTML(feature)}</li>`,
        ),
        ...excludes.map(
          (feature) => `<li class="no">${escapePackageHTML(feature)}</li>`,
        ),
      ].join("");
      return `
      <article class="col col-${index}${index === activeIndex ? " active" : ""}" data-package-id="${escapePackageHTML(pkg._id)}">
        <div class="card-top">
          ${image ? `<img src="${escapePackageHTML(image)}" alt="${escapePackageHTML(title)} photography package" loading="lazy">` : ""}
          ${badge}
          <div class="overlay-text">
            <p>${escapePackageHTML(title)}</p>
            <h3>${escapePackageHTML(subtitle)}</h3>
          </div>
        </div>
        ${pkg.description ? `<p class="package-card-description">${escapePackageHTML(pkg.description)}</p>` : ""}
        <ul>${featureMarkup || "<li>No features listed. Contact us for details.</li>"}</ul>
        ${highlight}
        <div class="price-box">
          <p>${escapePackageHTML(pkg.priceLabel || "Starting from")}</p>
          <h4>${formatInr(pkg.price)}</h4>
        </div>
        <button class="brown-button booking-btn" data-package-id="${escapePackageHTML(pkg._id)}" data-package-name="${escapePackageHTML(pkg.name)}">Book Now</button>
      </article>`;
    })
    .join("");

  renderHomepagePackageSchema(packages);
  initializeTariffSlider();
}

async function loadAvailablePackages() {
  if (Array.isArray(cachedPackages) && cachedPackages.length > 0) {
    return cachedPackages;
  }
  const pkgResponse = await fetch(PACKAGE_API_BASE);
  if (!pkgResponse.ok) {
    throw new Error(
      "We couldn't load the photography packages. Please try again shortly.",
    );
  }
  const pkgData = await pkgResponse.json();
  const packages = pkgData?.data?.packages;
  if (!Array.isArray(packages) || packages.length === 0) {
    throw new Error(
      "Our packages are temporarily unavailable. Please try again later or contact us for assistance.",
    );
  }
  cachedPackages = packages;
  renderHomepagePackages(packages);
  return packages;
}

function setTravelStatusUI(stateType, message) {
  if (!travelStatusBox) return;
  travelStatusBox.textContent = message;
  travelStatusBox.classList.remove(
    "is-loading",
    "is-free",
    "is-chargeable",
    "is-unavailable",
  );
  if (stateType) travelStatusBox.classList.add(`is-${stateType}`);
}

function updateTravelBreakdownUI(travelResult = null) {
  const basePrice = Number(activeBookingPackage?.price || 0);
  const cloudAddonCharge = Number(
    getSelectedCloudPlan(activeBookingPackage)?.price || 0,
  );
  const advPct = Number(travelResult?.pricing?.advancePercentage ?? 10);
  const remPct = 100 - advPct;

  if (travelBasePriceEl)
    travelBasePriceEl.textContent = basePrice ? formatInr(basePrice) : "—";

  if (!travelResult) {
    const preTravelTotal = basePrice + cloudAddonCharge;
    if (travelCostValueEl) travelCostValueEl.textContent = "Enter PIN code";
    if (travelTotalPriceEl)
      travelTotalPriceEl.textContent = basePrice
        ? formatInr(preTravelTotal)
        : "—";
    if (travelExplanationEl) {
      travelExplanationEl.textContent = "";
      travelExplanationEl.classList.add("hidden");
    }
    if (advanceChoiceNoteEl) {
      const baseAdv =
        Math.round(((preTravelTotal * advPct) / 100 + Number.EPSILON) * 100) /
        100;
      advanceChoiceNoteEl.textContent = basePrice
        ? `Pay ${formatInr(baseAdv)} now (${advPct}%) and the remaining ${remPct}% later.`
        : `Pay ${advPct}% now and the remaining ${remPct}% later.`;
    }
    if (fullChoiceNoteEl) {
      fullChoiceNoteEl.textContent = basePrice
        ? `Pay ${formatInr(preTravelTotal)} now (100%). No balance will remain after verification.`
        : "Pay 100% now. No balance will remain after successful verification.";
    }
    if (eventLocationSubmitBtn) {
      eventLocationSubmitBtn.disabled = false;
      eventLocationSubmitBtn.textContent = "Continue to payment";
    }
    return;
  }

  if (!travelResult.available) {
    if (travelCostValueEl) travelCostValueEl.textContent = "Unavailable";
    if (travelTotalPriceEl) travelTotalPriceEl.textContent = "—";
    if (travelExplanationEl) {
      travelExplanationEl.textContent = "";
      travelExplanationEl.classList.add("hidden");
    }
    if (eventLocationSubmitBtn) {
      eventLocationSubmitBtn.disabled = true;
      eventLocationSubmitBtn.textContent = "Location unavailable";
    }
    return;
  }

  const travelCharge = Number(travelResult.travelCharge || 0);
  const baseTotalPrice = Number(
    travelResult.pricing?.totalPrice ?? basePrice + travelCharge,
  );
  const totalPrice = baseTotalPrice + cloudAddonCharge;
  const advanceAmount =
    Math.round(((totalPrice * advPct) / 100 + Number.EPSILON) * 100) / 100;

  if (travelCostValueEl) {
    travelCostValueEl.textContent =
      travelCharge > 0
        ? `${formatInr(travelCharge)} (${travelResult.distanceKm} km one-way)`
        : `₹0 (Free · ${travelResult.distanceKm} km)`;
  }
  if (travelTotalPriceEl)
    travelTotalPriceEl.textContent = formatInr(totalPrice);

  if (travelExplanationEl) {
    if (travelCharge > 0) {
      const freeKm = travelResult.freeRadiusKm ?? 25;
      const extraOneWay =
        travelResult.extraOneWayKm ??
        Math.round((travelResult.distanceKm - freeKm) * 10) / 10;
      const extraRoundTrip =
        travelResult.extraRoundTripKm ?? Math.round(extraOneWay * 2 * 10) / 10;
      const rateEachWay = travelResult.ratePerKmEachWay ?? 12.5;

      travelExplanationEl.textContent =
        `Why this extra charge? Travel within ${freeKm} km of our studio is free. ` +
        `Your venue is ~${travelResult.distanceKm} km away (${extraOneWay} km extra one-way = ${extraRoundTrip} km round-trip). ` +
        `At ₹${rateEachWay}/km each way, a traveling cost of ${formatInr(travelCharge)} is added to the base package price.`;
      travelExplanationEl.classList.remove("hidden");
    } else {
      travelExplanationEl.textContent = "";
      travelExplanationEl.classList.add("hidden");
    }
  }

  if (advanceChoiceNoteEl) {
    advanceChoiceNoteEl.textContent =
      travelCharge > 0
        ? `Pay ${formatInr(advanceAmount)} now (${advPct}% of package + travel) and ${formatInr(Math.max(totalPrice - advanceAmount, 0))} later.`
        : `Pay ${formatInr(advanceAmount)} now (${advPct}% of total) and ${formatInr(Math.max(totalPrice - advanceAmount, 0))} later.`;
  }
  if (fullChoiceNoteEl) {
    fullChoiceNoteEl.textContent =
      travelCharge > 0
        ? `Pay ${formatInr(totalPrice)} now (100% including ${formatInr(travelCharge)} travel cost). No balance will remain.`
        : `Pay ${formatInr(totalPrice)} now (100%). No balance will remain.`;
  }
  if (eventLocationSubmitBtn) {
    eventLocationSubmitBtn.disabled = false;
    eventLocationSubmitBtn.textContent = "Continue to payment";
  }
}

function getLocationFieldsFromForm() {
  const pinCode = String(
    document.getElementById("event-pincode")?.value || "",
  ).trim();
  const locality = String(
    document.getElementById("event-locality")?.value || "",
  ).trim();
  const district = String(
    document.getElementById("event-district")?.value || "",
  ).trim();
  const state = String(
    document.getElementById("event-state")?.value || "",
  ).trim();
  return { pinCode, locality, district, state };
}

async function runLocationCheck() {
  const { pinCode, locality, district, state } = getLocationFieldsFromForm();
  const hasValidPin = /^[1-9][0-9]{5}$/.test(pinCode);

  if (!hasValidPin) {
    activeLocationCheck = null;
    setTravelStatusUI(
      "",
      "Enter your 6-digit PIN code to check service availability. Travel within 25 km is free; beyond 25 km is ₹12.50/km each way (up to 200 km).",
    );
    updateTravelBreakdownUI(null);
    return null;
  }

  const seq = ++locationCheckSequence;
  setTravelStatusUI(
    "loading",
    "Checking service availability and travel distance…",
  );
  if (eventLocationSubmitBtn) {
    eventLocationSubmitBtn.disabled = true;
    eventLocationSubmitBtn.textContent = "Checking location…";
  }

  try {
    const response = await fetch(`${BOOKING_API_BASE}/check-location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packageId: activeBookingPackage?._id,
        pinCode,
        locality,
        district,
        state,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (seq !== locationCheckSequence) return activeLocationCheck;

    if (!response.ok || !payload?.data) {
      throw new Error(
        payload?.message || "Unable to verify this location right now.",
      );
    }

    const result = payload.data;
    activeLocationCheck = {
      ...result,
      checkedKey: `${pinCode}|${locality}|${district}|${state}`,
    };

    if (!result.available) {
      setTravelStatusUI(
        "unavailable",
        result.message || "We are not currently available in this location.",
      );
    } else if (result.tier === "free") {
      setTravelStatusUI(
        "free",
        result.message ||
          "Within our 25 km free travel range. No travel cost applies.",
      );
    } else {
      setTravelStatusUI(
        "chargeable",
        result.message || "Travel charges apply for this location.",
      );
    }

    updateTravelBreakdownUI(result);
    if (eventLocationFeedback) eventLocationFeedback.textContent = "";
    return activeLocationCheck;
  } catch (error) {
    if (seq !== locationCheckSequence) return activeLocationCheck;
    activeLocationCheck = null;
    setTravelStatusUI(
      "unavailable",
      error.message || "Unable to check location right now. Please try again.",
    );
    if (eventLocationSubmitBtn) {
      eventLocationSubmitBtn.disabled = false;
      eventLocationSubmitBtn.textContent = "Continue to payment";
    }
    return null;
  }
}

function scheduleLocationCheck() {
  clearTimeout(locationCheckDebounceTimer);
  const { pinCode } = getLocationFieldsFromForm();
  if (!/^[1-9][0-9]{5}$/.test(pinCode)) {
    activeLocationCheck = null;
    setTravelStatusUI(
      "",
      "Enter your 6-digit PIN code to check service availability. Travel within 25 km is free; beyond 25 km is ₹12.50/km each way (up to 200 km).",
    );
    updateTravelBreakdownUI(null);
    return;
  }
  locationCheckDebounceTimer = window.setTimeout(() => {
    runLocationCheck();
  }, 450);
}

["event-pincode", "event-locality", "event-district", "event-state"].forEach(
  (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(
      id === "event-state" ? "change" : "input",
      scheduleLocationCheck,
    );
  },
);
const CLOUD_PLAN_CONFIG = {
  none: { days: 0, price: 0, label: "No Cloud Service" },
  "7d": { days: 7, price: 0, label: "7-Day Free Client Preview + 7-Day Guest QR" },
  "90d": { days: 90, price: 1499, label: "3 Months Cloud + 100 QR Cards" },
  "180d": { days: 180, price: 1999, label: "6 Months Cloud + 100 QR Cards" },
  "365d": { days: 365, price: 2999, label: "12 Months Cloud + 100 QR Cards" },
};

function isCloudEligiblePackage(packageConfig) {
  return Boolean(packageConfig && packageConfig.cloudServiceEligible === true);
}

function getSelectedCloudPlan(packageConfig = activeBookingPackage) {
  const section = document.getElementById("cloud-plan-section");
  const radios = Array.from(
    document.querySelectorAll('input[name="cloudPlan"]'),
  );

  if (!isCloudEligiblePackage(packageConfig)) {
    if (section) section.classList.add("hidden");
    const noneRadio = radios.find((r) => r.value === "none");
    if (noneRadio) noneRadio.checked = true;
    return { plan: "none", ...CLOUD_PLAN_CONFIG.none };
  }

  if (section) section.classList.remove("hidden");
  const checked = radios.find((r) => r.checked);
  const planKey =
    checked && CLOUD_PLAN_CONFIG[checked.value] ? checked.value : "7d";
  return { plan: planKey, ...CLOUD_PLAN_CONFIG[planKey] };
}

function collectEventLocation(selectedPackage = null) {
  if (!eventLocationOverlay || !eventLocationForm) return Promise.resolve(null);
  activeBookingPackage = selectedPackage;
  activeLocationCheck = null;
  clearTimeout(locationCheckDebounceTimer);
  locationCheckSequence += 1;
  eventLocationForm.reset();

  const initialCloud = getSelectedCloudPlan(selectedPackage);
  document.querySelectorAll('input[name="cloudPlan"]').forEach((radio) => {
    radio.onchange = () => {
      getSelectedCloudPlan(selectedPackage);
      updateTravelBreakdownUI(activeLocationCheck);
    };
  });
  void initialCloud;

  if (eventLocationFeedback) eventLocationFeedback.textContent = "";
  setTravelStatusUI(
    "",
    "Enter your 6-digit PIN code to check service availability. Travel within 25 km is free; beyond 25 km is ₹12.50/km each way (up to 200 km).",
  );
  updateTravelBreakdownUI(null);

  eventLocationOverlay.classList.remove("hidden");
  eventLocationOverlay.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");
  document.getElementById("event-venue-name")?.focus();

  return new Promise((resolve) => {
    resolveEventLocation = resolve;
  });
}

function closeEventLocation(value = null) {
  clearTimeout(locationCheckDebounceTimer);
  eventLocationOverlay?.classList.add("hidden");
  eventLocationOverlay?.setAttribute("aria-hidden", "true");
  if (
    eventDateOverlay?.classList.contains("hidden") &&
    modal?.classList.contains("hidden") &&
    overlay?.classList.contains("hidden") &&
    (!authSuccessOverlay || authSuccessOverlay.classList.contains("hidden"))
  ) {
    document.body.classList.remove("no-scroll");
  }
  if (resolveEventLocation) {
    resolveEventLocation(value);
    resolveEventLocation = null;
  }
}

eventLocationForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!eventLocationForm.reportValidity()) return;

  const formData = new FormData(eventLocationForm);
  const selectedCloud = getSelectedCloudPlan(activeBookingPackage);
  const eventLocation = {
    country: "India",
    cloudPlan: selectedCloud.plan,
    cloudRetentionDays: selectedCloud.days,
    paymentChoice: String(formData.get("paymentChoice") || "advance"),
    advancePolicyAccepted: formData.get("advancePolicyAccepted") === "on",
    venueName: String(formData.get("venueName") || "").trim(),
    addressLine: String(formData.get("addressLine") || "").trim(),
    locality: String(formData.get("locality") || "").trim(),
    district: String(formData.get("district") || "").trim(),
    state: String(formData.get("state") || "").trim(),
    pinCode: String(formData.get("pinCode") || "").trim(),
    landmark: String(formData.get("landmark") || "").trim(),
  };

  if (!/^[1-9][0-9]{5}$/.test(eventLocation.pinCode)) {
    if (eventLocationFeedback)
      eventLocationFeedback.textContent =
        "Please enter a valid 6-digit Indian PIN code.";
    document.getElementById("event-pincode")?.focus();
    return;
  }

  const currentKey = `${eventLocation.pinCode}|${eventLocation.locality}|${eventLocation.district}|${eventLocation.state}`;
  let locationResult = activeLocationCheck;
  if (!locationResult || locationResult.checkedKey !== currentKey) {
    locationResult = await runLocationCheck();
  }

  if (!locationResult || !locationResult.available) {
    if (eventLocationFeedback) {
      eventLocationFeedback.textContent =
        locationResult?.message ||
        "We are not currently available in this location.";
    }
    return;
  }

  closeEventLocation(eventLocation);
});

document
  .getElementById("event-location-cancel")
  ?.addEventListener("click", () => closeEventLocation(null));
eventLocationOverlay?.addEventListener("click", (event) => {
  if (event.target === eventLocationOverlay) closeEventLocation(null);
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    eventLocationOverlay &&
    !eventLocationOverlay.classList.contains("hidden")
  ) {
    closeEventLocation(null);
  }
});

function formatEventLocation(location) {
  if (!location || typeof location !== "object") return "";
  return [
    location.venueName,
    location.addressLine,
    location.locality,
    location.district,
    location.state,
    location.pinCode ? `PIN ${location.pinCode}` : "",
    location.landmark ? `Landmark: ${location.landmark}` : "",
    location.country || "India",
  ]
    .filter(Boolean)
    .join(", ");
}

const tariffWrapper = document.querySelector(".tariff_wrapper");
const bookingFeedback = document.getElementById("booking-feedback");

function setBookingFeedback(message, type = "") {
  if (!bookingFeedback) return;
  bookingFeedback.textContent = message;
  bookingFeedback.classList.toggle("is-visible", Boolean(message));
  bookingFeedback.classList.toggle("is-success", type === "success");
  bookingFeedback.classList.toggle("is-error", type === "error");
  bookingFeedback.classList.toggle("is-info", type === "info");

  if (message) {
    bookingFeedback.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

const receiptOverlay = document.getElementById("booking-receipt-overlay");
let currentReceiptText = "";
let currentReceiptBookingId = "";
let currentReceiptPdfPromise = null;

function formatReceiptDate(isoDate) {
  if (!isoDate) return "—";
  const parts = String(isoDate).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(isoDate);
  return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(
    "en-IN",
    {
      day: "2-digit",
      month: "long",
      year: "numeric",
    },
  );
}

function setReceiptValue(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value || "—";
}

async function fetchReceiptPdfBlob(bookingId) {
  const token = localStorage.getItem("token");
  if (!token) throw new Error("Please sign in again to download your receipt.");
  const response = await fetch(
    `${BOOKING_API_BASE}/${encodeURIComponent(bookingId)}/receipt.pdf`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || "Unable to generate the PDF receipt.");
  }
  const blob = await response.blob();
  if (blob.type !== "application/pdf" && blob.size < 100) {
    throw new Error("The server did not return a valid PDF receipt.");
  }
  return blob;
}

function getCurrentReceiptPdf() {
  if (!currentReceiptBookingId)
    throw new Error("The booking reference is not available for this receipt.");
  if (!currentReceiptPdfPromise)
    currentReceiptPdfPromise = fetchReceiptPdfBlob(currentReceiptBookingId);
  return currentReceiptPdfPromise;
}

function downloadReceiptBlob(blob) {
  const fileName = `Radha-Rani-Studio-Receipt-${String(currentReceiptBookingId).slice(-12)}.pdf`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function formatReceiptInr(amount) {
  const num = Number(amount);
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0)}`;
}

function formatShortReceiptCode(rawId) {
  const clean = String(rawId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  return clean ? `RRS-${clean.slice(-8)}` : "RRS-RECEIPT";
}

function buildCleanReceiptVenue(location, fallbackVenue) {
  const raw = formatEventLocation(location);
  const seen = new Set();
  const deduped = [];

  String(raw || "")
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

function formatReceiptShortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getReceiptScheduleLines(booking, fallbackEventDate) {
  const schedule =
    Array.isArray(booking?.eventSchedule) && booking.eventSchedule.length > 0
      ? booking.eventSchedule
      : Array.isArray(lastResolvedSchedule) && lastResolvedSchedule.length > 0
        ? lastResolvedSchedule
        : null;

  if (schedule) {
    return schedule.map((item) => {
      const dateStr = formatReceiptShortDate(item.dateKey || item.date);
      const label = String(item.eventLabel || "").trim();
      const showLabel =
        label && !/^event day$/i.test(label) && !/^day \d+$/i.test(label);
      return showLabel ? `${dateStr} (${label})` : dateStr;
    });
  }

  if (
    Array.isArray(booking?.eventDateKeys) &&
    booking.eventDateKeys.length > 0
  ) {
    return booking.eventDateKeys.map((key) => formatReceiptShortDate(key));
  }

  return [formatReceiptDate(booking?.eventDate || fallbackEventDate)];
}

function showBookingReceipt({
  booking,
  packageName,
  eventDate,
  amountPaise,
  paymentId,
  receiptEmail,
  receiptWhatsapp,
}) {
  currentReceiptBookingId = booking?._id || booking?.id || "";
  currentReceiptPdfPromise = currentReceiptBookingId
    ? fetchReceiptPdfBlob(currentReceiptBookingId)
    : null;
  if (currentReceiptPdfPromise) {
    currentReceiptPdfPromise.catch(() => {
      currentReceiptPdfPromise = null;
    });
  }

  const client =
    booking?.user && typeof booking.user === "object"
      ? booking.user
      : booking?.clientDetails || {};
  const userName =
    client.name || localStorage.getItem("userName") || "Customer";
  const userEmail =
    client.email || localStorage.getItem("userEmail") || "Not provided";
  const userPhone =
    client.phoneNumber || localStorage.getItem("userPhone") || "Not provided";
  const receiptId = String(
    booking?._id || booking?.id || paymentId || `RRS-${Date.now()}`,
  );
  const shortCode = formatShortReceiptCode(receiptId);
  const resolvedPackageName =
    packageName ||
    booking?.package?.name ||
    booking?.packageName ||
    "Photography Package";

  const packageTotal = Number(booking?.price || 0);
  const travelCharge = Number(booking?.travelCharge || 0);
  const hasTravelDistance =
    booking?.travelDistanceKm !== undefined &&
    booking?.travelDistanceKm !== null &&
    Number.isFinite(Number(booking.travelDistanceKm));
  const basePackagePrice =
    booking?.basePackagePrice !== undefined &&
    booking?.basePackagePrice !== null
      ? Number(booking.basePackagePrice)
      : Math.max(packageTotal - travelCharge, 0);

  const paidAmount =
    booking?.amountPaid !== undefined && booking?.amountPaid !== null
      ? Number(booking.amountPaid)
      : Number.isFinite(Number(amountPaise))
        ? Number(amountPaise) / 100
        : Number(booking?.advanceAmount || 0);

  const balanceDue =
    booking?.balanceDue !== undefined && booking?.balanceDue !== null
      ? Number(booking.balanceDue)
      : Math.max(packageTotal - paidAmount, 0);

  const paymentStatus =
    balanceDue <= 0
      ? "FULLY PAID"
      : paidAmount > 0
        ? "PARTIALLY PAID"
        : "PAYMENT PENDING";
  const statusClass =
    balanceDue <= 0 ? "is-paid" : paidAmount > 0 ? "is-partial" : "is-pending";

  const issuedAt = new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const venueDetails = buildCleanReceiptVenue(
    booking?.eventLocation,
    booking?.venue,
  );

  // Header & Hero Summary
  setReceiptValue("receipt-short-code", shortCode);
  setReceiptValue("receipt-issued-at", issuedAt);
  setReceiptValue("receipt-amount", formatReceiptInr(paidAmount));
  setReceiptValue("receipt-package-total", formatReceiptInr(packageTotal));

  const statusBadge = document.getElementById("booking-receipt-status");
  if (statusBadge) {
    statusBadge.textContent = paymentStatus;
    statusBadge.className = `receipt-status-pill ${statusClass}`;
  }

  const balanceHeroEl = document.getElementById("receipt-balance-due");
  if (balanceHeroEl) {
    balanceHeroEl.textContent = formatReceiptInr(balanceDue);
    balanceHeroEl.className = balanceDue <= 0 ? "is-paid" : "is-due";
  }

  // Client & Booking Cards
  setReceiptValue("receipt-customer", userName);
  setReceiptValue("receipt-email", userEmail);
  setReceiptValue("receipt-phone", userPhone);
  setReceiptValue("receipt-number", receiptId);
  setReceiptValue("receipt-package", resolvedPackageName);
  const scheduleLines = getReceiptScheduleLines(booking, eventDate);
  setReceiptValue(
    "receipt-date-label",
    scheduleLines.length > 1 ? "Dates:" : "Date:",
  );
  const receiptDateEl = document.getElementById("receipt-event-date");
  if (receiptDateEl) {
    receiptDateEl.innerHTML = scheduleLines
      .map(
        (line) =>
          `<span class="receipt-date-line">${escapeFeedbackHtml(line)}</span>`,
      )
      .join("");
  }
  setReceiptValue("receipt-venue", venueDetails);

  // Payment Summary Ledger Rows
  const coverageSuffix =
    scheduleLines.length > 1 ? ` (${scheduleLines.length} days coverage)` : "";
  const extraDaysCharge = Number(booking?.extraDaysCharge || 0);

  // Payment Summary Ledger Rows
  const ledgerRows = [];
  if (travelCharge > 0 || hasTravelDistance || extraDaysCharge > 0) {
    ledgerRows.push({
      label: `Base Package - ${resolvedPackageName}${coverageSuffix}`,
      amount: formatReceiptInr(basePackagePrice),
    });
    if (extraDaysCharge > 0) {
      ledgerRows.push({
        label: `Additional Coverage (${booking.extraDaysCount || 1} extra day${Number(booking.extraDaysCount) > 1 ? "s" : ""})`,
        amount: formatReceiptInr(extraDaysCharge),
      });
    }
    if (travelCharge > 0) {
      ledgerRows.push({
        label: hasTravelDistance
          ? `Travel Cost (${booking.travelDistanceKm} km one-way)`
          : "Travel Cost",
        amount: formatReceiptInr(travelCharge),
      });
    } else if (hasTravelDistance) {
      ledgerRows.push({
        label: `Travel Cost (Free within 25 km; ${booking.travelDistanceKm} km one-way)`,
        amount: formatReceiptInr(0),
      });
    }
    ledgerRows.push({
      label: "Total Booking Price",
      amount: formatReceiptInr(packageTotal),
      strong: true,
    });
  } else {
    ledgerRows.push({
      label: `Photography Package - ${resolvedPackageName}${coverageSuffix}`,
      amount: formatReceiptInr(packageTotal),
    });
  }

  ledgerRows.push({
    label: "Total Amount Received",
    amount: formatReceiptInr(paidAmount),
    strong: true,
    paid: true,
  });

  const ledgerBody = document.getElementById("receipt-ledger-body");
  if (ledgerBody) {
    ledgerBody.innerHTML = ledgerRows
      .map(
        (row) => `
          <tr>
            <td class="${row.strong ? "is-strong" : ""}">${escapeFeedbackHtml(row.label)}</td>
            <td class="is-right ${row.paid ? "is-paid-value" : "is-strong"}">${escapeFeedbackHtml(row.amount)}</td>
          </tr>
        `,
      )
      .join("");
  }

  const ledgerBalanceEl = document.getElementById("receipt-ledger-balance");
  if (ledgerBalanceEl) {
    ledgerBalanceEl.textContent = formatReceiptInr(balanceDue);
    ledgerBalanceEl.className = `is-right ${balanceDue <= 0 ? "is-paid" : "is-due"}`;
  }

  // Payment History 4-Column Table
  const historyEntries =
    Array.isArray(booking?.paymentEntries) && booking.paymentEntries.length > 0
      ? booking.paymentEntries
      : paidAmount > 0
        ? [
            {
              paidAt: new Date(),
              method: "razorpay",
              referenceId: paymentId || booking?.razorpayPaymentId || "—",
              amount: paidAmount,
            },
          ]
        : [];

  const historySection = document.getElementById("receipt-history-section");
  const historyBody = document.getElementById("receipt-history-body");
  if (historySection && historyBody) {
    historySection.classList.toggle("hidden", historyEntries.length === 0);
    historyBody.innerHTML = historyEntries
      .map((entry, idx) => {
        const method = String(entry.method || "payment")
          .replace(/_/g, " ")
          .toUpperCase();
        return `
          <tr>
            <td class="col-num">${idx + 1}</td>
            <td>${escapeFeedbackHtml(formatReceiptShortDate(entry.paidAt))}</td>
            <td class="col-method">${escapeFeedbackHtml(method)}</td>
            <td class="col-ref">${escapeFeedbackHtml(entry.referenceId || "—")}</td>
            <td class="is-right col-amount">${escapeFeedbackHtml(formatReceiptInr(entry.amount))}</td>
          </tr>
        `;
      })
      .join("");
  }

  currentReceiptText = [
    "RADHA RANI STUDIO - PAYMENT RECEIPT",
    `Receipt No: ${shortCode} (Ref: ${receiptId})`,
    `Customer: ${userName} (${userEmail} | ${userPhone})`,
    `Package: ${resolvedPackageName}`,
    `Event ${scheduleLines.length > 1 ? "dates" : "date"}: ${scheduleLines.join(", ")}`,
    `Event venue: ${venueDetails}`,
    `Total booking price: ${formatReceiptInr(packageTotal)}`,
    `Amount received: ${formatReceiptInr(paidAmount)}`,
    `Remaining balance: ${formatReceiptInr(balanceDue)}`,
    `Payment status: ${paymentStatus}`,
    `Receipt issued: ${issuedAt}`,
    "Contact: +91 7458006822 | radharanistudio2026@gmail.com | https://radharanistudio.in",
  ].join("\n");

  const emailFeedback = document.getElementById("receipt-email-feedback");
  if (emailFeedback) {
    let deliveryMessage = "";
    if (receiptEmail?.sent) {
      deliveryMessage = `A PDF receipt has been emailed to ${receiptEmail.email || userEmail}.`;
    } else if (receiptEmail?.reason === "no_customer_email") {
      deliveryMessage =
        "No email address is recorded for this account. You can still download or share the PDF.";
    } else if (receiptEmail && !receiptEmail.sent) {
      deliveryMessage =
        "Payment is confirmed. Email delivery could not be completed; please download or share the PDF, or contact the studio.";
    } else {
      deliveryMessage =
        "A PDF receipt will be emailed to your registered address when email delivery is configured.";
    }
    if (receiptWhatsapp?.sent) {
      deliveryMessage += " A copy has also been sent to your WhatsApp.";
    }
    emailFeedback.textContent = deliveryMessage;
  }

  if (receiptOverlay) {
    if (!document.getElementById("rrs-receipt-scale-style")) {
      const styleEl = document.createElement("style");
      styleEl.id = "rrs-receipt-scale-style";
      styleEl.textContent = `
        #booking-receipt-overlay .receipt-brand img,
        #booking-receipt-overlay .receipt-header img,
        #booking-receipt-overlay img[alt*="logo" i] {
          width: 69px !important;
          height: 69px !important;
          max-width: 69px !important;
          max-height: 69px !important;
          flex: 0 0 69px !important;
          object-fit: contain !important;
        }
        #booking-receipt-overlay .receipt-signature-block {
          flex: 0 0 220px !important;
        }
        #booking-receipt-overlay .receipt-signature-img {
          display: block !important;
          width: 142px !important;
          max-width: 100% !important;
          height: auto !important;
          max-height: 54px !important;
          object-fit: contain !important;
        }
      `;
      document.head.appendChild(styleEl);
    }

    const modalLogo = receiptOverlay.querySelector(
      '.receipt-brand img, .receipt-header img, img[alt*="logo" i]',
    );
    if (modalLogo) {
      modalLogo.style.setProperty("width", "69px", "important");
      modalLogo.style.setProperty("height", "69px", "important");
      modalLogo.style.setProperty("flex", "0 0 69px", "important");
      modalLogo.style.setProperty("object-fit", "contain", "important");
    }

    const sigBlock = receiptOverlay.querySelector(".receipt-signature-block");
    if (sigBlock) {
      sigBlock.style.setProperty("flex", "0 0 220px", "important");
      let sigImg = sigBlock.querySelector(".receipt-signature-img");
      if (!sigImg) {
        sigImg = document.createElement("img");
        sigImg.className = "receipt-signature-img";
        sigImg.alt = "Authorized Signature";
        sigBlock.prepend(sigImg);
      }
      const sigFallbacks = [
        "images/signature - Edited.png?v=2",
        "https://radharanistudio.in/images/signature%20-%20Edited.png?v=2",
        "https://media.radharanistudio.in/images/signature%20-%20Edited.png?v=2",
      ];
      let sigAttempt = 0;
      sigImg.style.setProperty("display", "block", "important");
      sigImg.style.setProperty("width", "142px", "important");
      sigImg.style.setProperty("max-width", "100%", "important");
      sigImg.style.setProperty("height", "auto", "important");
      sigImg.style.setProperty("max-height", "54px", "important");
      sigImg.style.setProperty("object-fit", "contain", "important");
      sigImg.onerror = () => {
        sigAttempt += 1;
        if (sigAttempt < sigFallbacks.length) {
          sigImg.src = sigFallbacks[sigAttempt];
        } else {
          sigImg.style.display = "none";
        }
      };
      sigImg.src = sigFallbacks[0];
    }

    receiptOverlay.classList.remove("hidden");
    receiptOverlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    document.getElementById("booking-receipt-print")?.focus();
  }
}
function closeBookingReceipt() {
  receiptOverlay?.classList.add("hidden");
  receiptOverlay?.setAttribute("aria-hidden", "true");
  if (
    eventDateOverlay?.classList.contains("hidden") &&
    modal?.classList.contains("hidden") &&
    overlay?.classList.contains("hidden") &&
    authSuccessOverlay?.classList.contains("hidden")
  ) {
    document.body.classList.remove("no-scroll");
  }
}

document
  .getElementById("booking-receipt-close")
  ?.addEventListener("click", closeBookingReceipt);
receiptOverlay?.addEventListener("click", (event) => {
  if (event.target === receiptOverlay) closeBookingReceipt();
});
document
  .getElementById("booking-receipt-print")
  ?.addEventListener("click", async () => {
    const feedback = document.getElementById("receipt-share-feedback");
    const printButton = document.getElementById("booking-receipt-print");
    const printWin = window.open("", "_blank");
    if (printWin) {
      printWin.document.title = "Loading Receipt…";
      printWin.document.body.innerHTML =
        '<p style="font-family:sans-serif;padding:24px;color:#312418;">Loading official PDF receipt…</p>';
    }
    try {
      if (printButton) printButton.disabled = true;
      if (feedback)
        feedback.textContent = "Opening official PDF receipt for printing…";
      const blob = await getCurrentReceiptPdf();
      const url = URL.createObjectURL(blob);
      if (printWin && !printWin.closed) {
        printWin.location.replace(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        if (feedback) feedback.textContent = "";
      } else {
        URL.revokeObjectURL(url);
        downloadReceiptBlob(blob);
        if (feedback)
          feedback.textContent =
            "Pop-up blocked — your official PDF receipt was downloaded for printing.";
      }
    } catch (error) {
      console.warn("Falling back to browser print:", error);
      if (printWin && !printWin.closed) printWin.close();
      window.print();
    } finally {
      if (printButton) printButton.disabled = false;
    }
  });
document
  .getElementById("booking-receipt-share")
  ?.addEventListener("click", async () => {
    const feedback = document.getElementById("receipt-share-feedback");
    const shareButton = document.getElementById("booking-receipt-share");
    try {
      if (feedback) feedback.textContent = "Preparing your PDF receipt…";
      if (shareButton) shareButton.disabled = true;
      const blob = await getCurrentReceiptPdf();
      const fileName = `Radha-Rani-Studio-Receipt-${String(currentReceiptBookingId).slice(-12)}.pdf`;

      if (typeof File !== "undefined") {
        const file = new File([blob], fileName, { type: "application/pdf" });
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({
              title: "Radha Rani Studio - Payment Receipt",
              text: "Thank you for choosing Radha Rani Studio. Please find your payment receipt attached.",
              files: [file],
            });
            if (feedback) feedback.textContent = "Your PDF receipt was shared.";
            return;
          } catch (shareError) {
            if (shareError?.name === "AbortError") return;
          }
        }
      }

      downloadReceiptBlob(blob);
      if (feedback)
        feedback.textContent =
          "Your PDF receipt has been downloaded. You can now attach it in WhatsApp, Gmail or another app.";
    } catch (error) {
      if (error?.name !== "AbortError" && feedback)
        feedback.textContent =
          error.message ||
          "Unable to share the PDF. Please use Print / Save PDF instead.";
    } finally {
      if (shareButton) shareButton.disabled = false;
    }
  });

document
  .getElementById("booking-receipt-download")
  ?.addEventListener("click", async () => {
    const feedback = document.getElementById("receipt-share-feedback");
    const downloadButton = document.getElementById("booking-receipt-download");
    try {
      if (downloadButton) downloadButton.disabled = true;
      const blob = await getCurrentReceiptPdf();
      downloadReceiptBlob(blob);
      if (feedback)
        feedback.textContent = "Your PDF receipt has been downloaded.";
    } catch (error) {
      if (feedback)
        feedback.textContent =
          error.message || "Unable to download the PDF receipt.";
    } finally {
      if (downloadButton) downloadButton.disabled = false;
    }
  });
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    receiptOverlay &&
    !receiptOverlay.classList.contains("hidden")
  )
    closeBookingReceipt();
});

function setBookingButtonBusy(button, busy) {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent.trim();
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "Please wait...";
  } else {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }
}

tariffWrapper?.addEventListener("click", async (e) => {
  const btn = e.target.closest(".booking-btn");
  if (!btn || !tariffWrapper.contains(btn)) return;
  e.preventDefault();
  e.stopPropagation();
  setBookingFeedback("");

  const token = localStorage.getItem("token");
  if (!token) {
    setAuthFeedback(
      loginFeedback,
      "Please log in to continue with your booking. After signing in, select your package again.",
      "error",
    );
    switchAuthForm(false);
    openModal();
    document.getElementById("email")?.focus();
    return;
  }

  let selectedPackage;
  setBookingButtonBusy(btn, true);
  try {
    const packages = await loadAvailablePackages();
    selectedPackage = packages.find((pkg) => pkg._id === btn.dataset.packageId);
    if (!selectedPackage) {
      throw new Error(
        "We couldn't find the selected package. Please refresh the page and try again.",
      );
    }
  } catch (err) {
    setBookingFeedback(err.message, "error");
    setBookingButtonBusy(btn, false);
    return;
  }
  setBookingButtonBusy(btn, false);

  const maxDatesAllowed = getMaxDatesForPackage(selectedPackage);
  const eventDate = await selectEventDate(maxDatesAllowed);
  if (!eventDate) return;

  const eventLocationWithPolicy = await collectEventLocation(selectedPackage);

  if (!eventLocationWithPolicy) return;

  const {
    advancePolicyAccepted,
    paymentChoice,
    cloudPlan,
    cloudRetentionDays,
    ...eventLocation
  } = eventLocationWithPolicy;
  setBookingButtonBusy(btn, true);
  setBookingFeedback("Preparing your booking. Please wait...", "info");
  let razorpayOpened = false;

  try {
    const activePackageId = selectedPackage._id;
    const orderResponse = await fetch(
      `${BOOKING_API_BASE}/create-order/${activePackageId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          eventDate,
          eventDateKeys: lastResolvedSchedule.map((d) => d.dateKey),
          eventSchedule: lastResolvedSchedule,
          eventLocation,
          cloudPlan,
          cloudRetentionDays,
          advancePolicyAccepted,
          paymentChoice,
        }),
      },
    );

    const orderData = await orderResponse.json().catch(() => ({}));
    if (!orderResponse.ok) {
      if (orderResponse.status === 401 || orderResponse.status === 403) {
        localStorage.removeItem("token");
        localStorage.removeItem("userRole");
        localStorage.removeItem("userName");
        localStorage.removeItem("userEmail");
        localStorage.removeItem("userPhone");
        renderAccountNavigation();
        setAuthFeedback(
          loginFeedback,
          "Your session may have expired. Please log in again to continue booking.",
          "error",
        );
        switchAuthForm(false);
        openModal();
        return;
      }
      throw new Error(
        orderData.message ||
          "We couldn't start your booking. Please try again.",
      );
    }

    const amountDueNow = Number(
      orderData.payment?.amountDueNow ?? orderData.order.amount / 100,
    );
    const travelSummary =
      Number(orderData.payment?.travelCharge || 0) > 0
        ? ` (includes ${formatInr(orderData.payment.travelCharge)} travel cost)`
        : "";
    const paymentChoiceLabel =
      paymentChoice === "full" ? "Full booking payment" : "10% booking advance";
    setBookingFeedback(
      `${paymentChoiceLabel}: ${formatInr(amountDueNow)}${travelSummary}. Complete payment within ${orderData.payment?.holdMinutes || 30} minutes to reserve this date.`,
      "info",
    );

    const options = {
      key: orderData.key_id,
      amount: orderData.order.amount,
      currency: orderData.order.currency,
      name: "Radha Rani Studio",
      description: `${paymentChoice === "full" ? "Full booking payment" : "10% booking advance"} for ${selectedPackage.name}`,
      image: "images/favicon-transparent.png",
      order_id: orderData.order.id,
      handler: async function (response) {
        setBookingFeedback(
          "Payment received. Verifying your payment securely...",
          "info",
        );
        try {
          const verifyResponse = await fetch(`${BOOKING_API_BASE}/verify`, {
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
          });

          const verifyData = await verifyResponse.json().catch(() => ({}));
          if (verifyResponse.ok) {
            const verifiedBooking =
              verifyData?.booking || orderData?.booking || {};
            setBookingFeedback(
              verifiedBooking?.balanceDue <= 0
                ? "Full payment verified successfully. Your receipt is ready to view, print, or share."
                : "10% booking advance verified successfully. Your receipt is ready to view, print, or share.",
              "success",
            );
            showBookingReceipt({
              booking: verifiedBooking,
              packageName: selectedPackage.name,
              eventDate,
              amountPaise: orderData?.order?.amount,
              paymentId: response.razorpay_payment_id,
              receiptEmail: verifyData?.receiptEmail,
              receiptWhatsapp: verifyData?.receiptWhatsapp,
            });
          } else {
            setBookingFeedback(
              verifyData?.message ||
                "We couldn't verify your payment. Please contact Radha Rani Studio before attempting another payment.",
              "error",
            );
          }
        } catch (err) {
          console.error("Verification Error:", err);
          setBookingFeedback(
            "We couldn't verify your payment right now. Please contact Radha Rani Studio before attempting another payment.",
            "error",
          );
        } finally {
          setBookingButtonBusy(btn, false);
        }
      },
      modal: {
        ondismiss: function () {
          setBookingFeedback(
            `The payment window was closed. No advance was verified. This temporary date hold will expire automatically within ${orderData.payment?.holdMinutes || 30} minutes.`,
            "info",
          );
          setBookingButtonBusy(btn, false);
        },
      },
      prefill: {
        name: localStorage.getItem("userName") || "",
        email: localStorage.getItem("userEmail") || "",
      },
      theme: {
        color: "#312418",
      },
    };

    const rzpWindow = new Razorpay(options);
    razorpayOpened = true;
    rzpWindow.open();
  } catch (err) {
    console.error("Checkout error flow capture:", err);
    setBookingFeedback(
      err.message ||
        "We couldn't start your booking. Please check your connection and try again.",
      "error",
    );
  } finally {
    if (!razorpayOpened) setBookingButtonBusy(btn, false);
  }
});

document.querySelectorAll(".toggle-password").forEach((button) => {
  button.addEventListener("click", () => {
    const targetId = button.dataset.target;
    const passwordInput = document.getElementById(targetId);

    if (!passwordInput) return;

    const isPasswordHidden = passwordInput.type === "password";

    // Toggle password visibility
    passwordInput.type = isPasswordHidden ? "text" : "password";

    // Update the eye icon
    const eyeIcon = button.querySelector("i");

    if (eyeIcon) {
      eyeIcon.classList.toggle("fa-eye", !isPasswordHidden);
      eyeIcon.classList.toggle("fa-eye-slash", isPasswordHidden);
    }

    // Update accessibility state
    button.setAttribute("aria-pressed", String(isPasswordHidden));
    button.setAttribute(
      "aria-label",
      isPasswordHidden ? "Hide password" : "Show password",
    );
  });
});

function parsePrefillDateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const isoCandidate = String(params.get("date") || "").trim();
  const dmyCandidate = String(params.get("eventDate") || "").trim();

  let yyyy;
  let mm;
  let dd;

  if (/^\d{4}-\d{2}-\d{2}$/.test(isoCandidate)) {
    [yyyy, mm, dd] = isoCandidate.split("-");
  } else if (/^\d{2}-\d{2}-\d{4}$/.test(dmyCandidate)) {
    [dd, mm, yyyy] = dmyCandidate.split("-");
  } else {
    return null;
  }

  const parsed = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  parsed.setHours(0, 0, 0, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== Number(yyyy) ||
    parsed.getMonth() !== Number(mm) - 1 ||
    parsed.getDate() !== Number(dd)
  ) {
    return null;
  }

  if (parsed < calendarToday) return null;
  return parsed;
}

function applyWhatsAppPrefillDate() {
  const targetDate = parsePrefillDateFromUrl();
  if (!targetDate) return;

  const prefillKey = dateToISO(targetDate);
  prefilledEventDate = targetDate;
  calendarSelectedDate = new Date(targetDate.getTime());
  calendarViewDate = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    1,
  );

  selectedEventSchedule = [
    {
      dateKey: prefillKey,
      dateObj: new Date(targetDate.getTime()),
      eventLabel: eventCeremonySelect?.value || "Wedding",
    },
  ];

  updateSelectedDateLabel();
  renderSelectedDatesList();
  renderEventCalendar();

  const formatted = targetDate.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  setBookingFeedback(
    `Event date ${formatted} from your WhatsApp check is pre-selected. Click a package's Book Now button to continue.`,
    "info",
  );
}

applyWhatsAppPrefillDate();
loadAvailablePackages().catch((error) => {
  console.error("Unable to render homepage packages:", error);
  const wrapper = document.querySelector(".tariff_wrapper");
  if (wrapper) {
    wrapper.innerHTML =
      '<p class="package-load-message">We could not load packages right now. Please refresh the page or contact the studio.</p>';
  }
});
