import { app, useApp } from '../state';

export function Toasts() {
  useApp();
  if (!app.toasts.length) return null;
  return (
    <div class="toasts" role="status" aria-live="polite">
      {app.toasts.map((t) => (
        <div key={t.id} class={`toast tone-${t.tone ?? 'info'}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
