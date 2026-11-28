import { describe, expect, it } from 'vitest';
import {
  carryHeight,
  extentAlong,
  facingOf,
  frameView,
  FURNITURE,
  holds,
  inFootprint,
  ITEM,
  pickSupport,
  settle,
  type CameraPose,
  type Facing,
  type Furn,
  type Kind,
  type Placed,
  type Ray,
  type Relation,
  type V3,
} from './room/geometry';
import { ALL_TRIALS, buildSession, focusPoints, POOLS, RULES, startSpots, TrialRun, viewFor, type Trial } from './room/trials';
import { GAME_BY_ID } from './content';

const { table, box, basket } = FURNITURE;
const FRONT: Facing = { fx: 0, fz: -1 }; // looking from the open side of the room
const unit = (v: V3): V3 => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const rayTo = (from: V3, to: V3): Ray => ({ o: from, d: unit({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }) });
const place = (kind: Kind, at: { on: Placed['on']; x: number; y: number; z: number }, id: string = kind): Placed => ({ id, kind, ...at });

/** Where a point lands on screen (-1..1) for a camera pose. */
function project(pose: CameraPose, p: V3, aspect: number, vfov = 40) {
  const f = unit({ x: pose.target.x - pose.pos.x, y: pose.target.y - pose.pos.y, z: pose.target.z - pose.pos.z });
  const right = unit({ x: -f.z, y: 0, z: f.x });
  const up = { x: right.y * f.z - right.z * f.y, y: right.z * f.x - right.x * f.z, z: right.x * f.y - right.y * f.x };
  const v = { x: p.x - pose.pos.x, y: p.y - pose.pos.y, z: p.z - pose.pos.z };
  const z = v.x * f.x + v.y * f.y + v.z * f.z;
  const tv = Math.tan((vfov * Math.PI) / 360);
  return { x: (v.x * right.x + v.y * right.y + v.z * right.z) / (z * tv * aspect), y: (v.x * up.x + v.y * up.y + v.z * up.z) / (z * tv), z };
}

describe('room: where the pointer lands', () => {
  it('lands on the floor, the table top, the box top and in the basket', () => {
    const down = (x: number, z: number) => pickSupport({ o: { x, y: 3, z }, d: { x: 0, y: -1, z: 0 } });
    expect(down(0.5, 1.5)?.on).toBe('floor');
    expect(down(table.x, table.z)?.on).toBe('table');
    expect(down(box.x, box.z)?.on).toBe('box');
    expect(down(basket.x, basket.z)?.on).toBe('basket');
  });

  it('a low camera sees under the table: the floor there, or its underside, both mean "under"', () => {
    const eye = { x: table.x, y: 0.45, z: table.z + 2.5 };
    const floor = pickSupport(rayTo(eye, { x: table.x + 0.1, y: 0, z: table.z }));
    expect(floor?.on).toBe('floor');
    expect(inFootprint(table, floor!.x, floor!.z)).toBe(true);
    // a ray that passes below the apron and meets the underside of the top
    const underside = pickSupport(rayTo(eye, { x: table.x, y: table.clear!, z: table.z - 0.25 }));
    expect(underside?.on).toBe('floor');
    expect(inFootprint(table, underside!.x, underside!.z)).toBe(true);
    expect(pickSupport(rayTo(eye, { x: table.x, y: 0.7, z: table.z + table.hd }))?.on).toBe('table'); // its front edge
  });

  it('a thing moved onto the box front goes right behind the box – hidden, not in front of it', () => {
    const eye = { x: box.x, y: 1.6, z: box.z + 2.6 };
    const s = pickSupport(rayTo(eye, { x: box.x, y: 0.2, z: box.z + 0.21 }), ITEM.ball.r)!;
    expect(s.on).toBe('floor');
    const p = place('ball', settle('ball', s));
    expect(holds('behind', p, box, FRONT)).toBe(true);
    expect(box.z - p.z).toBeLessThan(extentAlong(box, 0, 1) + ITEM.ball.r + 0.05); // tucked right behind, not far away
    // hidden: the line of sight to its bottom goes through the box's side
    expect(pickSupport(rayTo(eye, { x: p.x, y: 0.05, z: p.z }), ITEM.ball.r)?.push).toBeDefined();
  });

  it('the basket is a container: moving a thing onto it – opening or side – puts it in', () => {
    const eye = { x: basket.x, y: 1.2, z: basket.z + 2.6 };
    expect(pickSupport(rayTo(eye, { x: basket.x, y: basket.top, z: basket.z }))?.on).toBe('basket');
    expect(pickSupport(rayTo(eye, { x: basket.x, y: 0.15, z: basket.z + basket.hw }))?.on).toBe('basket');
  });

  it('points at nothing above the horizon', () => {
    expect(pickSupport({ o: { x: 0, y: 1, z: 2 }, d: { x: 0, y: 0.2, z: -0.98 } })).toBeNull();
  });
});

