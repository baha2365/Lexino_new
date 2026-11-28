import { useCallback, useEffect, useRef, useState } from 'react';
import { ECHO_LEVELS } from '../lib/content';
import { stopAudio, preload } from '../lib/audio';
import { logEvent } from '../lib/repo';
import { useSettings } from '../lib/settings';
import { wait } from '../lib/util';
import { Mascot, type MascotHandle } from '../components/Mascot';
import { AdultBar, type Rating } from '../components/AdultBar';
import { ListenRing, useListen } from '../components/useListen';
import { Finish } from '../components/Finish';
import { Dots } from '../components/Dots';
import { useT } from '../i18n';
import { showSyllable } from '../i18n/syllables';

export function Echo({ mode }: { mode: string }) {
  const items = ECHO_LEVELS[mode] ?? ECHO_LEVELS.vowels;
  const [idx, setIdx] = useState(0);
  const [closeUp, setCloseUp] = useState(false);
  const [turn, setTurn] = useState(false);
  const [heard, setHeard] = useState(false);
  const [done, setDone] = useState(false);
  const mascot = useRef<MascotHandle>(null);
  const { slow } = useSettings();
  const t = useT();
  const { listening, level, run, stop } = useListen();
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    preload(items.map((i) => `phonemes/${i}`));
    return () => {
      alive.current = false;
      stopAudio();
      stop();
    };
  }, [items, stop]);

  const current = items[idx];

  const demo = useCallback(async () => {
    setTurn(false);
    await wait(450);
    if (!alive.current) return;
    await mascot.current?.say(current, { slow });
    if (!alive.current) return;
    setTurn(true);
  }, [current, slow]);

  // each new sound: Lexi shows it, then it is the child's turn
  useEffect(() => {
    setHeard(false);
    void demo();
  }, [demo]);

  // optional microphone: notice that the child made a sound (never judge it)
  useEffect(() => {
    if (!turn) return;
    let cancelled = false;
    void run(4500).then((r) => {
      if (cancelled || !r) return;
      if (r.vocalized) {
        setHeard(true);
        logEvent({ game: 'echo', skill: 'sounds', result: 'vocalized', cardId: current });
      }
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [turn, current, run, stop]);

  function rate(r: Rating | 'skip') {
    if (r !== 'skip') logEvent({ game: 'echo', skill: 'sounds', result: r, cardId: current });
    stop();
    if (idx + 1 >= items.length) setDone(true);
    else setIdx(idx + 1);
  }

  return (
    <div className="echo">
      <Dots total={items.length} done={idx} />
      <div className="echo__mirror">
        <Mascot ref={mascot} closeUp={closeUp} />
        <div className="echo__label" aria-live="polite">{showSyllable(current).toUpperCase()}</div>
      </div>
      <div className="echo__status">
        {turn ? <b>{t('echo.yourTurn')}</b> : <b>{t('echo.watch')}</b>}
        {heard && <span className="heard">{t('common.heard')}</span>}
      </div>
      <div className="row">
        <button className="chip chip--big" type="button" onClick={() => void demo()}>{t('echo.again')}</button>
        <button className="chip chip--big" type="button" aria-pressed={closeUp} onClick={() => setCloseUp((v) => !v)}>🔍 {t(closeUp ? 'echo.face' : 'echo.mouth')}</button>
      </div>
      <ListenRing listening={listening} level={level} />
      <AdultBar onRate={rate} prompt={t('echo.rate')} />
      {done && <Finish onAgain={() => { setDone(false); setIdx(0); }} title={t('echo.done')} />}
    </div>
  );
}
