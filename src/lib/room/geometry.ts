/**
 * Pure 3D maths for the "Do as I say" room (no three.js, so it can be unit-tested).
 *
 * The furniture is described as simple shapes measured from public/models/lexino_objects.glb:
 *  - table : a top board on four legs – open underneath, things can go under it
 *  - block : the closed cardboard box – solid, things go on / behind / in front of it
 *  - pot   : the round basket – open at the top, things go in it
 *
 * Dragging works in 3D: the pointer ray "lands" on the first thing it meets (see pickSupport).
 * Moving a ball up the screen over the box takes it right behind the box (hidden, as a real ball
 * would be), then onto its top, then onto the floor farther behind. Placements are judged in 3D
 * ("behind" = farther than the box along the camera's view), never by overlap on the screen.
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}
export interface Ray {
  o: V3;
  d: V3; // normalized
}

export type FurnId = 'table' | 'box' | 'basket';
export type SurfaceId = 'floor' | FurnId;
export type Kind = 'cat' | 'ball' | 'apple';
export type Relation = 'in' | 'on' | 'under' | 'behind' | 'front' | 'over';

export interface Furn {
  id: FurnId;
  kind: 'table' | 'block' | 'pot';
  x: number; // centre on the floor
  z: number;
  rot: number; // turn about the vertical axis, radians (three.js convention)
  hw: number; // half width / half depth in its own frame (pot: both = outer radius)
  hd: number;
  top: number; // height of the top surface (pot: the rim)
  /** table: free height underneath (lower edge of the apron) */
  clear?: number;
  /** table: leg centres in its own frame */
  legs?: [number, number][];
  legR?: number;
  /** pot: inner radius at its floor, and that floor's height */
  inner?: number;
  floorY?: number;
}

/** An item resting (or carried) somewhere. y = the item's bottom. */
export interface Placed {
  id: string;
  kind: Kind;
  on: SurfaceId;
  x: number;
  y: number;
  z: number;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** Sizes measured from the model (footprint radius, height). */
export const ITEM: Record<Kind, { r: number; h: number }> = {
  cat: { r: 0.2, h: 0.51 },
  ball: { r: 0.15, h: 0.3 },
  apple: { r: 0.065, h: 0.135 },
};

/** Where the furniture stands in the game (a compact layout so every view fits a phone screen). */
export const FURNITURE: Record<FurnId, Furn> = {
  table: {
    id: 'table', kind: 'table', x: 0, z: -1.4, rot: 0, hw: 0.6, hd: 0.4, top: 0.78, clear: 0.62,
    legs: [[-0.52, -0.32], [0.52, -0.32], [-0.52, 0.32], [0.52, 0.32]], legR: 0.035,
  },
  box: { id: 'box', kind: 'block', x: -1.2, z: -0.1, rot: deg(12), hw: 0.21, hd: 0.21, top: 0.384 },
  basket: { id: 'basket', kind: 'pot', x: 1.2, z: -0.1, rot: deg(-20), hw: 0.265, hd: 0.265, top: 0.33, inner: 0.19, floorY: 0.025 },
};
export const FURN_LIST: Furn[] = Object.values(FURNITURE);

/** Walls at x = ±3 and z = -3 (baseboards 0.12 thick); the room is open towards +z, where the camera is. */
export const ROOM = { min: -3 + 0.14, max: 3 - 0.14, front: 2.8 };

/** How far a carried item floats above where it would land. */
export const LIFT = 0.18;

/* ------------------------------------------------------------------ frames */

export function toLocal(f: Furn, x: number, z: number): [number, number] {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = x - f.x;
  const dz = z - f.z;
  return [dx * c - dz * s, dx * s + dz * c];
}
export function toWorld(f: Furn, lx: number, lz: number): [number, number] {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  return [f.x + lx * c + lz * s, f.z - lx * s + lz * c];
}
const dirToLocal = (f: Furn, x: number, z: number): [number, number] => {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  return [x * c - z * s, x * s + z * c];
};

/** Is (x, z) over the furniture's footprint (grown by `margin`)? */
export function inFootprint(f: Furn, x: number, z: number, margin = 0): boolean {
  if (f.kind === 'pot') return Math.hypot(x - f.x, z - f.z) <= f.hw + margin;
  const [lx, lz] = toLocal(f, x, z);
  return Math.abs(lx) <= f.hw + margin && Math.abs(lz) <= f.hd + margin;
}

/** Half the furniture's extent along a floor direction (unit vector). */
export function extentAlong(f: Furn, dx: number, dz: number): number {
  if (f.kind === 'pot') return f.hw;
  const [lx, lz] = dirToLocal(f, dx, dz);
  return f.hw * Math.abs(lx) + f.hd * Math.abs(lz);
}

/* ------------------------------------------------------------------ where the pointer lands */

/** A surface point under the pointer. `push` = the floor direction to move a thing that is in the way (away from the camera, behind the box). */
export interface Support {
  on: SurfaceId;
  x: number;
  z: number;
  push?: [number, number];
}

interface Hit extends Support {
  t: number;
}

/** Ray vs. an upright box in the furniture's own frame: [-hw,hw] × [y0,y1] × [-hd,hd]. */
function rayBlock(ray: Ray, f: Furn, y0: number, y1: number): { t: number; face: 'top' | 'bottom' | 'side' } | null {
  const [ox, oz] = toLocal(f, ray.o.x, ray.o.z);
  const [dx, dz] = dirToLocal(f, ray.d.x, ray.d.z);
  const o = [ox, ray.o.y, oz];
  const d = [dx, ray.d.y, dz];
  const lo = [-f.hw, y0, -f.hd];
  const hi = [f.hw, y1, f.hd];
  let tin = -Infinity;
  let tout = Infinity;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return null;
      continue;
    }
    let t1 = (lo[i] - o[i]) / d[i];
    let t2 = (hi[i] - o[i]) / d[i];
    let s = -1; // entering through the low face
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tin) {
      tin = t1;
      axis = i;
      sign = s;
    }
    tout = Math.min(tout, t2);
  }
  if (tin > tout || tin <= 0 || axis < 0) return null;
  return { t: tin, face: axis !== 1 ? 'side' : sign > 0 ? 'top' : 'bottom' };
}

