import { describe, expect, it } from 'vitest';
import {
  EXERCISES,
  ExerciseRun,
  FeatureFuser,
  poseMatch,
  Swing,
  TUNING,
  type Exercise,
  type HoldStep,
  type MouthFeatures,
  type RawFace,
  type RunEvent,
} from './mirror/exercises';
import { GAME_BY_ID } from './content';
import { mixPose, REST, SHAPES } from './mouth';

const feat = (p: Partial<MouthFeatures> = {}): MouthFeatures => ({
  open: 0, smile: 0, pucker: 0, tongue: 0, tongueSeen: false, tongueOut: 0, tongueX: null, teeth: 0, gap: 0.01, size: 0.5, ...p,
});
const raw = (p: Partial<RawFace> = {}): RawFace => ({ blend: {}, width: 0.4, gap: 0.01, size: 0.5, px: null, ...p });

/** Feeds the run one reading every 33 ms (≈30 fps) for `ms`, collecting the events. */
function drive(run: ExerciseRun, at: (t: number) => MouthFeatures | null, ms: number, t0 = 0): RunEvent[] {
  const out: RunEvent[] = [];
  for (let t = t0; t < t0 + ms; t += 33) out.push(...run.update(at(t), 33, t));
  return out;
}
/** A one-step exercise: the fence, held for `ms`. */
const fenceFor = (ms: number): Exercise => ({ id: 'test', finish: '', steps: [{ ...(EXERCISES['fence-tube'].steps[0] as HoldStep), ms }] });

describe('smart mirror: rep counting', () => {
  it('counts each swing once and ignores jitter', () => {
    const s = new Swing(0.02);
    let troughs = 0;
    let peaks = 0;
    for (let i = 0; i < 300; i++) {
      const v = 0.06 + 0.03 * Math.sin((i / 30) * Math.PI * 2) + (i % 2 ? 0.003 : -0.003); // 10 cycles + noise
      const turn = s.push(v);
      if (turn === 'trough') troughs++;
      if (turn === 'peak') peaks++;
    }
    expect(troughs).toBeGreaterThanOrEqual(9);
    expect(troughs).toBeLessThanOrEqual(10);
    expect(Math.abs(peaks - troughs)).toBeLessThanOrEqual(1);

    const still = new Swing(0.02);
    let turns = 0;
    for (let i = 0; i < 300; i++) if (still.push(0.06 + (i % 3) * 0.004)) turns++;
    expect(turns).toBe(0);
  });
});

describe('smart mirror: features', () => {
  it('reads smile, tube and open jaw from blendshapes', () => {
    const fz = new FeatureFuser();
    expect(fz.push(raw({ blend: { mouthSmileLeft: 0.7, mouthSmileRight: 0.6 } })).smile).toBeCloseTo(0.65);
    expect(fz.push(raw({ blend: { mouthPucker: 0.8 } })).pucker).toBeCloseTo(0.8);
    expect(fz.push(raw({ blend: { jawOpen: 0.6 } })).open).toBeCloseTo(0.6);
  });

  it('learns the child’s relaxed mouth width before trusting geometry', () => {
    const fz = new FeatureFuser();
    expect(fz.push(raw({ width: 0.48 })).smile).toBe(0); // no baseline yet: a wide mouth alone proves nothing
    for (let i = 0; i < TUNING.calibFrames; i++) fz.push(raw({ width: 0.4 }));
    expect(fz.push(raw({ width: 0.48 })).smile).toBeGreaterThanOrEqual(TUNING.smile); // 20 % wider than relaxed = smile
    expect(fz.push(raw({ width: 0.31 })).pucker).toBeGreaterThanOrEqual(TUNING.pucker); // narrower = tube
    // a long-held smile (with weak blendshapes) must not become the new "relaxed" width
    for (let i = 0; i < 300; i++) fz.push(raw({ width: 0.48 }));
    expect(fz.push(raw({ width: 0.48 })).smile).toBeGreaterThanOrEqual(TUNING.smile);
  });

  it('needs enough mouth pixels before believing the tongue colour', () => {
    const fz = new FeatureFuser();
    const px = { n: 200, tongue: 0.6, teeth: 0, dark: 0.2, tongueX: 0.5 };
    const seen = fz.push(raw({ px }));
    expect(seen.tongueSeen).toBe(true);
    expect(seen.tongueX).toBe(0.5);
    const tiny = fz.push(raw({ px: { ...px, n: 5 } }));
    expect(tiny.tongueSeen).toBe(false);
    expect(tiny.tongueX).toBeNull();
    expect(fz.push(raw({ blend: { tongueOut: 0.5 } })).tongueSeen).toBe(true); // MediaPipe's own score also counts
  });
});

