// Tag Quest account emails (sign-up, password reset, etc.) in the game's own look, for Supabase Auth.
// Run: npm run emails
//   writes supabase/email-templates/*.html (paste each into Supabase → Authentication → Emails → Templates),
//   supabase/email-templates/subjects.json, and public/email/header.jpg (the logo strip the emails load from the live site).
// Email clients ignore most modern CSS, so the layout is tables with inline styles, and the logo is a PNG.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE = 'https://umbrit.github.io/tagquest/';
const HEADER = `${SITE}email/header.jpg`;
const outDir = join(root, 'supabase', 'email-templates');
mkdirSync(outDir, { recursive: true });

const C = { bg: '#071233', card: '#0B1F5C', line: '#1C3A8C', text: '#C9DAFF', soft: '#8FA6D9', white: '#FFFFFF', blue: '#2F6BFF', cyan: '#19D3FF', pink: '#FF4D7A' };
const HEAD_FONT = "'Unbounded','Arial Black',Arial,Helvetica,sans-serif";
const BODY_FONT = "Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const button = (label, href) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px">
  <tr><td align="center" bgcolor="${C.blue}" style="border-radius:14px;background:${C.blue};background-image:linear-gradient(90deg,${C.blue},${C.cyan})">
    <a href="${href}" target="_blank" style="display:inline-block;padding:16px 34px;font-family:${HEAD_FONT};font-size:16px;font-weight:800;letter-spacing:.5px;color:${C.white};text-decoration:none;border-radius:14px">${label}</a>
  </td></tr>
</table>`;

const codeBox = (code) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 8px">
  <tr><td style="border:2px solid ${C.cyan};border-radius:14px;padding:14px 26px;font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${C.white}">${code}</td></tr>
</table>`;

const fallback = (href) => `
<p style="margin:18px 0 0;font-family:${BODY_FONT};font-size:13px;line-height:20px;color:${C.soft}">Button not working? Open this link:<br>
<a href="${href}" target="_blank" style="color:${C.cyan};word-break:break-all">${href}</a></p>`;

