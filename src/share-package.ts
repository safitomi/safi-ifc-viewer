import { strFromU8, strToU8, unzip, zip, type Unzipped } from "fflate";
import type { CameraState, Selection, Viewer } from "./viewer";
import type { ModelTree, TreeState } from "./model-tree";

/**
 * A shared view package: the models in the viewer's own display format
 * (fragments, never the IFC) plus the view the owner set up: camera, visible
 * storeys and categories, hidden elements and the selected element.
 * It is a ZIP archive with a nezet.json and one .frag file per model.
 */

const FORMAT = "safi-shared-view";
const FORMAT_VERSION = 1;

interface PackageModel {
  id: string;
  path: string;
}

interface PackageManifest {
  format: typeof FORMAT;
  version: number;
  title: string;
  createdAt: string;
  models: PackageModel[];
  camera: CameraState;
  tree: Omit<TreeState, "hiddenElements"> & {
    /** modelId -> IFC GlobalIds */
    hiddenElements: Record<string, string[]>;
  };
  selection: { modelId: string; guid: string } | null;
}

export interface OpenedPackage {
  title: string;
  selection: Selection | null;
}

const zipAsync = (data: Parameters<typeof zip>[0]) =>
  new Promise<Uint8Array>((resolve, reject) => zip(data, (err, out) => (err ? reject(err) : resolve(out))));

const unzipAsync = (data: Uint8Array) =>
  new Promise<Unzipped>((resolve, reject) => unzip(data, (err, out) => (err ? reject(err) : resolve(out))));

async function guidsOf(viewer: Viewer, modelId: string, localIds: number[]) {
  const model = viewer.fragments.list.get(modelId);
  if (!model || !localIds.length) return [];
  return (await model.getGuidsByLocalIds(localIds)).filter((g): g is string => !!g);
}

async function localIdsOf(viewer: Viewer, modelId: string, guids: string[]) {
  const model = viewer.fragments.list.get(modelId);
  if (!model || !guids.length) return [];
  return (await model.getLocalIdsByGuids(guids)).filter((id): id is number => id !== null && id !== undefined);
}

/** Packs everything currently open into a shared view package. Contains no IFC data. */
export async function buildPackage(viewer: Viewer, tree: ModelTree, title: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  const models: PackageModel[] = [];
  let i = 0;
  for (const [modelId, model] of viewer.fragments.list) {
    const path = `modellek/${++i}.frag`;
    // Fragments buffers are already compressed: store them as they are.
    files[path] = [new Uint8Array(await model.getBuffer(false)), { level: 0 }];
    models.push({ id: modelId, path });
  }

  const treeState = tree.getState();
  const hiddenElements: Record<string, string[]> = {};
  for (const [modelId, ids] of Object.entries(treeState.hiddenElements)) {
    hiddenElements[modelId] = await guidsOf(viewer, modelId, ids);
  }

  let selection: PackageManifest["selection"] = null;
  const sel = viewer.selected;
  if (sel) {
    const [guid] = await guidsOf(viewer, sel.modelId, [sel.localId]);
    if (guid) selection = { modelId: sel.modelId, guid };
  }

  const manifest: PackageManifest = {
    format: FORMAT,
    version: FORMAT_VERSION,
    title,
    createdAt: new Date().toISOString(),
    models,
    camera: viewer.getCameraState(),
    tree: { ...treeState, hiddenElements },
    selection,
  };
  files["nezet.json"] = strToU8(JSON.stringify(manifest));
  return zipAsync(files);
}

/** Loads a shared view package into an empty viewer and restores the saved view. */
export async function openPackage(
  bytes: Uint8Array,
  viewer: Viewer,
  tree: ModelTree,
  onModel: (index: number, total: number) => void,
): Promise<OpenedPackage> {
  const entries = await unzipAsync(bytes);
  const json = entries["nezet.json"];
  if (!json) throw new Error("Hibás megosztás: hiányzik a nézet leírása.");
  const manifest = JSON.parse(strFromU8(json)) as PackageManifest;
  if (manifest.format !== FORMAT) throw new Error("Ismeretlen formátum.");
  if (manifest.version > FORMAT_VERSION) throw new Error("Ez a megosztás a nézegető újabb verziójával készült.");

  for (const [i, m] of manifest.models.entries()) {
    const data = entries[m.path];
    if (!data) throw new Error("Hibás megosztás: hiányzik egy modell.");
    onModel(i, manifest.models.length);
    const model = await viewer.loadFragments(data, m.id);
    await tree.addModel(model);
  }

  const hiddenElements: Record<string, number[]> = {};
  for (const [modelId, guids] of Object.entries(manifest.tree?.hiddenElements ?? {})) {
    hiddenElements[modelId] = await localIdsOf(viewer, modelId, guids);
  }
  await tree.setState({
    hiddenModels: manifest.tree?.hiddenModels ?? [],
    hiddenStoreys: manifest.tree?.hiddenStoreys ?? [],
    hiddenCategories: manifest.tree?.hiddenCategories ?? [],
    hiddenElements,
  });
  if (manifest.camera) await viewer.setCameraState(manifest.camera);

  let selection: Selection | null = null;
  if (manifest.selection) {
    const [localId] = await localIdsOf(viewer, manifest.selection.modelId, [manifest.selection.guid]);
    if (localId !== undefined) selection = { modelId: manifest.selection.modelId, localId };
  }
  return { title: manifest.title, selection };
}
