/**
 * "Do as I say" – the method's Block 3 (understanding grammar and spatial prepositions) as a game,
 * and Module 4's «Выполни поручение». Pure logic: the instructions, where things start, which
 * camera fits each instruction, and how a drop is judged. No three.js here.
 *
 *  3А basic prepositions: in, on, under          ("Put the cat under the table")
 *  3Б harder ones: behind (and its pair, in front of), over – and number ("the apples")
 *  3В two-step instructions                       ("Put the apple in the basket, and the cat on the table")
 */
import {
  extentAlong,
  facingOf,
  FURNITURE,
  goalSpot,
  holds,
  ITEM,
  settle,
  toWorld,
  type Facing,
  type FurnId,
  type Kind,
  type Placed,
  type Relation,
  type V3,
  type ViewSpec,
} from './geometry';

export type Level = 'basic' | 'hard' | 'two';

export interface Goal {
  kind: Kind;
  rel: Relation;
  target: FurnId;
  /** plural ("the apples"): every item of this kind must end up there */
  all?: boolean;
}

export interface Trial {
  /** also the event card id and the recording: public/audio/prompts/room-<id>.mp3 */
  id: string;
  say: string;
  goals: Goal[];
  /** the things in the room for this instruction (the same kind may repeat: "the apples") */
  items: Kind[];
}

const t = (id: string, say: string, goals: Goal[], items: Kind[] = ['cat', 'ball', 'apple']): Trial => ({ id, say, goals, items });
const g = (kind: Kind, rel: Relation, target: FurnId, all = false): Goal => (all ? { kind, rel, target, all } : { kind, rel, target });

/** Each level takes one instruction from every group (two-step: two of the groups), in random order. */
export const POOLS: Record<Level, { groups: Trial[][]; take: number }> = {
  basic: {
    take: 3,
    groups: [
      [t('apple-in-basket', 'Put the apple in the basket.', [g('apple', 'in', 'basket')]), t('ball-in-basket', 'Put the ball in the basket.', [g('ball', 'in', 'basket')])],
      [t('cat-on-table', 'Put the cat on the table.', [g('cat', 'on', 'table')]), t('apple-on-box', 'Put the apple on the box.', [g('apple', 'on', 'box')])],
      [t('cat-under-table', 'Put the cat under the table.', [g('cat', 'under', 'table')]), t('ball-under-table', 'Put the ball under the table.', [g('ball', 'under', 'table')])],
    ],
  },
  hard: {
    take: 4,
    groups: [
      [t('ball-behind-box', 'Hide the ball behind the box.', [g('ball', 'behind', 'box')]), t('cat-behind-basket', 'Put the cat behind the basket.', [g('cat', 'behind', 'basket')])],
      [t('cat-front-box', 'Put the cat in front of the box.', [g('cat', 'front', 'box')]), t('apple-front-basket', 'Put the apple in front of the basket.', [g('apple', 'front', 'basket')])],
      [t('apple-over-basket', 'Hold the apple over the basket.', [g('apple', 'over', 'basket')]), t('ball-over-box', 'Hold the ball over the box.', [g('ball', 'over', 'box')])],
      [
        t('apples-in-basket', 'Put the apples in the basket.', [g('apple', 'in', 'basket', true)], ['apple', 'apple', 'apple', 'ball']),
        t('balls-under-table', 'Put the balls under the table.', [g('ball', 'under', 'table', true)], ['ball', 'ball', 'ball', 'apple']),
      ],
    ],
  },
  two: {
    take: 2,
    groups: [
      [t('apple-basket-cat-table', 'Put the apple in the basket, and the cat on the table.', [g('apple', 'in', 'basket'), g('cat', 'on', 'table')])],
      [t('ball-table-apple-box', 'Put the ball under the table, and the apple on the box.', [g('ball', 'under', 'table'), g('apple', 'on', 'box')])],
      [t('cat-box-ball-basket', 'Put the cat behind the box, and the ball in the basket.', [g('cat', 'behind', 'box'), g('ball', 'in', 'basket')])],
    ],
  },
};

export const ALL_TRIALS: Trial[] = Object.values(POOLS).flatMap((p) => p.groups.flat());
export const levelOf = (mode: string): Level => (mode === 'hard' || mode === 'two' ? mode : 'basic');