describe('smart mirror: positions', () => {
  it('fence = smile with teeth together; tube = lips forward; cup = wide open + tongue out', () => {
    expect(poseMatch('fence', feat({ smile: 0.6 }))).toBe(1);
    expect(poseMatch('fence', feat({ smile: 0.6, open: 0.7 }))).toBeLessThan(1); // that is a laugh, not a fence
    expect(poseMatch('fence', feat({ smile: 0.2 }))).toBeLessThan(1);
    expect(poseMatch('tube', feat({ pucker: 0.6 }))).toBe(1);
    expect(poseMatch('tube', feat({ pucker: 0.6, smile: 0.7 }))).toBeLessThan(1);
    expect(poseMatch('cup', feat({ open: 0.5, tongueOut: 1 }))).toBe(1);
    expect(poseMatch('cup', feat({ open: 0.5, tongueOut: 0 }))).toBe(0); // open mouth without tongue
    expect(poseMatch('cup', feat({ open: 0.05, tongueOut: 1 }))).toBe(0);
  });
});

describe('smart mirror: running an exercise', () => {
  it('fills a hold meter only while armed and the position is held, then reports done once', () => {
    const run = new ExerciseRun(fenceFor(1000));
    expect(drive(run, () => feat({ smile: 0.8 }), 2000)).toEqual([]); // Lexi is still showing it: not armed
    run.arm();
    const ev = drive(run, () => feat({ smile: 0.8 }), 1200);
    expect(ev).toEqual([{ type: 'done', index: 0, auto: true, last: true }]);
    expect(drive(run, () => feat({ smile: 0.8 }), 1000)).toEqual([]);
    expect(run.next()).toBe(false);
    expect(run.finished).toBe(true);
  });

  it('never resets the meter when the position slips – it drains slowly (errorless)', () => {
    const run = new ExerciseRun(fenceFor(3000));
    run.arm();
    drive(run, () => feat({ smile: 0.8 }), 1500);
    const held = run.progress;
    expect(held).toBeGreaterThan(0.45);
    drive(run, () => feat(), 600, 1500);
    expect(run.progress).toBeGreaterThan(held - 0.1);
    expect(run.progress).toBeLessThan(held);
  });

  it('gives a gentle hint after a stall, matching what is missing', () => {
    const run = new ExerciseRun(EXERCISES['fence-tube']);
    run.arm();
    drive(run, () => feat({ smile: 0.6, teeth: 0 }), 1000);
    expect(run.hint).toBeNull(); // held: no hint
    drive(run, () => feat({ smile: 0.1 }), TUNING.hintAfterMs + 200, 1000);
    expect(run.hint).toBe('smile');
    drive(run, () => null, 1000, 5000);
    expect(run.hint).toBe('face');
  });

  it('window: counts open → close cycles', () => {
    const run = new ExerciseRun(EXERCISES.window);
    run.arm();
    const ev = drive(run, (t) => feat({ open: Math.floor(t / 400) % 2 ? 0.05 : 0.7 }), 5 * 800 + 100);
    expect(ev.filter((e) => e.type === 'rep')).toHaveLength(5);
    expect(ev[ev.length - 1]).toMatchObject({ type: 'done', auto: true });
  });

  it('dough: a pat counts only with the tongue between the lips', () => {
    const lips = (t: number) => 0.06 + 0.03 * Math.sin((t / 500) * Math.PI * 2); // 2 pats a second
    const noTongue = new ExerciseRun(EXERCISES.dough);
    noTongue.arm();
    drive(noTongue, (t) => feat({ gap: lips(t) }), 4000);
    expect(noTongue.reps).toBe(0);
    expect(noTongue.hint).toBe('tongue');

    const withTongue = new ExerciseRun(EXERCISES.dough);
    withTongue.arm();
    const ev = drive(withTongue, (t) => feat({ gap: lips(t), tongue: 0.6, tongueSeen: true }), 4300);
    expect(ev.filter((e) => e.type === 'rep')).toHaveLength(8);
    expect(ev[ev.length - 1]).toMatchObject({ type: 'done', index: 0, last: false });
    expect(withTongue.next()).toBe(true);
    expect(withTongue.step.id).toBe('bite');
  });

  it('brush: every left / right stroke of the tongue counts, but only with the mouth open', () => {
    const tx = (t: number) => Math.sin((t / 1000) * Math.PI * 2) * 0.7; // one left + one right per second
    const shut = new ExerciseRun(EXERCISES.brush);
    shut.arm();
    drive(shut, (t) => feat({ open: 0.02, tongueX: tx(t) }), 4000);
    expect(shut.reps).toBe(0);
    expect(shut.hint).toBe('open');

    const open = new ExerciseRun(EXERCISES.brush);
    open.arm();
    drive(open, (t) => feat({ open: 0.4, tongueX: tx(t) }), 3100);
    expect(open.reps).toBeGreaterThanOrEqual(5);
    expect(open.reps).toBeLessThanOrEqual(6);
  });

  it('without a camera the grown-up drives it with taps and a timer (not scored as camera-seen)', () => {
    const reps = new ExerciseRun(EXERCISES.window);
    expect(reps.tapRep()).toEqual([]); // not armed yet
    reps.arm();
    const taps = Array.from({ length: 5 }, () => reps.tapRep()).flat();
    expect(taps[taps.length - 1]).toEqual({ type: 'done', index: 0, auto: false, last: true });

    const hold = new ExerciseRun(EXERCISES.cup);
    hold.arm();
    let ev: RunEvent[] = [];
    for (let t = 0; t < 3100 && !ev.length; t += 50) ev = hold.tickHold(50);
    expect(ev).toEqual([{ type: 'done', index: 0, auto: false, last: false }]);
  });
});

