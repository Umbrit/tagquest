// The recap video sheet: makes the round's short vertical video, plays it, and shares or saves it.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Replay } from '../../engine/types';
import { app } from '../state';
import { Btn, Segmented, Sheet } from '../ui/kit';
import { makeRecapVideo, recapFileName, type RecapInput, type RecapVideo } from '../ui/recapVideo';
import { appFiles, inAndroidApp, ANDROID_APK_URL } from '../device/native';

type Look = 'map' | 'plain';

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function RecapSheet({ input, onClose }: { input: Omit<RecapInput, 'map'>; onClose: () => void }) {
  const [look, setLook] = useState<Look>('map');
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<RecapVideo | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [oldApp, setOldApp] = useState(false);
  const made = useRef(new Map<Look, RecapVideo>());
  const r: Replay = input.replay;
  const name = (v: RecapVideo) => recapFileName(r, v.ext);
  const text = `${input.title} Tag Quest round ${r.round}. Play free: https://umbrit.github.io/tagquest/`;

  useEffect(() => {
    if (inAndroidApp()) void appFiles().then((f) => setOldApp(!f));
  }, []);

  // Make the video for the chosen look (each look is made once and kept).
  useEffect(() => {
    let live = true;
    const have = made.current.get(look);
    setError(null);
    if (have) {
      setVideo(have);
      return;
    }
    setVideo(null);
    setProgress(0);
    makeRecapVideo({ ...input, map: look === 'map' }, (f) => live && setProgress(f))
      .then((v) => {
        made.current.set(look, v);
        if (live) setVideo(v);
      })
      .catch((e) => {
        console.warn('recap video failed', e);
        if (live) setError("Couldn't make the video on this phone.");
      });
    return () => {
      live = false;
    };
  }, [look, attempt]);

  useEffect(() => {
    if (!video) return setUrl(null);
    const u = URL.createObjectURL(video.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [video]);

  const share = async () => {
    if (!video) return;
    setBusy(true);
    try {
      const files = await appFiles();
      if (files) {
        await files.share({ name: name(video), mime: video.mime, data: await toBase64(video.blob), title: 'Share your recap', text });
      } else {
        const file = new File([video.blob], name(video), { type: video.mime });
        if (navigator.share && (navigator as any).canShare?.({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: 'Tag Quest', text });
          } catch (e: any) {
            if (e?.name !== 'AbortError') throw e;
          }
        } else {
          download(video.blob, name(video));
          app.toast('Video saved. Post it from your downloads.', 'good', 3000);
        }
      }
    } catch {
      app.toast("Couldn't share the video.", 'bad');
    }
    setBusy(false);
  };

  const save = async () => {
    if (!video) return;
    setBusy(true);
    try {
      const files = await appFiles();
      if (files) {
        const res = await files.save({ name: name(video), mime: video.mime, data: await toBase64(video.blob) });
        if (res.saved) app.toast('Saved to your gallery (Movies › Tag Quest)', 'good', 3000);
        else await files.share({ name: name(video), mime: video.mime, data: await toBase64(video.blob), title: 'Save your recap', text });
      } else {
        download(video.blob, name(video));
        app.toast('Video saved', 'good', 2000);
      }
    } catch {
      app.toast("Couldn't save the video.", 'bad');
    }
    setBusy(false);
  };

  return (
    <Sheet title="Recap video" onClose={onClose} tall class="recap-sheet">
      <Segmented<Look>
        value={look}
        onChange={setLook}
        disabled={!video && !error}
        options={[
          { id: 'map', label: 'Map', icon: 'map' },
          { id: 'plain', label: 'No map', icon: 'eye' },
        ]}
      />
      <div class="recap-stage">
        {url ? (
          <video class="recap-preview" src={url} autoplay muted loop playsInline aria-label="Your recap video" />
        ) : error ? (
          <div class="recap-wait">
            <p>{error}</p>
            <Btn kind="ghost" icon="replay" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </Btn>
          </div>
        ) : (
          <div class="recap-wait" role="status">
            <div class="recap-bar">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <p>Making your video… {Math.round(progress * 100)}%</p>
          </div>
        )}
      </div>
      {oldApp ? (
        <div class="recap-actions">
          <p class="muted small">Update the Tag Quest app to share videos.</p>
          <Btn kind="primary" icon="share" block onClick={() => window.open(ANDROID_APK_URL, '_blank')}>
            Get the new app
          </Btn>
        </div>
      ) : (
        <div class="recap-actions row gap">
          <Btn kind="primary" icon="share" big disabled={!video || busy} onClick={share} class="grow">
            Share
          </Btn>
          <Btn kind="ghost" icon="download" big disabled={!video || busy} onClick={save} class="grow">
            Save
          </Btn>
        </div>
      )}
    </Sheet>
  );
}
