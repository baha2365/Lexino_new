/**
 * Front camera + MediaPipe Face Landmarker for the Smart mirror – everything runs on this device.
 *
 * The engine (WASM, served from /mediapipe by vite.config.ts) and the model
 * (public/models/face_landmarker.task) ship with the app, so frames never leave the device and
 * no third-party server is contacted. Nothing is recorded or stored: each frame is reduced to a
 * few numbers (see RawFace) and dropped.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { MouthPixels, RawFace } from './exercises';

export interface Pt {
  x: number;
  y: number;
}

/** A camera reading plus the landmark points (video pixels) the AR layer draws on. */
export interface FaceFrame extends RawFace {
  pts: Pt[];
  vw: number;
  vh: number;
}

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'missing' | 'busy' | 'engine';

export class CameraError extends Error {
  constructor(readonly reason: CameraProblem) {
    super(reason);
  }
}

/* ------------------------------------------------------------------ engine (loaded once, kept) */

let landmarker: Promise<FaceLandmarker> | null = null;

/** Lazily loads MediaPipe (its own JS chunk + ~15 MB WASM + ~4 MB model; cached by the PWA after the first time). */
export function loadLandmarker(): Promise<FaceLandmarker> {
  if (!landmarker) {
    landmarker = (async () => {
      const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks(new URL('mediapipe', document.baseURI).href);
      const make = (delegate: 'GPU' | 'CPU') =>
        FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: new URL('models/face_landmarker.task', document.baseURI).href, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
        });
      try {
        return await make('GPU');
      } catch {
        return await make('CPU'); // no WebGL2: slower, still fine for one face
      }
    })();
    landmarker.catch(() => {
      landmarker = null; // e.g. offline on the very first visit – allow a retry later
    });
  }
  return landmarker;
}

/* ------------------------------------------------------------------ camera */

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('missing');
    if (name === 'NotReadableError' || name === 'AbortError') throw new CameraError('busy');
    throw new CameraError('unsupported');
  }
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
    if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  } catch {
    closeCamera(stream, video);
    throw new CameraError('busy');
  }
  return stream;
}

/** Stops the camera (the light goes off). Only detaches the <video> if it still shows this stream. */
export function closeCamera(stream: MediaStream | null, video: HTMLVideoElement | null): void {
  stream?.getTracks().forEach((t) => t.stop());
  if (video && (stream === null || video.srcObject === stream)) video.srcObject = null;
}

/* ------------------------------------------------------------------ reading a frame */

// MediaPipe face mesh indices
export const INNER_LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const CHEEKS = [205, 425];
const CROP_W = 48; // the mouth is resampled to 48 px wide – plenty for colour shares, cheap per frame

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
let lastTs = 0; // MediaPipe needs strictly increasing timestamps for the whole life of the (shared) task

