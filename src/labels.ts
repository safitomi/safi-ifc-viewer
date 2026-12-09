// Hungarian display names for the most common IFC classes.
const CATEGORY_NAMES: Record<string, string> = {
  IFCWALL: "Falak",
  IFCWALLSTANDARDCASE: "Falak (szabványos)",
  IFCWALLELEMENTEDCASE: "Falak (elemes)",
  IFCCURTAINWALL: "Függönyfalak",
  IFCSLAB: "Födémek",
  IFCSLABSTANDARDCASE: "Födémek (szabványos)",
  IFCROOF: "Tetők",
  IFCCOLUMN: "Pillérek",
  IFCCOLUMNSTANDARDCASE: "Pillérek (szabványos)",
  IFCBEAM: "Gerendák",
  IFCBEAMSTANDARDCASE: "Gerendák (szabványos)",
  IFCMEMBER: "Rúdelemek",
  IFCMEMBERSTANDARDCASE: "Rúdelemek (szabványos)",
  IFCPLATE: "Lemezek, panelek",
  IFCPLATESTANDARDCASE: "Lemezek (szabványos)",
  IFCFOOTING: "Alapozások",
  IFCPILE: "Cölöpök",
  IFCDOOR: "Ajtók",
  IFCDOORSTANDARDCASE: "Ajtók (szabványos)",
  IFCWINDOW: "Ablakok",
  IFCWINDOWSTANDARDCASE: "Ablakok (szabványos)",
  IFCSTAIR: "Lépcsők",
  IFCSTAIRFLIGHT: "Lépcsőkarok",
  IFCRAMP: "Rámpák",
  IFCRAMPFLIGHT: "Rámpakarok",
  IFCRAILING: "Korlátok",
  IFCCOVERING: "Burkolatok",
  IFCSPACE: "Helyiségek",
  IFCOPENINGELEMENT: "Nyílások",
  IFCFURNISHINGELEMENT: "Bútorok, berendezések",
  IFCFURNITURE: "Bútorok",
  IFCSYSTEMFURNITUREELEMENT: "Rendszerbútorok",
  IFCBUILDINGELEMENTPROXY: "Egyéb épületelemek",
  IFCBUILDINGELEMENTPART: "Épületelem-részek",
  IFCELEMENTASSEMBLY: "Szerelt egységek",
  IFCREINFORCINGBAR: "Betonacélok",
  IFCREINFORCINGMESH: "Hálós vasalások",
  IFCTENDON: "Feszítőpászmák",
  IFCDISCRETEACCESSORY: "Kiegészítő elemek",
  IFCFASTENER: "Rögzítőelemek",
  IFCMECHANICALFASTENER: "Mechanikus rögzítők",
  IFCSITE: "Telek, terep",
  IFCGEOGRAPHICELEMENT: "Földrajzi elemek",
  IFCCHIMNEY: "Kémények",
  IFCSHADINGDEVICE: "Árnyékolók",
  IFCFLOWTERMINAL: "Végberendezések (gépészet)",
  IFCFLOWSEGMENT: "Csövek, légcsatornák",
  IFCFLOWFITTING: "Idomok",
  IFCFLOWCONTROLLER: "Szabályzók",
  IFCFLOWMOVINGDEVICE: "Szivattyúk, ventilátorok",
  IFCFLOWSTORAGEDEVICE: "Tárolók, tartályok",
  IFCFLOWTREATMENTDEVICE: "Kezelőberendezések",
  IFCENERGYCONVERSIONDEVICE: "Energiaátalakítók",
  IFCDISTRIBUTIONCONTROLELEMENT: "Vezérlőelemek",
  IFCDISTRIBUTIONELEMENT: "Elosztóelemek",
  IFCDISTRIBUTIONPORT: "Csatlakozási pontok",
  IFCPIPESEGMENT: "Csövek",
  IFCPIPEFITTING: "Csőidomok",
  IFCDUCTSEGMENT: "Légcsatornák",
  IFCDUCTFITTING: "Légcsatorna-idomok",
  IFCAIRTERMINAL: "Légbefúvók, elszívók",
  IFCVALVE: "Szelepek",
  IFCPUMP: "Szivattyúk",
  IFCFAN: "Ventilátorok",
  IFCSANITARYTERMINAL: "Szaniterek",
  IFCLIGHTFIXTURE: "Lámpatestek",
  IFCLAMP: "Lámpák",
  IFCOUTLET: "Csatlakozóaljzatok",
  IFCSWITCHINGDEVICE: "Kapcsolók",
  IFCCABLESEGMENT: "Kábelek",
  IFCCABLECARRIERSEGMENT: "Kábeltálcák",
  IFCCABLECARRIERFITTING: "Kábeltálca-idomok",
  IFCELECTRICAPPLIANCE: "Elektromos készülékek",
  IFCELECTRICDISTRIBUTIONBOARD: "Elosztószekrények",
  IFCSPACEHEATER: "Fűtőtestek",
  IFCBOILER: "Kazánok",
  IFCTANK: "Tartályok",
  IFCANNOTATION: "Feliratok, jelölések",
  IFCGRID: "Raszterek",
  IFCVIRTUALELEMENT: "Virtuális elemek",
  IFCTRANSPORTELEMENT: "Felvonók, mozgólépcsők",
  IFCCIVILELEMENT: "Mélyépítési elemek",
  IFCEARTHWORKSFILL: "Feltöltések",
  IFCCOURSE: "Rétegek (pálya)",
  IFCPAVEMENT: "Burkolt felületek",
  IFCKERB: "Szegélyek",
  IFCALIGNMENT: "Nyomvonalak",
  IFCBUILDINGSTOREY: "Szintek",
  IFCBUILDING: "Épületek",
  IFCPROJECT: "Projekt",
};

