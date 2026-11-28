import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  carryHeight,
  frameView,
  FURNITURE,
  ITEM,
  pickSupport,
  settle,
  type CameraPose,
  type FurnId,
  type Kind,
  type Placed,
  type Support,
  type V3,
  type ViewSpec,
} from '../../lib/room/geometry';

/**
 * The 3D room of "Do as I say" (public/models/lexino_objects.glb): renders it, frames each
 * instruction with its own camera, and lets a finger carry the cat, the ball and the apples.
 * Where a carried thing lands is decided by the pure geometry in src/lib/room/geometry.ts;
 * what the drop *means* is decided by the game (Room.tsx) through the events below.
 */

export interface RoomEvents {
  pick(id: string): void;
  /** every frame while a thing is carried (its bottom is at p.y) */
  carry(p: Placed, dtMs: number): void;
  /** a thing was let go and has landed at `p` */
  drop(p: Placed, from: Placed): void;
}

const MODEL_URL = './models/lexino_objects.glb';
const NODE: Record<Kind, string> = { cat: 'Cat', ball: 'Ball', apple: 'Apple' };
const FURN_NODE: Record<FurnId, string> = { table: 'Table', box: 'Box', basket: 'Basket' };
const FOV = 40;

let model: Promise<GLTF> | null = null;
/** Loaded once and kept: switching levels only clones it. */
function loadModel(): Promise<GLTF> {
  if (!model) {
    model = new GLTFLoader().loadAsync(MODEL_URL);
    model.catch(() => {
      model = null; // offline on the very first visit – allow a retry later
    });
  }
  return model;
}

const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const easeOutBack = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Item {
  id: string;
  kind: Kind;
  root: THREE.Group; // its bottom-centre is the item's position
  body: THREE.Object3D; // the visible model
  ghost: THREE.Object3D; // see-through copy, drawn only where something hides the item
  proxy: THREE.Mesh; // a bigger invisible ball: easy to grab with a small finger
  at: Placed;
  active: boolean;
  locked: boolean;
  gone: boolean;
  falling: boolean;
}

interface Tween {
  t0: number;
  ms: number;
  step: (k: number) => void;
  resolve: (finished: boolean) => void;
  key?: string;
}

interface Drag {
  it: Item;
  pointer: number;
  from: Placed;
  support: Support;
  carry: Placed;
}

