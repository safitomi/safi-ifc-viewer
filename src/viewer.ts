import * as THREE from "three";
import * as OBC from "@thatopen/components";
import * as FRAGS from "@thatopen/fragments";

export type ModelIdMap = OBC.ModelIdMap;

export interface Selection {
  modelId: string;
  localId: number;
}

export interface CameraState {
  position: [number, number, number];
  target: [number, number, number];
  projection: "Perspective" | "Orthographic";
}

const vendorUrl = (file: string) => new URL(`vendor/${file}`, document.baseURI).href;

const SELECT_STYLE: FRAGS.MaterialDefinition = {
  color: new THREE.Color("#2f80ff"),
  renderedFaces: FRAGS.RenderedFaces.TWO,
  opacity: 1,
  transparent: false,
};

/**
 * Thin wrapper around That Open Engine: one world (scene, camera, renderer),
 * the fragments manager and the IFC loader. Everything runs in the browser;
 * the IFC bytes never leave the user's machine.
 */
export class Viewer {
  readonly components = new OBC.Components();
  readonly world: OBC.SimpleWorld<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBC.SimpleRenderer>;
  readonly fragments: OBC.FragmentsManager;
  readonly ifcLoader: OBC.IfcLoader;
  private grid?: OBC.SimpleGrid;
  private selection: Selection | null = null;
  readonly onModelsChanged = new OBC.Event<void>();

  constructor(private readonly container: HTMLElement) {
    const worlds = this.components.get(OBC.Worlds);
    this.world = worlds.create<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBC.SimpleRenderer>();
    this.world.scene = new OBC.SimpleScene(this.components);
    this.world.scene.setup({
      backgroundColor: new THREE.Color("#d9dee6"),
      ambientLight: { color: new THREE.Color("#ffffff"), intensity: 0.55 },
      directionalLight: {
        color: new THREE.Color("#ffffff"),
        intensity: 1.3,
        position: new THREE.Vector3(4, 10, 6),
      },
    });
    // Sky/ground light plus a soft fill from the opposite side, so that
    // all-white models (typical of Revit exports) still show their shape.
    this.world.scene.three.add(new THREE.HemisphereLight("#ffffff", "#5c6470", 0.35));
    const fill = new THREE.DirectionalLight("#dfe6ff", 0.35);
    fill.position.set(-6, 3, -8);
    this.world.scene.three.add(fill);
    this.world.renderer = new OBC.SimpleRenderer(this.components, container);
    this.world.camera = new OBC.OrthoPerspectiveCamera(this.components);
    this.fragments = this.components.get(OBC.FragmentsManager);
    this.ifcLoader = this.components.get(OBC.IfcLoader);
  }

  async init() {
    this.components.init();
    await this.world.camera.controls.setLookAt(30, 25, 30, 0, 0, 0);
    this.grid = this.components.get(OBC.Grids).create(this.world);
    this.grid.config.color = new THREE.Color("#d3d9e2");

    // web-ifc WASM and the fragments worker are served from our own site (public/vendor).
    await this.ifcLoader.setup({
      autoSetWasm: false,
      wasm: { path: vendorUrl(""), absolute: true },
    });
    this.fragments.init(vendorUrl("fragments-worker.mjs"));

    // Stream in the right level of detail whenever the camera stops moving.
    this.world.camera.controls.addEventListener("rest", () => {
      void this.fragments.core.update(true);
    });
    this.world.camera.projection.onChanged.add((camera: THREE.PerspectiveCamera | THREE.OrthographicCamera) => {
      for (const model of this.fragments.list.values()) model.useCamera(camera);
      void this.fragments.core.update(true);
    });

    this.fragments.list.onItemSet.add(({ value: model }) => {
      model.useCamera(this.world.camera.three);
      this.world.scene.three.add(model.object);
      void this.fragments.core.update(true);
    });

    // Avoid z-fighting between coplanar faces of different elements.
    this.fragments.core.models.materials.list.onItemSet.add(({ value: material }) => {
      if (!("isLodMaterial" in material && material.isLodMaterial)) {
        material.polygonOffset = true;
        material.polygonOffsetUnits = 1;
        material.polygonOffsetFactor = Math.random();
      }
    });
  }

