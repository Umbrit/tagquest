// Opening the microphone and the camera, and asking for them: one place for the browser and the Android app, so a
// "no" always tells the player what to do next instead of failing quietly.
import { appInfo, appPrompt, appOutdatedFor, inAndroidApp, isIos, nativeApp } from './native';

export type Media = 'mic' | 'camera';
/**
 * Why it didn't open: blocked (only the settings can undo it), dismissed (asking again works), missing (no such
 * device), busy (another app has it), update (this app is too old to have it), unsupported (this browser can't).
 */
export type MediaProblem = 'blocked' | 'dismissed' | 'missing' | 'busy' | 'update' | 'unsupported';

export class MediaError extends Error {
  constructor(
    public what: Media,
    public why: MediaProblem,
  ) {
    super(`${what}: ${why}`);
  }
}

const PERMISSION: Record<Media, string> = { mic: 'microphone', camera: 'camera' };
/** Opened at least once on this visit (Safari and Firefox don't always say whether it is allowed). */
const opened = new Set<Media>();

async function browserState(what: Media): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: PERMISSION[what] as PermissionName })).state;
  } catch {
    return null;
  }
}

/** Already allowed, so opening it brings up no prompt. */
export async function mediaAllowed(what: Media): Promise<boolean> {
  if (nativeApp()) {
    const i = await appInfo(true);
    const known = what === 'mic' ? i?.mic : i?.camera;
    return known ?? opened.has(what);
  }
  return opened.has(what) || (await browserState(what)) === 'granted';
}

/** Open the microphone or camera, asking the player first if need be. Throws a MediaError. */
export async function openMedia(what: Media, constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (await appOutdatedFor(what)) throw new MediaError(what, 'update');
  if (!navigator.mediaDevices?.getUserMedia) throw new MediaError(what, 'unsupported');
  const app = nativeApp();
  // App 1.4.0+: Android's own prompt first, which also says when Android won't show it any more.
  if (app?.requestMedia) {
    const r = await appPrompt(() => app.requestMedia!({ what })).catch(() => null);
    if (r && !r.granted) throw new MediaError(what, r.state === 'denied' ? 'blocked' : 'dismissed');
  }
  try {
    const stream = await appPrompt(() => navigator.mediaDevices.getUserMedia(constraints));
    opened.add(what);
    return stream;
  } catch (e: any) {
    throw new MediaError(what, await whyNot(what, String(e?.name ?? '')));
  }
}

async function whyNot(what: Media, name: string): Promise<MediaProblem> {
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    if (inAndroidApp()) return 'blocked';
    return (await browserState(what)) === 'prompt' ? 'dismissed' : 'blocked';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'missing';
  if (name === 'NotSupportedError' || name === 'TypeError') return 'unsupported';
  return 'busy';
}

/** Only ask for it: opens it and lets go of it again. */
export async function askMedia(what: Media): Promise<void> {
  const s = await openMedia(what, what === 'mic' ? { audio: true } : { video: { facingMode: 'environment' } });
  for (const t of s.getTracks()) t.stop();
}

/** Where a browser hides the switch for a blocked permission. */
export function browserFix(what: 'Microphone' | 'Camera' | 'Location'): string {
  return isIos() ? `Tap the button beside the web address, then Website Settings, and allow ${what}.` : `Tap the icon beside the web address, then Permissions, and allow ${what}.`;
}

/** What to tell the player, and whether the app's settings are the way to fix it. */
export function mediaMessage(e: unknown, what: Media): { text: string; settings: boolean } {
  const why = e instanceof MediaError ? e.why : 'busy';
  const Name = what === 'mic' ? 'Microphone' : 'Camera';
  const name = Name.toLowerCase();
  const app = inAndroidApp();
  switch (why) {
    case 'blocked':
      return app ? { text: `${Name} is blocked.`, settings: !!nativeApp() } : { text: `${Name} is blocked. ${browserFix(Name)}`, settings: false };
    case 'dismissed':
      return { text: `Tag Quest needs the ${name} for this. Try again and tap Allow.`, settings: false };
    case 'missing':
      return { text: `No ${name} found on this device.`, settings: false };
    case 'update':
      return { text: what === 'mic' ? 'Update the Tag Quest app to use voice chat.' : 'Update the Tag Quest app to use the camera.', settings: false };
    case 'unsupported':
      return { text: `This browser can't use the ${name}. Try Chrome or Safari.`, settings: false };
    default:
      return { text: `Couldn't open the ${name}. Close other apps using it, then try again.`, settings: false };
  }
}
