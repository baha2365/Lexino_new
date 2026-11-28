/**
 * Smart mirror – articulation gymnastics (method, Module 2: «Умное зеркало»).
 *
 * Pure logic, no browser APIs, so it can be unit-tested:
 *  - what each exercise asks for (steps, Lexi's demo, the words on screen),
 *  - how one camera reading becomes "holding the fence" or "one more pat",
 *  - the step-by-step run of an exercise (hold meters, rep counters, gentle hints).
 *
 * Lips and jaw come from MediaPipe's face blendshapes (reliable). The tongue is not tracked by
 * face models, so tongue exercises also look at the colours inside the open mouth (see camera.ts).
 * Every threshold is in TUNING: adjust them on real children and phones with the debug panel.
 */

/* ------------------------------------------------------------------ exercises */

/** A position Lexi glides to; `shape` is a key of SHAPES in src/lib/mouth.ts. */
export interface DemoFrame {
  shape: string;
  ms: number;
  move?: number;
}

export type HoldPose = 'fence' | 'tube' | 'cup';
export type RepKind = 'window' | 'pat' | 'bite' | 'brush';

interface StepBase {
  /** Also the event card id and the voice prompt: public/audio/prompts/mirror-<id>.mp3 */
  id: string;
  /** Instruction for the child (and the grown-up reading along). */
  say: string;
  demo: DemoFrame[];
  /** Lexi keeps repeating the demo during the child's turn (movements) or holds the last frame (positions). */
  loop: boolean;
}
export interface HoldStep extends StepBase {
  kind: 'hold';
  pose: HoldPose;
  ms: number;
}
export interface RepStep extends StepBase {
  kind: 'reps';
  rep: RepKind;
  count: number;
  /** Encouragement when the movement stalls. */
  nudge: string;
}
export type Step = HoldStep | RepStep;

export interface Exercise {
  id: string;
  steps: Step[];
  finish: string;
}

const fence = (ms: number): HoldStep => ({
  kind: 'hold', id: 'fence', pose: 'fence', ms, loop: false,
  say: 'Smile and show your teeth – a fence!',
  demo: [{ shape: 'FENCE', ms: 1300 }],
});
const tube = (ms: number): HoldStep => ({
  kind: 'hold', id: 'tube', pose: 'tube', ms, loop: false,
  say: 'Push your lips forward – a tube!',
  demo: [{ shape: 'TUBE', ms: 1300 }],
});
const cup = (ms: number): HoldStep => ({
  kind: 'hold', id: 'cup', pose: 'cup', ms, loop: false,
  say: 'Open wide, put out a wide tongue and lift its sides – a cup!',
  demo: [{ shape: 'WINDOW', ms: 700 }, { shape: 'CUP', ms: 1400 }],
});

/**
 * Holds grow 3 s → 4 s → 5 s, as the method asks ("hold each position 3–5 seconds").
 * Counts: 7–8 brush strokes per the method's picture card; pats and bites alternate.
 */