function page({ title, preheader, heading, body, action, note }) {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${C.bg}" bgcolor="${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg}">
  <tr><td align="center" style="padding:28px 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${C.card};border:1px solid ${C.line};border-radius:22px;overflow:hidden" bgcolor="${C.card}">
      <tr><td style="padding:0;line-height:0"><a href="${SITE}" target="_blank"><img src="${HEADER}" width="560" alt="Tag Quest" style="display:block;width:100%;max-width:560px;height:auto;border:0"></a></td></tr>
      <tr><td style="height:4px;line-height:4px;font-size:0;background:${C.blue};background-image:linear-gradient(90deg,${C.blue},${C.cyan})">&nbsp;</td></tr>
      <tr><td style="padding:32px 32px 34px">
        <h1 style="margin:0 0 14px;font-family:${HEAD_FONT};font-size:24px;line-height:32px;font-weight:800;color:${C.white}">${heading}</h1>
        <p style="margin:0;font-family:${BODY_FONT};font-size:16px;line-height:25px;color:${C.text}">${body}</p>
        ${action}
        ${note ? `<p style="margin:22px 0 0;font-family:${BODY_FONT};font-size:14px;line-height:21px;color:${C.soft}">${note}</p>` : ''}
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font-family:${BODY_FONT};font-size:12px;line-height:18px;color:${C.soft}">
      <span style="font-family:${HEAD_FONT};font-weight:800;color:${C.text}">TAG QUEST</span> &nbsp;·&nbsp; <a href="${SITE}" target="_blank" style="color:${C.soft};text-decoration:underline">umbrit.github.io/tagquest</a>
    </p>
  </td></tr>
</table>
</body>
</html>
`;
}

const IGNORE = "Didn't ask for this? You can ignore this email.";
const URL = '{{ .ConfirmationURL }}';

// Supabase's template names, in the order the dashboard lists them.
export const TEMPLATES = {
  confirmation: {
    subject: 'Confirm your Tag Quest account',
    title: 'Confirm your account',
    preheader: 'One tap and you’re in the game.',
    heading: 'Welcome to Tag Quest',
    body: 'Tap below to confirm your email. Your player, settings and friends will follow you to any phone.',
    action: button('Confirm account', URL) + fallback(URL),
    note: IGNORE,
  },
  invite: {
    subject: 'You’re invited to Tag Quest',
    title: 'You’re invited',
    preheader: 'Real-world tag, refereed by your phone.',
    heading: 'You’re invited',
    body: 'Someone wants you in the game. Tap below to make your Tag Quest account.',
    action: button('Join Tag Quest', URL) + fallback(URL),
    note: IGNORE,
  },
  magic_link: {
    subject: 'Your Tag Quest sign-in link',
    title: 'Sign in',
    preheader: 'Tap to sign in to Tag Quest.',
    heading: 'Sign in to Tag Quest',
    body: 'Tap below to sign in. The link works once.',
    action: button('Sign in', URL) + fallback(URL),
    note: IGNORE,
  },
  email_change: {
    subject: 'Confirm your new Tag Quest email',
    title: 'Confirm new email',
    preheader: 'Confirm the change to your Tag Quest email.',
    heading: 'Confirm your new email',
    body: 'Tap below to change your Tag Quest email from <b style="color:#FFFFFF">{{ .Email }}</b> to <b style="color:#FFFFFF">{{ .NewEmail }}</b>.',
    action: button('Confirm change', URL) + fallback(URL),
    note: "Didn't ask for this? Ignore this email and nothing changes.",
  },
  recovery: {
    subject: 'Reset your Tag Quest password',
    title: 'Reset password',
    preheader: 'Set a new password for Tag Quest.',
    heading: 'Reset your password',
    body: 'Tap below to set a new password for your Tag Quest account.',
    action: button('Set new password', URL) + fallback(URL),
    note: "Didn't ask for this? Ignore this email and your password stays the same.",
  },
  reauthentication: {
    subject: 'Your Tag Quest code',
    title: 'Your code',
    preheader: 'Your Tag Quest confirmation code.',
    heading: 'Your code',
    body: 'Type this code in Tag Quest to confirm it’s you.',
    action: codeBox('{{ .Token }}'),
    note: IGNORE,
  },
};

const subjects = {};
for (const [name, t] of Object.entries(TEMPLATES)) {
  writeFileSync(join(outDir, `${name}.html`), page(t));
  subjects[name] = t.subject;
}
writeFileSync(join(outDir, 'subjects.json'), JSON.stringify(subjects, null, 2) + '\n');

// The logo strip at the top of every email: the banner logo on the game's navy, 2x for sharp phones.
if (!process.argv.includes('--no-image')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const banner = readFileSync(join(root, 'src', 'client', 'brand', 'banner.svg'), 'utf8');
  const imgDir = join(root, 'public', 'email');
  mkdirSync(imgDir, { recursive: true });
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 560, height: 210 }, deviceScaleFactor: 2 });
  await p.setContent(`<html><body style="margin:0;width:560px;height:210px;overflow:hidden;position:relative;
background:radial-gradient(70% 110% at 50% 45%,#173A8F 0%,rgba(23,58,143,0) 70%),linear-gradient(165deg,#0B1F5C 0%,#071233 80%)">
<div style="position:absolute;inset:0;background:repeating-radial-gradient(circle at 50% 50%,rgba(143,227,255,0) 0 58px,rgba(143,227,255,0.07) 58px 60px)"></div>
<img src="data:image/svg+xml;base64,${Buffer.from(banner).toString('base64')}" style="position:absolute;left:50%;top:50%;width:460px;transform:translate(-50%,-50%)">
</body></html>`);
  await p.waitForTimeout(100);
  await p.screenshot({ path: join(imgDir, 'header.jpg'), type: 'jpeg', quality: 88 });
  await browser.close();
}
console.log('email templates written to', outDir);
