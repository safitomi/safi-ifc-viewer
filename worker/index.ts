/**
 * SAFI IFC viewer – sharing API (Cloudflare Worker + R2).
 *
 * Static files (the viewer itself) are served by Workers Static Assets; this
 * Worker only answers /api/*. A share is a "shared view package" built in the
 * owner's browser: the models in display format (fragments) plus the view
 * state. IFC files are never uploaded.
 *
 *   POST   /api/shares            (owner)  create a share, body = package bytes
 *   GET    /api/shares            (owner)  list shares
 *   DELETE /api/shares/:id        (owner)  revoke a share
 *   GET    /api/shares/:id/info   (public) title, password needed, expiry
 *   GET    /api/shares/:id        (public) package bytes (password header if set)
 */

export interface Env {
  SHARES: R2Bucket;
  ASSETS: Fetcher;
  SHARE_ADMIN_KEY?: string;
}

const MAX_PACKAGE_BYTES = 95 * 1024 * 1024; // Workers Free accepts up to 100 MB request bodies
const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const enc = new TextEncoder();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const error = (status: number, message: string) => json({ error: message }, status);

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

async function safeEqual(a: string, b: string) {
  // Hash first so both sides have the same length, then compare in constant time.
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

async function isOwner(request: Request, env: Env) {
  if (!env.SHARE_ADMIN_KEY) return false; // fail closed until the key is configured
  const header = request.headers.get("Authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7) : "";
  return key.length > 0 && (await safeEqual(key, env.SHARE_ADMIN_KEY));
}

async function hashPassword(password: string, salt: string) {
  return toHex(await sha256(`${salt}:${password}`));
}

const objectKey = (id: string) => `shares/${id}.zip`;

interface ShareMeta {
  title: string;
  createdAt: string;
  expiresAt: string; // "" = never
  salt: string;
  pwHash: string; // "" = no password
}

function readMeta(obj: R2Object): ShareMeta {
  const m = obj.customMetadata ?? {};
  return {
    title: m.title ?? "",
    createdAt: m.createdAt ?? obj.uploaded.toISOString(),
    expiresAt: m.expiresAt ?? "",
    salt: m.salt ?? "",
    pwHash: m.pwHash ?? "",
  };
}

const isExpired = (meta: ShareMeta) => !!meta.expiresAt && Date.parse(meta.expiresAt) < Date.now();

function decodeHeader(request: Request, name: string) {
  const raw = request.headers.get(name);
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

async function createShare(request: Request, env: Env) {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > MAX_PACKAGE_BYTES) return error(413, "A modell túl nagy a megosztáshoz.");
  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return error(400, "Üres csomag.");
  if (body.byteLength > MAX_PACKAGE_BYTES) return error(413, "A modell túl nagy a megosztáshoz.");

  const title = decodeHeader(request, "X-Share-Title").slice(0, 200) || "Megosztott modell";
  const password = decodeHeader(request, "X-Share-Password");
  const days = Math.max(0, Math.min(3650, Number(request.headers.get("X-Share-Expires-Days") ?? "0") || 0));
  const id = randomId();
  const salt = randomId();
  const meta: ShareMeta = {
    title,
    createdAt: new Date().toISOString(),
    expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : "",
    salt,
    pwHash: password ? await hashPassword(password, salt) : "",
  };
  await env.SHARES.put(objectKey(id), body, {
    httpMetadata: { contentType: "application/octet-stream" },
    customMetadata: { ...meta },
  });
  return json({ id, title, expiresAt: meta.expiresAt, hasPassword: !!meta.pwHash }, 201);
}

async function listShares(env: Env) {
  const shares: unknown[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.SHARES.list({ prefix: "shares/", cursor, include: ["customMetadata"] });
    for (const obj of page.objects) {
      const meta = readMeta(obj);
      shares.push({
        id: obj.key.slice("shares/".length, -".zip".length),
        title: meta.title,
        createdAt: meta.createdAt,
        expiresAt: meta.expiresAt,
        expired: isExpired(meta),
        hasPassword: !!meta.pwHash,
        size: obj.size,
      });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  shares.sort((a, b) => String((b as { createdAt: string }).createdAt).localeCompare((a as { createdAt: string }).createdAt));
  return json({ shares });
}

async function shareInfo(id: string, env: Env) {
  const obj = await env.SHARES.head(objectKey(id));
  if (!obj) return error(404, "A link érvénytelen, vagy a megosztást visszavonták.");
  const meta = readMeta(obj);
  if (isExpired(meta)) return error(410, "A link lejárt.");
  return json({ title: meta.title, needsPassword: !!meta.pwHash, expiresAt: meta.expiresAt });
}

async function getShare(request: Request, id: string, env: Env) {
  const head = await env.SHARES.head(objectKey(id));
  if (!head) return error(404, "A link érvénytelen, vagy a megosztást visszavonták.");
  const meta = readMeta(head);
  if (isExpired(meta)) return error(410, "A link lejárt.");
  if (meta.pwHash) {
    const password = decodeHeader(request, "X-Share-Password");
    const ok = password && (await safeEqual(await hashPassword(password, meta.salt), meta.pwHash));
    if (!ok) {
      await new Promise((r) => setTimeout(r, 600)); // slow down guessing
      return error(401, "Hibás jelszó.");
    }
  }
  const obj = await env.SHARES.get(objectKey(id));
  if (!obj) return error(404, "A link érvénytelen, vagy a megosztást visszavonták.");
  return new Response(obj.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(obj.size),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");
    if (!path.startsWith("/api")) return env.ASSETS.fetch(request);

    try {
      if (path === "/api/health") return json({ ok: true });

      if (path === "/api/shares") {
        if (!(await isOwner(request, env))) return error(401, "Hibás megosztási kulcs.");
        if (request.method === "POST") return await createShare(request, env);
        if (request.method === "GET") return await listShares(env);
        return error(405, "Nem támogatott kérés.");
      }

      const match = path.match(/^\/api\/shares\/([^/]+)(\/info)?$/);
      if (match) {
        const [, id, info] = match;
        if (!ID_PATTERN.test(id)) return error(404, "A link érvénytelen.");
        if (info && request.method === "GET") return await shareInfo(id, env);
        if (!info && request.method === "GET") return await getShare(request, id, env);
        if (!info && request.method === "DELETE") {
          if (!(await isOwner(request, env))) return error(401, "Hibás megosztási kulcs.");
          await env.SHARES.delete(objectKey(id));
          return json({ ok: true });
        }
        return error(405, "Nem támogatott kérés.");
      }
      return error(404, "Ismeretlen cím.");
    } catch (err) {
      console.error(err);
      return error(500, "Szerverhiba, próbáld újra később.");
    }
  },
} satisfies ExportedHandler<Env>;
