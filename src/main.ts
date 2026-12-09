import "./style.css";
import { Viewer, type Selection } from "./viewer";
import { ModelTree } from "./model-tree";
import { PropertiesPanel } from "./properties";
import { openSharedView, setupOwnerSharing, SHARE_ID_PATTERN, type UiDeps } from "./sharing";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// A link like ?v=<id> opens a shared model in view-only mode.
const sharedId = new URLSearchParams(location.search).get("v");
const viewOnly = !!sharedId && SHARE_ID_PATTERN.test(sharedId);
if (viewOnly) document.body.classList.add("view-only");

const viewportEl = $("viewport");
const dropzone = $("dropzone");
const dropOverlay = $("drop-overlay");
const loading = $("loading");
const loadingTitle = $("loading-title");
const loadingSub = $("loading-sub");
const progressBar = $("progress-bar");
const toast = $("toast");
const fileInput = $<HTMLInputElement>("file-input");
const fitBtn = $<HTMLButtonElement>("fit-btn");
const projBtn = $<HTMLButtonElement>("proj-btn");
const shareBtn = $<HTMLButtonElement>("share-btn");

const viewer = new Viewer(viewportEl);

const tree = new ModelTree(
  viewer,
  {
    modelsSection: $("models-section"),
    modelList: $("model-list"),
    storeysSection: $("storeys-section"),
    storeyList: $("storey-list"),
    categoriesSection: $("categories-section"),
    categoryList: $("category-list"),
    hiddenSection: $("hidden-section"),
    hiddenCount: $("hidden-count"),
    empty: $("left-empty"),
  },
  (modelId) => void removeModel(modelId),
);

const props = new PropertiesPanel(viewer, $("props"), $("props-empty"), {
  onFit: (s) => void viewer.fitTo({ [s.modelId]: new Set([s.localId]) }),
  onHide: (s) => void hideSelection(s),
});

let toastTimer = 0;
function showToast(message: string, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), isError ? 8000 : 3500);
}

const STAGES: Record<string, string> = {
  geometries: "Geometria feldolgozása",
  attributes: "Tulajdonságok beolvasása",
  relations: "Kapcsolatok beolvasása",
  conversion: "Átalakítás megjelenítéshez",
};

function updateUiState() {
  const has = viewer.hasModels;
  dropzone.hidden = has || viewOnly;
  fitBtn.disabled = !has;
  projBtn.disabled = !has;
  shareBtn.disabled = !has;
  projBtn.textContent = viewer.projection === "Orthographic" ? "Párhuzamos" : "Perspektíva";
}

const loadingUi = {
  show(title: string, sub: string) {
    loadingTitle.textContent = title;
    loadingSub.textContent = sub;
    progressBar.style.width = "0%";
    loading.hidden = false;
  },
  progress(ratio: number, sub?: string) {
    progressBar.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
    if (sub) loadingSub.textContent = sub;
  },
  hide() {
    loading.hidden = true;
  },
};

async function openFiles(files: Iterable<File>) {
  if (viewOnly) return;
  const list = [...files].filter((f) => /\.ifc$/i.test(f.name));
  if (!list.length) {
    showToast("Csak .ifc kiterjesztésű fájlokat lehet megnyitni.", true);
    return;
  }
  for (const file of list) {
    loading.hidden = false;
    loadingTitle.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
    loadingSub.textContent = "Fájl beolvasása";
    progressBar.style.width = "0%";
    const started = performance.now();
    try {
      const model = await viewer.loadIfc(file, (ratio, stage) => {
        progressBar.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
        if (stage) loadingSub.textContent = STAGES[stage] ?? stage;
      });
      loadingSub.textContent = "Modellfa felépítése";
      await tree.addModel(model);
      updateUiState();
      await viewer.fitAll();
      const secs = ((performance.now() - started) / 1000).toFixed(1);
      showToast(`Betöltve: ${file.name} (${secs} mp)`);
    } catch (err) {
      console.error(err);
      showToast(`Nem sikerült megnyitni: ${file.name}. Ellenőrizd, hogy érvényes IFC fájl-e.`, true);
    } finally {
      loading.hidden = true;
    }
  }
}

async function removeModel(modelId: string) {
  if (viewer.selected?.modelId === modelId) {
    props.clear();
  }
  tree.removeModel(modelId);
  await viewer.removeModel(modelId);
  tree.render();
  updateUiState();
}

const narrow = window.matchMedia("(max-width: 960px)");

async function selectAt(x: number, y: number) {
  const hit = await viewer.pick(x, y);
  await viewer.select(hit);
  if (hit) {
    await props.show(hit);
    // On phones/tablets the properties panel slides in over the model.
    if (narrow.matches) document.body.classList.add("show-right");
  } else props.clear();
  return hit;
}

async function hideSelection(sel: Selection) {
  await viewer.select(null);
  props.clear();
  await tree.hideItems({ [sel.modelId]: new Set([sel.localId]) });
}

// --- File input & drag and drop -------------------------------------------
fileInput.addEventListener("change", () => {
  if (fileInput.files?.length) void openFiles(fileInput.files);
  fileInput.value = "";
});

let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (viewOnly || !e.dataTransfer?.types.includes("Files")) return;
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (e.dataTransfer?.files.length) void openFiles(e.dataTransfer.files);
});

// --- Picking: a click (not a drag) selects, double click zooms --------------
let down: { x: number; y: number } | null = null;
viewer.canvas.addEventListener("pointerdown", (e) => {
  if (e.button === 0) down = { x: e.clientX, y: e.clientY };
  document.body.classList.remove("show-left", "show-right");
});
viewer.canvas.addEventListener("pointerup", (e) => {
  if (!down || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved < 5 && viewer.hasModels) void selectAt(e.clientX, e.clientY);
});
viewer.canvas.addEventListener("dblclick", async (e) => {
  const hit = await viewer.pick(e.clientX, e.clientY);
  if (hit) await viewer.fitTo({ [hit.modelId]: new Set([hit.localId]) });
});

window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === "Escape") {
    void viewer.select(null);
    props.clear();
  } else if ((e.key === "h" || e.key === "H") && viewer.selected) {
    void hideSelection(viewer.selected);
  }
});

// --- Toolbar ---------------------------------------------------------------
fitBtn.addEventListener("click", () => void viewer.fitAll());
projBtn.addEventListener("click", async () => {
  const current = await viewer.toggleProjection();
  projBtn.textContent = current === "Orthographic" ? "Párhuzamos" : "Perspektíva";
});
$("unhide-btn").addEventListener("click", () => void tree.unhideAll());
document.querySelectorAll<HTMLButtonElement>("[data-all]").forEach((btn) => {
  btn.addEventListener("click", () =>
    tree.setAll(btn.dataset.all as "storeys" | "categories", btn.dataset.value === "1"),
  );
});
const helpDialog = $<HTMLDialogElement>("help-dialog");
$("help-btn").addEventListener("click", () => helpDialog.showModal());
$("toggle-left").addEventListener("click", () => {
  document.body.classList.toggle("show-left");
  document.body.classList.remove("show-right");
});
$("toggle-right").addEventListener("click", () => {
  document.body.classList.toggle("show-right");
  document.body.classList.remove("show-left");
});

// --- Start -------------------------------------------------------------------
await viewer.init();
updateUiState();

const deps: UiDeps = { viewer, tree, props, toast: showToast, loading: loadingUi, onModelsChanged: updateUiState };
if (viewOnly) {
  await openSharedView(sharedId!, deps);
} else {
  void setupOwnerSharing(deps);
}

// Handy for debugging in the browser console.
Object.assign(window, { viewer, tree });
