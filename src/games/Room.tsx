import { useEffect, useMemo, useRef, useState } from 'react';
import { facingOf, FURNITURE, goalSpot, ITEM, type Kind, type Placed, type V3 } from '../lib/room/geometry';
import { buildSession, focusPoints, levelOf, startSpots, TrialRun, viewFor, type Trial, type Verdict } from '../lib/room/trials';
import { playKey, preload, sfx, stopAudio } from '../lib/audio';
import { logEvent } from '../lib/repo';
import { confetti } from '../lib/util';
import { Dots } from '../components/Dots';
import { Finish } from '../components/Finish';
import { RoomScene, type RoomEvents } from './room/RoomScene';
import { useT } from '../i18n';

/**
 * "Do as I say" – the method's Block 3 (spatial prepositions, number, two-step instructions) as a
 * game in a 3D room. The child hears an instruction and carries the cat, the ball or the apple
 * with a finger; each instruction has its own camera angle (see viewFor). Errorless: a wrong drop
 * glides back; repeated tries bring fewer choices, a glowing place, then a shown move.
 */

const EMOJI: Record<Kind, string> = { cat: '🐱', ball: '⚽', apple: '🍎' };

export function Room({ mode }: { mode: string }) {
  const level = levelOf(mode);
  const [round, setRound] = useState(0);
  const trials = useMemo(() => buildSession(level), [level, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const [idx, setIdx] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [finished, setFinished] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<RoomScene | null>(null);
  const run = useRef<TrialRun | null>(null);
  const alive = useRef(true);
  const timers = useRef<number[]>([]);
  const lastDrop = useRef<unknown>(null); // for automated checks in development
  const trial = trials[idx];
  const t = useT();

  const later = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(() => alive.current && fn(), ms));
  };
  const say = (tr: Trial) => playKey(`prompts/room-${tr.id}`, { gap: 0 });
  const stars = (id: string, n: number) => {
    const p = scene.current?.cheer(id);
    if (p) confetti(p.x, p.y, n);
  };

  /* ------------------------------------------------------------ hints (errorless learning) */

  function showHints(r: TrialRun, demo: boolean) {
    const s = scene.current;
    if (!s) return;
    const unmet = r.unmet();
    const kinds = new Set(unmet.map((g) => g.kind));
    const free = s.free();
    s.hideItems(free.filter((p) => !kinds.has(p.kind)).map((p) => p.id)); // fewer choices
    s.showHint(
      unmet.map((g) => ({ p: goalSpot(g.rel, FURNITURE[g.target], g.kind, r.facing), r: ITEM[g.kind].r })),
      free.filter((p) => kinds.has(p.kind)).map((p) => p.id),
    );
    setStatus(t('room.lookWhere'));
    if (!demo) return;
    const g = unmet[0];
    const it = free.find((p) => p.kind === g.kind);
    if (it) void s.demo(it.id, goalSpot(g.rel, FURNITURE[g.target], g.kind, r.facing), g.rel === 'over');
  }

  /* ------------------------------------------------------------ what a drop means */

  function finishTrial(r: TrialRun, id: string) {
    const s = scene.current;
    if (!s) return;
    s.lock(id);
    s.clearHint();
    s.setOver(null, 0);
    s.interactive = false;
    sfx('yay');
    stars(id, 22);
    setStatus(t('room.great'));
    const tr = r.trial;
    logEvent({
      game: 'room',
      skill: 'understanding',
      result: r.firstTry ? 'correct' : 'assisted',
      cardId: tr.id,
      meta: { level, relations: tr.goals.map((g) => g.rel), errors: r.errors, help: r.level },
    });
    later(1700, () => {
      if (idx + 1 >= trials.length) setFinished(true);
      else setIdx(idx + 1);
    });
  }

  function verdict(v: Verdict, p: Placed, from?: Placed) {
    const r = run.current;
    const s = scene.current;
    if (!r || !s) return;
    switch (v) {
      case 'wrong': {
        sfx('boop'); // soft, never a buzzer
        if (from) void s.returnItem(p.id, from);
        setStatus(t('room.listenAgain'));
        void say(r.trial);
        const demoNow = r.level === 2 && (r.errors - 3) % 2 === 0; // on the 3rd wrong try, then every 2nd
        if (r.level >= 1) later(650, () => showHints(r, demoNow));
        break;
      }
      case 'part':
        sfx('pop');
        s.lock(p.id);
        stars(p.id, 8);
        setStatus(t('room.more', { emoji: EMOJI[p.kind] }));
        break;
      case 'goal':
        sfx('yay');
        s.lock(p.id);
        stars(p.id, 12);
        setStatus(t('room.other'));
        break;
      case 'done':
        finishTrial(r, p.id);
        break;
    }
  }

  const handlers = useRef<RoomEvents>({ pick() {}, carry() {}, drop() {} });
  handlers.current = {
    pick() {
      sfx('tap');
    },
    carry(p, dt) {
      const r = run.current;
      const s = scene.current;
      if (!r || !s || r.done) return;
      const v = r.carry(p, dt);
      const g = r.trial.goals.find((x, i) => !r.met[i] && x.rel === 'over' && x.kind === p.kind);
      const f = g && FURNITURE[g.target];
      s.setOver(f ? { x: f.x, y: f.top, z: f.z } : null, r.overProgress);
      if (r.overProgress > 0 && r.overProgress < 1) setStatus(t('room.holdThere'));
      if (v) verdict(v, p);
    },
    drop(p, from) {
      const r = run.current;
      const s = scene.current;
      if (!r || !s) return;
      s.setOver(null, 0);
      const v = r.drop(p, from, s.placed());
      if (import.meta.env.DEV) lastDrop.current = { ...p, verdict: v };
      verdict(v, p, from);
    },
  };

  /* ------------------------------------------------------------ lifecycle */

  useEffect(() => {
    alive.current = true;
    const el = host.current;
    if (!el) return;
    let s: RoomScene;
    try {
      s = new RoomScene(el, {
        pick: (id) => handlers.current.pick(id),
        carry: (p, dt) => handlers.current.carry(p, dt),
        drop: (p, from) => handlers.current.drop(p, from),
      });
    } catch {
      setFailed(true); // no WebGL
      return;
    }
    scene.current = s;
    s.ready.then(
      () => alive.current && setReady(true),
      () => alive.current && setFailed(true),
    );
    if (import.meta.env.DEV) {
      // for automated checks in development only
      (window as unknown as Record<string, unknown>).__room = {
        state: () => ({ trial: run.current?.trial.id, met: run.current?.met, errors: run.current?.errors, done: run.current?.done, level: run.current?.level, last: lastDrop.current }),
        facing: () => run.current?.facing,
        screen: (p: V3) => scene.current?.screenOf(p),
        item: (id: string) => scene.current?.placed().find((x) => x.id === id),
      };
    }
    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
      s.dispose();
      scene.current = null;
      stopAudio();
    };
  }, []);

  useEffect(() => preload(trials.map((tr) => `prompts/room-${tr.id}`)), [trials]);

  // each instruction: things go to their places, the camera to its angle, then the instruction is said
  useEffect(() => {
    const s = scene.current;
    if (!ready || !s) return;
    const tr = trials[idx];
    const spec = viewFor(tr);
    const facing = facingOf(spec);
    const spots = startSpots(tr);
    const r = new TrialRun(tr, facing);
    run.current = r;
    setStatus('');
    let live = true;
    void s.setTrial(spots, spec, focusPoints(tr, spots, facing)).then(() => {
      if (!live) return;
      s.interactive = true;
      setStatus(t(tr.goals.length > 1 ? 'room.two' : 'room.move'));
      void say(tr);
    });
    const tick = window.setInterval(() => {
      if (live && s.interactive && r.tick(1000)) {
        void say(tr);
        showHints(r, false);
      }
    }, 1000);
    return () => {
      live = false;
      clearInterval(tick);
    };
  }, [ready, trials, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  function again() {
    setFinished(false);
    setIdx(0);
    setRound((n) => n + 1);
  }

  return (
    <div className="room">
      <div className="room__head">
        <Dots total={trials.length} done={idx} />
        <button className="prompt" type="button" onClick={() => void say(trial)}>
          <span className="spk" aria-hidden="true">🔊</span>
          <span>{trial.say}</span>
        </button>
      </div>
      <div className="room__view">
        <div ref={host} className="room__gl" />
        {!ready && !failed && (
          <div className="room__card" role="status">
            <span className="room__spin" aria-hidden="true">🧺</span>
            <b>{t('room.loading')}</b>
          </div>
        )}
        {failed && (
          <div className="room__card">
            <b>{t('room.failed')}</b>
            <small>{t('room.failedHint')}</small>
          </div>
        )}
      </div>
      <div className="room__status" aria-live="polite">{status}</div>
      {finished && <Finish title={t('room.done')} onAgain={again} />}
    </div>
  );
}
