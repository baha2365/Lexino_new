import { useEffect, useState } from 'react';
import { GAMES } from '../../lib/content';
import { suggestPlan, summarize } from '../../lib/analytics';
import { loadEvents, loadPlan, savePlan } from '../../lib/repo';
import type { GameId, Plan, PlanDay } from '../../lib/types';
import { useT, type MsgKey } from '../../i18n';
import { useAdult } from './ctx';

export function PlanPage() {
  const { child } = useAdult();
  const t = useT();
  const [goal, setGoal] = useState('');
  const [days, setDays] = useState<PlanDay[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!child) return;
    setLoaded(false);
    loadPlan(child.id)
      .then((p) => { setGoal(p?.goal ?? ''); setDays(p?.days ?? []); })
      .catch((e) => setMsg(e instanceof Error ? e.message : t('common.couldNotLoad')))
      .finally(() => setLoaded(true));
  }, [child]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!child) return <p>{t('diag.needChild')}</p>;
  if (!loaded) return <p className="muted">{t('common.loading')}</p>;

  async function suggest() {
    if (!child) return;
    const s = suggestPlan(summarize(await loadEvents(child.id)), child.name);
    setGoal(s.goal);
    setDays(s.days);
    setMsg(t('plan.suggested'));
  }
  async function save() {
    if (!child) return;
    const plan: Plan = { childId: child.id, goal, days };
    try { await savePlan(plan); setMsg(t('plan.saved')); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('common.couldNotSave')); }
  }
  const patch = (i: number, p: Partial<PlanDay>) => setDays((d) => d.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const toggle = (i: number, g: GameId) => patch(i, { games: days[i].games.includes(g) ? days[i].games.filter((x) => x !== g) : [...days[i].games, g].slice(0, 3) });

  return (
    <>
      <section className="panel-a">
        <h2>{t('plan.title', { name: child.name })}</h2>
        <p className="muted">{t('plan.intro')}</p>
        <label className="field">{t('plan.goal')}
          <input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={t('plan.goalPh')} />
        </label>
        <div className="row-btns">
          <button className="btn" type="button" onClick={() => void suggest()}>{t('plan.suggest')}</button>
          <button className="btn btn--primary" type="button" onClick={() => void save()} disabled={!days.length}>{t('plan.save')}</button>
        </div>
        {msg && <div className="note info">{msg}</div>}
      </section>

      {days.length === 0 && <p className="muted">{t('plan.empty')}</p>}
      <div className="days">
        {days.map((d, i) => (
          <section key={d.day} className="day">
            {/* d.day stays the English key ("Mon"): the child's home screen matches on it */}
            <h3>{t(`day.${d.day}` as MsgKey)}</h3>
            <input value={d.focus} onChange={(e) => patch(i, { focus: e.target.value })} aria-label={t('plan.focus')} />
            <label className="muted">{t('plan.minutes')} <input type="number" min={0} max={30} value={d.minutes} onChange={(e) => patch(i, { minutes: Number(e.target.value) || 0 })} /></label>
            <textarea rows={3} value={d.task} onChange={(e) => patch(i, { task: e.target.value })} aria-label={t('plan.task')} />
            <div className="chips">
              {GAMES.map((g) => (
                <button key={g.id} type="button" className="chip chip--sm" aria-pressed={d.games.includes(g.id)} onClick={() => toggle(i, g.id)} title={g.title}>{g.emoji}</button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
