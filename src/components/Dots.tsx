import { useT } from '../i18n';

export function Dots({ total, done, now }: { total: number; done: number; now?: number }) {
  const t = useT();
  return (
    <ol className="dots" aria-label={t('common.progress')}>
      {Array.from({ length: total }, (_, i) => (
        <li key={i} className={`dot ${i < done ? 'done' : ''} ${i === (now ?? done) ? 'now' : ''}`} />
      ))}
    </ol>
  );
}
