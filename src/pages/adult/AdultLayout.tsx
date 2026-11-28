import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { cloudConfigured } from '../../lib/supabase';
import { useChildren } from '../../lib/useChildren';
import { useT, type MsgKey } from '../../i18n';
import { LangSwitch } from '../../components/LangSwitch';
import type { AdultCtx } from './ctx';

const TABS: { to: string; label: MsgKey; end?: boolean }[] = [
  { to: '/adult', label: 'tab.progress', end: true },
  { to: '/adult/diagnostic', label: 'tab.diagnostic' },
  { to: '/adult/plan', label: 'tab.plan' },
  { to: '/adult/guides', label: 'tab.guides' },
  { to: '/adult/account', label: 'tab.account' },
];

export function AdultLayout() {
  const nav = useNavigate();
  const auth = useAuth();
  const t = useT();
  const { children, active, choose, reload, loading, error } = useChildren();
  const ctx: AdultCtx = { child: active, kids: children, reload };

  return (
    <div className="adult">
      <header className="adult__head">
        <div className="adult__brand">
          <h1>{t('adult.title')}</h1>
          <p className="muted">
            {auth.session ? t(auth.role === 'logoped' ? 'adult.whoSpecialist' : 'adult.whoParent', { name: auth.name ?? '' }) : t(cloudConfigured ? 'adult.notSignedIn' : 'adult.localMode')}
          </p>
        </div>
        <LangSwitch className="adult__lang" />
        <div className="adult__head-actions">
          {children.length > 0 && (
            <label className="picker">
              <span className="muted">{t('adult.child')}</span>
              <select value={active?.id ?? ''} onChange={(e) => choose(e.target.value)}>
                {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <button className="btn" type="button" onClick={() => nav('/')}>{t('adult.backToGames')}</button>
        </div>
      </header>

      <nav className="adult__tabs" aria-label={t('adult.sections')}>
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => `tab ${isActive ? 'on' : ''}`}>{t(tab.label)}</NavLink>
        ))}
      </nav>

      <main className="adult__main">
        {error && <div className="note warn">{error}</div>}
        {loading ? <p className="muted">{t('common.loading')}</p> : <Outlet context={ctx} />}
      </main>
    </div>
  );
}
