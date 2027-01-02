// Login for the whole report. Cloudflare runs this before serving any file, so the page,
// the figures in data/ and the images are only sent to someone who has signed in.
// The username and password come from Cloudflare secrets (set by scripts/publish-cloudflare.sh),
// never from this repo. If they are missing, nothing is served.
const REPORT = { name: "Explore Marlborough", logo: "/assets/em-logo-light.webp", icon: "/assets/em-icon.jpg",
  // Shown when a login is wrong.
  help: 'Need a login or a password reset? Email <a href="mailto:hello@leanindigital.com?subject=Explore%20Marlborough%20report%20login">hello@leanindigital.com</a>.' };

const COOKIE = "__Host-report";
const DAYS = 30;
const enc = new TextEncoder();
// The only files visible before signing in: what the login page itself shows.
const OPEN = new Set([REPORT.logo, REPORT.icon]);

async function makeKey(user, pass) {
  return crypto.subtle.importKey("raw", enc.encode(JSON.stringify([user, pass])),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => new Uint8Array((s.match(/../g) || []).map((h) => parseInt(h, 16)));

async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i];
  return diff === 0;
}

async function signedIn(request, key) {
  const hit = (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  const m = hit && /^(\d{10})\.([0-9a-f]{64})$/.exec(hit.slice(COOKIE.length + 1));
  if (!m || Number(m[1]) * 1000 < Date.now()) return false;
  return crypto.subtle.verify("HMAC", key, fromHex(m[2]), enc.encode(m[1]));
}

const headers = (extra) => ({
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  ...extra,
});

function loginPage(status, error) {
  return new Response(`<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${REPORT.name} report | Sign in</title>
<link rel="icon" href="${REPORT.icon}">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#2256cb;font-family:"Helvetica Neue",Inter,Helvetica,Arial,sans-serif;color:#111827}
main{width:100%;max-width:380px}
.logo{display:block;max-width:200px;max-height:72px;margin:0 auto 28px}
form{background:#fff;border-radius:10px;padding:28px}
h1{margin:0 0 4px;font-size:22px}
p{margin:0 0 20px;color:#6b7280;font-size:15px}
label{display:block;margin:0 0 16px;font-size:14px;font-weight:600}
input{display:block;width:100%;margin-top:6px;padding:11px 12px;border:1px solid #9ca3af;border-radius:8px;font:inherit;font-size:16px;font-weight:400}
button{width:100%;padding:13px;border:0;border-radius:8px;background:#2256cb;color:#fff;font:inherit;font-size:16px;font-weight:700;cursor:pointer}
button:hover{background:#1a46ab}
input:focus-visible,button:focus-visible{outline:3px solid #a9bdec;outline-offset:2px}
.error{color:#b4232c;font-weight:600;margin-bottom:6px}
.help{color:#374151}
.help a{color:#1a46ab}
</style>
</head>
<body>
<main>
<img class="logo" src="${REPORT.logo}" alt="${REPORT.name}">
<form method="post">
<h1>Ads report</h1>
<p${error ? ' class="error" role="alert"' : ""}>${error || "Sign in to view your report."}</p>
${status === 401 && error ? `<p class="help">${REPORT.help}</p>` : ""}
<label>Username<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Sign in</button>
</form>
</main>
<script>document.forms[0].action=location.pathname+location.search+location.hash</script>
</body>
</html>`, { status, headers: headers({ "Content-Type": "text/html; charset=utf-8" }) });
}

export async function onRequest({ request, env, next }) {
  const user = (env.REPORT_USER || "").trim().toLowerCase();
  const pass = (env.REPORT_PASSWORD || "").trim();
  if (!user || !pass) return new Response("This report is not available right now.", { status: 503, headers: headers() });

  const url = new URL(request.url);
  const key = await makeKey(user, pass);

  if (request.method === "POST") {
    let form;
    try { form = await request.formData(); } catch { return loginPage(400, "Please try again."); }
    const okUser = await same(String(form.get("username") || "").trim().toLowerCase(), user);
    const okPass = await same(String(form.get("password") || "").trim(), pass);
    if (!okUser || !okPass) return loginPage(401, "That username or password isn't right.");
    const exp = String(Math.floor(Date.now() / 1000) + DAYS * 86400);
    const sig = toHex(await crypto.subtle.sign("HMAC", key, enc.encode(exp)));
    return new Response(null, { status: 303, headers: headers({
      Location: url.toString(),
      "Set-Cookie": `${COOKIE}=${exp}.${sig}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`,
    }) });
  }

  if (!OPEN.has(url.pathname) && !(await signedIn(request, key))) return loginPage(401);

  const res = await next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers())) out.headers.set(k, v);
  return out;
}