export const EXERCISES: Record<string, Exercise> = {
  window: {
    id: 'window',
    finish: 'The window works!',
    steps: [
      {
        kind: 'reps', id: 'window', rep: 'window', count: 5, loop: true,
        say: 'Open the window wide – hot! Close it – cold!',
        nudge: 'Open wide… and close!',
        demo: [{ shape: 'WINDOW', ms: 1100 }, { shape: 'rest', ms: 1000 }],
      },
    ],
  },
  'fence-tube': {
    id: 'fence-tube',
    finish: 'Great fence and tube!',
    steps: [fence(3000), tube(3000), fence(4000), tube(4000), fence(5000), tube(5000)],
  },
  dough: {
    id: 'dough',
    finish: 'Yummy pancake!',
    steps: [
      {
        kind: 'reps', id: 'pat', rep: 'pat', count: 8, loop: true,
        say: 'Put a wide tongue between your lips. Pat it with your lips: pya-pya-pya!',
        nudge: 'Pat the tongue: pya-pya-pya!',
        demo: [{ shape: 'PAT_UP', ms: 280, move: 150 }, { shape: 'PAT_DOWN', ms: 280, move: 150 }],
      },
      {
        kind: 'reps', id: 'bite', rep: 'bite', count: 8, loop: true,
        say: 'Now bite the tongue gently with your teeth: ta-ta-ta!',
        nudge: 'Bite gently: ta-ta-ta!',
        demo: [{ shape: 'BITE_OPEN', ms: 300, move: 160 }, { shape: 'BITE_SHUT', ms: 300, move: 160 }],
      },
    ],
  },
  brush: {
    id: 'brush',
    finish: 'Shiny clean teeth!',
    steps: [
      {
        kind: 'reps', id: 'brush-low', rep: 'brush', count: 8, loop: true,
        say: 'Smile, open your mouth. Brush behind your bottom teeth with the tip of your tongue!',
        nudge: 'Brush left… and right!',
        demo: [{ shape: 'BRUSH_LOW_L', ms: 560, move: 400 }, { shape: 'BRUSH_LOW_R', ms: 560, move: 400 }],
      },
      {
        kind: 'reps', id: 'brush-up', rep: 'brush', count: 8, loop: true,
        say: 'Open wide. Now brush behind your top teeth!',
        nudge: 'Brush left… and right!',
        demo: [{ shape: 'BRUSH_UP_L', ms: 560, move: 400 }, { shape: 'BRUSH_UP_R', ms: 560, move: 400 }],
      },
    ],
  },
  cup: {
    id: 'cup',
    finish: 'A cup of cocoa for you!',
    steps: [cup(3000), cup(4000), cup(5000)],
  },
};

export const exerciseFor = (mode: string): Exercise => EXERCISES[mode] ?? EXERCISES.window;

/* ------------------------------------------------------------------ tuning */

export const TUNING = {
  calibFrames: 20, // relaxed-looking frames (~0.7 s) whose median becomes the child's own relaxed mouth width
  smile: 0.4, // fence: smile score needed
  closedJaw: 0.25, // fence / tube: jaw at most this open (teeth together)
  teeth: 0.15, // fence: share of the lip gap that looks like teeth (only used for a hint)
  pucker: 0.4, // tube: pucker score needed
  cupOpen: 0.3, // cup: jaw at least this open
  cupTongue: 0.38, // cup: share of the mouth opening covered by tongue
  tongueShare: 0.3, // pat / bite: the tongue counts as "seen" from this share of the lip gap
  tongueOutBS: 0.3, // MediaPipe's own tongueOut score – weak on most faces, used as a bonus signal
  tongueMemoryMs: 1500, // pat / bite: a seen tongue stays valid this long (colour detection flickers)
  windowOpen: 0.4, // window: jaw open
  windowClosed: 0.12, // window: jaw closed
  patAmp: 0.018, // pat / bite: swing of the lip gap (share of face height) that makes one pat
  brushAmp: 0.45, // brush: swing of the tongue across the mouth (-1..1) that makes one stroke
  brushOpen: 0.12, // brush: mouth at least this open
  minMouthPixels: 24, // fewer sampled pixels inside the lips = too closed to judge colours
  minTonguePixels: 10, // fewer tongue pixels = no reliable tongue position
  minRepMs: 160, // faster "reps" are jitter
  smoothing: 0.5, // per-frame smoothing of the rep signals
  leak: 3, // a hold meter drains this many times slower than it fills – errorless, never a reset
  hintAfterMs: 2500, // stall time before a gentle hint
  minFaceSize: 0.28, // face height / frame height below which we ask the child to come closer
};
const T = TUNING;

/* ------------------------------------------------------------------ features */

/** Colours inside the open mouth (computed in camera.ts). */
export interface MouthPixels {
  n: number; // pixels sampled inside the inner lip line
  tongue: number; // share that looks like tongue: redder than the child's skin, not dark
  teeth: number; // share that looks like teeth: light, low colour
  dark: number; // share that is the dark inside of the mouth
  tongueX: number; // -1..1, where the tongue sits between the mouth corners
}

/** One camera reading, already reduced to numbers. */
export interface RawFace {
  blend: Record<string, number>; // MediaPipe blendshape scores 0..1 by name (jawOpen, mouthPucker, …)
  width: number; // mouth-corner distance / face width
  gap: number; // inner-lip gap / face height
  size: number; // face height / frame height
  px: MouthPixels | null; // null when the lips are closed
}

