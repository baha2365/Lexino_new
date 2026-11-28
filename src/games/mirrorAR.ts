import { INNER_LIPS, type FaceFrame, type Pt } from '../lib/mirror/camera';
import type { ExerciseRun, MouthFeatures } from '../lib/mirror/exercises';

/**
 * The "AR masks" of the Smart mirror: playful pictures around the child's mouth that react to the
 * exercise – a fence that builds while the smile is held, a trumpet that plays while the lips make a
 * tube, a dough ball flattened by every pat, a toothbrush that follows the tongue, a cup that fills
 * while the tongue holds the cup shape. Drawn on a canvas over the mirrored <video>, always around
 * the mouth and never over it, so the child can still watch their own lips and tongue.
 */

const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const INK = '#26264f';
const TAU = Math.PI * 2;
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  text?: string; // otherwise a bubble
}

/** Where the face is on the canvas (CSS pixels). `u` ≈ a relaxed mouth width – the size unit for every picture. */
interface Geo {
  m: Pt;
  u: number;
  W: number;
  H: number;
  tongue: Pt | null;
  cornerA: Pt;
  cornerB: Pt;
}

export class ArPainter {
  debug = false;
  private ctx: CanvasRenderingContext2D | null;
  private parts: Particle[] = [];
  private squash = 0; // dough: extra squish right after a pat, fades out
  private nextNote = 0;
  private nextDrop = 0;
  private geo: Geo | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }

  /** Wipes the layer, e.g. when the camera stops – no picture may stay floating in an empty mirror. */
  clear(): void {
    this.parts = [];
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** A movement was counted: a little burst at the mouth. */
  rep(run: ExerciseRun): void {
    const g = this.geo;
    const s = run.step;
    if (!g || s.kind !== 'reps') return;
    if (s.rep === 'pat' || s.rep === 'bite') {
      this.squash = 1;
      this.spawn({ x: g.m.x + rnd(-g.u, g.u) * 0.4, y: g.m.y - g.u * 0.5, vx: rnd(-30, 30), vy: -80, size: g.u * 0.36, color: '#ff6b57', text: s.rep === 'pat' ? 'pya!' : 'ta!' });
    } else if (s.rep === 'brush') {
      for (let i = 0; i < 4; i++) this.spawn({ x: g.m.x + rnd(-g.u, g.u) * 0.7, y: g.m.y + rnd(-0.2, 0.3) * g.u, vx: rnd(-25, 25), vy: rnd(-90, -40), size: g.u * rnd(0.07, 0.15), color: 'rgba(255,255,255,.9)' });
    } else {
      this.spawn({ x: g.m.x - g.u * 1.1, y: g.m.y - g.u * 0.6, vx: 0, vy: -50, size: g.u * 0.45, color: INK, text: '❄️' });
    }
  }

  draw(frame: FaceFrame | null, f: MouthFeatures | null, run: ExerciseRun, dt: number, now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const cv = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.squash = Math.max(0, this.squash - dt / 260);

    if (!frame) {
      this.geo = null;
      faceGuide(ctx, W, H);
      this.particles(ctx, dt);
      return;
    }

    // same mapping as the <video> under this canvas: object-fit: cover, mirrored
    const k = Math.max(W / frame.vw, H / frame.vh);
    const ox = (W - frame.vw * k) / 2;
    const oy = (H - frame.vh * k) / 2;
    const P = (p: Pt): Pt => ({ x: W - (ox + p.x * k), y: oy + p.y * k });
    const pts = frame.pts;
    const up = P(pts[13]);
    const lo = P(pts[14]);
    const m = { x: (up.x + lo.x) / 2, y: (up.y + lo.y) / 2 };
    const fh = Math.hypot(P(pts[10]).x - P(pts[152]).x, P(pts[10]).y - P(pts[152]).y);
    let tongue: Pt | null = null;
    if (f && f.tongueX !== null) {
      const a = pts[78];
      const b = pts[308];
      tongue = P({ x: (a.x + b.x) / 2 + ((b.x - a.x) / 2) * f.tongueX, y: (a.y + b.y) / 2 + ((b.y - a.y) / 2) * f.tongueX });
    }
    const g: Geo = { m, u: fh * 0.3, W, H, tongue, cornerA: P(pts[61]), cornerB: P(pts[291]) };
    this.geo = g;

    glow(ctx, g, run.match, now);
    const s = run.step;
    if (s.kind === 'hold') {
      if (s.pose === 'fence') this.fence(ctx, g, run, now);
      else if (s.pose === 'tube') this.horn(ctx, g, run, now);
      else this.cup(ctx, g, run, now);
    } else if (s.rep === 'window') this.window(ctx, g, run.match, now);
    else if (s.rep === 'brush') this.brush(ctx, g, run);
    else this.dough(ctx, g, (run.index + run.reps / s.count) / run.exercise.steps.length);

    this.particles(ctx, dt);
    if (this.debug) debugPanel(ctx, frame, f, run, P, H);
  }

  /* ---------------------------------------------------------------- pictures */

  /** Fence: a picket appears for every bit of time the smile is held; flowers when it is done. */
  private fence(ctx: CanvasRenderingContext2D, g: Geo, run: ExerciseRun, now: number) {
    const n = 7;
    const built = run.done ? n : Math.floor(run.progress * n + 0.0001);
    const pw = g.W / (n * 1.25);
    const ph = Math.min(g.H * 0.2, pw * 2.2);
    const base = g.H - 4;
    if (built > 0) {
      ctx.fillStyle = '#d9963f';
      const railW = built * pw * 1.25;
      ctx.fillRect(0, base - ph * 0.72, railW, ph * 0.1);
      ctx.fillRect(0, base - ph * 0.34, railW, ph * 0.1);
    }
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    for (let i = 0; i < built; i++) {
      const x = pw * 0.125 + i * pw * 1.25;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x, base - ph + pw * 0.5);
      ctx.lineTo(x + pw / 2, base - ph);
      ctx.lineTo(x + pw, base - ph + pw * 0.5);
      ctx.lineTo(x + pw, base);
      ctx.closePath();
      ctx.fillStyle = '#f6c56b';
      ctx.fill();
      ctx.stroke();
      if (run.done) emoji(ctx, '🌼', x + pw / 2, base - ph - pw * 0.35, pw * 0.8);
    }
    if (run.match >= 1) {
      const tw = 0.75 + 0.25 * Math.sin(now / 140);
      emoji(ctx, '✨', g.cornerA.x + g.u * 0.35, g.cornerA.y - g.u * 0.25, g.u * 0.35 * tw);
      emoji(ctx, '✨', g.cornerB.x - g.u * 0.35, g.cornerB.y - g.u * 0.25, g.u * 0.35 * (1.75 - tw));
    }
  }

  /** Tube: a little trumpet at the lips; music notes fly out while the tube is held. */
  private horn(ctx: CanvasRenderingContext2D, g: Geo, run: ExerciseRun, now: number) {
    const a = Math.max(0.25, run.match);
    const L = g.u * 1.25;
    const r0 = g.u * 0.08;
    const bell = g.u * 0.3;
    const angle = 0.35;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(g.m.x + g.u * 0.32, g.m.y + g.u * 0.05);
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(0, -bell, 0, bell);
    grad.addColorStop(0, '#fff1a8');
    grad.addColorStop(0.5, '#ffc83d');
    grad.addColorStop(1, '#d9962b');
    ctx.fillStyle = grad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -r0);
    ctx.lineTo(L * 0.62, -r0);
    ctx.quadraticCurveTo(L * 0.86, -r0, L, -bell);
    ctx.lineTo(L, bell);
    ctx.quadraticCurveTo(L * 0.86, r0, L * 0.62, r0);
    ctx.lineTo(0, r0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(L, 0, bell * 0.22, bell, 0, 0, TAU);
    ctx.fillStyle = '#ffe08a';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (run.match >= 1 && now >= this.nextNote) {
      this.nextNote = now + 260;
      const bx = g.m.x + g.u * 0.32 + Math.cos(angle) * L;
      const by = g.m.y + g.u * 0.05 + Math.sin(angle) * L;
      const colors = ['#ff6b57', '#3fb67c', '#4aa8ff', '#a06bff'];
      this.spawn({ x: bx, y: by, vx: rnd(10, 60), vy: rnd(-110, -70), size: g.u * rnd(0.3, 0.42), color: colors[Math.floor(Math.random() * colors.length)], text: Math.random() < 0.5 ? '♪' : '♫' });
    }
  }

  /** Cup: a glass under the chin fills with cocoa while the cup shape is held; steam when full. */
  private cup(ctx: CanvasRenderingContext2D, g: Geo, run: ExerciseRun, now: number) {
    const cw = g.u * 1.2;
    const chh = g.u * 0.95;
    const cx = g.m.x;
    const top = Math.min(g.m.y + g.u * 1.45, g.H - chh - 10);
    const body = new Path2D();
    body.moveTo(cx - cw / 2, top);
    body.lineTo(cx + cw / 2, top);
    body.lineTo(cx + cw * 0.38, top + chh);
    body.quadraticCurveTo(cx, top + chh * 1.1, cx - cw * 0.38, top + chh);
    body.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    // handle
    ctx.beginPath();
    ctx.ellipse(cx + cw * 0.5, top + chh * 0.42, cw * 0.2, chh * 0.26, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fill(body);
    const level = run.done ? 1 : run.progress;
    if (level > 0) {
      ctx.save();
      ctx.clip(body);
      ctx.fillStyle = '#8b5a3c';
      const y = top + chh * 1.1 - level * chh * 1.02;
      ctx.fillRect(cx - cw, y, cw * 2, chh * 2);
      ctx.fillStyle = '#a7714f';
      ctx.fillRect(cx - cw, y, cw * 2, chh * 0.06);
      ctx.restore();
    }
    ctx.stroke(body);
    // red dots, like the cup on the method's picture card
    ctx.fillStyle = '#ff6b57';
    for (const [dx, dy] of [[-0.28, 0.25], [0.1, 0.18], [-0.05, 0.62], [0.25, 0.55]]) {
      ctx.beginPath();
      ctx.arc(cx + dx * cw, top + dy * chh, cw * 0.045, 0, TAU);
      ctx.fill();
    }
    if (level >= 1) {
      ctx.strokeStyle = 'rgba(38,38,79,.45)';
      ctx.lineWidth = 3;
      for (let i = -1; i <= 1; i++) {
        const x = cx + i * cw * 0.25;
        const w = Math.sin(now / 220 + i) * cw * 0.05;
        ctx.beginPath();
        ctx.moveTo(x, top - 6);
        ctx.bezierCurveTo(x + w + cw * 0.08, top - chh * 0.2, x - w - cw * 0.08, top - chh * 0.35, x + w, top - chh * 0.5);
        ctx.stroke();
      }
    } else if (run.match >= 1 && now >= this.nextDrop) {
      this.nextDrop = now + 180;
      this.spawn({ x: cx + rnd(-0.15, 0.15) * cw, y: g.m.y + g.u * 0.6, vx: 0, vy: 220, size: g.u * 0.06, color: '#8b5a3c', life: Math.max(200, ((top - g.m.y - g.u * 0.6) / 220) * 1000) });
    }
  }

  /** Window: the frame around the mouth; the curtains open as the mouth opens. Hot sun / cold snow. */
  private window(ctx: CanvasRenderingContext2D, g: Geo, open: number, now: number) {
    const w = g.u * 1.9;
    const h = g.u * 1.5;
    const x = g.m.x - w / 2;
    const y = g.m.y - h * 0.5;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = '#ff9ebb';
    const cwid = (w / 2) * (0.45 - 0.35 * open); // even "closed", the gap stays a mouth wide: the child always sees their lips
    for (const side of [-1, 1]) {
      const ex = side < 0 ? x : x + w;
      ctx.beginPath();
      ctx.moveTo(ex, y);
      ctx.lineTo(ex - side * cwid, y);
      ctx.quadraticCurveTo(ex - side * cwid * 0.55, y + h * 0.55, ex - side * cwid * 0.75, y + h);
      ctx.lineTo(ex, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.lineWidth = Math.max(5, g.u * 0.09);
    ctx.strokeStyle = '#8a5a2b';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, g.u * 0.12);
    else ctx.rect(x, y, w, h); // Safari < 16
    ctx.stroke();
    ctx.fillStyle = '#b97a3e';
    ctx.fillRect(x - g.u * 0.12, y + h, w + g.u * 0.24, g.u * 0.12);
    if (open > 0.5) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (open - 0.5) * 2.5);
      ctx.translate(x + w + g.u * 0.1, y - g.u * 0.05);
      ctx.rotate(calm() ? 0 : now / 1500);
      emoji(ctx, '☀️', 0, 0, g.u * 0.6);
      ctx.restore();
      label(ctx, 'Hot!', x + w + g.u * 0.1, y + g.u * 0.45, g.u * 0.28);
    } else if (open < 0.3) {
      ctx.globalAlpha = 1 - open / 0.3;
      emoji(ctx, '❄️', x - g.u * 0.1, y - g.u * 0.05, g.u * 0.5);
      label(ctx, 'Cold!', x - g.u * 0.1, y + g.u * 0.4, g.u * 0.28);
      ctx.globalAlpha = 1;
    }
  }

  /** Brush: a toothbrush follows the tongue; every stroke leaves a sparkle around the mouth. */
  private brush(ctx: CanvasRenderingContext2D, g: Geo, run: ExerciseRun) {
    const s = run.step;
    const count = s.kind === 'reps' ? s.count : 8;
    const side = g.tongue ? Math.sign(g.tongue.x - g.m.x) || 1 : 1;
    emoji(ctx, '🪥', (g.tongue?.x ?? g.m.x) + side * g.u * 0.75, g.m.y, g.u * 0.6);
    for (let i = 0; i < run.reps; i++) {
      const a = Math.PI + (i / Math.max(1, count - 1)) * Math.PI; // an arc of sparkles over the mouth
      emoji(ctx, '✨', g.m.x + Math.cos(a) * g.u * 0.95, g.m.y - g.u * 0.1 + Math.sin(a) * g.u * 0.8, g.u * 0.24);
    }
  }

  /** Dough: a ball under the chin gets flatter with every pat and bite, and turns into a pancake. */
  private dough(ctx: CanvasRenderingContext2D, g: Geo, q: number) {
    const r = g.u * 0.55;
    const sq = this.squash;
    const rx = r * (1 + 0.9 * q + 0.25 * sq);
    const ry = r * Math.max(0.22, 0.85 - 0.5 * q - 0.2 * sq);
    const cx = g.m.x;
    const cy = Math.min(g.m.y + g.u * 1.7, g.H - ry - 8);
    ctx.fillStyle = 'rgba(38,38,79,.18)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + ry * 0.9, rx * 1.05, ry * 0.35 + 3, 0, 0, TAU);
    ctx.fill();
    const grad = ctx.createRadialGradient(cx - rx * 0.3, cy - ry * 0.4, 1, cx, cy, rx);
    const done = q >= 1;
    grad.addColorStop(0, done ? '#ffd98a' : '#fff7df');
    grad.addColorStop(1, done ? '#e9a54a' : '#f2cf8a');
    ctx.fillStyle = grad;
    ctx.strokeStyle = done ? '#b8742a' : '#c99a4b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    if (done) emoji(ctx, '🧈', cx, cy - ry * 0.3, g.u * 0.4);
  }

  /* ---------------------------------------------------------------- particles */

  private spawn(p: Omit<Particle, 'life' | 'max'> & { life?: number }) {
    if (calm()) return;
    const life = p.life ?? 900;
    this.parts.push({ ...p, life, max: life });
    if (this.parts.length > 60) this.parts.shift();
  }

  private particles(ctx: CanvasRenderingContext2D, dt: number) {
    this.parts = this.parts.filter((p) => (p.life -= dt) > 0);
    for (const p of this.parts) {
      p.x += (p.vx * dt) / 1000;
      p.y += (p.vy * dt) / 1000;
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.6);
      if (p.text) {
        ctx.font = `800 ${p.size}px Rubik, ${EMOJI}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fff';
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(38,38,79,.35)';
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
}

/* ------------------------------------------------------------------ helpers */

function emoji(ctx: CanvasRenderingContext2D, ch: string, x: number, y: number, size: number) {
  ctx.font = `${Math.max(8, size)}px ${EMOJI}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, x, y);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  ctx.font = `800 ${Math.max(10, size)}px Rubik, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#fff';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = INK;
  ctx.fillText(text, x, y);
}

/** A warm ring around the mouth (clear in the middle) that lights up as the position gets right. */
function glow(ctx: CanvasRenderingContext2D, g: Geo, match: number, now: number) {
  if (match < 0.05) return;
  const pulse = match >= 1 && !calm() ? 0.8 + 0.2 * Math.sin(now / 160) : 1;
  const R = g.u * 1.15;
  const grad = ctx.createRadialGradient(g.m.x, g.m.y, g.u * 0.45, g.m.x, g.m.y, R);
  grad.addColorStop(0, 'rgba(255,214,92,0)');
  grad.addColorStop(0.5, `rgba(255,214,92,${0.5 * match * pulse})`);
  grad.addColorStop(1, 'rgba(255,214,92,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(g.m.x, g.m.y, R, 0, TAU);
  ctx.fill();
}

/** No face in view: a dashed oval shows where to look. */
function faceGuide(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(38,38,79,.5)';
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.5, W * 0.27, H * 0.36, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/** Live numbers for tuning the thresholds in TUNING (exercises.ts) on real children and phones. */
function debugPanel(ctx: CanvasRenderingContext2D, frame: FaceFrame, f: MouthFeatures | null, run: ExerciseRun, P: (p: Pt) => Pt, H: number) {
  ctx.strokeStyle = 'rgba(0,230,160,.95)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  INNER_LIPS.forEach((i, j) => {
    const p = P(frame.pts[i]);
    if (j) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.stroke();
  const n2 = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(2));
  const lines = f
    ? [
        `open ${n2(f.open)}  smile ${n2(f.smile)}  pucker ${n2(f.pucker)}`,
        `tongue ${n2(f.tongue)} ${f.tongueSeen ? 'SEEN' : '-'}  out ${n2(f.tongueOut)}  x ${n2(f.tongueX)}`,
        `teeth ${n2(f.teeth)}  dark ${n2(frame.px?.dark)}  px ${frame.px?.n ?? 0}`,
        `gap ${f.gap.toFixed(3)}  size ${n2(f.size)}  bsTongue ${n2(frame.blend.tongueOut)}`,
        `match ${n2(run.match)}  hold ${n2(run.progress)}  reps ${run.reps}  ${run.hint ?? ''}`,
      ]
    : ['no face'];
  ctx.font = '11px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const lh = 14;
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillRect(4, H - lines.length * lh - 10, 290, lines.length * lh + 6);
  ctx.fillStyle = '#9ff7d6';
  lines.forEach((t, i) => ctx.fillText(t, 8, H - lines.length * lh - 7 + i * lh));
}
