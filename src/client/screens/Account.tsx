// Account card (You tab and the welcome screen): sign up or sign in with email and password so your data follows you.
import { useState } from "preact/hooks";
import {
  account,
  accountsOn,
  deleteAccountData,
  resetPassword,
  setNewPassword,
  signIn,
  signOut,
  signUp,
  useAccount,
} from "../account";
import { app } from "../state";
import { Btn, HoldButton, Icon, Segmented, Sheet } from "../ui/kit";

export function AccountCard({ initial = "up" }: { initial?: "in" | "up" }) {
  useAccount();
  const [mode, setMode] = useState<"in" | "up">(initial);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [forgot, setForgot] = useState(false);
  if (!accountsOn) return null;
  const u = account.user;

  if (u && account.recovery)
    return (
      <form
        class="card account-card"
        onSubmit={async (e) => {
          e.preventDefault();
          if (pw.length < 8)
            return setMsg({
              ok: false,
              text: "Passwords need at least 8 characters.",
            });
          setBusy(true);
          const r = await setNewPassword(pw);
          setBusy(false);
          setMsg({ ok: r.ok, text: r.msg });
          if (r.ok) {
            account.recovery = false;
            setPw("");
          }
        }}
      >
        <div class="card-kicker">Set a new password</div>
        <label class="field">
          <span class="field-label">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={pw}
            minLength={8}
            onInput={(e) => setPw((e.target as HTMLInputElement).value)}
          />
        </label>
        {msg && <div class={msg.ok ? "form-ok" : "form-error"}>{msg.text}</div>}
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
          Signed in as <b>{app.profile?.name ?? "you"}</b>
        </p>
        <p class="muted small">
          {account.syncing
            ? "Syncing…"
            : account.error
              ? account.error
              : account.lastSync
                ? `Saved ${new Date(account.lastSync).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : "Saved to your account"}
        </p>
        <Btn kind="ghost" icon="back" onClick={() => void signOut()}>
          Sign out
        </Btn>
        <HoldButton
          kind="quiet"
          icon="trash"
          ms={1500}
          onHold={async () => {
            const ok = await deleteAccountData();
            app.toast(
              ok
                ? "Account data deleted. This phone keeps its own copy."
                : "Couldn't delete. Try again.",
              ok ? "good" : "bad",
            );
          }}
        >
          Hold to delete my account data
        </HoldButton>
      </div>
    );

  const go = async () => {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      return setMsg({ ok: false, text: "Enter your email address." });
    if (pw.length < 8)
      return setMsg({
        ok: false,
        text: "Passwords need at least 8 characters.",
      });
    setBusy(true);
    const r: { ok: boolean; msg: string; exists?: boolean } =
      mode === "up" ? await signUp(e, pw) : await signIn(e, pw);
    setBusy(false);
    if (r.exists) setMode("in");
    setMsg({ ok: r.ok, text: r.msg });
    if (r.ok || r.exists) setPw("");
  };

  return (
    <>
      <form
        class="card account-card"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <div class="card-kicker">Account</div>
        <Segmented<"in" | "up">
          value={mode}
          onChange={(m) => {
            setMode(m);
            setMsg(null);
          }}
          options={[
            { id: "up", label: "Sign up" },
            { id: "in", label: "Sign in" },
          ]}
        />
        <label class="field">
          <span class="field-label">Email</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
          />
        </label>
        <label class="field">
          <span class="field-label">Password</span>
          <input
            type="password"
            autoComplete={mode === "up" ? "new-password" : "current-password"}
            value={pw}
            minLength={8}
            onInput={(e) => setPw((e.target as HTMLInputElement).value)}
          />
        </label>
        {msg && <div class={msg.ok ? "form-ok" : "form-error"}>{msg.text}</div>}
        <Btn type="submit" block icon="user" disabled={busy}>
          {busy ? "…" : mode === "up" ? "Make my account" : "Sign in"}
        </Btn>
        {mode === "in" && (
          <button
            type="button"
            class="link-btn"
            onClick={() => {
              setMsg(null);
              setForgot(true);
            }}
          >
            Forgot password?
          </button>
        )}
      </form>
      {forgot && (
        <ForgotSheet
          initialEmail={email.trim()}
          onClose={() => setForgot(false)}
        />
      )}
    </>
  );
}

/** Forgot password: its own pop-up to type the email, then where to look for the link. */
function ForgotSheet({
  initialEmail,
  onClose,
}: {
  initialEmail: string;
  onClose: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sentTo, setSentTo] = useState("");
  return (
    <Sheet
      title={sentTo ? "Check your email" : "Reset password"}
      onClose={onClose}
      class="forgot-sheet"
    >
      {sentTo ? (
        <div class="forgot-body">
          <p>
            We sent a reset link to <b>{sentTo}</b>. Tap it to set a new
            password.
          </p>
          <p class="forgot-spam">
            <Icon name="warn" size={18} />
            <span>
              Can't see it? Check your <b>spam</b> or <b>junk</b> folder.
            </span>
          </p>
          <Btn block onClick={onClose}>
            Done
          </Btn>
        </div>
      ) : (
        <form
          class="forgot-body"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = email.trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
              return setErr("Enter your email address.");
            setBusy(true);
            setErr("");
            const r = await resetPassword(v);
            setBusy(false);
            if (r.ok) setSentTo(v);
            else setErr(r.msg);
          }}
        >
          <label class="field">
            <span class="field-label">Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              autoFocus
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
            />
          </label>
          {err && <div class="form-error">{err}</div>}
          <Btn type="submit" block disabled={busy}>
            {busy ? "…" : "Send reset link"}
          </Btn>
        </form>
      )}
    </Sheet>
  );
}
