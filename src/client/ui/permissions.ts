// Pop-ups for a permission that is off, with a button to Android's settings where that is the only way back.
import { app } from '../state';
import { mediaMessage, type Media } from '../device/media';
import { nativeApp } from '../device/native';
import { locator } from '../device/locator';

const openAppSettings = (what: 'app' | 'location' = 'app') => void nativeApp()?.openSettings({ what }).catch(() => {});

export function showMediaProblem(e: unknown, what: Media) {
  const m = mediaMessage(e, what);
  app.toast(m.text, 'bad', 7000, m.settings ? { label: 'Open settings', run: () => openAppSettings() } : undefined);
}

/** "Allow" on a location warning: ask again, and when asking no longer works, go to where it can be switched on. */
export async function fixLocation() {
  const r = await locator.ask();
  if (r === 'ok') return;
  if (r === 'off') return openAppSettings('location');
  if (r === 'blocked' && nativeApp()) return openAppSettings();
  app.toast(locator.blockedText(), 'bad', 7000);
}
