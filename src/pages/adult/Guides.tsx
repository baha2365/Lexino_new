import { GAMES, SKILLS } from '../../lib/content';
import { GUIDES } from '../../lib/guides';
import { useT } from '../../i18n';

export function Guides() {
  const t = useT();
  return (
    <>
      <section className="panel-a">
        <h2>{t('guides.title')}</h2>
        <p className="muted">{t('guides.intro')}</p>
        <button className="btn" type="button" onClick={() => window.print()}>{t('guides.print')}</button>
      </section>
      {GAMES.map((g) => {
        const x = GUIDES[g.id];
        const skill = SKILLS.find((s) => s.id === g.skill)!;
        return (
          <section key={g.id} className="panel-a guide">
            <h2>{g.emoji} {g.title} <small className="muted">· {t('guides.tracks', { skill: skill.label })}</small></h2>
            <p><b>{t('guides.goal')}</b> {x.goal}</p>
            <div className="cols">
              <div><h3>{t('guides.skills')}</h3><ul>{x.skills.map((s) => <li key={s}>{s}</li>)}</ul></div>
              <div><h3>{t('guides.materials')}</h3><ul>{x.materials.map((s) => <li key={s}>{s}</li>)}</ul></div>
            </div>
            <h3>{t('guides.steps')}</h3>
            <ol>{x.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <div className="cols">
              <div><h3>{t('guides.tips')}</h3><ul>{x.tips.map((s) => <li key={s}>{s}</li>)}</ul></div>
              <div><h3>{t('guides.home')}</h3><ul>{x.homeTasks.map((s) => <li key={s}>{s}</li>)}</ul></div>
            </div>
            <h3>{t('guides.criteria')}</h3>
            <ul>{x.criteria.map((s) => <li key={s}>{s}</li>)}</ul>
          </section>
        );
      })}
    </>
  );
}
