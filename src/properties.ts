import type * as FRAGS from "@thatopen/fragments";
import { attributeLabel, categoryLabel, decodeIfcString, formatValue, prettyIfcCode } from "./labels";
import type { Selection, Viewer } from "./viewer";

type Item = FRAGS.ItemData;
type Row = [label: string, value: string];

const DATA_CONFIG: Partial<FRAGS.ItemsDataConfig> = {
  attributesDefault: true,
  relations: {
    IsDefinedBy: { attributes: true, relations: true },
    DefinesOccurrence: { attributes: false, relations: false },
    ObjectTypeOf: { attributes: false, relations: false },
    HasAssociations: { attributes: true, relations: true },
    AssociatedTo: { attributes: false, relations: false },
    ContainedInStructure: { attributes: true, relations: false },
    ContainsElements: { attributes: false, relations: false },
    Decomposes: { attributes: true, relations: false },
    IsDecomposedBy: { attributes: false, relations: false },
  },
  relationsDefault: { attributes: false, relations: false },
};

const MAIN_ATTRIBUTES = ["Name", "Description", "ObjectType", "Tag", "PredefinedType", "LongName"];
const SKIP_ATTRIBUTES = new Set(["_localId", "_category", "_guid", "OwnerHistory", "ObjectPlacement", "Representation"]);
const VALUE_KEYS = [
  "NominalValue",
  "LengthValue",
  "AreaValue",
  "VolumeValue",
  "CountValue",
  "WeightValue",
  "TimeValue",
  "EnumerationValues",
  "ListValues",
  "UpperBoundValue",
  "LowerBoundValue",
];

function attr(item: Item | undefined, key: string): unknown {
  const a = item?.[key];
  return a && !Array.isArray(a) ? a.value : undefined;
}

function rel(item: Item | undefined, key: string): Item[] {
  const a = item?.[key];
  return Array.isArray(a) ? a : [];
}

function category(item: Item | undefined): string {
  return String(attr(item, "_category") ?? "");
}

function text(value: unknown): string {
  return value === undefined || value === null ? "" : decodeIfcString(String(value));
}

/** Value of a single IfcProperty / IfcPhysicalQuantity. */
function propertyValue(prop: Item): string {
  for (const key of VALUE_KEYS) {
    const v = prop[key];
    if (v === undefined) continue;
    if (Array.isArray(v)) return v.map((x) => formatValue(x)).join(", ");
    return formatValue(v.value);
  }
  for (const [key, v] of Object.entries(prop)) {
    if (key.endsWith("Value") && v && !Array.isArray(v)) return formatValue(v.value);
  }
  return "–";
}

function propertySetRows(pset: Item): Row[] {
  const children = [...rel(pset, "HasProperties"), ...rel(pset, "Quantities"), ...rel(pset, "Properties")];
  return children.map((p) => [text(attr(p, "Name")) || prettyIfcCode(category(p)), propertyValue(p)]);
}

const MATERIAL_KINDS: Record<string, [label: string, nameKey: string]> = {
  IFCMATERIAL: ["Anyag", "Name"],
  IFCMATERIALLAYERSET: ["Rétegrend", "LayerSetName"],
  IFCMATERIALLAYER: ["Réteg", "Name"],
  IFCMATERIALLIST: ["Anyaglista", "Name"],
  IFCMATERIALCONSTITUENTSET: ["Összetétel", "Name"],
  IFCMATERIALCONSTITUENT: ["Összetevő", "Name"],
  IFCMATERIALPROFILESET: ["Szelvénykészlet", "Name"],
  IFCMATERIALPROFILE: ["Szelvény", "Name"],
};

/** Collects material information (layer sets, layers with thickness, materials) from HasAssociations. */
function materialRows(item: Item): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  const visited = new Set<Item>();
  const visit = (node: Item, depth: number) => {
    if (depth > 6 || visited.has(node)) return;
    visited.add(node);
    const cat = category(node);
    const kind = MATERIAL_KINDS[cat];
    if (kind) {
      const name = text(attr(node, kind[1]));
      const thickness = attr(node, "LayerThickness");
      let value = name;
      if (cat === "IFCMATERIALLAYER") {
        const matName = text(attr(rel(node, "Material")[0], "Name"));
        value = [matName || name, thickness !== undefined ? `${formatValue(thickness)} vastag` : ""].filter(Boolean).join(", ");
      }
      const key = `${kind[0]}|${value}`;
      if (value && !seen.has(key)) {
        seen.add(key);
        rows.push([kind[0], value]);
      }
      if (cat === "IFCMATERIALLAYER") return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "AssociatedTo") continue;
      if (Array.isArray(value)) value.forEach((child) => visit(child, depth + 1));
    }
  };
  rel(item, "HasAssociations").forEach((m) => visit(m, 0));
  return rows;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, content?: string) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (content !== undefined) e.textContent = content;
  return e;
}

