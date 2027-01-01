// Each promo's own page (<site>/night-chase and so on): what someone sees when a friend sends them the link. It plays
// the video straight away, without loading the game, and its head tells chat apps which picture and words to show.
// vite.config.ts writes one page per video, as <id>.html (GitHub Pages serves it without the .html).
import { PROMO_VIDEOS, type PromoVideo } from '../client/promoVideos';
import { PROMO_ABOUT as ABOUT, SITE_NAME, SITE_URL, promoJsonLd, promoUrl } from '../ai/guide';

/** What the saved file is called on someone's phone. */
export const promoFileName = (v: PromoVideo) => `tag-quest-${v.id}.mp4`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const icon = (d: string, filled = false) =>
  `<svg width="22" height="22" viewBox="0 0 24 24" ${filled ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true"><path d="${d}"/></svg>`;
const PLAY = 'M8 5v14l11-7z';
const REPLAY = 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5';
const SHARE = 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13';
const SAVE = 'M12 3v12M7 10l5 5 5-5M4 21h16';
const SOUND = 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13';

const CSS = `
:root{color-scheme:dark;--st:env(safe-area-inset-top,0px);--sb:env(safe-area-inset-bottom,0px)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%;margin:0}
body{background:#050d28;color:#eaf1ff;font:700 16px/1.2 Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow:hidden}
button,a{font:inherit;color:inherit;text-decoration:none;touch-action:manipulation}
[hidden]{display:none!important}
.stage{position:relative;height:100vh;height:100dvh;width:min(100vw,59vh);width:min(100vw,59dvh);margin:0 auto;overflow:hidden}
video{position:absolute;inset:0;margin:auto 0;width:100%;height:100%;max-height:177.8vw;object-fit:cover;background:#050d28;cursor:pointer}
@media (min-aspect-ratio:59/100){video{max-height:none}}
.top{position:absolute;inset:0 0 auto;display:flex;align-items:center;gap:10px;padding:calc(10px + var(--st)) 12px 34px;background:linear-gradient(180deg,rgba(5,13,40,.8),rgba(5,13,40,0));pointer-events:none}
.top>*{pointer-events:auto}
.brand{display:flex;align-items:center;gap:9px;margin-right:auto;text-shadow:0 1px 6px rgba(2,8,30,.8)}
.brand img{width:38px;height:38px;border-radius:10px;display:block}
.round{display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid rgba(150,185,255,.28);border-radius:14px;background:rgba(15,38,96,.88);cursor:pointer}
.mid{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:88px;height:88px;border:0;border-radius:50%;background:rgba(255,255,255,.95);color:#1e4fe0;box-shadow:0 8px 30px rgba(2,8,30,.55);cursor:pointer}
.mid svg{width:42px;height:42px}
.playing .mid,.waiting .mid,.ended .mid{display:none}
.spin{display:none;position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border-radius:50%;border:4px solid rgba(255,255,255,.25);border-top-color:#fff;animation:spin .8s linear infinite}
.waiting .spin{display:block}
@keyframes spin{to{transform:rotate(360deg)}}
.pill{position:absolute;left:50%;top:calc(68px + var(--st));transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:11px 18px 11px 14px;border:0;border-radius:99px;background:#fff;color:#0b1f5c;box-shadow:0 6px 22px rgba(2,8,30,.5);cursor:pointer;white-space:nowrap}
.bottom{position:absolute;inset:auto 0 0;padding:34px 14px calc(14px + var(--sb));background:linear-gradient(0deg,rgba(5,13,40,.92) 45%,rgba(5,13,40,0))}
.bar{height:4px;margin-bottom:12px;border-radius:4px;background:rgba(255,255,255,.28);overflow:hidden}
.bar i{display:block;height:100%;width:0;background:#fff}
.go{display:flex;gap:10px}
.btn{flex:1 1 auto;display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;padding:0 16px;border-radius:16px;background:#2f6bff;white-space:nowrap}
.btn.ghost{background:rgba(15,38,96,.92);border:1px solid rgba(150,185,255,.28)}
.toast{position:absolute;left:50%;bottom:calc(104px + var(--sb));transform:translateX(-50%);width:max-content;max-width:86%;padding:11px 16px;border-radius:14px;background:#163179;box-shadow:0 8px 26px rgba(2,8,30,.55);text-align:center;font-size:15px}
:focus-visible{outline:3px solid #5cc8ff;outline-offset:3px}
@media (max-width:340px){.btn{padding:0 10px;font-size:15px}}
@media (prefers-reduced-motion:reduce){.spin{animation-duration:2.4s}}
`;

