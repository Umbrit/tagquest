// First run: welcome, profile, safety promise and location permission.
import { useEffect, useState } from 'preact/hooks';
import { accountsOn, useAccount } from '../account';
import { AccountCard } from './Account';
import { Sheet } from '../ui/kit';
import { AVATARS, PLAYER_COLOURS } from '../../engine/words';
import { app, type Profile } from '../state';
import { locator } from '../device/locator';
import { unlockAudio } from '../device/feedback';
import { BannerLogo, Btn, CrestLogo, Icon, Toggle } from '../ui/kit';
import { ProfileEditor, profileValid } from '../ui/ProfileEditor';
import { inAndroidApp } from '../device/native';

export function Onboarding() {
  const [step, setStep] = useState(app.profile ? 2 : 0);
  const [p, setP] = useState<Profile>(
    app.profile ?? { name: '', emoji: AVATARS[Math.floor(Math.random() * AVATARS.length)], color: PLAYER_COLOURS[Math.floor(Math.random() * PLAYER_COLOURS.length)] },
  );
  const [safe, setSafe] = useState(false);
  const [age, setAge] = useState(false);
  const [asking, setAsking] = useState(false);
  const [signin, setSignin] = useState<null | 'in' | 'up'>(null);
  const acc = useAccount();
  // Signed in on this phone: the profile comes from the account, so skip to the safety rules.
  useEffect(() => {
    if (signin && acc.user && !acc.syncing) {
      setSignin(null);
      if (app.profile) {
        setP(app.profile);
        setStep(2);
      } else setStep(1);
    }
  }, [signin, acc.user, acc.syncing, app.profile]);

  const finish = () => {
    app.setPrefs({ onboarded: true, ageOk: true });
  };

  return (
    <div class="screen onboarding">
      <div class="ob-steps" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span class={i <= step ? 'on' : ''} />
        ))}
      </div>

      {step === 0 && (
        <div class="ob-page ob-welcome">
          <h1 class="ob-brand">
            <CrestLogo width={300} class="ob-crest" />
            <BannerLogo width={440} full class="ob-banner" />
          </h1>
          <p class="ob-lead">Real-world tag, refereed by your phone. Runners hide, taggers hunt, and the map gives everyone away a little at a time.</p>
          <ul class="ob-points">
            <li>
              <Icon name="radar" /> Pings show taggers where runners were
            </li>
            <li>
              <Icon name="zone" /> A shrinking zone forces the endgame
            </li>
            <li>
              <Icon name="star" /> Quest drops and four game modes
            </li>
          </ul>
          {accountsOn && (
            <Btn
              big
              block
              icon="user"
              onClick={() => {
                unlockAudio();
                setSignin('up');
              }}
            >
              Create account
            </Btn>
          )}
          <Btn
            big
            block
            kind={accountsOn ? 'ghost' : undefined}
            onClick={() => {
              unlockAudio();
              setStep(1);
            }}
          >
            {accountsOn ? 'Play without an account' : "Let's play"}
          </Btn>
          {accountsOn && (
            <button type="button" class="link-btn ob-signin" onClick={() => setSignin('in')}>
              I already have an account
            </button>
          )}
          {signin && (
            <Sheet title={signin === 'up' ? 'Create account' : 'Sign in'} onClose={() => setSignin(null)}>
              <AccountCard initial={signin} />
              {signin === 'up' && (
                <button
                  type="button"
                  class="link-btn ob-signin"
                  onClick={() => {
                    setSignin(null);
                    setStep(1);
                  }}
                >
                  Continue setting up
                </button>
              )}
            </Sheet>
          )}
        </div>
      )}

      {step === 1 && (
        <div class="ob-page">
          <h2>Who's playing?</h2>
          <p class="muted">Friends see this in the lobby and on the map.</p>
          <ProfileEditor value={p} onChange={setP} />
          <Btn
            big
            block
            disabled={!profileValid(p)}
            onClick={() => {
              app.setProfile({ ...p, name: p.name.trim().slice(0, 16) });
              setStep(2);
            }}
          >
            Next
          </Btn>
        </div>
      )}

      {step === 2 && (
        <div class="ob-page">
          <h2>Play it safe</h2>
          <ul class="safety-list big">
            <li>Never chase into roads. Stop and look at every crossing.</li>
            <li>Stay out of private property, building sites, railways and water.</li>
            <li>Play in public places. After dark, stick to lit areas and stay in pairs.</li>
            <li>Anyone can press SOS. The round pauses and everyone sees where they are.</li>
          </ul>
          <Toggle label="I'll follow these rules" checked={safe} onChange={setSafe} />
          <Toggle label="I'm 13 or older" sub="Younger players: play with a parent or carer who knows the rules" checked={age} onChange={setAge} />
          <Btn big block disabled={!safe || !age} onClick={() => setStep(3)}>
            Next
          </Btn>
        </div>
      )}

      {step === 3 && (
        <div class="ob-page">
          <div class="ob-icon">
            <Icon name="locate" size={48} />
          </div>
          <h2>Your location, only in rounds</h2>
          <p class="muted">Tag Quest uses your location to run the game: the zone, pings and tags. It's shared only while a round is running, only with the players the rules allow, and never stored on a server.</p>
          <p class="muted small">
            {inAndroidApp()
              ? 'In the app, a round keeps going with the screen off. Android shows a "game on" notification while you play.'
              : 'Keep Tag Quest open with the screen on during a round. Phones pause web apps when the screen locks.'}
          </p>
          <Btn
            big
            block
            icon="locate"
            disabled={asking}
            onClick={async () => {
              setAsking(true);
              const ok = await locator.request();
              setAsking(false);
              if (!ok)
                app.toast(
                  locator.permission === 'denied' ? `Location is blocked. You can allow it later in your ${inAndroidApp() ? 'app' : 'browser'} settings.` : 'No GPS fix yet. Try outside.',
                  'info',
                  5000,
                );
              finish();
            }}
          >
            {asking ? 'Asking…' : 'Allow location'}
          </Btn>
          <Btn kind="quiet" block onClick={finish}>
            Not now
          </Btn>
        </div>
      )}
    </div>
  );
}
