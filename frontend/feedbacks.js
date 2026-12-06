"use strict";

const FEEDBACKS_ENDPOINT =
  "https://radha-rani-studio.onrender.com/api/v1/feedbacks";

const feedbackGrid = document.getElementById("all-feedbacks-grid");
const feedbackCount = document.getElementById("feedback-count");
const feedbackError = document.getElementById("feedback-error");

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function createReviewCard(item) {
  const rating = Math.min(5, Math.max(1, Number(item.rating) || 5));

  const stars = Array.from({ length: 5 }, (_, index) =>
    index < rating
      ? '<i class="fa-solid fa-star"></i>'
      : '<i class="fa-regular fa-star"></i>',
  ).join("");

  return `
    <article class="feedback-review-card">

      <div class="feedback-review-stars">
        ${stars}
      </div>

      <p class="feedback-review-quote">
        "${escapeHTML(item.quote)}"
      </p>

      <div class="feedback-review-client">
        <h3>${escapeHTML(item.clientName)}</h3>
        <span>
          ${escapeHTML(item.locationLabel)}
        </span>
      </div>

    </article>
  `;
}

async function loadAllFeedbacks() {
  try {
    const response = await fetch(FEEDBACKS_ENDPOINT);

    if (!response.ok) {
      throw new Error("Unable to load customer feedbacks.");
    }

    const payload = await response.json();
    const feedbacks = payload?.data?.feedbacks || [];

    const total = feedbacks.length;

    document.getElementById("total-reviews").textContent =
      `${total} Customer Reviews`;

    feedbackCount.textContent = `${total} approved feedback${total === 1 ? "" : "s"}`;

    if (!total) {
      feedbackGrid.innerHTML = `
        <div class="feedback-empty">
          No feedbacks are available yet.
        </div>
      `;

      document.getElementById("average-rating").textContent = "0.0";
      return;
    }

    const average =
      feedbacks.reduce(
        (sum, item) => sum + Math.min(5, Math.max(1, Number(item.rating) || 5)),
        0,
      ) / total;

    document.getElementById("average-rating").textContent = average.toFixed(1);

    feedbackGrid.innerHTML = feedbacks.map(createReviewCard).join("");
  } catch (error) {
    console.error("Feedback loading error:", error);

    feedbackGrid.innerHTML = `
      <div class="feedback-empty">
        Unable to load feedbacks. Please try again later.
      </div>
    `;

    feedbackError.textContent = error.message;
  }
}

loadAllFeedbacks();