export interface MouthFeatures {
  open: number; // 0..1 jaw / mouth opening
  smile: number; // 0..1 lips spread
  pucker: number; // 0..1 lips forward
  tongue: number; // share of the mouth opening that is tongue
  tongueSeen: boolean; // tongue visible between the lips
  tongueOut: number; // 0..1 best guess that the tongue sticks out
  tongueX: number | null; // -1..1 tongue position across the mouth, null when unsure
  teeth: number; // share of the lip gap that is teeth
  gap: number; // raw inner-lip gap / face height
  size: number; // face height / frame height
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
/** 0 at `lo`, 1 at `hi`, linear in between. */
export const ramp = (v: number, lo: number, hi: number): number => clamp01((v - lo) / (hi - lo));

/**
 * Fuses blendshapes, lip geometry and mouth colours. Learns the child's relaxed mouth width as it
 * goes, so "wider than usual" (smile) and "narrower than usual" (tube) also work when a child's
 * blendshape scores are weak.
 */
export class FeatureFuser {
  private first: number[] = [];
  private base: number | null = null;

  push(raw: RawFace): MouthFeatures {
    const b = (k: string) => raw.blend[k] ?? 0;
    const smileBS = Math.max((b('mouthSmileLeft') + b('mouthSmileRight')) / 2, ((b('mouthStretchLeft') + b('mouthStretchRight')) / 2) * 0.8);
    const puckerBS = Math.max(b('mouthPucker'), b('mouthFunnel') * 0.9);
    const jaw = b('jawOpen');

    // Relaxed mouth width: the median of the first relaxed-looking frames (the child is usually watching
    // Lexi then), so a few odd frames cannot skew it. Afterwards it only drifts with frames close to it,
    // so a long-held smile or tube never becomes the new "relaxed".
    if (raw.width > 0 && smileBS < 0.15 && puckerBS < 0.15 && jaw < 0.1) {
      if (this.base === null) {
        this.first.push(raw.width);
        if (this.first.length >= T.calibFrames) this.base = median(this.first);
      } else if (Math.abs(raw.width / this.base - 1) < 0.06) {
        this.base += (raw.width - this.base) * 0.02;
      }
    }
    const rel = this.base !== null && raw.width > 0 ? raw.width / this.base : 1;

    const px = raw.px && raw.px.n >= T.minMouthPixels ? raw.px : null;
    const tongue = px ? px.tongue : 0;
    const tongueBS = b('tongueOut');
    return {
      open: Math.max(jaw, ramp(raw.gap, 0.05, 0.22)),
      smile: Math.max(smileBS, ramp(rel, 1.08, 1.22) * 0.9),
      pucker: Math.max(puckerBS, ramp(1 / rel, 1.12, 1.3) * 0.9),
      tongue,
      tongueSeen: tongue >= T.tongueShare || tongueBS >= T.tongueOutBS,
      tongueOut: Math.max(ramp(tongue, 0.1, T.cupTongue), ramp(tongueBS, 0.05, T.tongueOutBS)),
      tongueX: px && px.tongue * px.n >= T.minTonguePixels ? px.tongueX : null,
      teeth: px ? px.teeth : 0,
      gap: raw.gap,
      size: raw.size,
    };
  }
}

/** How close the face is to a target position, 0..1. The position counts as held at 1. */
export function poseMatch(pose: HoldPose, f: MouthFeatures): number {
  switch (pose) {
    case 'fence':
      return Math.min(ramp(f.smile, 0.1, T.smile), 1 - ramp(f.open, T.closedJaw, T.closedJaw + 0.2));
    case 'tube':
      return Math.min(ramp(f.pucker, 0.1, T.pucker), 1 - ramp(f.open, T.closedJaw + 0.1, T.closedJaw + 0.3), 1 - ramp(f.smile, 0.35, 0.6));
    case 'cup':
      return Math.min(ramp(f.open, 0.08, T.cupOpen), f.tongueOut);
  }
}

/* ------------------------------------------------------------------ rep counting */

/**
 * Counts back-and-forth movements in a signal: a turn is confirmed once the signal has come
 * back at least `amp` from its last extreme. Small jitter never counts.
 */
export class Swing {
  private dir: -1 | 0 | 1 = 0;
  private hi = -Infinity;
  private lo = Infinity;
  constructor(private readonly amp: number) {}

