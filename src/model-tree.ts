import type * as FRAGS from "@thatopen/fragments";
import { categoryFamily, categoryLabel, decodeIfcString, formatElevation, prettyIfcCode } from "./labels";
import type { ModelIdMap, Viewer } from "./viewer";

/** Visibility settings of the tree, as stored in a project file. */
export interface TreeState {
  hiddenModels: string[];
  hiddenStoreys: string[];
  hiddenCategories: string[];
  /** Elements hidden by hand: modelId -> local ids. */
  hiddenElements: Record<string, number[]>;
}

interface Group {
  key: string;
  label: string;
  sub?: string;
  sort: number;
  visible: boolean;
  ids: Map<string, Set<number>>; // modelId -> localIds
  codes?: Set<string>; // IFC classes behind a category group
}

// Categories that usually clutter the view; they start switched off.
const HIDDEN_BY_DEFAULT = new Set(["IFCSPACE", "IFCOPENINGELEMENT", "IFCVIRTUALELEMENT"]);

function addIds(group: Group, modelId: string, ids: Iterable<number>) {
  let set = group.ids.get(modelId);
  if (!set) group.ids.set(modelId, (set = new Set()));
  for (const id of ids) set.add(id);
}

function countIds(group: Group) {
  let n = 0;
  for (const set of group.ids.values()) n += set.size;
  return n;
}

function collectLocalIds(node: FRAGS.SpatialTreeItem, out: Set<number>) {
  if (node.localId !== null && node.localId !== undefined) out.add(node.localId);
  for (const child of node.children ?? []) collectLocalIds(child, out);
}

// In the spatial tree a category node (category set, localId null) groups the
// instance nodes (localId set) of that class, e.g. IFCBUILDINGSTOREY -> [storey 1, storey 2].
function findStoreys(node: FRAGS.SpatialTreeItem, out: FRAGS.SpatialTreeItem[], inStoreyGroup = false) {
  const isStoreyCategory = node.category === "IFCBUILDINGSTOREY";
  const hasId = node.localId !== null && node.localId !== undefined;
  if (hasId && (inStoreyGroup || isStoreyCategory)) {
    out.push(node);
    return;
  }
  for (const child of node.children ?? []) findStoreys(child, out, isStoreyCategory && !hasId);
}

function attrValue(item: FRAGS.ItemData | undefined, name: string): unknown {
  const attr = item?.[name];
  if (attr && !Array.isArray(attr)) return attr.value;
  return undefined;
}

/**
 * Keeps the model / storey / category lists and turns their checkboxes into
 * element visibility. An element is shown only if its model, its storey and
 * its category are all switched on and it was not hidden by hand.
 */
