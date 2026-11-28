import { useEffect, useRef, useState } from 'react';
import {
  exerciseFor,
  ExerciseRun,
  FeatureFuser,
  HINT_TEXT,
  type DemoFrame,
  type HintId,
  type MouthFeatures,
  type RunEvent,
  type Step,
} from '../lib/mirror/exercises';
import { CameraError, closeCamera, FaceReader, loadLandmarker, openCamera, type CameraProblem, type FaceFrame } from '../lib/mirror/camera';
import { REST, SHAPES } from '../lib/mouth';
import { playKey, preload, sfx, stopAudio } from '../lib/audio';
import { logEvent } from '../lib/repo';
import { confettiAtElement, wait } from '../lib/util';
import { Mascot, type MascotFrame, type MascotHandle } from '../components/Mascot';
import { AdultBar, type Rating } from '../components/AdultBar';
import { Finish } from '../components/Finish';
import { Dots } from '../components/Dots';
import { ArPainter } from './mirrorAR';

/**
 * Smart mirror («Умное зеркало») – articulation gymnastics, Module 2 of the method.
 * Lexi shows a lip / tongue position, the child copies it in the front camera, and the mirror
 * reacts when it sees the position held (hold meter) or the movement repeated (counter).
 * Without a camera the same exercise runs with Lexi's demo, a real mirror and the grown-up's taps.
 */

type Phase = 'consent' | 'loading' | 'play' | 'rate' | 'finish';
type Input = 'camera' | 'manual';

const CAMERA_NOTE: Record<CameraProblem, string> = {
  insecure: 'The camera only works on a secure (https) address.',
  unsupported: 'This browser cannot open the camera.',
  denied: 'Camera access is blocked. Allow it in the browser settings to use the mirror.',
  missing: 'No front camera found on this device.',
  busy: 'The camera is busy in another app.',
  engine: 'The mirror could not start on this device. The first start needs the internet.',
};

/** The grown-up turned the mirror on once during this visit: later exercises open the camera straight away. */
let cameraOk = false;

const debugAllowed = (() => {
  try {
    return import.meta.env.DEV || localStorage.getItem('lexino:mirror-debug') === '1';
  } catch {
    return false;
  }
})();

const toFrames = (demo: DemoFrame[]): MascotFrame[] => demo.map((d) => ({ pose: SHAPES[d.shape] ?? REST, ms: d.ms, move: d.move }));

/** Lexi's first showing: a movement repeats for ~1.6 s, a position glides in and stays. */
function introFrames(s: Step): MascotFrame[] {
  const once = toFrames(s.demo);
  if (!s.loop) return once;
  const cycle = s.demo.reduce((t, d) => t + d.ms, 0);
  return Array.from({ length: Math.max(1, Math.ceil(1600 / cycle)) }, () => once).flat();
}

