import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { confetti } from '../lib/util';
import { praise, sfx } from '../lib/audio';
import { useT } from '../i18n';

export function Finish({ stars = 5, onAgain, title }: { stars?: number; onAgain: () => void; title?: string }) {
  const nav = useNavigate();
  const t = useT();
  useEffect(() => {
    sfx('win');
    confetti(window.innerWidth / 2, window.innerHeight / 2.4, 30);
    void praise();
  }, []);
  return (
    <div className="overlay">
      <div className="panel">
        <div className="stars" aria-hidden="true">{'★'.repeat(stars)}</div>
        <div className="word">{title ?? t('finish.title')}</div>
        <div className="row">
          <button className="pill" type="button" onClick={onAgain}>{t('finish.again')}</button>
          <button className="pill pill--alt" type="button" onClick={() => nav('/games')}>{t('finish.more')}</button>
        </div>
      </div>
    </div>
  );
}
