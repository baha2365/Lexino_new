import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GAMES, SKILLS } from '../../lib/content';
import { insights, summarize, weekdayName } from '../../lib/analytics';
import { loadAssessments, loadEvents, loadPlan } from '../../lib/repo';
import { domainDynamics, LEVEL_LABEL } from '../../lib/domains';
import type { Assessment, LexEvent, Plan } from '../../lib/types';
import { fmtDate, useT } from '../../i18n';
import { tx } from '../../i18n/tx';
import { useAdult } from './ctx';

export function Dashboard() {
  const { child, kids } = useAdult();
  const t = useT();
  const [events, setEvents] = useState<LexEvent[]>([]);
  const [assess, setAssess] = useState<Assessment[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!child) { setBusy(false); return; }
    let off = false;
    setBusy(true);
    Promise.all([loadEvents(child.id), loadAssessments(child.id), loadPlan(child.id)])
      .then(([e, a, p]) => { if (!off) { setEvents(e); setAssess(a); setPlan(p); setErr(null); } })
      .catch((x) => !off && setErr(x instanceof Error ? x.message : t('common.couldNotLoad')))
      .finally(() => !off && setBusy(false));
    return () => { off = true; };
  }, [child]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = useMemo(() => summarize(events), [events, t]); // t: weekday labels follow the language
  const notes = useMemo(() => insights(s, child?.name ?? t('common.yourChild')), [s, child, t]);
  const dyn = useMemo(() => domainDynamics(assess), [assess]);

  if (!child) {
    const link = <Link to="/adult/account">{t('tab.account')}</Link>;
    return (
      <section className="panel-a">
        <h2>{t('dash.noChild')}</h2>
        <p>{tx(t(kids.length === 0 ? 'dash.noKids' : 'dash.pickChild'), { link })}</p>
      </section>
    );
  }
  if (busy) return <p className="muted">{t('dash.loading', { name: child.name })}</p>;

  const maxMin = Math.max(...s.week.map((w) => w.minutes), 1);
  const todayPlan = plan?.days.find((d) => d.day === weekdayName());

  return (
    <>
      {err && <div className="note warn">{err}</div>}
      <h2 className="h-child">{child.birthYear ? t('dash.born', { name: child.name, year: child.birthYear }) : child.name}</h2>

      <section className="stats" aria-label={t('dash.last7')}>
        <Stat value={s.daysPracticed} label={t('dash.daysPlayed')} note={t('dash.daysNote')} />
        <Stat value={s.minutes} label={t('dash.minutes')} note={t('dash.minutesNote')} />
        <Stat value={s.activities} label={t('dash.activities')} note={t('dash.activitiesNote')} />
        <Stat value={s.requests} label={t('dash.requests')} note={t('dash.requestsNote')} />
      </section>

      <div className="cols">
        <section className="panel-a">
          <h2>{t('dash.playWeek')}</h2>
          <div className="chart" role="img" aria-label={t('dash.minutesPerDay')}>
            {s.week.map((w) => (
              <div key={w.key} className={`col ${w.count ? '' : 'zero'}`}>
                <span>{w.minutes ? t('dash.min', { n: w.minutes }) : ''}</span>
                <i style={{ height: `${Math.max(w.minutes / maxMin * 100, 4)}%` }} />
                <span>{w.label}</span>
              </div>
            ))}
          </div>
          {s.streak > 1 && <p className="muted">{t('dash.streak', { n: s.streak })}</p>}
        </section>

        <section className="panel-a">
          <h2>{t('dash.tracks')}</h2>
          <p className="muted">{t('dash.tracksNote')}</p>
          {SKILLS.map((k) => {
            const tr = s.tracks[k.id];
            const delta = tr.avg !== null && tr.prevAvg !== null ? Math.round((tr.avg - tr.prevAvg) * 100) : null;
            return (
              <div key={k.id} className="track">
                <div className="track__head">
                  <span>{k.emoji} {k.label}</span>
                  <span className={`tag ${tr.status}`}>{t(`status.${tr.status}`)}</span>
                </div>
                <div className="bar-a"><i style={{ width: `${Math.round((tr.avg ?? 0) * 100)}%` }} /></div>
                <small className="muted">
                  {tr.n ? t('dash.scoredTries', { n: tr.n }) : k.blurb}
                  {delta !== null && delta !== 0 && <b className={delta > 0 ? 'up' : 'down'}> {delta > 0 ? '▲' : '▼'} {t('dash.pts', { n: Math.abs(delta) })}</b>}
                </small>
              </div>
            );
          })}
        </section>
      </div>

      <section className="panel-a">
        <h2>{t('dash.noticed')}</h2>
        <ul className="notes">{notes.map((n, k) => <li key={k} className={n.type}>{n.text}</li>)}</ul>
      </section>

      <div className="cols">
        <section className="panel-a">
          <h2>{t('dash.diagCard')} {assess.length ? <small className="muted">· {fmtDate(assess[assess.length - 1].ts)}</small> : null}</h2>
          {assess.length === 0 ? (
            <p>{tx(t('dash.noAssessment'), { link: <Link to="/adult/diagnostic">{t('dash.fillCard')}</Link> })}</p>
          ) : (
            <>
              {dyn.map(({ domain, now, delta }) => (
                <div key={domain.id} className="track">
                  <div className="track__head"><span>{domain.title}</span><span className="muted">{now === null ? '–' : LEVEL_LABEL[Math.round(now) as 0 | 1 | 2]}{delta ? <b className={delta > 0 ? 'up' : 'down'}> {delta > 0 ? '▲' : '▼'}</b> : null}</span></div>
                  <div className="bar-a bar-a--blue"><i style={{ width: `${((now ?? 0) / 2) * 100}%` }} /></div>
                </div>
              ))}
              <Link to="/adult/diagnostic">{t('dash.updateCard')}</Link>
            </>
          )}
        </section>

        <section className="panel-a">
          <h2>{t('dash.plan')}</h2>
          {plan ? <p className="goal">{plan.goal}</p> : <p>{tx(t('dash.noPlan'), { link: <Link to="/adult/plan">{t('dash.createPlan')}</Link> })}</p>}
          {todayPlan && <p><b>{t('dash.today', { focus: todayPlan.focus })}</b> {todayPlan.task}</p>}
          <h3>{t('dash.gamesWeek')}</h3>
          <ul className="gamelist">
            {GAMES.map((g) => <li key={g.id}><span>{g.emoji} {g.title}</span><b>{s.byGame[g.id]}</b></li>)}
          </ul>
        </section>
      </div>
    </>
  );
}

function Stat({ value, label, note }: { value: number | string; label: string; note: string }) {
  return <div className="stat"><b>{value}</b><span>{label}</span><em>{note}</em></div>;
}