function section(title: string, rows: Row[], open = true) {
  const details = el("details", "prop-group");
  details.open = open;
  const summary = el("summary", undefined, title);
  const count = el("span", "count", String(rows.length));
  summary.append(count);
  const table = el("table");
  for (const [k, v] of rows) {
    const tr = el("tr");
    tr.append(el("th", undefined, k), el("td", undefined, v));
    table.append(tr);
  }
  details.append(summary, table);
  return details;
}

export class PropertiesPanel {
  private token = 0;

  constructor(
    private readonly viewer: Viewer,
    private readonly root: HTMLElement,
    private readonly empty: HTMLElement,
    private readonly actions: { onFit: (s: Selection) => void; onHide: (s: Selection) => void },
  ) {}

  clear() {
    this.token++;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.empty.hidden = false;
  }

  async show(sel: Selection) {
    const token = ++this.token;
    const model = this.viewer.fragments.list.get(sel.modelId);
    if (!model) return this.clear();
    const [item] = await model.getItemsData([sel.localId], DATA_CONFIG);
    if (token !== this.token || !item) return;

    const cat = category(item);
    const name = text(attr(item, "Name")) || categoryLabel(cat);

    const header = el("div", "prop-header");
    header.append(el("div", "prop-title", name), el("div", "prop-sub", `${categoryLabel(cat)} · ${prettyIfcCode(cat)}`));

    const buttons = el("div", "prop-actions");
    const fit = el("button", "btn small", "Ráközelítés");
    fit.addEventListener("click", () => this.actions.onFit(sel));
    const hide = el("button", "btn small", "Elrejtés");
    hide.addEventListener("click", () => this.actions.onHide(sel));
    buttons.append(fit, hide);
    header.append(buttons);

    // Main attributes
    const basic: Row[] = [];
    for (const key of MAIN_ATTRIBUTES) {
      const v = attr(item, key);
      if (v !== undefined && v !== null && v !== "") basic.push([attributeLabel(key), formatValue(v)]);
    }
    for (const [key, v] of Object.entries(item)) {
      if (Array.isArray(v) || MAIN_ATTRIBUTES.includes(key) || SKIP_ATTRIBUTES.has(key)) continue;
      if (v.value === undefined || v.value === null || v.value === "") continue;
      basic.push([attributeLabel(key), formatValue(v.value)]);
    }
    const container = rel(item, "ContainedInStructure")[0];
    if (container) {
      const isStorey = category(container) === "IFCBUILDINGSTOREY";
      basic.push([
        isStorey ? "Szint" : "Elhelyezkedés",
        isStorey ? text(attr(container, "Name")) : `${text(attr(container, "Name"))} (${prettyIfcCode(category(container))})`,
      ]);
    }
    const parent = rel(item, "Decomposes")[0];
    if (parent) basic.push(["Része ennek", `${text(attr(parent, "Name")) || categoryLabel(category(parent))}`]);
    basic.push(["GlobalId (GUID)", String(attr(item, "_guid") ?? "–")]);
    basic.push(["Modell", sel.modelId]);

    const sections: HTMLElement[] = [section("Alapadatok", basic)];

    // Type, property sets and quantity sets
    const psets: { name: string; rows: Row[]; quantities: boolean }[] = [];
    for (const def of rel(item, "IsDefinedBy")) {
      const defCat = category(def);
      if (defCat === "IFCPROPERTYSET" || defCat === "IFCELEMENTQUANTITY" || rel(def, "HasProperties").length || rel(def, "Quantities").length) {
        psets.push({
          name: text(attr(def, "Name")) || prettyIfcCode(defCat),
          rows: propertySetRows(def),
          quantities: defCat === "IFCELEMENTQUANTITY",
        });
      } else if (defCat.endsWith("TYPE") || defCat.endsWith("STYLE")) {
        const typeRows: Row[] = [["Típus neve", text(attr(def, "Name")) || "–"], ["IFC osztály", prettyIfcCode(defCat)]];
        for (const key of ["Description", "ElementType", "PredefinedType", "Tag"]) {
          const v = attr(def, key);
          if (v !== undefined && v !== null && v !== "") typeRows.push([attributeLabel(key), formatValue(v)]);
        }
        for (const ps of rel(def, "HasPropertySets")) {
          for (const r of propertySetRows(ps)) typeRows.push([`${text(attr(ps, "Name"))} / ${r[0]}`, r[1]]);
        }
        sections.push(section("Típus", typeRows));
      }
    }

    const materials = materialRows(item);
    if (materials.length) sections.push(section("Anyagok", materials));

    psets.sort((a, b) => Number(a.quantities) - Number(b.quantities) || a.name.localeCompare(b.name, "hu"));
    for (const p of psets) {
      if (p.rows.length) sections.push(section(p.name, p.rows, psets.length <= 6));
    }

    this.root.replaceChildren(header, ...sections);
    this.root.hidden = false;
    this.empty.hidden = true;
  }
}

export { DATA_CONFIG };
