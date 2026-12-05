(() => {
  window.downloadGuestQrPng = async function (guestUrl, label = "Wedding") {
    if (!window.QRCode || typeof window.QRCode.toCanvas !== "function") {
      throw new Error("QR generation library is not loaded.");
    }

    if (!guestUrl) {
      throw new Error("Guest gallery URL is missing.");
    }

    const canvas = document.createElement("canvas");

    await window.QRCode.toCanvas(canvas, guestUrl, {
      width: 1200,
      margin: 4,
      errorCorrectionLevel: "H",
      color: {
        dark: "#21170f",
        light: "#ffffff",
      },
    });

    // Add the existing Radha Rani Studio favicon in the centre.
    const logo = new Image();

    // Required when drawing an external image onto a canvas.
    logo.crossOrigin = "anonymous";

    logo.src =
      "https://media.radharanistudio.in/images/favicon-transparent.png";

    try {
      await new Promise((resolve, reject) => {
        logo.onload = resolve;
        logo.onerror = reject;
      });

      const ctx = canvas.getContext("2d");
      const center = canvas.width / 2;

      const backgroundSize = canvas.width * 0.23;
      const logoSize = canvas.width * 0.17;

      // White background protects QR readability.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(
        center - backgroundSize / 2,
        center - backgroundSize / 2,
        backgroundSize,
        backgroundSize,
      );

      ctx.drawImage(
        logo,
        center - logoSize / 2,
        center - logoSize / 2,
        logoSize,
        logoSize,
      );
    } catch (error) {
      console.warn(
        "Studio logo could not be loaded. Generating QR without logo.",
        error,
      );
    }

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
