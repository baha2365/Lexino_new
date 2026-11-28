import { useState } from 'react';
import { signIn, signOut, signUp, useAuth } from '../../lib/auth';
import { cloudConfigured } from '../../lib/supabase';
import { createChild, linkChildByCode, renameChild } from '../../lib/repo';
import { setSettings, useSettings } from '../../lib/settings';
import { releaseMic } from '../../lib/voice';
import type { Role } from '../../lib/types';
import { useT } from '../../i18n';
import { tx } from '../../i18n/tx';
import { useAdult } from './ctx';

export function Account() {
  const auth = useAuth();
  const t = useT();
  const { kids, reload, child } = useAdult();
  const settings = useSettings();
  return (
    <>
      <section className="panel-a">
        <h2>{t('acc.settings')}</h2>
        <label className="switch"><input type="checkbox" checked={settings.coplay} onChange={(e) => setSettings({ coplay: e.target.checked })} />
          <span><b>{t('acc.coplay')}</b><small>{t('acc.coplayText')}</small></span></label>
        <label className="switch"><input type="checkbox" checked={settings.slow} onChange={(e) => setSettings({ slow: e.target.checked })} />
          <span><b>{t('acc.slow')}</b><small>{t('acc.slowText')}</small></span></label>
        <label className="switch"><input type="checkbox" checked={settings.listen} onChange={(e) => { setSettings({ listen: e.target.checked }); if (!e.target.checked) releaseMic(); }} />
          <span><b>{t('acc.listen')}</b><small>{t('acc.listenText')}</small></span></label>
      </section>

      {!cloudConfigured && (
        <section className="panel-a">
          <h2>{t('acc.localTitle')}</h2>
          <p>{t('acc.localText')}</p>
        </section>
      )}

      {cloudConfigured && !auth.session && <SignIn />}
      {auth.session && (
        <section className="panel-a">
          <h2>{t('acc.account')}</h2>
          <p>{auth.name} · <b>{t(auth.role === 'logoped' ? 'acc.roleLogoped' : 'acc.roleParent')}</b></p>
          <button className="btn" type="button" onClick={() => void signOut()}>{t('acc.signOut')}</button>
        </section>
      )}

      {auth.role !== 'logoped' && <Kids kids={kids} reload={reload} cloud={!!auth.session} />}
      {auth.role === 'logoped' && <Link2 reload={reload} kids={kids} />}
      {child && auth.role !== 'logoped' && child.inviteCode && auth.session && (
        <section className="panel-a">
          <h2>{t('acc.shareTitle')}</h2>
          <p>{tx(t('acc.shareText'), { name: <b>{child.name}</b> })}</p>
          <p className="code">{child.inviteCode}</p>
        </section>
      )}
    </>
  );
}

function SignIn() {
  const t = useT();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [role, setRole] = useState<Role>('parent');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const err = mode === 'in' ? await signIn(email, pw) : await signUp(email, pw, role, name || email);
    setBusy(false);
    setMsg(err ?? (mode === 'up' ? t('auth.created') : null));
  }

  return (
    <section className="panel-a">
      <h2>{t(mode === 'in' ? 'auth.signIn' : 'auth.createAccount')}</h2>
      <form onSubmit={submit} className="form">
        {mode === 'up' && (
          <>
            <div className="seg" role="radiogroup" aria-label={t('auth.iAm')}>
              <button type="button" role="radio" aria-checked={role === 'parent'} className={`seg__b ${role === 'parent' ? 'on' : ''}`} onClick={() => setRole('parent')}>{t('auth.parent')}</button>
              <button type="button" role="radio" aria-checked={role === 'logoped'} className={`seg__b ${role === 'logoped' ? 'on' : ''}`} onClick={() => setRole('logoped')}>{t('auth.logoped')}</button>
            </div>
            <label className="field">{t('auth.yourName')}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          </>
        )}
        <label className="field">{t('auth.email')}<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label className="field">{t('auth.password')}<input type="password" required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {msg && <div className="note warn">{msg}</div>}
        <button className="btn btn--primary" type="submit" disabled={busy}>{t(mode === 'in' ? 'auth.signIn' : 'auth.createAccount')}</button>
        <button className="linkbtn" type="button" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{t(mode === 'in' ? 'auth.toSignUp' : 'auth.toSignIn')}</button>
      </form>
    </section>
  );
}

function Kids({ kids, reload, cloud }: { kids: { id: string; name: string; birthYear?: number }[]; reload: () => Promise<void>; cloud: boolean }) {
  const t = useT();
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [err, setErr] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await createChild(name.trim(), year ? Number(year) : undefined);
      setName(''); setYear(''); setErr(null);
      await reload();
    } catch (x) { setErr(x instanceof Error ? x.message : t('kids.addFailed')); }
  }

  return (
    <section className="panel-a">
      <h2>{t('kids.title')} {cloud ? '' : <small className="muted">{t('kids.onDevice')}</small>}</h2>
      <ul className="kids">
        {kids.map((k) => (
          <li key={k.id}>
            <input defaultValue={k.name} aria-label={t('kids.childName')} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== k.name) void renameChild(k.id, v).then(reload); }} />
            {k.birthYear && <span className="muted">{t('kids.born', { year: k.birthYear })}</span>}
          </li>
        ))}
      </ul>
      <form className="form form--row" onSubmit={add}>
        <label className="field">{t('kids.name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('kids.namePh')} /></label>
        <label className="field">{t('kids.birthYear')}<input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2022" /></label>
        <button className="btn btn--primary" type="submit">{t('kids.add')}</button>
      </form>
      {err && <div className="note warn">{err}</div>}
    </section>
  );
}

function Link2({ reload, kids }: { reload: () => Promise<void>; kids: { id: string; name: string }[] }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  async function link(e: React.FormEvent) {
    e.preventDefault();
    try {
      const c = await linkChildByCode(code);
      setMsg(t('link.linked', { name: c.name }));
      setCode('');
      await reload();
    } catch (x) { setMsg(x instanceof Error ? x.message : t('link.failed')); }
  }
  return (
    <section className="panel-a">
      <h2>{t('link.title')}</h2>
      <ul className="kids">{kids.map((k) => <li key={k.id}>{k.name}</li>)}</ul>
      <form className="form form--row" onSubmit={link}>
        <label className="field">{t('link.code')}<input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('link.codePh')} /></label>
        <button className="btn btn--primary" type="submit" disabled={!code.trim()}>{t('link.submit')}</button>
      </form>
      {msg && <div className="note info">{msg}</div>}
    </section>
  );
}