describe('room: settling', () => {
  it('keeps things out of solid furniture and table legs, and inside the room', () => {
    const inBox = settle('ball', { on: 'floor', x: box.x, z: box.z + 0.1 });
    expect(inFootprint(box, inBox.x, inBox.z, ITEM.ball.r - 0.01)).toBe(false);
    const inBasketWall = settle('cat', { on: 'floor', x: basket.x + 0.1, z: basket.z });
    expect(Math.hypot(inBasketWall.x - basket.x, inBasketWall.z - basket.z)).toBeGreaterThanOrEqual(basket.hw + ITEM.cat.r);
    const wall = settle('cat', { on: 'floor', x: -2.99, z: -2.99 });
    expect(wall.x).toBeGreaterThan(-2.9 + ITEM.cat.r - 0.05);
  });

  it('keeps things on top surfaces and inside the basket, apart from each other', () => {
    const edge = settle('apple', { on: 'table', x: table.x + 0.59, z: table.z });
    expect(edge.y).toBe(table.top);
    expect(edge.x).toBeLessThan(table.x + table.hw);
    const apples: Placed[] = [];
    for (let i = 0; i < 3; i++) apples.push(place('apple', settle('apple', { on: 'basket', x: basket.x, z: basket.z }, apples), `apple${i}`));
    for (const a of apples) expect(Math.hypot(a.x - basket.x, a.z - basket.z)).toBeLessThanOrEqual((basket.inner ?? 0) + 0.02 - ITEM.apple.r + 1e-9);
    expect(Math.hypot(apples[0].x - apples[1].x, apples[0].z - apples[1].z)).toBeGreaterThan(ITEM.apple.r * 1.9);
  });

  it('a taken spot moves the next thing to the nearest free spot that keeps the meaning', () => {
    // three balls all aimed at the middle under the table: all stay under it (regression)
    const balls: Placed[] = [];
    for (let i = 0; i < 3; i++) balls.push(place('ball', settle('ball', { on: 'floor', x: table.x, z: table.z, push: [0, -1] }, balls), `ball${i}`));
    for (const b of balls) expect(holds('under', b, table, FRONT), b.id).toBe(true);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(balls[i].x - balls[j].x, balls[i].z - balls[j].z)).toBeGreaterThanOrEqual(2 * ITEM.ball.r - 1e-9);
    // two apples on the small box
    const a1 = place('apple', settle('apple', { on: 'box', x: box.x, z: box.z }), 'a1');
    const a2 = place('apple', settle('apple', { on: 'box', x: box.x, z: box.z }, [a1]), 'a2');
    expect(a2.on).toBe('box');
    expect(Math.hypot(a2.x - a1.x, a2.z - a1.z)).toBeGreaterThanOrEqual(2 * ITEM.apple.r - 1e-9);
    // a thing dropped next to the table stays out from under it
    const outside = settle('ball', { on: 'floor', x: table.x, z: table.z + table.hd + 0.16 }, balls);
    expect(inFootprint(table, outside.x, outside.z)).toBe(false);
  });

  it('carries things above where they land – over the basket rim, never through the table', () => {
    expect(carryHeight('apple', { on: 'basket', x: basket.x, y: basket.floorY!, z: basket.z })).toBeGreaterThan(basket.top + 0.05);
    const under = carryHeight('cat', { on: 'floor', x: table.x, y: 0, z: table.z });
    expect(under + ITEM.cat.h).toBeLessThan(table.clear!);
  });
});