// Plain script, no framework: the page has to be up before the video is.
const JS = `
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var v = $('v'), stage = $('stage'), mid = $('mid'), sound = $('sound'), again = $('again'), bar = $('bar'), save = $('save'), toast = $('toast');
  var url = document.querySelector('link[rel=canonical]').href;
  // Opened inside the Android app: its own player can save to the gallery.
  if (/\\bTagQuestApp\\b/.test(navigator.userAgent)) return location.replace('./#/video/' + url.split('/').pop());
  v.controls = false;
  function state(s) {
    stage.className = 'stage ' + s;
    sound.hidden = !(v.muted && (s === 'playing' || s === 'waiting'));
    again.hidden = s !== 'ended';
  }
  // Browsers only let a video start with sound after a tap. So try with sound, then without it ("Tap for sound"),
  // and if even that isn't allowed (an iPhone saving battery), wait on the cover for a tap.
  function play(quiet) {
    v.muted = !!quiet;
    var p = v.play();
    if (p) p.catch(function (e) {
      if (e && e.name === 'AbortError') return;
      if (!quiet) return play(true);
      v.muted = false;
      state(v.error ? 'start' : 'paused');
    });
  }
  function unmute() { v.currentTime = 0; v.muted = false; v.play(); sound.hidden = true; }
  function toggle() {
    if (v.muted && !v.paused) return unmute();
    if (v.error) v.load();
    if (v.paused) { v.muted = false; v.play().catch(function () {}); } else v.pause();
  }
  v.addEventListener('playing', function () { state('playing'); });
  v.addEventListener('waiting', function () { if (!v.paused) state('waiting'); });
  v.addEventListener('pause', function () { if (!v.ended) state('paused'); });
  v.addEventListener('ended', function () { state('ended'); });
  v.addEventListener('error', function () { state('start'); say("The video didn't load. Check your connection."); });
  v.addEventListener('click', toggle);
  mid.addEventListener('click', toggle);
  again.addEventListener('click', toggle);
  sound.addEventListener('click', unmute);
  document.addEventListener('keydown', function (e) {
    if (e.key === ' ' && !/^(A|BUTTON)$/.test(e.target.tagName)) { e.preventDefault(); toggle(); }
  });
  (function tick() { if (v.duration) bar.style.width = (v.currentTime / v.duration) * 100 + '%'; requestAnimationFrame(tick); })();

  var hide;
  function say(text) { toast.textContent = text; toast.hidden = false; clearTimeout(hide); hide = setTimeout(function () { toast.hidden = true; }, 3500); }
  $('share').addEventListener('click', function () {
    if (navigator.share) return navigator.share({ title: document.title, url: url }).catch(function () {});
    navigator.clipboard.writeText(url).then(function () { say('Link copied'); }, function () { say(url); });
  });
  // An iPhone keeps downloads in Files. Its share sheet has "Save Video", which puts it in Photos.
  var file = null, busy = false;
  var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (iphone && navigator.canShare) save.addEventListener('click', function (e) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    if (!file) say('Getting the video…');
    (file ? Promise.resolve(file) : fetch(save.href).then(function (r) { if (!r.ok) throw r; return r.blob(); }).then(function (b) { return (file = new File([b], save.download, { type: 'video/mp4' })); }))
      .then(function (f) {
        toast.hidden = true;
        if (!navigator.canShare({ files: [f] })) { location.href = save.href; return; }
        return navigator.share({ files: [f] });
      })
      // Too long since the tap for the iPhone to open its share sheet: the next tap has the file ready.
      .catch(function (err) { if (err && err.name === 'NotAllowedError') say('Ready. Tap save again.'); else if (!err || err.name !== 'AbortError') say("Couldn't save the video."); })
      .then(function () { busy = false; });
  });
  state('waiting');
  play(false);
})();
`;

/** The whole page. font: the address of the game's Inter font in the built site, when there is one. */
export function promoPage(v: PromoVideo, font?: string): string {
  const title = `${v.hook} | ${SITE_NAME}`;
  const video = `${v.file}?v=${v.v}`;
  const meta = (key: string, value: string | number) => `<meta property="${key}" content="${esc(String(value))}">`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#050d28">
<title>${esc(title)}</title>
<meta name="description" content="${esc(ABOUT)}">
<link rel="canonical" href="${promoUrl(v)}">
${[
  meta('og:site_name', SITE_NAME),
  meta('og:type', 'video.other'),
  meta('og:title', v.hook),
  meta('og:description', ABOUT),
  meta('og:url', promoUrl(v)),
  meta('og:image', `${SITE_URL}${v.link}?v=${v.v}`),
  meta('og:image:type', 'image/jpeg'),
  meta('og:image:width', 1200),
  meta('og:image:height', 630),
  meta('og:image:alt', `A still from the video: ${v.title}`),
  meta('og:video', `${SITE_URL}${video}`),
  meta('og:video:secure_url', `${SITE_URL}${video}`),
  meta('og:video:type', 'video/mp4'),
  meta('og:video:width', 1080),
  meta('og:video:height', 1920),
].join('\n')}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="icons/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<link rel="preload" as="image" href="${v.cover}?v=${v.v}">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...promoJsonLd(v) }).replace(/</g, '\\u003c')}</script>
<style>${font ? `@font-face{font-family:Inter;font-weight:100 900;font-display:swap;src:url(${font}) format('woff2')}` : ''}${CSS}</style>
</head>
<body>
<main class="stage start" id="stage">
<video id="v" src="${video}" poster="${v.cover}?v=${v.v}" playsinline preload="auto" controls aria-label="${esc(v.title)}, a ${Math.round(v.seconds)}-second video with captions"></video>
<div class="spin"></div>
<button class="mid" id="mid" type="button" aria-label="Play">${icon(PLAY, true)}</button>
<div class="top">
<a class="brand" href="./"><img src="icons/icon.svg" alt="">Tag Quest</a>
<button class="round" id="share" type="button" aria-label="Share the video">${icon(SHARE)}</button>
<a class="round" id="save" href="${video}" download="${promoFileName(v)}" aria-label="Save the video">${icon(SAVE)}</a>
</div>
<button class="pill" id="sound" type="button" hidden>${icon(SOUND)}Tap for sound</button>
<button class="pill" id="again" type="button" hidden>${icon(REPLAY)}Watch again</button>
<div class="toast" id="toast" role="status" hidden></div>
<div class="bottom">
<div class="bar"><i id="bar"></i></div>
<div class="go"><a class="btn" href="./">${icon(PLAY, true)}Play Tag Quest</a><a class="btn ghost" href="./#/how-to-play">How to play</a></div>
</div>
</main>
<script>${JS}</script>
</body>
</html>
`;
}

/** Every page, by its path in the built site. */
export function promoPages(font?: string): Record<string, string> {
  return Object.fromEntries(PROMO_VIDEOS.map((v) => [`${v.id}.html`, promoPage(v, font)]));
}
