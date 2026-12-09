import {
  ApiError,
  createShare,
  deleteShare,
  fetchShare,
  listShares,
  ownerKey,
  shareInfo,
  shareUrl,
  sharingAvailable,
  type ShareSummary,
} from "./api";
import { buildPackage, openPackage } from "./share-package";
import type { ModelTree } from "./model-tree";
import type { PropertiesPanel } from "./properties";
import type { Viewer } from "./viewer";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface UiDeps {
  viewer: Viewer;
  tree: ModelTree;
  props: PropertiesPanel;
  toast: (message: string, isError?: boolean) => void;
  loading: {
    show: (title: string, sub: string) => void;
    progress: (ratio: number, sub?: string) => void;
    hide: () => void;
  };
  onModelsChanged: () => void;
}

const dateFormat = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "short", day: "numeric" });
const sizeText = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function closeButtons(dialog: HTMLDialogElement) {
  dialog.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((b) => b.addEventListener("click", () => dialog.close()));
}

async function copyText(text: string, input?: HTMLInputElement) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    input?.select();
    return false;
  }
}

// ---------------------------------------------------------------------------
// Owner: create and manage view-only links
// ---------------------------------------------------------------------------

export async function setupOwnerSharing(deps: UiDeps) {
  const shareBtn = $<HTMLButtonElement>("share-btn");
  if (!(await sharingAvailable())) return; // e.g. the GitHub Pages copy has no sharing API
  shareBtn.hidden = false;

  const dialog = $<HTMLDialogElement>("share-dialog");
  const form = $<HTMLFormElement>("share-form");
  const keyRow = $("key-row");
  const keyInput = $<HTMLInputElement>("share-key");
  const titleInput = $<HTMLInputElement>("share-title");
  const passwordInput = $<HTMLInputElement>("share-password");
  const expirySelect = $<HTMLSelectElement>("share-expiry");
  const progress = $("share-progress");
  const progressBar = progress.querySelector<HTMLElement>(".progress-bar")!;
  const result = $("share-result");
  const linkInput = $<HTMLInputElement>("share-link");
  const errorEl = $("share-error");
  const submit = $<HTMLButtonElement>("share-submit");
  closeButtons(dialog);

  const sharesDialog = $<HTMLDialogElement>("shares-dialog");
  const sharesList = $("shares-list");
  closeButtons(sharesDialog);

  const showError = (message: string) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
  };

  shareBtn.addEventListener("click", () => {
    keyRow.hidden = !!ownerKey.get();
    keyInput.value = "";
    titleInput.value = [...deps.viewer.fragments.list.keys()].join(" + ");
    passwordInput.value = "";
    progress.hidden = true;
    result.hidden = true;
    submit.disabled = false;
    showError("");
    dialog.showModal();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = ownerKey.get() || keyInput.value.trim();
    if (!key) {
      keyRow.hidden = false;
      showError("Add meg a megosztási kulcsot.");
      return;
    }
    showError("");
    result.hidden = true;
    submit.disabled = true;
    progress.hidden = false;
    progressBar.style.width = "5%";
    try {
      const title = titleInput.value.trim() || "Megosztott modell";
      const bytes = await buildPackage(deps.viewer, deps.tree, title);
      const { id } = await createShare(
        bytes,
        { title, password: passwordInput.value, expiresDays: Number(expirySelect.value) },
        key,
        (ratio) => (progressBar.style.width = `${Math.round(5 + ratio * 95)}%`),
      );
      ownerKey.set(key);
      keyRow.hidden = true;
      linkInput.value = shareUrl(id);
      result.hidden = false;
      const copied = await copyText(linkInput.value, linkInput);
      deps.toast(copied ? "A link elkészült és a vágólapra került." : "A link elkészült.");
    } catch (err) {
      console.error(err);
      if (err instanceof ApiError && err.status === 401) {
        ownerKey.clear();
        keyRow.hidden = false;
      }
      showError(err instanceof Error ? err.message : "Nem sikerült a megosztás.");
    } finally {
      submit.disabled = false;
      progress.hidden = true;
    }
  });

  $("copy-link").addEventListener("click", async () => {
    const ok = await copyText(linkInput.value, linkInput);
    deps.toast(ok ? "Link a vágólapon." : "Jelöld ki és másold ki a linket.");
  });

  const renderShares = (shares: ShareSummary[], key: string) => {
    if (!shares.length) {
      sharesList.replaceChildren(Object.assign(document.createElement("p"), { className: "muted", textContent: "Még nincs megosztásod." }));
      return;
    }
    sharesList.replaceChildren(
      ...shares.map((s) => {
        const item = document.createElement("div");
        item.className = "share-item" + (s.expired ? " expired" : "");
        const head = document.createElement("div");
        head.className = "share-item-head";
        head.append(Object.assign(document.createElement("span"), { className: "share-item-title", textContent: s.title }));
        if (s.hasPassword) head.append(Object.assign(document.createElement("span"), { title: "Jelszóval védett", textContent: "🔒" }));
        const meta = document.createElement("div");
        meta.className = "share-item-meta";
        const expiry = s.expired ? "lejárt" : s.expiresAt ? `lejár: ${dateFormat.format(new Date(s.expiresAt))}` : "nem jár le";
        meta.textContent = `Létrehozva: ${dateFormat.format(new Date(s.createdAt))} · ${expiry} · ${sizeText(s.size)}`;
        const actions = document.createElement("div");
        actions.className = "share-item-actions";
        const copy = Object.assign(document.createElement("button"), { className: "btn small", textContent: "Link másolása", type: "button" });
        copy.addEventListener("click", async () => deps.toast((await copyText(shareUrl(s.id))) ? "Link a vágólapon." : shareUrl(s.id)));
        const open = Object.assign(document.createElement("a"), { className: "btn small", textContent: "Megnyitás", href: shareUrl(s.id), target: "_blank", rel: "noopener" });
        const revoke = Object.assign(document.createElement("button"), { className: "btn small danger", textContent: "Visszavonás", type: "button" });
        let armed = false;
        revoke.addEventListener("click", async () => {
          if (!armed) {
            armed = true;
            revoke.textContent = "Biztosan? Kattints újra";
            setTimeout(() => {
              armed = false;
              revoke.textContent = "Visszavonás";
            }, 4000);
            return;
          }
          revoke.disabled = true;
          try {
            await deleteShare(s.id, key);
            item.remove();
            deps.toast("A megosztás visszavonva, a link többé nem működik.");
          } catch (err) {
            revoke.disabled = false;
            deps.toast(err instanceof Error ? err.message : "Nem sikerült visszavonni.", true);
          }
        });
        if (!s.expired) actions.append(copy, open);
        actions.append(revoke);
        item.append(head, meta, actions);
        return item;
      }),
    );
  };

  $("my-shares-btn").addEventListener("click", async () => {
    const key = ownerKey.get() || keyInput.value.trim();
    if (!key) {
      keyRow.hidden = false;
      showError("A megosztások megtekintéséhez add meg a megosztási kulcsot.");
      return;
    }
    try {
      const shares = await listShares(key);
      ownerKey.set(key);
      renderShares(shares, key);
      dialog.close();
      sharesDialog.showModal();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        ownerKey.clear();
        keyRow.hidden = false;
      }
      showError(err instanceof Error ? err.message : "Nem sikerült betölteni a megosztásokat.");
    }
  });

  $("forget-key").addEventListener("click", () => {
    ownerKey.clear();
    sharesDialog.close();
    deps.toast("A kulcsot ez a böngésző elfelejtette.");
  });
}

