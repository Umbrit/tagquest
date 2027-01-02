// QR code for the invite link, drawn as one SVG path (crisp at any size, no canvas).
import qrcode from 'qrcode-generator';
import { useMemo } from 'preact/hooks';

export function QrCode({ text, size = 220, fg = '#071233', bg = '#FFFFFF' }: { text: string; size?: number; fg?: string; bg?: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { d, n };
  }, [text]);
  const dim = n + 4;
  return (
    <svg class="qr" width={size} height={size} viewBox={`0 0 ${dim} ${dim}`} shape-rendering="crispEdges" role="img" aria-label="QR code to join">
      <rect width={dim} height={dim} fill={bg} rx="1.5" />
      <path d={d} fill={fg} />
    </svg>
  );
}
