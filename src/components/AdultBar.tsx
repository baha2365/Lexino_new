import { useSettings } from '../lib/settings';
import type { Result } from '../lib/types';
import { useT } from '../i18n';

export type Rating = Extract<Result, 'said' | 'tried' | 'not_yet'>;

/**
 * The grown-up's one-tap rating. Children never see a score – only the adult does.
 * With co-play turned off in Settings we show a plain "Next" button instead.
 */
export function AdultBar({
  onRate,
  prompt,
  labels,
}: {
  onRate: (r: Rating | 'skip') => void;
  prompt?: string;
  labels?: Partial<Record<Rating, string>>;
}) {
  const { coplay } = useSettings();
  const t = useT();
  if (!coplay) {
    return (
      <div className="adultbar adultbar--next">
        <button className="pill go" type="button" onClick={() => onRate('skip')}>
          {t('rate.next')}
        </button>
      </div>
    );
  }
  const L = { said: t('rate.said'), tried: t('rate.tried'), not_yet: t('rate.notYet'), ...labels };
  return (
    <div className="adultbar" role="group" aria-label={t('rate.group')}>
      <span className="adultbar__prompt">{prompt ?? t('rate.prompt')}</span>
      <div className="adultbar__row">
        <button type="button" className="rate rate--yes" onClick={() => onRate('said')}>✅ {L.said}</button>
        <button type="button" className="rate rate--try" onClick={() => onRate('tried')}>🙂 {L.tried}</button>
        <button type="button" className="rate rate--no" onClick={() => onRate('not_yet')}>⏳ {L.not_yet}</button>
        <button type="button" className="rate rate--skip" onClick={() => onRate('skip')} aria-label={t('rate.skip')}>➜</button>
      </div>
    </div>
  );
}