export function Mirror({ mode }: { mode: string }) {
  const exercise = exerciseFor(mode);
  const [firstRun] = useState(() => new ExerciseRun(exercise));
  const run = useRef(firstRun);

  const [phase, setPhase] = useState<Phase>(cameraOk ? 'loading' : 'consent');
  const [input, setInput] = useState<Input>('camera');
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [round, setRound] = useState(0);
  const [reps, setReps] = useState(0);
  const [turn, setTurn] = useState(false);
  const [hint, setHint] = useState<HintId | null>(null);
  const [cheer, setCheer] = useState(false);
  const [holding, setHolding] = useState(false);
  const [debug, setDebug] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLElement>(null);
  const mascot = useRef<MascotHandle>(null);
  const stream = useRef<MediaStream | null>(null);
  const reader = useRef<FaceReader | null>(null);
  const alive = useRef(true);
  const startTok = useRef(0);
  const demoTok = useRef(0);
  const timers = useRef<number[]>([]);
  const hintRef = useRef<HintId | null>(null);
  const debugRef = useRef(false);
  const meterPct = useRef(-1);

  const step = exercise.steps[stepIdx];

  /* ------------------------------------------------------------ helpers */

  const later = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(() => alive.current && fn(), ms));
  };

  const paintMeter = () => {
    const pct = Math.round(run.current.progress * 100);
    if (meter.current && pct !== meterPct.current) {
      meterPct.current = pct;
      meter.current.style.width = `${pct}%`;
    }
  };

  const stopCamera = () => {
    closeCamera(stream.current, video.current);
    stream.current = null;
  };

  /** Plays the step's prompt (if recorded) and Lexi's demo; movements keep looping during the child's turn. */
  async function showLexi(s: Step) {
    const mine = ++demoTok.current;
    void playKey(`prompts/mirror-${s.id}`, { gap: 0 });
    await mascot.current?.act(introFrames(s));
    if (mine === demoTok.current && alive.current && s.loop) void mascot.current?.act(toFrames(s.demo), { loop: true });
  }

  async function startCamera() {
    const mine = ++startTok.current;
    setPhase('loading');
    setProblem(null);
    const v = video.current;
    if (!v) return;
    const [task, cam] = await Promise.allSettled([loadLandmarker(), openCamera(v)]);
    const s = cam.status === 'fulfilled' ? cam.value : null;
    if (mine !== startTok.current || !alive.current) {
      closeCamera(s, null); // a newer start or leaving the game took over
      return;
    }
    if (s && task.status === 'fulfilled') {
      stream.current = s;
      reader.current = new FaceReader(task.value);
      cameraOk = true;
      setInput('camera');
      setPhase('play');
      return;
    }
    closeCamera(s, v);
    setProblem(cam.status === 'rejected' ? (cam.reason instanceof CameraError ? cam.reason.reason : 'unsupported') : 'engine');
    setInput('manual');
    setPhase('play');
  }

  function playWithout() {
    startTok.current++;
    stopCamera();
    setProblem(null);
    setInput('manual');
    setPhase('play');
  }

  /* ------------------------------------------------------------ events from the run */

  function onDone(e: Extract<RunEvent, { type: 'done' }>) {
    const s = exercise.steps[e.index];
    logEvent({
      game: 'mirror',
      skill: 'articulation',
      // the camera saw it: scored. No camera: engagement only – the grown-up's rating at the end is the score.
      result: e.auto ? 'correct' : 'done',
      cardId: s.id,
      meta: { exercise: exercise.id, step: e.index, input: e.auto ? 'camera' : 'manual', ...(s.kind === 'hold' ? { holdMs: s.ms } : { reps: s.count }) },
    });
    sfx('yay');
    confettiAtElement(stage.current, 16);
    hintRef.current = null;
    setHint(null);
    setTurn(false);
    setHolding(false);
    setCheer(true);
    later(1400, () => {
      setCheer(false);
      if (run.current.next()) setStepIdx(run.current.index);
      else setPhase('rate');
    });
  }

  const handle = (events: RunEvent[]) => {
    for (const e of events) {
      if (e.type === 'rep') {
        sfx('pop');
        setReps(e.count);
      } else onDone(e);
    }
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;

  /* ------------------------------------------------------------ lifecycle */

  useEffect(() => {
    alive.current = true;
    preload(exercise.steps.map((s) => `prompts/mirror-${s.id}`));
    // deferred so React's dev double-mount never opens two cameras at once
    const auto = cameraOk ? window.setTimeout(() => void startCamera(), 0) : 0;
    return () => {
      alive.current = false;
      clearTimeout(auto);
      startTok.current++;
      timers.current.forEach(clearTimeout);
      stopCamera();
      stopAudio();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the camera is off while the grown-up rates and on the finish screen; Lexi smiles in the mirror instead
  useEffect(() => {
    if (phase !== 'rate' && phase !== 'finish') return;
    stopCamera();
    demoTok.current++;
    void mascot.current?.act([{ pose: { wide: 0.7, open: 0.05 }, ms: 400 }]);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // each step: Lexi shows it, then it is the child's turn
  useEffect(() => {
    if (phase !== 'play') return;
    let live = true;
    const r = run.current;
    setTurn(false);
    setReps(r.reps);
    hintRef.current = null;
    setHint(null);
    meterPct.current = -1;
    paintMeter();
    void (async () => {
      await wait(350);
      if (!live) return;
      await showLexi(r.step);
      if (!live) return;
      r.arm(true);
      setTurn(true);
    })();
    return () => {
      live = false;
    };
  }, [phase, stepIdx, round]); // eslint-disable-line react-hooks/exhaustive-deps

  // camera: read the face, advance the run, draw the AR layer
  useEffect(() => {
    if (phase !== 'play' || input !== 'camera') return;
    const v = video.current;
    const c = canvas.current;
    if (!v || !c) return;
    const painter = new ArPainter(c);
    const fuser = new FeatureFuser();
    let raf = 0;
    let last = performance.now();
    let lastRead = 0;
    let lastUpdate = last;
    let lastVideoTime = -1;
    let errors = 0;
    let frame: FaceFrame | null = null;
    let feats: MouthFeatures | null = null;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(100, now - last);
      last = now;
      const rd = reader.current;
      if (rd && v.readyState >= 2 && v.currentTime !== lastVideoTime && now - lastRead >= 30) {
        lastVideoTime = v.currentTime;
        lastRead = now;
        try {
          frame = rd.read(v, now);
          errors = 0;
        } catch {
          frame = null;
          if (++errors > 8) {
            cancelAnimationFrame(raf);
            stopCamera();
            setProblem('engine');
            setInput('manual');
            return;
          }
        }
        feats = frame ? fuser.push(frame) : null;
        const r = run.current;
        const ev = r.update(feats, Math.min(250, now - lastUpdate), now);
        lastUpdate = now;
        if (ev.some((e) => e.type === 'rep')) painter.rep(r);
        if (ev.length) handleRef.current(ev);
        if (r.hint !== hintRef.current) {
          hintRef.current = r.hint;
          setHint(r.hint);
        }
      }
      painter.debug = debugRef.current;
      painter.draw(frame, feats, run.current, dt, now);
      paintMeter();
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      painter.clear();
    };
  }, [phase, input]); // eslint-disable-line react-hooks/exhaustive-deps

  // no camera: the grown-up's hold timer fills the meter
  useEffect(() => {
    if (!holding) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const ev = run.current.tickHold(Math.min(100, now - last));
      last = now;
      paintMeter();
      if (ev.length) return handleRef.current(ev);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [holding]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ------------------------------------------------------------ grown-up controls */

  function skip() {
    if (run.current.done) return; // the step just finished: the celebration moves on by itself
    stopAudio();
    setHolding(false);
    if (run.current.next()) setStepIdx(run.current.index);
    else setPhase('rate');
  }

  function rate(r: Rating | 'skip') {
    if (r !== 'skip') logEvent({ game: 'mirror', skill: 'articulation', result: r, cardId: exercise.id, meta: { rated: true, input } });
    setPhase('finish');
  }

  function again() {
    run.current = new ExerciseRun(exercise);
    setStepIdx(0);
    setReps(0);
    setRound((n) => n + 1);
    if (input === 'camera') void startCamera();
    else setPhase('play');
  }

  /* ------------------------------------------------------------ view */

  const manual = input === 'manual';
  const lexiBig = manual || phase === 'rate' || phase === 'finish';
  let status: string;
  if (phase !== 'play') status = '';
  else if (!turn) status = cheer ? '' : 'Watch Lexi 👀';
  else if (manual) status = step.kind === 'hold' ? 'Copy Lexi, then start the timer ⏱' : 'Copy Lexi – tap for each one 👆';
  else if (hint === 'move') status = step.kind === 'reps' ? step.nudge : '';
  else if (hint) status = HINT_TEXT[hint];
  else status = step.kind === 'hold' ? 'Copy Lexi and hold it! 💪' : 'Your turn! 🪞';

  return (
    <div className="mirror">
      <div ref={stage} className={`mirror__stage ${lexiBig ? 'mirror__stage--lexi' : ''}`}>
        <video ref={video} className="mirror__video" playsInline muted aria-hidden="true" />
        <canvas ref={canvas} className="mirror__ar" aria-hidden="true" />
        <div className={`mirror__lexi ${lexiBig ? 'mirror__lexi--big' : ''}`} hidden={phase === 'consent'}>
          <Mascot ref={mascot} closeUp />
        </div>
        {cheer && <div className="mirror__cheer" aria-hidden="true">⭐ Great!</div>}
        {phase === 'loading' && (
          <div className="mirror__card" role="status">
            <div className="mirror__icon mirror__icon--spin" aria-hidden="true">🪞</div>
            <b>Getting the mirror ready…</b>
          </div>
        )}
        {phase === 'consent' && (
          <div className="mirror__card">
            <div className="mirror__icon" aria-hidden="true">🪞</div>
            <h2>Magic mirror</h2>
            <p>
              <b>Grown-up:</b> the mirror uses the front camera to see lip and tongue moves. The picture stays on this
              device – nothing is recorded or sent.
            </p>
            <button className="pill go" type="button" onClick={() => void startCamera()}>Turn on the mirror</button>
            <button className="linkbtn" type="button" onClick={playWithout}>Play without the camera</button>
          </div>
        )}
      </div>

      <div className="mirror__side">
        {exercise.steps.length > 1 && <Dots total={exercise.steps.length} done={stepIdx} />}
        <button className="prompt" type="button" onClick={() => void showLexi(step)} disabled={phase === 'consent'}>
          <span className="spk" aria-hidden="true">🔊</span>
          <span>{step.say}</span>
        </button>
        {step.kind === 'hold' ? (
          <div className="meter" role="img" aria-label={`Hold for ${step.ms / 1000} seconds`}><i ref={meter} /></div>
        ) : (
          <Dots total={step.count} done={reps} />
        )}
        <div className="mirror__status" aria-live="polite">{status}</div>
        {manual && phase === 'play' && (
          <p className="mirror__note">
            {problem ? <>📷 {CAMERA_NOTE[problem]} </> : 'Play along with Lexi – a real mirror helps! '}
            {problem !== 'insecure' && problem !== 'unsupported' && (
              <button className="linkbtn" type="button" onClick={() => void startCamera()}>Use the camera</button>
            )}
          </p>
        )}
        {phase === 'play' && (
          <div className="row">
            {manual &&
              (step.kind === 'reps' ? (
                <button className="pill go" type="button" disabled={!turn} onClick={() => handle(run.current.tapRep())}>👆 One more!</button>
              ) : (
                <button className="pill go" type="button" disabled={!turn || holding} onClick={() => setHolding(true)}>
                  {holding ? 'Hold it…' : '⏱ Hold it!'}
                </button>
              ))}
            <button className="chip chip--big" type="button" onClick={() => void showLexi(step)}>🔁 Show me</button>
            <button className="chip chip--big" type="button" onClick={skip} disabled={cheer} aria-label="Skip this step">Skip ➜</button>
            {debugAllowed && !manual && (
              <button
                className="chip chip--icon"
                type="button"
                aria-pressed={debug}
                aria-label="Show detection numbers"
                onClick={() => {
                  debugRef.current = !debug;
                  setDebug(!debug);
                }}
              >
                🔧
              </button>
            )}
          </div>
        )}
        {phase === 'rate' && (
          <AdultBar onRate={rate} prompt="Grown-up: how did the exercise go?" labels={{ said: 'Did it', tried: 'Tried', not_yet: 'Not yet' }} />
        )}
      </div>

      {phase === 'finish' && <Finish title={exercise.finish} onAgain={again} />}
    </div>
  );
}
