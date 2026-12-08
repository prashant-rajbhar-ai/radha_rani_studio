(() => {
  const QR_SIZE = 1200;
  const QUIET_ZONE_MODULES = 4;
  const QR_DARK = "#21170f";
  const QR_LIGHT = "#ffffff";
  const LOGO_URL =
    "https://media.radharanistudio.in/images/favicon-transparent.png";

  function roundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function isFinderArea(row, col, size) {
    // Leave the finder patterns and their one-module separators clear.
    const inTop = row <= 7;
    const inBottom = row >= size - 8;
    const inLeft = col <= 7;
    const inRight = col >= size - 8;

    return (inTop && inLeft) || (inTop && inRight) || (inBottom && inLeft);
  }

  function drawFinder(ctx, x, y, moduleSize) {
    const outer = moduleSize * 7;

    // Outer dark rounded square
    ctx.fillStyle = QR_DARK;
    roundedRect(ctx, x, y, outer, outer, moduleSize * 1.6);
    ctx.fill();

    // Inner white rounded square
    ctx.fillStyle = QR_LIGHT;
    roundedRect(
      ctx,
      x + moduleSize,
      y + moduleSize,
      outer - moduleSize * 2,
      outer - moduleSize * 2,
      moduleSize * 1.1,
    );
    ctx.fill();

    // Centre dark rounded square
    ctx.fillStyle = QR_DARK;
    roundedRect(
      ctx,
      x + moduleSize * 2,
      y + moduleSize * 2,
      outer - moduleSize * 4,
      outer - moduleSize * 4,
      moduleSize * 0.8,
    );
    ctx.fill();
  }

  function drawDottedMatrix(canvas, matrix) {
    const ctx = canvas.getContext("2d");
    const size = matrix.size;
    const moduleSize = QR_SIZE / (size + QUIET_ZONE_MODULES * 2);
    const offset = moduleSize * QUIET_ZONE_MODULES;

    // Fuller circular dots with very small gaps
    const dotRadius = moduleSize * 0.5;

    canvas.width = QR_SIZE;
    canvas.height = QR_SIZE;

    ctx.fillStyle = QR_LIGHT;
    ctx.fillRect(0, 0, QR_SIZE, QR_SIZE);

    ctx.fillStyle = QR_DARK;
    ctx.beginPath();

    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        if (isFinderArea(row, col, size)) continue;

        const dark =
          typeof matrix.get === "function"
            ? matrix.get(row, col)
            : Boolean(matrix.data[row * size + col]);

        if (!dark) continue;

        const centerX = offset + (col + 0.5) * moduleSize;
        const centerY = offset + (row + 0.5) * moduleSize;

        ctx.moveTo(centerX + dotRadius, centerY);
        ctx.arc(centerX, centerY, dotRadius, 0, Math.PI * 2);
      }
    }

    ctx.fill();

    drawFinder(ctx, offset, offset, moduleSize);
    drawFinder(ctx, offset + (size - 7) * moduleSize, offset, moduleSize);
    drawFinder(ctx, offset, offset + (size - 7) * moduleSize, moduleSize);
  }

  async function addStudioLogo(canvas) {
    const logo = new Image();
    logo.crossOrigin = "anonymous";
    logo.src = `${LOGO_URL}?v=2`;

    try {
      await logo.decode();

      const ctx = canvas.getContext("2d");
      const center = canvas.width / 2;
      const backingSize = canvas.width * 0.18;
      const logoSize = canvas.width * 0.13;

      // A clean white badge protects the logo from the QR modules beneath it.
      ctx.fillStyle = QR_LIGHT;
      roundedRect(
        ctx,
        center - backingSize / 2,
        center - backingSize / 2,
        backingSize,
        backingSize,
        canvas.width * 0.025,
      );
      ctx.fill();

      ctx.drawImage(
        logo,
        center - logoSize / 2,
        center - logoSize / 2,
        logoSize,
        logoSize,
      );
    } catch (error) {
      // The QR remains usable if the hosted logo is temporarily unavailable.
      console.warn("Studio logo could not be loaded:", error);
    }
  }

  window.downloadGuestQrPng = async function (guestUrl, label = "Wedding") {
    if (!window.QRCode || typeof window.QRCode.create !== "function") {
      throw new Error("QR generation library is not loaded correctly.");
    }

    if (!guestUrl) {
      throw new Error("Guest gallery URL is missing.");
    }

    // Generate the QR matrix directly so its modules can be drawn as dots.
    const qr = window.QRCode.create(guestUrl, {
      errorCorrectionLevel: label === "Homepage" ? "Q" : "M",
    });

    const canvas = document.createElement("canvas");
    drawDottedMatrix(canvas, qr.modules);
    await addStudioLogo(canvas);

    const safeName = String(label)
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "");

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `RRS-${safeName || "Wedding"}-Guest-QR.png`;

    document.body.appendChild(link);
    link.click();
    link.remove();
  };
})();

window.downloadHomepageQrPng = function () {
  return window.downloadGuestQrPng("https://radharanistudio.in/", "Homepage");
};