  push(v: number): 'peak' | 'trough' | null {
    if (this.dir === 0) {
      this.hi = Math.max(this.hi, v);
      this.lo = Math.min(this.lo, v);
      if (this.hi - this.lo >= this.amp) this.dir = v >= this.hi ? 1 : -1;
      return null;
    }
    if (this.dir === 1) {
      if (v > this.hi) this.hi = v;
      else if (this.hi - v >= this.amp) {
        this.dir = -1;
        this.lo = v;
        return 'peak';
      }
    } else if (v < this.lo) this.lo = v;
    else if (v - this.lo >= this.amp) {
      this.dir = 1;
      this.hi = v;
      return 'trough';
    }
    return null;
  }
}

/* ------------------------------------------------------------------ the run */

export type HintId = 'face' | 'closer' | 'smile' | 'teeth' | 'shut' | 'pucker' | 'open' | 'tongue' | 'move';

export const HINT_TEXT: Record<Exclude<HintId, 'move'>, string> = {
  face: 'Look into the mirror 👀',
  closer: 'Come a little closer 🔍',
  smile: 'Big smile! 😁',
  teeth: 'Show your teeth! 😁',
  shut: 'Teeth together 😬',
  pucker: 'Lips forward, like a kiss 😗',
  open: 'Open your mouth wide! 😮',
  tongue: 'Put your tongue out 👅',
};

export type RunEvent = { type: 'rep'; count: number } | { type: 'done'; index: number; auto: boolean; last: boolean };

/**
 * One exercise, step by step. The camera calls `update` every frame; without a camera the
 * grown-up drives it with `tapRep` / `tickHold`. Input is ignored until the step is armed
 * (after Lexi's demo) and after a step is done (while the UI celebrates and calls `next`).
 */
export class ExerciseRun {
  index = 0;
  progress = 0; // hold meter 0..1
  reps = 0;
  match = 0; // 0..1 how close the child is right now (drives the mirror's glow)
  hint: HintId | null = null;
  armed = false;
  done = false; // the current step is complete
  finished = false; // every step is complete

  private swing = new Swing(1);
  private opened = false;
  private smooth: number | null = null;
  private tongueAt = -Infinity;
  private idle = 0;
  private lastRepAt = -Infinity;

  constructor(readonly exercise: Exercise) {
    this.enter(0);
  }

  get step(): Step {
    return this.exercise.steps[this.index];
  }
  get isLast(): boolean {
    return this.index >= this.exercise.steps.length - 1;
  }

  arm(on = true): void {
    this.armed = on && !this.done && !this.finished;
    this.idle = 0;
  }

  /** Moves to the next step; false when the exercise is over. */
  next(): boolean {
    if (this.isLast) {
      this.finished = true;
      this.armed = false;
      return false;
    }
    this.enter(this.index + 1);
    return true;
  }

  update(f: MouthFeatures | null, dt: number, now: number): RunEvent[] {
    if (!this.armed || this.done) return [];
    const s = this.step;
    if (!f) {
      this.match = 0;
      this.drain(dt);
      this.idle += dt;
      this.hint = this.idle > 600 ? 'face' : null;
      return [];
    }
    return s.kind === 'hold' ? this.updateHold(s, f, dt) : this.updateReps(s, f, dt, now);
  }

  /** No camera: one tap per movement. */
  tapRep(): RunEvent[] {
    const s = this.step;
    if (!this.armed || this.done || s.kind !== 'reps') return [];
    return this.addRep(s, false);
  }

  /** No camera: a timer the grown-up started fills the hold meter. */
  tickHold(dt: number): RunEvent[] {
    const s = this.step;
    if (!this.armed || this.done || s.kind !== 'hold') return [];
    this.match = 1;
    this.progress = Math.min(1, this.progress + dt / s.ms);
    return this.progress >= 1 ? this.complete(false) : [];
  }

