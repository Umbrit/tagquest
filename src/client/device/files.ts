// Saving and sharing videos, the way each kind of phone does it.
import { appFiles, inAndroidApp, isIos } from './native';

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** Hands an address to the browser's own downloads. */
export function download(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// The last video fetched, so a second tap has it ready.
let last: { url: string; file: Promise<File> } | null = null;
function fetchVideo(url: string, name: string): Promise<File> {
  if (last?.url === url) return last.file;
  const file = fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(`video: ${r.status}`);
    return new File([await r.blob()], name, { type: 'video/mp4' });
  });
  const mine = (last = { url, file });
  file.catch(() => last === mine && (last = null));
  return file;
}

const canShare = (f: File) => !!navigator.share && !!navigator.canShare?.({ files: [f] });

export type Saved = 'gallery' | 'downloads' | 'sheet' | 'again' | 'old-app' | 'failed';

/**
 * Saves a video the site serves. The Android app puts it in the gallery. An iPhone keeps downloads in Files, so there
 * it goes through the share sheet, which has "Save Video". Any other browser downloads it.
 */
export async function saveVideo(url: string, name: string): Promise<Saved> {
  try {
    if (inAndroidApp()) {
      const files = await appFiles();
      if (!files) return 'old-app';
      const f = { name, mime: 'video/mp4', data: await toBase64(await fetchVideo(url, name)) };
      if ((await files.save(f)).saved) return 'gallery';
      await files.share({ ...f, title: 'Save the video' });
      return 'sheet';
    }
    if (isIos() && navigator.share) {
      const f = await fetchVideo(url, name);
      if (canShare(f)) {
        try {
          await navigator.share({ files: [f] });
        } catch (e: any) {
          // Too long since the tap for the iPhone to open its share sheet. The next tap has the video ready.
          if (e?.name === 'NotAllowedError') return 'again';
          if (e?.name !== 'AbortError') throw e;
        }
        return 'sheet';
      }
    }
    download(url, name);
    return 'downloads';
  } catch {
    return 'failed';
  }
}

/** In the Android app, which has no share sheet for links: the video itself, with the link as its text. */
export async function shareInApp(url: string, name: string, text: string): Promise<boolean> {
  const files = await appFiles();
  if (!files) return false;
  await files.share({ name, mime: 'video/mp4', data: await toBase64(await fetchVideo(url, name)), title: 'Share the video', text });
  return true;
}