describe('room: relations', () => {
  it('in, on, under, over', () => {
    expect(holds('in', place('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }), basket, FRONT)).toBe(true);
    expect(holds('on', place('cat', { on: 'table', x: table.x, y: table.top, z: table.z }), table, FRONT)).toBe(true);
    expect(holds('under', place('cat', { on: 'floor', x: table.x, y: 0, z: table.z }), table, FRONT)).toBe(true);
    expect(holds('under', place('cat', { on: 'floor', x: table.x, y: 0, z: table.z + 1 }), table, FRONT)).toBe(false);
    expect(holds('over', place('apple', { on: 'basket', x: basket.x, y: 0.5, z: basket.z }), basket, FRONT)).toBe(true);
    expect(holds('over', place('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }), basket, FRONT)).toBe(false); // that is "in"
  });

  it('behind and in front depend on where the camera looks from', () => {
    const back = place('ball', { on: 'floor', x: box.x, y: 0, z: box.z - 0.5 });
    const ahead = place('ball', { on: 'floor', x: box.x, y: 0, z: box.z + 0.5 });
    const aside = place('ball', { on: 'floor', x: box.x + 0.9, y: 0, z: box.z - 0.5 });
    const far = place('ball', { on: 'floor', x: box.x, y: 0, z: box.z - 2 });
    expect(holds('behind', back, box, FRONT)).toBe(true);
    expect(holds('front', ahead, box, FRONT)).toBe(true);
    expect(holds('behind', ahead, box, FRONT)).toBe(false);
    expect(holds('behind', aside, box, FRONT)).toBe(false); // beside it, not hidden by it
    expect(holds('behind', far, box, FRONT)).toBe(false); // across the room is not "behind the box"
    expect(holds('behind', ahead, box, { fx: 0, fz: 1 })).toBe(true); // seen from the other side
  });
});

describe('room: camera for every instruction', () => {
  const aspects = [0.55, 1.6]; // portrait phone, landscape tablet

  it('fits everything involved on screen', () => {
    for (const trial of ALL_TRIALS) {
      const spec = viewFor(trial);
      const pts = focusPoints(trial, startSpots(trial), facingOf(spec));
      for (const aspect of aspects) {
        const pose = frameView(spec, pts, aspect);
        for (const p of pts) {
          const s = project(pose, p, aspect);
          expect(s.z, trial.id).toBeGreaterThan(0);
          expect(Math.abs(s.x), `${trial.id} x @${aspect}`).toBeLessThanOrEqual(1);
          expect(Math.abs(s.y), `${trial.id} y @${aspect}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('"under" looks in under the table: its middle and its back are both open to the camera', () => {
    for (const tr of ALL_TRIALS.filter((x) => x.goals.some((g) => g.rel === 'under'))) {
      const spec = viewFor(tr);
      for (const aspect of aspects) {
        const pose = frameView(spec, focusPoints(tr, startSpots(tr), facingOf(spec)), aspect);
        for (const dz of [0, -table.hd * 0.7]) {
          const s = pickSupport(rayTo(pose.pos, { x: table.x, y: 0, z: table.z + dz }));
          expect(s?.on, `${tr.id} @${aspect}`).toBe('floor');
          expect(inFootprint(table, s!.x, s!.z), `${tr.id} @${aspect}`).toBe(true);
        }
      }
    }
  });

  /** The child aims at a point on screen: does that put the item in the asked place? */
  function aimAndDrop(trial: Trial, aspect: number, kind: Kind, rel: Relation, f: Furn, aim: V3): boolean {
    const spec = viewFor(trial);
    const facing = facingOf(spec);
    const pose = frameView(spec, focusPoints(trial, startSpots(trial), facing), aspect);
    const s = pickSupport(rayTo(pose.pos, aim), ITEM[kind].r);
    if (!s) return false;
    const at = settle(kind, s);
    return holds(rel, place(kind, rel === 'over' ? { ...at, y: carryHeight(kind, at) } : at), f, facing);
  }

  it('every goal can be reached from its own camera – including right behind the box', () => {
    for (const trial of ALL_TRIALS) {
      for (const goal of trial.goals) {
        const f = FURNITURE[goal.target];
        const facing = facingOf(viewFor(trial));
        const ext = extentAlong(f, facing.fx, facing.fz);
        const along = (k: number, y: number): V3 => ({ x: f.x + facing.fx * k, y, z: f.z + facing.fz * k });
        const farBehind = along(ext + ITEM[goal.kind].r + 0.75, 0);
        const aims: V3[] = {
          in: [{ x: f.x, y: f.top, z: f.z }, along(-ext, f.top * 0.5)], // its opening, or its side
          on: [{ x: f.x, y: f.top, z: f.z }],
          under: [{ x: f.x, y: 0, z: f.z }],
          over: [{ x: f.x, y: f.top, z: f.z }],
          // the box: onto its front puts it right behind (the floor farther back may be hidden by the
          // box itself from a close camera); the basket: the open floor beyond it
          behind: f.kind === 'block' ? [along(-ext, f.top * 0.5)] : [farBehind],
          front: [along(-(ext + ITEM[goal.kind].r + 0.15), 0)],
        }[goal.rel];
        for (const aspect of aspects) {
          for (const aim of aims) expect(aimAndDrop(trial, aspect, goal.kind, goal.rel, f, aim), `${trial.id}: ${goal.rel} @${aspect}`).toBe(true);
        }
      }
    }
  });
});

describe('room: instructions', () => {
  it('follow the method: 3А in/on/under, 3Б behind/over/number, 3В two steps', () => {
    const rels = (lvl: keyof typeof POOLS) => new Set(POOLS[lvl].groups.flat().flatMap((x) => x.goals.map((y) => y.rel)));
    expect([...rels('basic')].sort()).toEqual(['in', 'on', 'under']);
    expect(rels('hard').has('behind') && rels('hard').has('over')).toBe(true);
    expect(POOLS.hard.groups.flat().some((x) => x.goals.some((y) => y.all))).toBe(true); // number: "the apples"
    expect(POOLS.two.groups.flat().every((x) => x.goals.length === 2)).toBe(true);
    for (const m of GAME_BY_ID.room.modes) expect(Object.keys(POOLS)).toContain(m.id);
  });

  it('a session takes one instruction from each group', () => {
    const s = buildSession('basic');
    expect(s).toHaveLength(3);
    expect(new Set(s.map((x) => x.goals[0].rel)).size).toBe(3);
    expect(buildSession('hard')).toHaveLength(4);
    expect(buildSession('two')).toHaveLength(2);
  });

  it('things start where nothing is done yet, apart, and not inside furniture', () => {
    for (const trial of ALL_TRIALS) {
      const spots = startSpots(trial);
      expect(spots).toHaveLength(trial.items.length);
      expect(new Set(spots.map((s) => s.id)).size).toBe(spots.length);
      const facing = facingOf(viewFor(trial));
      for (const goal of trial.goals) {
        for (const s of spots) if (s.kind === goal.kind) expect(holds(goal.rel, s, FURNITURE[goal.target], facing), `${trial.id}: ${s.id}`).toBe(false);
      }
      // the low views must see the place: nothing starts right in front of it
      if (trial.goals.every((g) => g.rel === 'over')) {
        const f = FURNITURE[trial.goals[0].target];
        for (const s of spots) expect(Math.abs(s.x - f.x), `${trial.id}: ${s.id} blocks the view`).toBeGreaterThan(extentAlong(f, 1, 0) + ITEM[s.kind].r * 0.5);
      }
      if (trial.goals.every((g) => g.rel === 'under')) {
        const legSpan = Math.max(...table.legs!.map(([lx]) => lx));
        for (const s of spots) expect(Math.abs(s.x - table.x) - ITEM[s.kind].r, `${trial.id}: ${s.id} blocks the view`).toBeGreaterThanOrEqual(legSpan);
      }
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          const gap = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) - ITEM[spots[i].kind].r - ITEM[spots[j].kind].r;
          expect(gap, `${trial.id}: ${spots[i].id}/${spots[j].id}`).toBeGreaterThan(-0.005);
        }
      }
    }
  });
});

describe('room: judging (errorless)', () => {
  const trial = (id: string) => ALL_TRIALS.find((x) => x.id === id)!;
  const from = (kind: Kind, id: string = kind): Placed => place(kind, { on: 'floor', x: 0, y: 0, z: 1 }, id);

  it('a right drop finishes; a wrong one glides back and, repeated, brings the hints', () => {
    const run = new TrialRun(trial('cat-under-table'), FRONT);
    const under = place('cat', { on: 'floor', x: table.x, y: 0, z: table.z });
    const onTop = place('cat', { on: 'table', x: table.x, y: table.top, z: table.z });
    const ball = place('ball', { on: 'floor', x: table.x, y: 0, z: table.z });
    expect(run.drop(place('cat', { on: 'floor', x: 0.05, y: 0, z: 1 }), from('cat'), [])).toBe('none'); // a tap, not an answer
    expect(run.drop(onTop, from('cat'), [])).toBe('wrong');
    expect(run.level).toBe(0);
    expect(run.drop(ball, from('ball'), [])).toBe('wrong'); // the right place, the wrong thing
    expect(run.level).toBe(1);
    expect(run.drop(onTop, from('cat'), [])).toBe('wrong');
    expect(run.level).toBe(2);
    expect(run.drop(under, from('cat'), [])).toBe('done');
    expect(run.firstTry).toBe(false);
    expect(run.drop(onTop, from('cat'), [])).toBe('free');
  });

  it('"the apples" needs all of them', () => {
    const run = new TrialRun(trial('apples-in-basket'), FRONT);
    const inB = (id: string) => place('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }, id);
    const out = (id: string) => from('apple', id);
    expect(run.drop(inB('apple'), out('apple'), [inB('apple'), out('apple2'), out('apple3')])).toBe('part');
    expect(run.drop(inB('apple2'), out('apple2'), [inB('apple'), inB('apple2'), out('apple3')])).toBe('part');
    expect(run.drop(inB('apple3'), out('apple3'), [inB('apple'), inB('apple2'), inB('apple3')])).toBe('done');
    expect(run.firstTry).toBe(true);
  });

  it('"over" is held, not dropped: letting it fall in is "in", not "over"', () => {
    const run = new TrialRun(trial('apple-over-basket'), FRONT);
    expect(run.drop(place('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }), from('apple'), [])).toBe('wrong');
    const above = place('apple', { on: 'basket', x: basket.x, y: carryHeight('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }), z: basket.z });
    expect(run.carry(above, RULES.overMs / 2)).toBeNull();
    expect(run.overProgress).toBeCloseTo(0.5);
    expect(run.carry(place('apple', { on: 'floor', x: 0, y: 0.18, z: 1 }), 50)).toBeNull(); // moved away: starts again
    expect(run.overProgress).toBe(0);
    expect(run.carry(above, RULES.overMs / 2)).toBeNull();
    expect(run.carry(above, RULES.overMs / 2 + 1)).toBe('done');
  });

  it('two steps in any order; a long pause brings the first hint', () => {
    const run = new TrialRun(trial('apple-basket-cat-table'), FRONT);
    expect(run.drop(place('cat', { on: 'table', x: table.x, y: table.top, z: table.z }), from('cat'), [])).toBe('goal');
    expect(run.tick(RULES.idleHintMs - 1)).toBe(false);
    expect(run.tick(2)).toBe(true);
    expect(run.level).toBe(1);
    expect(run.drop(place('apple', { on: 'basket', x: basket.x, y: 0.03, z: basket.z }), from('apple'), [])).toBe('done');
  });
});