  get hasModels() {
    return this.fragments.list.size > 0;
  }

  uniqueModelId(fileName: string) {
    const base = fileName.replace(/\.ifc$/i, "") || "modell";
    let id = base;
    let n = 2;
    while (this.fragments.list.has(id)) id = `${base} (${n++})`;
    return id;
  }

  async loadIfc(file: File, onProgress: (ratio: number, stage: string) => void) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return this.loadIfcBytes(bytes, file.name, onProgress);
  }

  async loadIfcBytes(
    bytes: Uint8Array,
    fileName: string,
    onProgress: (ratio: number, stage: string) => void,
    modelId = this.uniqueModelId(fileName),
  ) {
    const model = await this.ifcLoader.load(bytes, true, modelId, {
      processData: {
        progressCallback: (progress, data) => {
          const stage = (data as { process?: string } | undefined)?.process ?? "";
          onProgress(progress, stage);
        },
      },
    });
    // The grid helps orientation in the empty scene but only adds noise behind a model.
    if (this.grid) this.grid.visible = false;
    this.onModelsChanged.trigger();
    return model;
  }

  /** Loads an already converted model (fragments format), e.g. from a shared view. */
  async loadFragments(buffer: Uint8Array, modelId: string) {
    const model = await this.fragments.core.load(buffer, { modelId });
    if (this.grid) this.grid.visible = false;
    this.onModelsChanged.trigger();
    return model;
  }

  async removeModel(modelId: string) {
    if (this.selection?.modelId === modelId) this.selection = null;
    await this.fragments.core.disposeModel(modelId);
    if (this.grid && !this.hasModels) this.grid.visible = true;
    this.onModelsChanged.trigger();
  }

  async fitAll() {
    const box = new THREE.Box3();
    for (const model of this.fragments.list.values()) {
      if (model.object.visible) box.union(model.box);
    }
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius *= 1.05;
    await this.world.camera.controls.fitToSphere(sphere, true);
  }

  async fitTo(items: ModelIdMap) {
    const boxes = await this.fragments.getBBoxes(items);
    const box = new THREE.Box3();
    for (const b of boxes) box.union(b);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius = Math.max(sphere.radius * 1.6, 1);
    await this.world.camera.controls.fitToSphere(sphere, true);
  }

  getCameraState(): CameraState {
    const controls = this.world.camera.controls;
    const p = controls.getPosition(new THREE.Vector3(), true);
    const t = controls.getTarget(new THREE.Vector3(), true);
    return {
      position: [p.x, p.y, p.z],
      target: [t.x, t.y, t.z],
      projection: this.world.camera.projection.current === "Orthographic" ? "Orthographic" : "Perspective",
    };
  }

  async setCameraState(state: CameraState) {
    if (this.world.camera.projection.current !== state.projection) {
      await this.world.camera.projection.set(state.projection);
    }
    await this.world.camera.controls.setLookAt(...state.position, ...state.target, false);
    await this.fragments.core.update(true);
  }

  get projection() {
    return this.world.camera.projection.current;
  }

  async toggleProjection() {
    await this.world.camera.projection.toggle();
    return this.world.camera.projection.current;
  }

  /** Returns the element under the given client (screen) position, if any. */
  async pick(clientX: number, clientY: number): Promise<Selection | null> {
    const result = await this.fragments.raycast({
      camera: this.world.camera.three,
      mouse: new THREE.Vector2(clientX, clientY),
      dom: this.world.renderer!.three.domElement,
    });
    if (!result) return null;
    return { modelId: result.fragments.modelId, localId: result.localId };
  }

  async select(sel: Selection | null) {
    await this.fragments.resetHighlight();
    this.selection = sel;
    if (sel) {
      await this.fragments.highlight(SELECT_STYLE, { [sel.modelId]: new Set([sel.localId]) });
    }
    await this.fragments.core.update(true);
  }

  get selected() {
    return this.selection;
  }

  get canvas() {
    return this.world.renderer!.three.domElement;
  }

  get element() {
    return this.container;
  }
}
