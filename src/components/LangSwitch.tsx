import { LANGS, setLang, useLang, useT } from '../i18n';

/** Қаз / Рус / Eng – changes the text on every screen, the child's games included. */
export function LangSwitch({ className = '' }: { className?: string }) {
  const lang = useLang();
  const t = useT();
  return (
    <div className={`seg langswitch ${className}`} role="radiogroup" aria-label={t('lang.label')}>
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          lang={l.id}
          aria-checked={lang === l.id}
          aria-label={l.name}
          title={l.name}
          className={`seg__b ${lang === l.id ? 'on' : ''}`}
          onClick={() => setLang(l.id)}
        >
          {l.short}
        </button>
      ))}
    </div>
  );
}
