// Client for the sharing API served by the Cloudflare Worker on the same origin.

const API = new URL("api/", document.baseURI).href;
const KEY_STORAGE = "safi-share-key";

export interface ShareSummary {
  id: string;
  title: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  hasPassword: boolean;
  size: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function check(res: Response) {
  if (res.ok) return res;
  let message = `Hiba (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    /* not JSON */
  }
  throw new ApiError(res.status, message);
}

export async function sharingAvailable() {
  try {
    const res = await fetch(API + "health", { cache: "no-store" });
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

export const ownerKey = {
  get: () => localStorage.getItem(KEY_STORAGE) ?? "",
  set: (key: string) => localStorage.setItem(KEY_STORAGE, key),
  clear: () => localStorage.removeItem(KEY_STORAGE),
};

export function shareUrl(id: string) {
  const url = new URL(document.baseURI);
  url.search = `?v=${id}`;
  url.hash = "";
  return url.href;
}

/** Uploads a shared view package. Uses XHR for upload progress. */
export function createShare(
  bytes: Uint8Array,
  options: { title: string; password: string; expiresDays: number },
  key: string,
  onProgress: (ratio: number) => void,
) {
  return new Promise<{ id: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", API + "shares");
    xhr.setRequestHeader("Authorization", `Bearer ${key}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Share-Title", encodeURIComponent(options.title));
    if (options.password) xhr.setRequestHeader("X-Share-Password", encodeURIComponent(options.password));
    xhr.setRequestHeader("X-Share-Expires-Days", String(options.expiresDays));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "Nem sikerült kapcsolódni a szerverhez."));
    xhr.onload = () => {
      let body: { id?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.id) resolve({ id: body.id });
      else reject(new ApiError(xhr.status, body.error ?? `Hiba (${xhr.status})`));
    };
    xhr.send(bytes as unknown as XMLHttpRequestBodyInit);
  });
}

export async function listShares(key: string) {
  const res = await check(await fetch(API + "shares", { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" }));
  return ((await res.json()) as { shares: ShareSummary[] }).shares;
}

export async function deleteShare(id: string, key: string) {
  await check(await fetch(API + `shares/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}` } }));
}

export async function shareInfo(id: string) {
  const res = await check(await fetch(API + `shares/${encodeURIComponent(id)}/info`, { cache: "no-store" }));
  return (await res.json()) as { title: string; needsPassword: boolean; expiresAt: string };
}

export async function fetchShare(id: string, password: string, onProgress: (ratio: number) => void) {
  const headers: Record<string, string> = {};
  if (password) headers["X-Share-Password"] = encodeURIComponent(password);
  const res = await check(await fetch(API + `shares/${encodeURIComponent(id)}`, { headers, cache: "no-store" }));
  const total = Number(res.headers.get("Content-Length") ?? "0");
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const out = new Uint8Array(total);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, offset);
    offset += value.length;
    onProgress(offset / total);
  }
  return offset === total ? out : out.slice(0, offset);
}