/** Ray vs. the basket (an upright cylinder: its opening or its side wall); the distance, or null. */
function rayPot(ray: Ray, f: Furn): number | null {
  const R = f.hw;
  let best: number | null = null;
  if (ray.d.y < 0) {
    const t = (f.top - ray.o.y) / ray.d.y;
    if (t > 0 && Math.hypot(ray.o.x + ray.d.x * t - f.x, ray.o.z + ray.d.z * t - f.z) <= R) best = t;
  }
  const ox = ray.o.x - f.x;
  const oz = ray.o.z - f.z;
  const a = ray.d.x ** 2 + ray.d.z ** 2;
  const b = 2 * (ox * ray.d.x + oz * ray.d.z);
  const c = ox * ox + oz * oz - R * R;
  const disc = b * b - 4 * a * c;
  if (a > 1e-9 && disc >= 0) {
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    const y = ray.o.y + ray.d.y * t;
    if (t > 0 && y >= 0 && y <= f.top && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * Something seen through the box's side is *behind* it – that is where a hidden thing really is on
 * the screen: where the ray meets the floor, moved on along the line of sight until an item of
 * radius `r` clears the box – tucked right behind it, hidden by it.
 */
function behindSide(ray: Ray, f: Furn, hitT: number, r: number): Support {
  const tf = ray.d.y < -1e-6 ? -ray.o.y / ray.d.y : hitT;
  const fx = ray.o.x + ray.d.x * tf;
  const fz = ray.o.z + ray.d.z * tf;
  const hl = Math.hypot(ray.d.x, ray.d.z) || 1;
  const ux = ray.d.x / hl;
  const uz = ray.d.z / hl;
  const [lx, lz] = toLocal(f, fx, fz);
  const [dx, dz] = dirToLocal(f, ux, uz);
  const ex = f.hw + r + 0.005;
  const ez = f.hd + r + 0.005;
  let s = 0; // distance to move along the line of sight
  if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
    const sx = Math.abs(dx) > 1e-9 ? ((dx > 0 ? ex : -ex) - lx) / dx : Infinity;
    const sz = Math.abs(dz) > 1e-9 ? ((dz > 0 ? ez : -ez) - lz) / dz : Infinity;
    s = Math.min(sx, sz);
  }
  return { on: 'floor', x: fx + ux * s, z: fz + uz * s, push: [ux, uz] };
}

/**
 * The first surface the pointer ray meets, for an item of radius `r`; null when it points at nothing.
 *  - floor / table top / box top: the item goes there
 *  - the basket, its opening or its side: in it (a container – moving a thing onto it means "in")
 *  - the table's underside (seen from a low camera): under the table
 *  - the box's side: right behind it (see behindSide); the floor beyond is reachable as well
 */
export function pickSupport(ray: Ray, r = 0, furn: Furn[] = FURN_LIST): Support | null {
  const hits: Hit[] = [];
  const at = (t: number): [number, number] => [ray.o.x + ray.d.x * t, ray.o.z + ray.d.z * t];
  if (ray.d.y < -1e-6) {
    const t = -ray.o.y / ray.d.y;
    const [x, z] = at(t);
    hits.push({ t, on: 'floor', x, z });
  }
  for (const f of furn) {
    if (f.kind === 'table') {
      // the top board and the apron band under it: its top or front edge means "on the table";
      // its underside (seen from a low camera) means "under the table" – straight down on the floor
      const h = rayBlock(ray, f, f.clear ?? f.top - 0.06, f.top);
      if (h) {
        const [x, z] = at(h.t);
        hits.push({ t: h.t, on: h.face === 'bottom' ? 'floor' : f.id, x, z });
      }
    } else if (f.kind === 'block') {
      const h = rayBlock(ray, f, 0, f.top);
      if (h) {
        const [x, z] = at(h.t);
        hits.push(h.face === 'top' ? { t: h.t, on: f.id, x, z } : { t: h.t, ...behindSide(ray, f, h.t, r) });
      }
    } else {
      const t = rayPot(ray, f);
      if (t !== null) {
        const [x, z] = at(t);
        hits.push({ t, on: f.id, x, z });
      }
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.t - b.t);
  const { on, x, z, push } = hits[0];
  return push ? { on, x, z, push } : { on, x, z };
}

/* ------------------------------------------------------------------ settling */

const pushOut = (p: [number, number], cx: number, cz: number, minD: number, fallback: [number, number]) => {
  const dx = p[0] - cx;
  const dz = p[1] - cz;
  const d = Math.hypot(dx, dz);
  if (d >= minD) return;
  const [nx, nz] = d > 1e-6 ? [dx / d, dz / d] : fallback;
  p[0] = cx + nx * (minD + 0.002);
  p[1] = cz + nz * (minD + 0.002);
};

/** Would an item of radius r at (x, z) on the floor stand inside furniture, a table leg or a wall? */
function blockedOnFloor(x: number, z: number, r: number, furn: Furn[]): boolean {
  if (x < ROOM.min + r || x > ROOM.max - r || z < ROOM.min + r || z > ROOM.front - r) return true;
  for (const f of furn) {
    if (f.kind === 'block') {
      const [lx, lz] = toLocal(f, x, z);
      if (Math.abs(lx) < f.hw + r && Math.abs(lz) < f.hd + r) return true;
    } else if (f.kind === 'pot') {
      if (Math.hypot(x - f.x, z - f.z) < f.hw + r) return true;
    } else {
      for (const [lx, lz] of f.legs ?? []) {
        const [wx, wz] = toWorld(f, lx, lz);
        if (Math.hypot(x - wx, z - wz) < (f.legR ?? 0) + r) return true;
      }
    }
  }
  return false;
}

const clearOf = (others: Placed[], x: number, z: number, r: number) => others.every((o) => Math.hypot(x - o.x, z - o.z) >= ITEM[o.kind].r + r);

/** The nearest point to `p` where `ok` holds (searching outwards in rings); `p` itself when none is found. */
function nearestFree(p: [number, number], ok: (x: number, z: number) => boolean, step = 0.03, rings = 24): [number, number] {
  if (ok(p[0], p[1])) return p;
  for (let k = 1; k <= rings; k++) {
    const rad = k * step;
    const n = Math.max(8, Math.round((2 * Math.PI * rad) / step));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const x = p[0] + Math.cos(a) * rad;
      const z = p[1] + Math.sin(a) * rad;
      if (ok(x, z)) return [x, z];
    }
  }
  return p;
}

/**
 * Where an item ends up for a support point: out of furniture sides, table legs and walls; on top
 * surfaces; inside the basket. When it is let go (`others` given) and the spot is taken, it moves to
 * the nearest free spot *that keeps the same meaning* – still under the table, still on the box,
 * still in the basket – so a third ball put under the table does not roll out from under it.
 */
export function settle(kind: Kind, s: Support, others: Placed[] = [], furn: Furn[] = FURN_LIST): { on: SurfaceId; x: number; y: number; z: number } {
  const { r } = ITEM[kind];
  const p: [number, number] = [s.x, s.z];
  const fb: [number, number] = s.push ?? [0, 1];

  if (s.on === 'floor') {
    // out of furniture, legs and walls
    for (let pass = 0; pass < 4; pass++) {
      for (const f of furn) {
        if (f.kind === 'block') {
          const [lx, lz] = toLocal(f, p[0], p[1]);
          const ex = f.hw + r - Math.abs(lx);
          const ez = f.hd + r - Math.abs(lz);
          if (ex > 0 && ez > 0) {
            const out: [number, number] = ex < ez ? [Math.sign(lx || 1) * (f.hw + r + 0.002), lz] : [lx, Math.sign(lz || 1) * (f.hd + r + 0.002)];
            [p[0], p[1]] = toWorld(f, out[0], out[1]);
          }
        } else if (f.kind === 'pot') {
          pushOut(p, f.x, f.z, f.hw + r, fb);
        } else {
          for (const [lx, lz] of f.legs ?? []) {
            const [wx, wz] = toWorld(f, lx, lz);
            pushOut(p, wx, wz, (f.legR ?? 0) + r, fb);
          }
        }
      }
      p[0] = Math.min(ROOM.max - r, Math.max(ROOM.min + r, p[0]));
      p[1] = Math.min(ROOM.front - r, Math.max(ROOM.min + r, p[1]));
    }
    // then clear of the other things, staying under the table if it was under the table (or not)
    const mates = others.filter((o) => o.on === 'floor');
    const under = (x: number, z: number) => furn.some((f) => f.kind === 'table' && inFootprint(f, x, z));
    const wasUnder = under(p[0], p[1]);
    const [x, z] = nearestFree(p, (x, z) => under(x, z) === wasUnder && !blockedOnFloor(x, z, r, furn) && clearOf(mates, x, z, r));
    return { on: 'floor', x, y: 0, z };
  }

  const f = furn.find((x) => x.id === s.on);
  if (!f) return { on: 'floor', x: s.x, y: 0, z: s.z };
  const mates = others.filter((o) => o.on === f.id);
  if (f.kind === 'pot') {
    // a crowded basket: things may touch, but never poke through the wicker
    const lim = Math.max(0, (f.inner ?? f.hw) + 0.02 - r);
    const fits = (x: number, z: number) => Math.hypot(x - f.x, z - f.z) <= lim + 1e-9;
    const d = Math.hypot(p[0] - f.x, p[1] - f.z);
    if (d > lim) [p[0], p[1]] = [f.x + ((p[0] - f.x) / d) * lim, f.z + ((p[1] - f.z) / d) * lim];
    const [x, z] = nearestFree(p, (x, z) => fits(x, z) && clearOf(mates, x, z, r), 0.015);
    return { on: f.id, x, y: f.floorY ?? 0, z };
  }
  // table / box top: stay on it (a big cat on the small box may overhang a little, like a real cat)
  const mx = Math.max(0, f.hw - r * 0.8);
  const mz = Math.max(0, f.hd - r * 0.8);
  const [lx, lz] = toLocal(f, p[0], p[1]);
  [p[0], p[1]] = toWorld(f, Math.min(mx, Math.max(-mx, lx)), Math.min(mz, Math.max(-mz, lz)));
  const onTop = (x: number, z: number) => {
    const [ax, az] = toLocal(f, x, z);
    return Math.abs(ax) <= mx + 1e-9 && Math.abs(az) <= mz + 1e-9;
  };
  const [x, z] = nearestFree(p, (x, z) => onTop(x, z) && clearOf(mates, x, z, r));
  return { on: f.id, x, y: f.top, z };
}

/** Height of a carried item: floating above where it would land, over a basket's rim, never through the table top. */
export function carryHeight(kind: Kind, at: { on: SurfaceId; x: number; y: number; z: number }, furn: Furn[] = FURN_LIST): number {
  const { h } = ITEM[kind];
  const f = furn.find((x) => x.id === at.on);
  if (f?.kind === 'pot') return f.top + LIFT * 0.7;
  if (at.on === 'floor') {
    for (const t of furn) {
      if (t.kind === 'table' && inFootprint(t, at.x, at.z)) return Math.max(0, Math.min(LIFT, (t.clear ?? t.top) - h - 0.03));
    }
  }
  return at.y + LIFT;
}

/* ------------------------------------------------------------------ relations */

/** The camera's looking direction along the floor, unit. "Behind" = farther along it. */
export interface Facing {
  fx: number;
  fz: number;
}

/** Does the item stand in this relation to the furniture, seen from `facing`? */
export function holds(rel: Relation, p: Placed, f: Furn, facing: Facing): boolean {
  switch (rel) {
    case 'in':
      return f.kind === 'pot' && p.on === f.id;
    case 'on':
      return f.kind !== 'pot' && p.on === f.id;
    case 'under':
      return f.kind === 'table' && p.on === 'floor' && inFootprint(f, p.x, p.z);
    case 'over':
      return inFootprint(f, p.x, p.z) && p.y >= f.top + 0.05;
    case 'behind':
    case 'front': {
      if (p.on !== 'floor' || inFootprint(f, p.x, p.z)) return false;
      const { r } = ITEM[p.kind];
      const dx = p.x - f.x;
      const dz = p.z - f.z;
      const along = dx * facing.fx + dz * facing.fz;
      const side = dx * -facing.fz + dz * facing.fx;
      const ext = extentAlong(f, facing.fx, facing.fz);
      const sideExt = extentAlong(f, -facing.fz, facing.fx);
      const beyond = rel === 'behind' ? along : -along;
      // beyond the far (or near) side, not too far away, and overlapping it sideways
      return beyond > ext + 0.03 && beyond < ext + 1 + r && Math.abs(side) < sideExt + r * 0.6;
    }
  }
}

/** A good resting spot for the relation (for the hint marker and Lexi-style demo). */
export function goalSpot(rel: Relation, f: Furn, kind: Kind, facing: Facing): V3 {
  const { r } = ITEM[kind];
  switch (rel) {
    case 'in':
      return { x: f.x, y: f.floorY ?? 0, z: f.z };
    case 'on':
      return { x: f.x, y: f.top, z: f.z };
    case 'under':
      return { x: f.x, y: 0, z: f.z };
    case 'over':
      return { x: f.x, y: f.top + 0.22, z: f.z };
    case 'behind':
    case 'front': {
      const k = (extentAlong(f, facing.fx, facing.fz) + r + (rel === 'behind' ? 0.08 : 0.12)) * (rel === 'behind' ? 1 : -1);
      return { x: f.x + facing.fx * k, y: 0, z: f.z + facing.fz * k };
    }
  }
}

/* ------------------------------------------------------------------ camera framing */

export interface ViewSpec {
  elev: number; // degrees above the floor
  azim: number; // degrees around the room, 0 = from the open front (+z)
  lookY?: number; // look at this height instead of the middle of the things in view
}
export interface CameraPose {
  pos: V3;
  target: V3;
}

const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a: V3, b: V3, k = 1): V3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

/** The floor direction a view looks along. */
export function facingOf(spec: ViewSpec): Facing {
  const a = deg(spec.azim);
  return { fx: -Math.sin(a), fz: -Math.cos(a) };
}

/**
 * Places the camera for a view so that every point fits on screen (with a margin), as close as
 * possible – works for any screen shape, from a portrait phone to a landscape tablet.
 */
export function frameView(spec: ViewSpec, pts: V3[], aspect: number, vfovDeg = 40, margin = 0.86): CameraPose {
  const el = deg(spec.elev);
  const az = deg(spec.azim);
  const back: V3 = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) };
  const f = norm({ x: -back.x, y: -back.y, z: -back.z });
  const right = norm(cross(f, { x: 0, y: 1, z: 0 }));
  const up = cross(right, f);
  const tv = Math.tan(deg(vfovDeg) / 2);
  const th = tv * aspect;

  const lo = { x: Infinity, y: Infinity, z: Infinity };
  const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of pts) {
    lo.x = Math.min(lo.x, p.x); lo.y = Math.min(lo.y, p.y); lo.z = Math.min(lo.z, p.z);
    hi.x = Math.max(hi.x, p.x); hi.y = Math.max(hi.y, p.y); hi.z = Math.max(hi.z, p.z);
  }
  let target: V3 = { x: (lo.x + hi.x) / 2, y: spec.lookY ?? (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 };

  // largest normalized screen offset of any point for a camera `d` away from the target
  const spread = (d: number) => {
    const pos = add(target, back, d);
    let m = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      const v = sub(p, pos);
      const z = dot(v, f);
      if (z <= 0.05) return { m: Infinity, cx: 0, cy: 0 };
      const sx = dot(v, right) / (z * th);
      const sy = dot(v, up) / (z * tv);
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
      m = Math.max(m, Math.abs(sx), Math.abs(sy));
    }
    return { m: m / margin, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  };
  const fit = () => {
    let a = 0.3;
    let b = 40;
    for (let i = 0; i < 40; i++) {
      const mid = (a + b) / 2;
      if (spread(mid).m > 1) a = mid;
      else b = mid;
    }
    return b;
  };

  let d = fit();
  for (let i = 0; i < 3; i++) {
    // centre the picture: slide the target sideways (and up/down unless the height is fixed)
    const { cx, cy } = spread(d);
    target = add(target, right, cx * d * th);
    if (spec.lookY === undefined) target = add(target, up, cy * d * tv);
    d = fit();
  }
  return { pos: add(target, back, d), target };
}