  private enter(i: number): void {
    this.index = i;
    this.progress = 0;
    this.reps = 0;
    this.match = 0;
    this.hint = null;
    this.armed = false;
    this.done = false;
    this.opened = false;
    this.smooth = null;
    this.tongueAt = -Infinity;
    this.idle = 0;
    this.lastRepAt = -Infinity;
    const s = this.exercise.steps[i];
    this.swing = new Swing(s.kind === 'reps' && s.rep === 'brush' ? T.brushAmp : T.patAmp);
  }

  private complete(auto: boolean): RunEvent[] {
    this.done = true;
    this.armed = false;
    this.hint = null;
    return [{ type: 'done', index: this.index, auto, last: this.isLast }];
  }

  private drain(dt: number): void {
    const s = this.step;
    if (s.kind === 'hold') this.progress = Math.max(0, this.progress - dt / (s.ms * T.leak));
  }

  private smoothed(v: number): number {
    this.smooth = this.smooth === null ? v : this.smooth + (v - this.smooth) * T.smoothing;
    return this.smooth;
  }

  private updateHold(s: HoldStep, f: MouthFeatures, dt: number): RunEvent[] {
    this.match = poseMatch(s.pose, f);
    if (this.match >= 1) {
      this.progress = Math.min(1, this.progress + dt / s.ms);
      this.idle = 0;
      this.hint = null;
    } else {
      this.drain(dt);
      this.idle += dt;
      if (this.idle > T.hintAfterMs) this.hint = holdHint(s.pose, f);
    }
    return this.progress >= 1 ? this.complete(true) : [];
  }

  private updateReps(s: RepStep, f: MouthFeatures, dt: number, now: number): RunEvent[] {
    let counted = false;
    let tongueRecent = true;
    switch (s.rep) {
      case 'window':
        this.match = ramp(f.open, T.windowClosed, T.windowOpen);
        if (f.open >= T.windowOpen) this.opened = true;
        else if (this.opened && f.open <= T.windowClosed) {
          this.opened = false;
          counted = true;
        }
        break;
      case 'pat':
      case 'bite': {
        if (f.tongueSeen) this.tongueAt = now;
        tongueRecent = now - this.tongueAt <= T.tongueMemoryMs;
        this.match = tongueRecent ? 1 : 0;
        // a pat / bite closes the lips or teeth on the tongue: count each closing
        if (this.swing.push(this.smoothed(f.gap)) === 'trough' && tongueRecent) counted = true;
        break;
      }
      case 'brush': {
        const ok = f.open >= T.brushOpen && f.tongueX !== null;
        this.match = ok ? 1 : 0;
        if (ok && this.swing.push(this.smoothed(f.tongueX as number)) !== null) counted = true;
        break;
      }
    }
    if (counted && now - this.lastRepAt >= T.minRepMs) {
      this.lastRepAt = now;
      return this.addRep(s, true);
    }
    this.idle += dt;
    if (this.idle > T.hintAfterMs) this.hint = repHint(s, f, tongueRecent);
    return [];
  }

  private addRep(s: RepStep, auto: boolean): RunEvent[] {
    this.reps++;
    this.idle = 0;
    this.hint = null;
    const ev: RunEvent[] = [{ type: 'rep', count: this.reps }];
    return this.reps >= s.count ? [...ev, ...this.complete(auto)] : ev;
  }
}

function holdHint(pose: HoldPose, f: MouthFeatures): HintId | null {
  if (f.size < T.minFaceSize) return 'closer';
  switch (pose) {
    case 'fence':
      if (f.smile < T.smile) return 'smile';
      if (f.open > T.closedJaw) return 'shut';
      return f.teeth < T.teeth ? 'teeth' : null;
    case 'tube':
      return f.open > T.closedJaw + 0.1 ? 'shut' : 'pucker';
    case 'cup':
      return f.open < T.cupOpen ? 'open' : 'tongue';
  }
}

function repHint(s: RepStep, f: MouthFeatures, tongueRecent: boolean): HintId {
  if (f.size < T.minFaceSize) return 'closer';
  if ((s.rep === 'pat' || s.rep === 'bite') && !tongueRecent) return 'tongue';
  if (s.rep === 'brush') {
    if (f.open < T.brushOpen) return 'open';
    if (f.tongueX === null) return 'tongue';
  }
  return 'move';
}