/** Turns "IFCWALLSTANDARDCASE" into "IfcWallStandardCase"-like readable code when no translation exists. */
export function prettyIfcCode(code: string): string {
  if (!code) return "";
  const upper = code.toUpperCase();
  if (!upper.startsWith("IFC")) return code;
  return "Ifc" + upper.slice(3).charAt(0) + upper.slice(4).toLowerCase();
}

/**
 * Groups closely related IFC classes under one switch, e.g. IfcWall and
 * IfcWallStandardCase both become "Falak".
 */
export function categoryFamily(code: string): string {
  const upper = code.toUpperCase();
  if (upper === "IFCFURNITURE") return "IFCFURNISHINGELEMENT";
  if (upper === "IFCOPENINGSTANDARDCASE") return "IFCOPENINGELEMENT";
  const stripped = upper.replace(/(STANDARDCASE|ELEMENTEDCASE)$/, "");
  return stripped.length > 3 ? stripped : upper;
}

export function categoryLabel(code: string | null | undefined): string {
  if (!code) return "Ismeretlen";
  return CATEGORY_NAMES[code.toUpperCase()] ?? prettyIfcCode(code);
}

// Hungarian labels for common IFC attribute names shown in the properties panel.
const ATTRIBUTE_NAMES: Record<string, string> = {
  Name: "Név",
  Description: "Leírás",
  ObjectType: "Objektumtípus",
  Tag: "Azonosító (Tag)",
  PredefinedType: "Előre definiált típus",
  LongName: "Hosszú név",
  Elevation: "Magasság",
  OverallHeight: "Teljes magasság",
  OverallWidth: "Teljes szélesség",
  _guid: "GlobalId (GUID)",
  _category: "IFC osztály",
  _localId: "Belső azonosító",
};

export function attributeLabel(name: string): string {
  return ATTRIBUTE_NAMES[name] ?? name;
}

/**
 * Decodes IFC STEP string escapes (\X2\…\X0\, \X\HH, \S\c) that many
 * exporters use for accented characters such as ő and ű.
 */
export function decodeIfcString(value: string): string {
  if (!value.includes("\\")) return value;
  let out = value.replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_m, hex: string) => {
    let s = "";
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return s;
  });
  out = out.replace(/\\X4\\([0-9A-F]+)\\X0\\/gi, (_m, hex: string) => {
    let s = "";
    for (let i = 0; i + 8 <= hex.length; i += 8) {
      s += String.fromCodePoint(parseInt(hex.slice(i, i + 8), 16));
    }
    return s;
  });
  out = out.replace(/\\X\\([0-9A-F]{2})/gi, (_m, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  out = out.replace(/\\S\\(.)/g, (_m, ch: string) =>
    String.fromCharCode(ch.charCodeAt(0) + 128),
  );
  return out;
}

const numberFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 3 });

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "–";
  if (typeof value === "boolean") return value ? "Igen" : "Nem";
  if (typeof value === "number") return numberFormat.format(value);
  if (typeof value === "string") {
    const v = value.trim();
    if (v === ".T.") return "Igen";
    if (v === ".F.") return "Nem";
    if (v === ".U." || v === "UNKNOWN") return "Ismeretlen";
    return decodeIfcString(v);
  }
  if (Array.isArray(value)) return value.map(formatValue).join(", ");
  if (typeof value === "object" && value && "value" in value) {
    return formatValue((value as { value: unknown }).value);
  }
  return String(value);
}

export function formatElevation(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  const sign = value > 0.0005 ? "+" : value < -0.0005 ? "−" : "±";
  return `${sign}${numberFormat.format(Math.abs(value))}`;
}