const shuffled = <T,>(xs: T[], rnd: () => number): T[] => {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** One play-through of a level; the things in each room come in a random order. */
export function buildSession(level: Level, rnd: () => number = Math.random): Trial[] {
  const { groups, take } = POOLS[level];
  return shuffled(groups, rnd)
    .slice(0, take)
    .map((grp) => grp[Math.floor(rnd() * grp.length)])
    .map((tr) => ({ ...tr, items: shuffled(tr.items, rnd) }));
}

/* ------------------------------------------------------------------ camera per instruction */

/**
 * The best angle for each instruction:
 *  - under: low, nearly level – the space under the table is wide open
 *  - in: high, looking down into the basket
 *  - behind / in front: a raised front view, low enough that the box's front is big on screen –
 *    moving a thing onto the box's front puts it right behind the box, hidden by it, and the floor
 *    farther behind is visible too (see pickSupport)
 *  - over: from the side, a little above the rim – the gap between the thing and the basket shows
 */
const VIEWS: Record<Relation, ViewSpec> = {
  in: { elev: 46, azim: 8 },
  on: { elev: 30, azim: 10 },
  under: { elev: 4, azim: 0, lookY: 0.3 },
  behind: { elev: 32, azim: 6 },
  front: { elev: 32, azim: 6 },
  over: { elev: 8, azim: 0, lookY: 0.42 },
};

export function viewFor(trial: Trial): ViewSpec {
  const rels = trial.goals.map((x) => x.rel);
  if (rels.length === 1) return VIEWS[rels[0]];
  if (rels.includes('behind') || rels.includes('front')) return { elev: 34, azim: 6 };
  if (rels.includes('under')) return { elev: 18, azim: 4 }; // the floor under the table still shows below its apron
  return { elev: 32, azim: 6 };
}

/* ------------------------------------------------------------------ where things start */

const idsFor = (items: Kind[]): string[] => {
  const seen: Partial<Record<Kind, number>> = {};
  return items.map((k) => {
    const n = (seen[k] = (seen[k] ?? 0) + 1);
    return n === 1 ? k : `${k}${n}`;
  });
};

/**
 * A row of things on the floor in front of the furniture they are about (towards the camera), so
 * each one is visible and has to be carried to its place. For "in front of", the row starts behind –
 * far enough back that the furniture does not hide it. For the low views ("over", "under") the row
 * splits around the furniture, so nothing stands between the camera and the place things go.
 */
export function startSpots(trial: Trial): Placed[] {
  const targets = [...new Set(trial.goals.map((x) => x.target))].map((id) => FURNITURE[id]);
  const behindRow = trial.goals.every((x) => x.rel === 'front');
  const over = trial.goals.every((x) => x.rel === 'over');
  const under = trial.goals.every((x) => x.rel === 'under');
  const split = over || under;
  const cx = targets.reduce((s, f) => s + f.x, 0) / targets.length;
  const rowZ = behindRow
    ? Math.min(...targets.map((f) => f.z - extentAlong(f, 0, 1) - 0.75))
    : Math.max(...targets.map((f) => f.z + extentAlong(f, 0, 1) + 0.5));
  const gap = 0.12;
  // "over": clear the whole basket / box; "under": the space between the table's front legs
  const middle = split ? 2 * Math.max(...targets.map((f) => extentAlong(f, 1, 0))) + (over ? 0.3 : -0.05) : 0;
  const half = split ? Math.ceil(trial.items.length / 2) : trial.items.length;
  const widthOf = (ks: Kind[]) => ks.reduce((s, k) => s + 2 * ITEM[k].r, 0) + gap * Math.max(0, ks.length - 1);
  const left = trial.items.slice(0, half);
  let x = split ? cx - middle / 2 - widthOf(left) : cx - widthOf(trial.items) / 2;
  const ids = idsFor(trial.items);
  const out: Placed[] = [];
  trial.items.forEach((kind, i) => {
    const { r } = ITEM[kind];
    if (split && i === half) x = cx + middle / 2;
    const z = rowZ + (behindRow ? -r : r) + (i % 2 ? 0.07 : 0);
    const at = settle(kind, { on: 'floor', x: x + r, z }, out);
    out.push({ id: ids[i], kind, ...at });
    x += 2 * r + gap;
  });
  return out;
}

/** Everything the camera has to show: the furniture involved, the things, and where they go. */
export function focusPoints(trial: Trial, spots: Placed[], facing: Facing): V3[] {
  const pts: V3[] = [];
  const box = (cx: number, cz: number, r: number, y0: number, y1: number) => {
    for (const dx of [-r, r]) for (const dz of [-r, r]) for (const y of [y0, y1]) pts.push({ x: cx + dx, y, z: cz + dz });
  };
  for (const id of new Set(trial.goals.map((x) => x.target))) {
    const f = FURNITURE[id];
    const h = f.kind === 'pot' ? f.top + 0.24 : f.top; // the basket's handle
    for (const lx of [-f.hw, f.hw]) {
      for (const lz of [-f.hd, f.hd]) {
        const [x, z] = toWorld(f, lx, lz);
        pts.push({ x, y: 0, z }, { x, y: h, z });
      }
    }
  }
  for (const s of spots) box(s.x, s.z, ITEM[s.kind].r, 0, ITEM[s.kind].h);
  for (const goal of trial.goals) {
    const p = goalSpot(goal.rel, FURNITURE[goal.target], goal.kind, facing);
    const { r, h } = ITEM[goal.kind];
    box(p.x, p.z, r, p.y, p.y + h);
  }
  return pts;
}

/* ------------------------------------------------------------------ judging one instruction */

/** keep: it counts (part of "the apples" / one of two steps / all done); wrong: it glides back. */
export type Verdict = 'none' | 'wrong' | 'part' | 'goal' | 'done' | 'free';

export const RULES = {
  minMove: 0.12, // a smaller move is a tap or a slip, not an answer
  overMs: 1000, // "over": hold it there this long
  idleHintMs: 12000, // nothing happens for this long: show where it goes
};

/**
 * Errorless, as the method asks: a wrong drop simply glides back. After 2 wrong drops (or a long
 * pause) the other things step away and the place glows; from 3 the right thing shows the move.
 */
export class TrialRun {
  readonly met: boolean[];
  errors = 0;
  /** 0 none · 1 fewer choices + the place glows · 2 the move is shown */
  level: 0 | 1 | 2 = 0;
  done = false;
  overProgress = 0;
  private overMs = 0;
  private idleMs = 0;

  constructor(
    readonly trial: Trial,
    readonly facing: Facing = facingOf(viewFor(trial)),
  ) {
    this.met = trial.goals.map(() => false);
  }

  /** Correct with no wrong drops and no help. */
  get firstTry(): boolean {
    return this.errors === 0 && this.level === 0;
  }

  unmet(): Goal[] {
    return this.trial.goals.filter((_, i) => !this.met[i]);
  }

  /** `p` was let go and now rests there; `all` = every item where it rests now (including `p`). */
  drop(p: Placed, from: Placed, all: Placed[]): Verdict {
    if (this.done) return 'free';
    if (Math.hypot(p.x - from.x, p.z - from.z) < RULES.minMove && p.on === from.on) return 'none';
    this.idleMs = 0;
    for (let i = 0; i < this.trial.goals.length; i++) {
      const goal = this.trial.goals[i];
      if (this.met[i] || goal.kind !== p.kind || goal.rel === 'over') continue;
      const f = FURNITURE[goal.target];
      if (!holds(goal.rel, p, f, this.facing)) continue;
      if (goal.all && !all.filter((q) => q.kind === goal.kind).every((q) => holds(goal.rel, q, f, this.facing))) return 'part';
      return this.meet(i);
    }
    this.errors++;
    this.raise(this.errors >= 3 ? 2 : this.errors >= 2 ? 1 : 0);
    return 'wrong';
  }

  /** While a thing is carried: "over" is held, not dropped. */
  carry(p: Placed, dtMs: number): Verdict | null {
    if (this.done) return null;
    const i = this.trial.goals.findIndex((x, k) => !this.met[k] && x.rel === 'over' && x.kind === p.kind);
    if (i < 0) return null;
    if (holds('over', p, FURNITURE[this.trial.goals[i].target], this.facing)) {
      this.idleMs = 0;
      this.overMs += dtMs;
      this.overProgress = Math.min(1, this.overMs / RULES.overMs);
      if (this.overMs >= RULES.overMs) return this.meet(i);
    } else {
      this.overMs = 0;
      this.overProgress = 0;
    }
    return null;
  }

  /** Time passes with nothing done; true when that turned on a hint. */
  tick(dtMs: number): boolean {
    if (this.done) return false;
    this.idleMs += dtMs;
    return this.idleMs >= RULES.idleHintMs && this.raise(1);
  }

  private meet(i: number): Verdict {
    this.met[i] = true;
    this.overMs = 0;
    this.overProgress = 0;
    if (this.met.every(Boolean)) {
      this.done = true;
      return 'done';
    }
    return 'goal';
  }

  private raise(n: 0 | 1 | 2): boolean {
    if (n <= this.level) return false;
    this.level = n;
    return true;
  }
}
