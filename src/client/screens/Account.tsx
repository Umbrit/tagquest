// Account card (Friends tab): sign up or sign in with email and password so your data follows you.
import { useState } from 'preact/hooks';
import { account, accountsOn, deleteAccountData, push, resetPassword, setNewPassword, signIn, signOut, signUp, useAccount } from '../account';
import { app } from '../state';
import { Btn, HoldButton, Icon, Segmented } from '../ui/kit';

export function AccountCard({ initial = 'up' }: { initial?: 'in' | 'up' }) {
  useAccount();
  const [mode, setMode] = useState<'in' | 'up'>(initial);
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!accountsOn) return null;
  const u = account.user;

  if (u && account.recovery)
    return (
      <form
        class="card account-card"
        onSubmit={async (e) => {
          e.preventDefault();
          if (pw.length < 8) return setMsg({ ok: false, text: 'Passwords need at least 8 characters.' });
          setBusy(true);
          const r = await setNewPassword(pw);
          setBusy(false);
          setMsg({ ok: r.ok, text: r.msg });
          if (r.ok) {
            account.recovery = false;
            setPw('');
          }
        }}
      >
        <div class="card-kicker">Set a new password</div>
        <label class="field">
          <span class="field-label">New password</span>
          <input type="password" autoComplete="new-password" value={pw} minLength={8} onInput={(e) => setPw((e.target as HTMLInputElement).value)} />
        </label>
        {msg && <div class={msg.ok ? 'form-ok' : 'form-error'}>{msg.text}</div>}
        <Btn type="submit" block disabled={busy}>
          Save password
        </Btn>
      </form>
    );

  if (u)
    return (
      <div class="card account-card">
        <div class="card-kicker">Account</div>
        <p>
          Signed in as <b>{u.email}</b>
        </p>
        <p class="muted small">
          {account.syncing
            ? 'Syncing…'
            : account.error
              ? account.error
              : account.lastSync
                ? `Saved ${new Date(account.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Your profile, history, badges and friends are in your account.`
                : 'Your profile, history, badges and friends are saved to your account.'}
        </p>
        <div class="row gap">
          <Btn kind="ghost" icon="check" onClick={() => void push().then((ok) => app.toast(ok ? 'Saved to your account' : "Couldn't save. Try again.", ok ? 'good' : 'bad'))}>
            Save now
          </Btn>
          <Btn kind="ghost" icon="back" onClick={() => void signOut()}>
            Sign out
          </Btn>
        </div>
        <HoldButton
          kind="quiet"
          icon="trash"
          ms={1500}
          onHold={async () => {
            const ok = await deleteAccountData();
            app.toast(ok ? 'Account data deleted. This phone keeps its own copy.' : "Couldn't delete. Try again.", ok ? 'good' : 'bad');
          }}
        >
          Hold to delete my account data
        </HoldButton>
      </div>
    );

  const go = async () => {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return setMsg({ ok: false, text: 'Enter your email address.' });
    if (pw.length < 8) return setMsg({ ok: false, text: 'Passwords need at least 8 characters.' });
    setBusy(true);
    const r = mode === 'up' ? await signUp(e, pw) : await signIn(e, pw);
    setBusy(false);
    setMsg({ ok: r.ok, text: r.msg });
    if (r.ok) setPw('');
  };

  return (
    <form
      class="card account-card"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div class="card-kicker">Account</div>
      <p class="muted small">Make a free account so your profile, history, badges and friends follow you to any phone. Optional: the game works without one.</p>
      <Segmented<'in' | 'up'>
        value={mode}
        onChange={(m) => {
          setMode(m);
          setMsg(null);
        }}
        options={[
          { id: 'up', label: 'Sign up' },
          { id: 'in', label: 'Sign in' },
        ]}
      />
      <label class="field">
        <span class="field-label">Email</span>
        <input type="email" autoComplete="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
      </label>
      <label class="field">
        <span class="field-label">Password</span>
        <input type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={pw} minLength={8} onInput={(e) => setPw((e.target as HTMLInputElement).value)} />
      </label>
      {msg && <div class={msg.ok ? 'form-ok' : 'form-error'}>{msg.text}</div>}
      <Btn type="submit" block icon="user" disabled={busy}>
        {busy ? '…' : mode === 'up' ? 'Make my account' : 'Sign in'}
      </Btn>
      {mode === 'in' && (
        <button
          type="button"
          class="link-btn"
          onClick={async () => {
            if (!email.trim()) return setMsg({ ok: false, text: 'Enter your email first.' });
            const r = await resetPassword(email.trim());
            setMsg({ ok: r.ok, text: r.msg });
          }}
        >
          Forgot password?
        </button>
      )}
      <p class="muted small">
        <Icon name="eye" size={14} /> No ads, no tracking. Your account only holds what's listed above, never live locations.
      </p>
    </form>
  );
}
