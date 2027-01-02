import { render } from 'preact';
import '@fontsource-variable/unbounded';
import '@fontsource-variable/inter';
import './styles.css';
import { App } from './app';
import { app } from './state';
import { locator } from './device/locator';
import { watchInstall } from './ui/Install';
import { friendsHub } from './friends';

watchInstall();

render(<App />, document.getElementById('app')!);

// Handles for automated tests and debugging in the console.
(window as any).__tq = { app, locator, friends: friendsHub };

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
