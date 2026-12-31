import { branding } from '../shared/branding';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

type Options = { step: 'email' | 'code'; error?: string };

export function loginPage({ step, error }: Options, status = 200): Response {
  const codeStep = step === 'code';
  const heading = codeStep ? 'Enter your code' : 'Sign in to ' + branding.appName;
  const instructions = codeStep
    ? 'If this email can sign in, you’ll receive a code. It expires in 10 minutes.'
    : 'Enter your email to receive a one-time code.';
  const field = codeStep
    ? '<label for="code">Code</label><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required autofocus>'
    : '<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required autofocus>';
  // Errors passed to this template are fixed server strings, never submitted values.
  const warning = error ? '<p class="error" role="alert">' + error + '</p>' : '';

  return new Response(`<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f6f7fa">
<title>${escapeHtml(heading)} · ${escapeHtml(branding.name)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; min-height:100dvh; display:grid; place-items:center; padding:24px 16px; background:#f6f7fa; color:#172034; font:16px/1.5 system-ui,sans-serif; }
  main { width:min(100%, 420px); }
  .logo { display:block; width:220px; max-width:80%; height:auto; margin:0 auto 26px; }
  .card { padding:clamp(20px, 5vw, 30px); border:1px solid #e0e5ed; border-radius:16px; background:white; box-shadow:0 6px 26px #18284d0c; }
  h1 { margin:0 0 8px; font-size:24px; letter-spacing:-.025em; line-height:1.2; }
  p { margin:0 0 18px; color:#56647b; font-size:14px; }
  label { display:block; margin-bottom:6px; font-size:14px; font-weight:650; }
  input,button { width:100%; min-height:44px; border:1px solid #cad4e4; border-radius:8px; padding:8px 12px; background:#fff; font:inherit; }
  input[name=code] { text-align:center; letter-spacing:.32em; }
  button { margin-top:12px; border-color:#174ce0; background:#174ce0; color:white; font-weight:650; cursor:pointer; }
  button:hover { background:#153eb2; }
  :focus-visible { outline:2px solid #3565ee; outline-offset:2px; }
  a { color:#1740a8; }
  .error { border-radius:8px; padding:10px; background:#fff0f0; color:#8a242c; }
  .retry { margin:15px 0 0; }
</style>
</head>
<body>
<main>
  <img class="logo" src="${escapeHtml(branding.logoPath)}" width="220" height="36" alt="${escapeHtml(branding.name)}">
  <section class="card" aria-labelledby="heading">
    <h1 id="heading">${escapeHtml(heading)}</h1>
    <p>${instructions}</p>
    ${warning}
    <form action="${codeStep ? '/auth/verify-code' : '/auth/request-code'}" method="post">
      ${field}
      <button type="submit">${codeStep ? 'Verify code' : 'Email me a code'}</button>
    </form>
    ${codeStep ? '<p class="retry"><a href="/login">Request a new code</a></p>' : ''}
  </section>
</main>
</body>
</html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}