export class RoomScene {
  readonly ready: Promise<void>;
  /** false while the camera moves or a move is being shown: nothing can be picked up */
  interactive = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 40);
  private raycaster = new THREE.Raycaster();
  private templates: Partial<Record<Kind, THREE.Object3D>> = {};
  private items = new Map<string, Item>();
  private tweens = new Set<Tween>();
  private keyed = new Map<string, Tween>();
  private view: { spec: ViewSpec; focus: V3[] } | null = null;
  private pose: CameraPose | null = null;
  private drag: Drag | null = null;
  private marks: THREE.Object3D[] = [];
  private pulse = new Set<string>();
  private overRing: THREE.Mesh;
  private ro: ResizeObserver;
  private raf = 0;
  private last = performance.now();
  private dirty = true;
  private disposed = false;

  // resources this scene owns (the model's own geometry/materials are cached and shared)
  private ghostMats = new Map<THREE.Material, THREE.Material>();
  private proxyGeo = new THREE.SphereGeometry(1, 12, 8);
  private apronGeo = new THREE.PlaneGeometry(40, 18);
  private proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  private markMat = new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide });
  private markFill = new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.3, depthTest: false, side: THREE.DoubleSide });
  private overMat = new THREE.MeshBasicMaterial({ color: 0x3fb67c, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide });

  constructor(
    private readonly host: HTMLElement,
    private readonly ev: RoomEvents,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true }); // throws without WebGL – the game shows a message
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.className = 'room__canvas';
    host.appendChild(r.domElement);

    this.scene.background = new THREE.Color('#f3e4cc');
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9c6a8, 1.25));
    // light from high above: every thing's shadow falls right under it – the clearest cue for
    // whether it is on the floor, on the box, or held over the basket
    const sun = new THREE.DirectionalLight(0xffffff, 2.1);
    sun.position.set(0.8, 6, 1.6);
    sun.target.position.set(0, 0, -0.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: 1, far: 12 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    const fill = new THREE.DirectionalLight(0xfff1dd, 0.6);
    fill.position.set(-3, 2, 3);
    this.scene.add(sun, sun.target, fill);

    this.overRing = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.23, 48, 1), this.overMat);
    this.overRing.rotation.x = -Math.PI / 2;
    this.overRing.renderOrder = 31;
    this.overRing.visible = false;
    this.scene.add(this.overRing);

    const c = r.domElement;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    c.addEventListener('lostpointercapture', this.onUp);
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(host);
    this.fit();

    this.ready = loadModel().then((gltf) => {
      if (!this.disposed) this.build(gltf);
    });
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ---------------------------------------------------------------- setup */

  private build(gltf: GLTF) {
    const room = gltf.scene.clone(true);
    for (const kind of Object.keys(NODE) as Kind[]) {
      const n = room.getObjectByName(NODE[kind]);
      if (!n) continue;
      n.removeFromParent();
      n.position.set(0, 0, 0);
      this.templates[kind] = n;
    }
    for (const id of Object.keys(FURN_NODE) as FurnId[]) {
      const n = room.getObjectByName(FURN_NODE[id]);
      const f = FURNITURE[id];
      n?.position.set(f.x, 0, f.z);
      n?.rotation.set(0, f.rot, 0);
    }
    room.getObjectByName('Room_Rug')?.position.set(0, 0, 0.45);
    // the room is open towards the camera: continue its floor so a far camera never sees an edge
    const floor = room.getObjectByName('Room_Floor') as THREE.Mesh | undefined;
    if (floor?.isMesh) {
      const apron = new THREE.Mesh(this.apronGeo, floor.material);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(0, -0.021, 6);
      apron.receiveShadow = true;
      room.add(apron);
    }
    room.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      m.castShadow = !/Wall|Floor|Rug|Baseboard|Window|Picture/.test(m.name + (m.parent?.name ?? ''));
    });
    this.scene.add(room);
    this.dirty = true;
  }

  private item(id: string, kind: Kind): Item {
    let it = this.items.get(id);
    if (it) return it;
    const tpl = this.templates[kind];
    const body = tpl ? tpl.clone(true) : new THREE.Group();
    // drawn after the room and after its own see-through copy (see ghostOf)
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      m.renderOrder = 2;
      m.userData.item = id;
    });
    const ghost = body.clone(true);
    ghost.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = Array.isArray(m.material) ? m.material.map(this.ghostOf) : this.ghostOf(m.material);
      m.castShadow = m.receiveShadow = false;
      m.renderOrder = 1;
      m.userData = {};
    });
    ghost.visible = false;
    const proxy = new THREE.Mesh(this.proxyGeo, this.proxyMat);
    proxy.scale.setScalar(Math.max(0.17, ITEM[kind].r * 1.35));
    proxy.position.y = ITEM[kind].h / 2;
    proxy.userData.id = id;
    const root = new THREE.Group();
    root.add(body, ghost, proxy);
    root.visible = false;
    this.scene.add(root);
    it = { id, kind, root, body, ghost, proxy, at: { id, kind, on: 'floor', x: 0, y: 0, z: 0 }, active: false, locked: false, gone: false, falling: false };
    this.items.set(id, it);
    return it;
  }

  /**
   * The see-through copy's look: the thing's own colours, faded, drawn only where the room or the
   * furniture stands in front of it (depth "greater") – so a ball pushed behind the box shows
   * through the box. It is drawn in the opaque pass *before* the thing itself (render order 1 < 2),
   * so the thing never shows through itself (a cat's hind legs through its chest).
   */
  private ghostOf = (src: THREE.Material): THREE.Material => {
    let g = this.ghostMats.get(src);
    if (!g) {
      g = src.clone();
      Object.assign(g, {
        transparent: false, // stays in the opaque pass, in render order
        blending: THREE.CustomBlending, // …but still blends (custom blending applies without `transparent`)
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        opacity: 0.42,
        depthWrite: false,
        depthFunc: THREE.GreaterDepth,
      });
      this.ghostMats.set(src, g);
    }
    return g;
  };

  /** Lays out a new instruction: things hop to their starting places while the camera flies to its angle. */
  async setTrial(spots: Placed[], spec: ViewSpec, focus: V3[]): Promise<void> {
    await this.ready;
    if (this.disposed) return;
    this.interactive = false;
    this.clearHint();
    this.setOver(null, 0);
    const keep = new Set(spots.map((s) => s.id));
    for (const it of this.items.values()) {
      if (keep.has(it.id)) continue;
      it.active = false;
      it.root.visible = false;
    }
    const moves: Promise<unknown>[] = [];
    for (const s of spots) {
      const it = this.item(s.id, s.kind);
      const shown = it.active && it.root.visible;
      Object.assign(it, { active: true, locked: false, gone: false });
      it.root.visible = true;
      if (shown) moves.push(this.arc(it, s, 700, 0.35));
      else {
        this.place(it, s);
        it.root.scale.setScalar(0.001);
        moves.push(this.tween(380, (k) => it.root.scale.setScalar(Math.max(0.001, easeOutBack(k))), it.id));
      }
    }
    const first = !this.pose;
    this.view = { spec, focus };
    moves.push(this.moveCamera(this.poseFor(), first ? 0 : 1000));
    await Promise.all(moves);
  }

  /* ---------------------------------------------------------------- what the game can do */

  /** Where every thing in play rests now. */
  placed(): Placed[] {
    return [...this.items.values()].filter((it) => it.active).map((it) => ({ ...it.at }));
  }

  /** The things that can still be picked up (in play, not done, not stepped away). */
  free(): Placed[] {
    return [...this.items.values()].filter((it) => it.active && !it.locked && !it.gone).map((it) => ({ ...it.at }));
  }

  lock(id: string) {
    const it = this.items.get(id);
    if (it) it.locked = true;
  }

  /** A wrong drop: it glides back where it came from. */
  async returnItem(id: string, to: Placed): Promise<void> {
    const it = this.items.get(id);
    if (it) await this.arc(it, to, 600, 0.3);
  }

  /** A little happy hop; returns where it is on the page (for the stars). */
  cheer(id: string): { x: number; y: number } | null {
    const it = this.items.get(id);
    if (!it) return null;
    const base = it.root.position.y;
    void this.tween(520, (k) => it.root.position.setY(base + Math.abs(Math.sin(k * Math.PI * 2)) * 0.09), `${id}:hop`);
    return this.screenOf({ x: it.at.x, y: it.at.y + ITEM[it.kind].h, z: it.at.z });
  }

  /** Fewer choices (errorless learning): these things step out of the room. */
  hideItems(ids: string[]) {
    for (const id of ids) {
      const it = this.items.get(id);
      if (!it || it.gone || !it.active) continue;
      it.gone = true;
      void this.tween(320, (k) => it.root.scale.setScalar(Math.max(0.001, 1 - k)), it.id).then((ok) => {
        if (ok) it.root.visible = false;
      });
    }
  }

  /** Glowing rings where things should go; the right things gently bounce. */
  showHint(spots: { p: V3; r: number }[], bounce: string[]) {
    this.clearHint();
    for (const { p, r } of spots) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.2, r * 1.2 + 0.035, 40), this.markMat);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 1.2, 40), this.markFill);
      ring.renderOrder = disc.renderOrder = 30;
      g.add(disc, ring);
      g.rotation.x = -Math.PI / 2;
      g.position.set(p.x, p.y + 0.012, p.z);
      this.scene.add(g);
      this.marks.push(g);
    }
    this.pulse = new Set(bounce);
    this.dirty = true;
  }

  clearHint() {
    for (const g of this.marks) {
      g.removeFromParent();
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.marks = [];
    for (const id of this.pulse) this.items.get(id)?.root.scale.setScalar(1);
    this.pulse.clear();
    this.dirty = true;
  }

  /** Shows the move: the thing goes to its place (or hovers over it), waits, and comes back. */
  async demo(id: string, spot: V3, hover: boolean): Promise<void> {
    const it = this.items.get(id);
    if (!it || this.drag?.it === it) return;
    this.interactive = false;
    const home = { ...it.at };
    const there: Placed = { ...home, x: spot.x, y: spot.y, z: spot.z };
    await this.arc(it, there, 1000, hover ? 0.1 : 0.4, false);
    await wait(hover ? 1100 : 700);
    await this.arc(it, home, 800, 0.3);
    this.interactive = true;
  }

  /** The "hold it over" timer: a ring that fills under the held thing. */
  setOver(spot: V3 | null, progress: number) {
    const ring = this.overRing;
    const show = !!spot && progress > 0;
    if (show) {
      ring.position.set(spot.x, spot.y + 0.01, spot.z);
      const segs = 48;
      ring.geometry.setDrawRange(0, Math.max(1, Math.round(progress * segs)) * 6);
    }
    if (show || ring.visible) this.dirty = true;
    ring.visible = show;
  }

  /** A point in the room → page coordinates. */
  screenOf(p: V3): { x: number; y: number } {
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const t of this.tweens) t.resolve(false);
    this.tweens.clear();
    const c = this.renderer.domElement;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('lostpointercapture', this.onUp);
    this.clearHint();
    this.overRing.geometry.dispose();
    for (const m of [...this.ghostMats.values(), this.proxyMat, this.markMat, this.markFill, this.overMat]) m.dispose();
    this.proxyGeo.dispose();
    this.apronGeo.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    c.remove();
  }

  /* ---------------------------------------------------------------- camera */

  private poseFor(): CameraPose {
    return frameView(this.view!.spec, this.view!.focus, this.camera.aspect, FOV);
  }

  private applyPose(p: CameraPose) {
    this.camera.position.set(p.pos.x, p.pos.y, p.pos.z);
    this.camera.lookAt(p.target.x, p.target.y, p.target.z);
    this.dirty = true;
  }

  private moveCamera(to: CameraPose, ms: number): Promise<boolean> {
    const from = this.pose ?? to;
    this.pose = to;
    const mix = (a: V3, b: V3, k: number): V3 => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
    return this.tween(ms, (k) => {
      const e = easeInOut(k);
      this.applyPose({ pos: mix(from.pos, to.pos, e), target: mix(from.target, to.target, e) });
    }, 'camera');
  }

  private fit() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.view) {
      this.cancel('camera');
      this.pose = this.poseFor();
      this.applyPose(this.pose);
    }
    this.dirty = true;
  }

  /* ---------------------------------------------------------------- dragging */

  private rayAt(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  /**
   * The thing the finger means: first the thing actually under it (its visible model, nearest wins);
   * on a near miss, the one whose (bigger, invisible) grab ball the finger points at most centrally –
   * so the big cat standing in front never steals a touch meant for the small apple behind it.
   */
  private grabbable(e: PointerEvent): Item | null {
    const ray = this.rayAt(e);
    const cands = [...this.items.values()].filter((it) => it.active && !it.locked && !it.gone && !it.falling && it.root.visible);
    const hit = this.raycaster.intersectObjects(cands.map((it) => it.body), true)[0];
    if (hit) return this.items.get(hit.object.userData.item as string) ?? null;
    let best: Item | null = null;
    let bestScore = Infinity;
    const c = new THREE.Vector3();
    for (const it of cands) {
      it.proxy.getWorldPosition(c);
      if (c.clone().sub(ray.origin).dot(ray.direction) <= 0) continue;
      const score = ray.distanceToPoint(c) / it.proxy.scale.x; // < 1 = inside its grab ball; 0 = dead centre
      if (score < 1 && score < bestScore) {
        bestScore = score;
        best = it;
      }
    }
    return best;
  }

  private onDown = (e: PointerEvent) => {
    if (this.drag || !this.interactive) return;
    const it = this.grabbable(e);
    if (!it) return;
    e.preventDefault();
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.cancel(it.id);
    this.cancel(`${it.id}:hop`);
    it.root.scale.setScalar(1);
    this.drag = { it, pointer: e.pointerId, from: { ...it.at }, support: { on: it.at.on, x: it.at.x, z: it.at.z }, carry: { ...it.at } };
    it.ghost.visible = true;
    this.renderer.domElement.style.cursor = 'grabbing';
    this.follow(e);
    this.ev.pick(it.id);
  };

  private onMove = (e: PointerEvent) => {
    if (this.drag) {
      if (e.pointerId === this.drag.pointer) this.follow(e);
      return;
    }
    if (e.pointerType === 'mouse') this.renderer.domElement.style.cursor = this.interactive && this.grabbable(e) ? 'grab' : '';
  };

  /** Where the carried thing is now: on the surface under the finger, floating a little above it. */
  private follow(e: PointerEvent) {
    const d = this.drag!;
    const ray = this.rayAt(e);
    const s = pickSupport({ o: ray.origin, d: ray.direction }, ITEM[d.it.kind].r) ?? d.support;
    d.support = s;
    const at = settle(d.it.kind, s);
    d.carry = { id: d.it.id, kind: d.it.kind, ...at, y: carryHeight(d.it.kind, at) };
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    d.it.ghost.visible = false;
    this.renderer.domElement.style.cursor = '';
    const c = this.renderer.domElement;
    if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
    const others = [...this.items.values()].filter((x) => x.active && !x.gone && x !== d.it).map((x) => x.at);
    const p: Placed = { id: d.it.id, kind: d.it.kind, ...settle(d.it.kind, d.support, others) };
    d.it.at = p;
    d.it.falling = true;
    const from = this.vec(d.it.root.position);
    void this.tween(200, (k) => {
      d.it.root.position.set(from.x + (p.x - from.x) * k, from.y + (p.y - from.y) * k * k, from.z + (p.z - from.z) * k);
    }, d.it.id).then(() => {
      d.it.falling = false;
      if (!this.disposed) this.ev.drop(p, d.from);
    });
  };

  /* ---------------------------------------------------------------- animation */

  private vec = (v: THREE.Vector3): V3 => ({ x: v.x, y: v.y, z: v.z });

  private place(it: Item, p: Placed) {
    it.at = { ...p };
    it.root.position.set(p.x, p.y, p.z);
    this.dirty = true;
  }

  /** Moves a thing along a little arc; `settleAt` false = it is only shown there (a demo). */
  private arc(it: Item, to: Placed, ms: number, height: number, settleAt = true): Promise<boolean> {
    const from = this.vec(it.root.position);
    if (settleAt) it.at = { ...to };
    return this.tween(ms, (k) => {
      const e = easeInOut(k);
      it.root.position.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e + Math.sin(Math.PI * e) * height, from.z + (to.z - from.z) * e);
    }, it.id);
  }

  private tween(ms: number, step: (k: number) => void, key?: string): Promise<boolean> {
    if (key) this.cancel(key);
    return new Promise((resolve) => {
      if (ms <= 0) {
        step(1);
        this.dirty = true;
        return resolve(true);
      }
      const tw: Tween = { t0: performance.now(), ms, step, resolve, key };
      this.tweens.add(tw);
      if (key) this.keyed.set(key, tw);
    });
  }

  private cancel(key: string) {
    const tw = this.keyed.get(key);
    if (!tw) return;
    this.keyed.delete(key);
    this.tweens.delete(tw);
    tw.resolve(false);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(50, now - this.last);
    this.last = now;
    let busy = this.tweens.size > 0;

    for (const tw of [...this.tweens]) {
      const k = Math.min(1, (now - tw.t0) / tw.ms);
      tw.step(k);
      if (k >= 1) {
        this.tweens.delete(tw);
        if (tw.key && this.keyed.get(tw.key) === tw) this.keyed.delete(tw.key);
        tw.resolve(true);
      }
    }

    const d = this.drag;
    if (d) {
      busy = true;
      const pos = d.it.root.position;
      const k = 1 - Math.exp(-dt / 45); // smooth: follows the finger without jitter
      pos.set(pos.x + (d.carry.x - pos.x) * k, pos.y + (d.carry.y - pos.y) * k, pos.z + (d.carry.z - pos.z) * k);
      this.ev.carry({ ...d.carry }, dt);
    }

    if (this.marks.length || this.pulse.size) {
      busy = true;
      const s = 1 + 0.1 * Math.sin(now / 220);
      for (const g of this.marks) g.scale.set(s, s, 1);
      for (const id of this.pulse) {
        const it = this.items.get(id);
        if (it && !it.locked && this.drag?.it !== it && !this.keyed.has(it.id)) it.root.scale.setScalar(1 + 0.07 * Math.abs(Math.sin(now / 260)));
      }
    }

    if (busy || this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  };
}
