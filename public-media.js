const PHOTO_EXTS = new Set(["jpg", "jpeg", "png", "webp", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v"]);

function getExt(key) {
  const parts = key.split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function stripExt(key) {
  return key.replace(/\.[^/.]+$/, "");
}

function formatLabel(raw) {
  return decodeURIComponent(String(raw || ""))
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function encodeKeyPath(key) {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

async function listAllObjects(bucket, prefix) {
  const objects = [];
  let cursor;
  let truncated = true;

  while (truncated) {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    objects.push(...(page.objects || []));
    truncated = Boolean(page.truncated);
    cursor = page.cursor;
  }
  return objects;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "videos" ? "videos" : "photos";

  const bucket = env.STUDIO_MEDIA;
  const publicBase = String(
    env.R2_PUBLIC_URL || "https://media.radharanistudio.in",
  )
    .trim()
    .replace(/\/+$/, "");

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=120, s-maxage=300",
  };

  if (!bucket) {
    return new Response(
      JSON.stringify({
        status: "fail",
        message:
          "Cloudflare R2 binding STUDIO_MEDIA is not configured in Cloudflare Pages settings.",
      }),
      { status: 503, headers },
    );
  }

  try {
    const prefix = type === "videos" ? "videos/" : "photos/";
    const objects = await listAllObjects(bucket, prefix);

    // Pair optional thumbnail images (e.g. film1.webp alongside film1.mp4)
    const posterMap = new Map();
    if (type === "videos") {
      objects.forEach((obj) => {
        const ext = getExt(obj.key);
        if (PHOTO_EXTS.has(ext)) {
          posterMap.set(
            stripExt(obj.key).toLowerCase(),
            `${publicBase}/${encodeKeyPath(obj.key)}`,
          );
        }
      });
    }

    const allowedExts = type === "videos" ? VIDEO_EXTS : PHOTO_EXTS;
    const categorySet = new Set();

    const items = objects
      .filter((obj) => {
        if (!obj.key || obj.key.endsWith("/")) return false;
        return allowedExts.has(getExt(obj.key));
      })
      .map((obj) => {
        const relative = obj.key.slice(prefix.length);
        const segments = relative.split("/").filter(Boolean);
        const fileName = segments[segments.length - 1] || obj.key;
        const rawCategory =
          segments.length > 1
            ? segments[0]
            : type === "videos"
              ? "Wedding Films"
              : "Highlights";
        const category = formatLabel(rawCategory);
        categorySet.add(category);

        const baseNoExt = stripExt(obj.key).toLowerCase();
        return {
          key: obj.key,
          title: formatLabel(stripExt(fileName)),
          category,
          url: `${publicBase}/${encodeKeyPath(obj.key)}`,
          posterUrl: type === "videos" ? posterMap.get(baseNoExt) || "" : "",
          size: obj.size || 0,
          uploadedAt: obj.uploaded
            ? new Date(obj.uploaded).toISOString()
            : null,
        };
      })
      .sort((a, b) => {
        const timeA = a.uploadedAt ? Date.parse(a.uploadedAt) : 0;
        const timeB = b.uploadedAt ? Date.parse(b.uploadedAt) : 0;
        return timeB - timeA;
      });

    return new Response(
      JSON.stringify({
        status: "success",
        type,
        count: items.length,
        categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
        items,
      }),
      { status: 200, headers },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Unable to load media from Cloudflare R2 right now.",
      }),
      { status: 500, headers },
    );
  }
}
