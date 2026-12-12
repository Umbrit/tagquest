// Hold-to-talk voice clips for team Radio (up to 10 seconds, low bitrate).
import { b64, unb64 } from '../../net/crypto';

const MAX_MS = 10_000;

function pickMime(): string {
  const M: any = (window as any).MediaRecorder;
  if (!M) return '';
  for (const t of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']) if (M.isTypeSupported?.(t)) return t;
  return '';
}

export function voiceSupported(): boolean {
  return typeof window !== 'undefined' && !!(window as any).MediaRecorder && !!navigator.mediaDevices?.getUserMedia;
}

export class VoiceRecorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private startedAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private done: ((v: { mime: string; data: string; dur: number } | null) => void) | null = null;

  async start(onAutoStop?: () => void): Promise<boolean> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = pickMime();
      this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 });
      this.chunks = [];
      this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      this.rec.onstop = async () => {
        const dur = Date.now() - this.startedAt;
        const type = this.rec?.mimeType || mime || 'audio/webm';
        const blob = new Blob(this.chunks, { type });
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        if (dur < 400 || blob.size === 0) return this.done?.(null);
        const data = b64(new Uint8Array(await blob.arrayBuffer()));
        this.done?.({ mime: type, data, dur });
      };
      this.startedAt = Date.now();
      this.rec.start();
      this.timer = setTimeout(() => {
        onAutoStop?.();
      }, MAX_MS);
      return true;
    } catch {
      this.stream?.getTracks().forEach((t) => t.stop());
      return false;
    }
  }

  stop(): Promise<{ mime: string; data: string; dur: number } | null> {
    if (this.timer) clearTimeout(this.timer);
    return new Promise((resolve) => {
      if (!this.rec || this.rec.state === 'inactive') return resolve(null);
      this.done = resolve;
      this.rec.stop();
    });
  }
}

export function playClip(clip: { mime: string; data: string }) {
  try {
    const blob = new Blob([unb64(clip.data)], { type: clip.mime });
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.onended = () => URL.revokeObjectURL(url);
    void a.play().catch(() => {});
  } catch {}
}