export class ModelTree {
  private storeys = new Map<string, Group>();
  private categories = new Map<string, Group>();
  private hiddenModels = new Set<string>();
  private manualHidden = new Map<string, Set<number>>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly viewer: Viewer,
    private readonly els: {
      modelsSection: HTMLElement;
      modelList: HTMLElement;
      storeysSection: HTMLElement;
      storeyList: HTMLElement;
      categoriesSection: HTMLElement;
      categoryList: HTMLElement;
      hiddenSection: HTMLElement;
      hiddenCount: HTMLElement;
      empty: HTMLElement;
    },
    private readonly onRemoveModel: (modelId: string) => void,
  ) {}

  /** Reads storeys and categories of a freshly loaded model. */
  async addModel(model: FRAGS.FragmentsModel) {
    const modelId = model.modelId;

    // Storeys: everything below an IfcBuildingStorey in the spatial tree
    // (contained elements and their parts, e.g. stair flights, curtain wall panels).
    const tree = await model.getSpatialStructure();
    const storeyNodes: FRAGS.SpatialTreeItem[] = [];
    findStoreys(tree, storeyNodes);
    const storeyIds = storeyNodes.map((n) => n.localId as number);
    const storeyData = storeyIds.length
      ? await model.getItemsData(storeyIds, { attributesDefault: true })
      : [];
    storeyNodes.forEach((node, i) => {
      const data = storeyData[i];
      const rawName = attrValue(data, "Name");
      const name = rawName ? decodeIfcString(String(rawName)) : `Szint #${node.localId}`;
      const elevation = Number(attrValue(data, "Elevation"));
      const key = name;
      let group = this.storeys.get(key);
      if (!group) {
        group = {
          key,
          label: name,
          sub: formatElevation(Number.isFinite(elevation) ? elevation : null),
          sort: Number.isFinite(elevation) ? elevation : 0,
          visible: true,
          ids: new Map(),
        };
        this.storeys.set(key, group);
      }
      const ids = new Set<number>();
      collectLocalIds(node, ids);
      addIds(group, modelId, ids);
    });

    // Categories: only those that have geometry.
    const cats = [...new Set((await model.getItemsWithGeometryCategories()).filter(Boolean))] as string[];
    if (cats.length) {
      const byCat = await model.getItemsOfCategories(cats.map((c) => new RegExp(`^${c}$`)));
      for (const [cat, ids] of Object.entries(byCat)) {
        if (!ids.length) continue;
        const family = categoryFamily(cat);
        let group = this.categories.get(family);
        if (!group) {
          group = {
            key: family,
            label: categoryLabel(family),
            sort: 0,
            visible: !HIDDEN_BY_DEFAULT.has(family),
            ids: new Map(),
            codes: new Set(),
          };
          this.categories.set(family, group);
        }
        group.codes!.add(cat);
        addIds(group, modelId, ids);
      }
    }

    this.render();
    await this.applyVisibility();
  }

  removeModel(modelId: string) {
    for (const map of [this.storeys, this.categories]) {
      for (const [key, group] of map) {
        group.ids.delete(modelId);
        if (group.ids.size === 0) map.delete(key);
      }
    }
    this.hiddenModels.delete(modelId);
    this.manualHidden.delete(modelId);
    this.render();
  }

  getState(): TreeState {
    const hidden = (map: Map<string, Group>) => [...map.values()].filter((g) => !g.visible).map((g) => g.key);
    const hiddenElements: Record<string, number[]> = {};
    for (const [modelId, ids] of this.manualHidden) if (ids.size) hiddenElements[modelId] = [...ids];
    return {
      hiddenModels: [...this.hiddenModels],
      hiddenStoreys: hidden(this.storeys),
      hiddenCategories: hidden(this.categories),
      hiddenElements,
    };
  }

  setState(state: TreeState) {
    const storeys = new Set(state.hiddenStoreys);
    const categories = new Set(state.hiddenCategories);
    for (const g of this.storeys.values()) g.visible = !storeys.has(g.key);
    for (const g of this.categories.values()) g.visible = !categories.has(g.key);
    this.hiddenModels = new Set(state.hiddenModels.filter((id) => this.viewer.fragments.list.has(id)));
    this.manualHidden.clear();
    for (const [modelId, ids] of Object.entries(state.hiddenElements)) {
      if (this.viewer.fragments.list.has(modelId) && ids.length) this.manualHidden.set(modelId, new Set(ids));
    }
    this.render();
    return this.applyVisibility();
  }

  hideItems(items: ModelIdMap) {
    for (const [modelId, ids] of Object.entries(items)) {
      let set = this.manualHidden.get(modelId);
      if (!set) this.manualHidden.set(modelId, (set = new Set()));
      for (const id of ids) set.add(id);
    }
    this.renderHiddenCount();
    return this.applyVisibility();
  }

  unhideAll() {
    this.manualHidden.clear();
    this.renderHiddenCount();
    return this.applyVisibility();
  }

  /** Shows only the given storey or category group. */
  private isolate(kind: "storeys" | "categories", key: string) {
    const map = kind === "storeys" ? this.storeys : this.categories;
    for (const group of map.values()) group.visible = group.key === key;
    this.render();
    void this.applyVisibility();
  }

  setAll(kind: "storeys" | "categories", visible: boolean) {
    const map = kind === "storeys" ? this.storeys : this.categories;
    for (const group of map.values()) group.visible = visible;
    this.render();
    void this.applyVisibility();
  }

  /** Re-applies visibility to every model. Calls are queued so they never overlap. */
  applyVisibility(): Promise<void> {
    this.queue = this.queue.then(() => this.doApplyVisibility()).catch((e) => console.error(e));
    return this.queue;
  }

  private async doApplyVisibility() {
    for (const [modelId, model] of this.viewer.fragments.list) {
      if (this.hiddenModels.has(modelId)) {
        await model.setVisible(undefined, false);
        continue;
      }
      const hidden = new Set<number>();
      for (const map of [this.storeys, this.categories]) {
        for (const group of map.values()) {
          if (group.visible) continue;
          group.ids.get(modelId)?.forEach((id) => hidden.add(id));
        }
      }
      this.manualHidden.get(modelId)?.forEach((id) => hidden.add(id));
      await model.setVisible(undefined, true);
      if (hidden.size) await model.setVisible([...hidden], false);
    }
    await this.viewer.fragments.core.update(true);
  }

  render() {
    const models = [...this.viewer.fragments.list.keys()];
    const has = models.length > 0;
    this.els.empty.hidden = has;
    this.els.modelsSection.hidden = !has;
    this.els.storeysSection.hidden = this.storeys.size === 0;
    this.els.categoriesSection.hidden = this.categories.size === 0;

    // Models
    this.els.modelList.replaceChildren(
      ...models.map((modelId) => {
        const li = this.row(modelId, "", !this.hiddenModels.has(modelId), (checked) => {
          if (checked) this.hiddenModels.delete(modelId);
          else this.hiddenModels.add(modelId);
          void this.applyVisibility();
        });
        const remove = document.createElement("button");
        remove.className = "row-action owner-only";
        remove.title = "Modell bezárása";
        remove.textContent = "✕";
        remove.addEventListener("click", () => this.onRemoveModel(modelId));
        li.append(remove);
        return li;
      }),
    );

    // Storeys, highest first (like a section through the building)
    const storeys = [...this.storeys.values()].sort((a, b) => b.sort - a.sort);
    this.els.storeyList.replaceChildren(
      ...storeys.map((g) => this.groupRow("storeys", g, g.sub ?? "")),
    );

    // Categories, alphabetical by Hungarian label
    const cats = [...this.categories.values()].sort((a, b) => a.label.localeCompare(b.label, "hu"));
    this.els.categoryList.replaceChildren(
      ...cats.map((g) => this.groupRow("categories", g, String(countIds(g)))),
    );
    this.renderHiddenCount();
  }

  private renderHiddenCount() {
    let n = 0;
    for (const set of this.manualHidden.values()) n += set.size;
    this.els.hiddenSection.hidden = n === 0;
    this.els.hiddenCount.textContent = String(n);
  }

  private groupRow(kind: "storeys" | "categories", group: Group, meta: string) {
    const li = this.row(group.label, meta, group.visible, (checked) => {
      group.visible = checked;
      void this.applyVisibility();
    });
    if (kind === "categories") li.title = [...(group.codes ?? [group.key])].map(prettyIfcCode).join(", ");
    const only = document.createElement("button");
    only.className = "row-action";
    only.title = "Csak ezt mutasd";
    only.textContent = "◎";
    only.addEventListener("click", () => this.isolate(kind, group.key));
    li.append(only);
    return li;
  }

  private row(label: string, meta: string, checked: boolean, onChange: (checked: boolean) => void) {
    const li = document.createElement("li");
    const lab = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = checked;
    box.addEventListener("change", () => onChange(box.checked));
    const text = document.createElement("span");
    text.className = "row-label";
    text.textContent = label;
    lab.append(box, text);
    if (meta) {
      const m = document.createElement("span");
      m.className = "row-meta";
      m.textContent = meta;
      lab.append(m);
    }
    li.append(lab);
    return li;
  }
}