// ---------------------------------------------------------------------------
// Recipient: open a shared, view-only model
// ---------------------------------------------------------------------------

export const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

function askPassword(errorText = "") {
  const dialog = $<HTMLDialogElement>("password-dialog");
  const form = $<HTMLFormElement>("password-form");
  const input = $<HTMLInputElement>("view-password");
  const errorEl = $("password-error");
  errorEl.textContent = errorText;
  errorEl.hidden = !errorText;
  input.value = "";
  return new Promise<string>((resolve) => {
    form.addEventListener(
      "submit",
      (e) => {
        e.preventDefault();
        dialog.close();
        resolve(input.value);
      },
      { once: true },
    );
    dialog.addEventListener("cancel", (e) => e.preventDefault()); // keep it open on Esc
    dialog.showModal();
    input.focus();
  });
}

function showFatal(message: string) {
  const empty = $("left-empty");
  empty.textContent = message;
  const viewportMsg = document.createElement("div");
  viewportMsg.className = "dropzone";
  viewportMsg.innerHTML = `<div class="dropzone-card"><h1></h1><p></p></div>`;
  viewportMsg.querySelector("h1")!.textContent = "A modell nem nyitható meg";
  viewportMsg.querySelector("p")!.textContent = message;
  $("viewport").append(viewportMsg);
}

export async function openSharedView(id: string, deps: UiDeps) {
  const titleEl = $("doc-title");
  let info: Awaited<ReturnType<typeof shareInfo>>;
  try {
    info = await shareInfo(id);
  } catch (err) {
    showFatal(err instanceof Error ? err.message : "A link nem érhető el.");
    return;
  }
  document.title = `${info.title} – SAFI IFC nézegető`;
  titleEl.textContent = info.title;
  titleEl.hidden = false;

  let password = "";
  let bytes: Uint8Array | null = null;
  let errorText = "";
  while (!bytes) {
    if (info.needsPassword) password = await askPassword(errorText);
    deps.loading.show(info.title, "Modell letöltése");
    try {
      bytes = await fetchShare(id, password, (r) => deps.loading.progress(r));
    } catch (err) {
      deps.loading.hide();
      if (err instanceof ApiError && err.status === 401 && info.needsPassword) {
        errorText = "Hibás jelszó, próbáld újra.";
        continue;
      }
      showFatal(err instanceof Error ? err.message : "A modell nem tölthető le.");
      return;
    }
  }

  try {
    deps.loading.show(info.title, "Modell megnyitása");
    const opened = await openPackage(bytes, deps.viewer, deps.tree, (i, total) =>
      deps.loading.progress((i + 1) / total, total > 1 ? `Modell megnyitása (${i + 1}/${total})` : "Modell megnyitása"),
    );
    deps.onModelsChanged();
    if (opened.selection) {
      await deps.viewer.select(opened.selection);
      await deps.props.show(opened.selection);
    }
  } catch (err) {
    console.error(err);
    showFatal(err instanceof Error ? err.message : "A modell nem nyitható meg.");
  } finally {
    deps.loading.hide();
  }
}