describe('smart mirror: content', () => {
  it('every mode of the game has an exercise, and every demo shape exists', () => {
    for (const m of GAME_BY_ID.mirror.modes) expect(EXERCISES[m.id]?.steps.length).toBeGreaterThan(0);
    for (const ex of Object.values(EXERCISES)) {
      for (const s of ex.steps) {
        for (const d of s.demo) expect(SHAPES[d.shape], `${ex.id}/${s.id}: ${d.shape}`).toBeDefined();
        if (s.kind === 'hold') {
          expect(s.ms).toBeGreaterThanOrEqual(3000); // the method: hold 3–5 s
          expect(s.ms).toBeLessThanOrEqual(5000);
        }
      }
    }
  });

  it('Lexi can show the tongue exercises', () => {
    expect(SHAPES.CUP.out).toBeGreaterThan(0.5);
    expect(SHAPES.CUP.cup).toBe(1);
    expect(SHAPES.FENCE.wide).toBe(1);
    expect(SHAPES.TUBE.wide).toBe(-1);
    expect(SHAPES.BRUSH_LOW_L.tx).toBe(-1);
    const half = mixPose(REST, SHAPES.CUP, 0.5);
    expect(half.out).toBeCloseTo((SHAPES.CUP.out ?? 0) / 2);
    expect(mixPose(SHAPES.A, SHAPES.E, 1).open).toBe(SHAPES.E.open); // old shapes (no tongue fields) still blend
  });
});