export class FaceReader {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true });

  constructor(private readonly task: FaceLandmarker) {
    this.canvas.width = CROP_W + 6;
    this.canvas.height = CROP_W;
  }

  /** null = no face in view. */
  read(video: HTMLVideoElement, now: number): FaceFrame | null {
    lastTs = Math.max(now, lastTs + 1);
    const res = this.task.detectForVideo(video, lastTs);
    const lm = res.faceLandmarks[0];
    if (!lm) return null;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const pts = lm.map((p) => ({ x: p.x * vw, y: p.y * vh }));
    const blend: Record<string, number> = {};
    for (const c of res.faceBlendshapes[0]?.categories ?? []) blend[c.categoryName] = c.score;
    const faceW = dist(pts[234], pts[454]);
    const faceH = dist(pts[10], pts[152]);
    return {
      pts,
      vw,
      vh,
      blend,
      width: faceW ? dist(pts[61], pts[291]) / faceW : 0,
      gap: faceH ? dist(pts[13], pts[14]) / faceH : 0,
      size: vh ? faceH / vh : 0,
      px: this.sampleMouth(video, pts),
    };
  }

  /**
   * Looks at the colours inside the inner lip line. The child's own cheek colour is the reference,
   * so room light and skin tone matter less: tongue = clearly redder than the skin and not dark,
   * dark = the inside of the mouth, teeth = light with little colour.
   */
  private sampleMouth(video: HTMLVideoElement, pts: Pt[]): MouthPixels | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const poly = INNER_LIPS.map((i) => pts[i]);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let cx = 0, cy = 0;
    for (const p of poly) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      cx += p.x / poly.length;
      cy += p.y / poly.length;
    }
    minX = Math.max(0, minX); minY = Math.max(0, minY);
    maxX = Math.min(vw, maxX); maxY = Math.min(vh, maxY);
    const bw = maxX - minX;
    const bh = maxY - minY;
    if (bw < 8 || bh < 2.5) return null; // lips closed: nothing to see

    // shrink the outline a little so the lips' own red is not taken for tongue
    const shrunk = poly.map((p) => ({ x: cx + (p.x - cx) * 0.85, y: cy + (p.y - cy) * 0.85 }));
    const ch = Math.max(2, Math.min(CROP_W, Math.round((bh * CROP_W) / bw)));
    ctx.drawImage(video, minX, minY, bw, bh, 0, 0, CROP_W, ch);
    CHEEKS.forEach((i, k) => {
      const r = Math.max(3, bw * 0.08);
      const x = Math.min(Math.max(0, pts[i].x - r), vw - 2 * r);
      const y = Math.min(Math.max(0, pts[i].y - r), vh - 2 * r);
      ctx.drawImage(video, x, y, 2 * r, 2 * r, CROP_W + 1, k * 4, 4, 4);
    });
    const W = CROP_W + 6;
    const data = ctx.getImageData(0, 0, W, Math.max(ch, 8)).data;

    let sr = 0, sg = 0, sb = 0, sn = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = CROP_W + 1; x < CROP_W + 5; x++) {
        const o = (y * W + x) * 4;
        sr += data[o]; sg += data[o + 1]; sb += data[o + 2]; sn++;
      }
    }
    const skinL = (0.299 * sr + 0.587 * sg + 0.114 * sb) / sn;
    const skinRed = (sr - sg) / (sr + sg + sb + 1);
    if (skinL < 8) return null; // far too dark to judge

    // tongue position: projection on the line between the inner mouth corners, -1..1
    const a = pts[78];
    const b = pts[308];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const hx = (b.x - a.x) / 2;
    const hy = (b.y - a.y) / 2;
    const h2 = hx * hx + hy * hy || 1;

    let n = 0, tongue = 0, teeth = 0, dark = 0, tx = 0;
    for (let y = 0; y < ch; y++) {
      const vy = minY + ((y + 0.5) * bh) / ch;
      for (let x = 0; x < CROP_W; x++) {
        const vx = minX + ((x + 0.5) * bw) / CROP_W;
        if (!inside(shrunk, vx, vy)) continue;
        n++;
        const o = (y * W + x) * 4;
        const r = data[o], g = data[o + 1], bl = data[o + 2];
        const L = 0.299 * r + 0.587 * g + 0.114 * bl;
        if (L < skinL * 0.45) {
          dark++;
          continue;
        }
        if ((r - g) / (r + g + bl + 1) > skinRed + 0.06) {
          tongue++;
          tx += ((vx - mx) * hx + (vy - my) * hy) / h2;
          continue;
        }
        const hi = Math.max(r, g, bl);
        if (L > skinL * 0.75 && (hi - Math.min(r, g, bl)) / (hi + 1) < 0.22) teeth++;
      }
    }
    if (!n) return null;
    return { n, tongue: tongue / n, teeth: teeth / n, dark: dark / n, tongueX: tongue ? Math.max(-1, Math.min(1, tx / tongue)) : 0 };
  }
}

function inside(poly: Pt[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
