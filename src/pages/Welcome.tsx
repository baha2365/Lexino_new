import { Link } from 'react-router-dom';
import { Mascot } from '../components/Mascot';
import { useAuth } from '../lib/auth';
import { useT } from '../i18n';

/** Where the confirmation link in the sign-up email lands. */
export function Welcome() {
  const auth = useAuth();
  const t = useT();
  // Supabase reports expired / reused links as ?error_description=... on the URL.
  const failed = new URLSearchParams(window.location.search).get('error_description');

  return (
    <div className="screen welcome">
      <header className="bar"><div className="brand">Lexino</div></header>
      <main className="stage">
        <div className="welcome__card">
          <div className="welcome__mascot"><Mascot /></div>
          {failed ? (
            <>
              <h1>{t('welcome.expiredTitle')}</h1>
              <p>{t('welcome.expiredText')}</p>
              <Link className="pill" to="/adult/account">{t('welcome.backToSignIn')}</Link>
            </>
          ) : (
            <>
              <h1>{t('welcome.confirmed')}</h1>
              <p>
                {auth.name ? t('welcome.readyName', { name: auth.name }) : t('welcome.ready')}{' '}
                {t(auth.session ? 'welcome.signedIn' : 'welcome.signInToContinue')}
              </p>
              <Link className="pill" to="/adult/account">
                {t(auth.session ? 'welcome.setUpChild' : 'auth.signIn')}
              </Link>
              <Link className="welcome__skip" to="/">{t('welcome.goToGames')}</Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
