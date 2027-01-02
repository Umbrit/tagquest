// Reads a tagger's QR code with the back camera. Uses the browser's own BarcodeDetector where it has one
// (Chrome on Android), otherwise jsQR, which is only downloaded when it is needed.
import { openMedia } from './media';

/** What a tagger's QR code holds. Plain text, so a phone's own camera app shows nothing useful. */
export const tagQrText = (pin: string) => `TQTAG:${pin}`;

/** The PIN inside a scanned tag QR, or null if it isn't one of ours. */
export function pinFromQr(text: string): string | null {
  const m = /^TQTAG:(\d{3})$/.exec(String(text || '').trim());
  return m ? m[1] : null;
}

export function cameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

type Decode = (src: HTMLVideoElement) => Promise<string | null>;

async function makeDecoder(): Promise<Decode> {
  const BD: any = (window as any).BarcodeDetector;
  if (BD) {
    try {
      const formats: string[] = (await BD.getSupportedFormats?.()) ?? [];
      if (formats.includes('qr_code')) {
        const det = new BD({ formats: ['qr_code'] });
        return async (v) => {
          const codes = await det.detect(v);
          return codes?.[0]?.rawValue ?? null;
        };
      }
    } catch {
      /* fall through to jsQR */
    }
  }
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (v) => {
    const w0 = v.videoWidth;
    const h0 = v.videoHeight;
    if (!w0 || !h0) return null;
    const k = Math.min(1, 640 / Math.max(w0, h0));
    const w = Math.round(w0 * k);
    const h = Math.round(h0 * k);
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(v, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    return jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}

export interface QrScan {
  stop(): void;
}

/**
 * Start the back camera in `video` and call `onText` with every QR code it reads.
 * Throws a MediaError if there is no camera or the player says no; the caller then offers the PIN.
 */
export async function startQrScan(video: HTMLVideoElement, onText: (text: string) => void): Promise<QrScan> {
  const stream = await openMedia('camera', { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  };
  try {
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.srcObject = stream;
    await video.play().catch(() => {});
    const decode = await makeDecoder();
    const loop = async () => {
      if (stopped) return;
      try {
        const text = video.readyState >= 2 ? await decode(video) : null;
        if (text && !stopped) onText(text);
      } catch {
        /* a bad frame: try the next one */
      }
      if (!stopped) setTimeout(loop, 120);
    };
    void loop();
  } catch (e) {
    stop();
    throw e;
  }
  return { stop };
}
