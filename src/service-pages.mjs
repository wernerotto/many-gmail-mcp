// The pages of the shared service: plain HTML, no scripts.
export const BRAND = { name: "one-calendar", title: "One Calendar by Lutenant", short: "One Calendar", by: "Lutenant", site: "https://lutenant.com", icon: "https://lutenant.com/assets/icon-512.png", contact: "werner@lutenant.com" };

export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Lutenant's look: the same colours, type and components as lutenant.com. Fonts come from /fonts.
const STYLE = `
@font-face{font-family:"Newsreader";src:url("/fonts/newsreader.woff2") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:"Inter";src:url("/fonts/inter.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{--bg:#f4f6f4;--card:#fff;--ink:#0f1a17;--dim:#5f6b66;--soft:#46524e;--line:#e2e7e4;--strong:#cfd7d3;--accent:#133a30;--accent-2:#1d5a49;--tint:#e8f1ed;--brass:#86642c;--bad:#a8321f;
--serif:"Newsreader","Iowan Old Style",Georgia,serif;--sans:"Inter",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--shadow:0 1px 2px rgba(15,26,23,.04),0 8px 24px rgba(15,26,23,.06)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 var(--sans);-webkit-font-smoothing:antialiased;font-feature-settings:"cv11","ss01"}
.site{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.9);backdrop-filter:saturate(180%) blur(12px);-webkit-backdrop-filter:saturate(180%) blur(12px);border-bottom:1px solid var(--line)}
.site div{max-width:72rem;margin:0 auto;padding:0 1.5rem;min-height:64px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.3rem 1.2rem}
.brand{display:flex;align-items:center;gap:.6rem;text-decoration:none;color:var(--ink);font-family:var(--serif);font-size:1.4rem;font-weight:600;letter-spacing:-.02em}.brand small{font-family:var(--sans);font-size:.8rem;font-weight:500;letter-spacing:0;color:var(--dim)}
.site nav{display:flex;gap:1.4rem;font-size:.93rem;font-weight:500}.site nav a{text-decoration:none;color:var(--soft)}.site nav a:hover{color:var(--ink)}
main{max-width:46rem;margin:0 auto;padding:2.6rem 1.5rem 4rem;display:flex;flex-direction:column;gap:1.2rem}
h1,h2{font-family:var(--serif);font-weight:500;letter-spacing:-.02em;text-wrap:balance;color:var(--ink)}
h1{font-size:clamp(2rem,4.6vw,2.9rem);line-height:1.08;margin:.2rem 0 .3rem}h2{font-size:1.4rem;line-height:1.2;margin:0 0 .5rem}p,ul,ol{margin:0 0 .7rem}li{margin-bottom:.3rem}strong{font-weight:600}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:.78rem;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--accent-2)}.eyebrow::before{content:"";width:18px;height:1.5px;background:currentColor}
.lead{font-size:1.15rem;color:var(--soft)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1.4rem 1.5rem;box-shadow:var(--shadow)}.card>:last-child{margin-bottom:0}
.dim{color:var(--dim)}.small{font-size:.9rem}.err{color:var(--bad);font-weight:600}
a{color:var(--accent-2);text-underline-offset:3px;text-decoration-thickness:1px}a:hover{color:var(--accent)}
code{font-size:.9em;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:.1rem .4rem;overflow-wrap:anywhere}
label{display:block;font-weight:600;font-size:.95rem;margin-top:.8rem}label.tick{font-weight:400;display:flex;gap:.5rem;align-items:baseline}
input[type=text],select{font:inherit;width:100%;padding:.6rem .7rem;margin-top:.3rem;border-radius:8px;border:1px solid var(--strong);background:#fff;color:var(--ink)}input[type=checkbox]{accent-color:var(--accent)}
button,a.btn{font:inherit;font-size:.98rem;font-weight:600;display:inline-block;margin-top:.9rem;padding:.7rem 1.3rem;border-radius:10px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer;text-decoration:none;box-shadow:0 1px 2px rgba(15,26,23,.12)}
button:hover,a.btn:hover{background:var(--accent-2);border-color:var(--accent-2);color:#fff}
button.plain,a.btn.plain{background:#fff;color:var(--ink);border-color:var(--strong);box-shadow:none}button.plain:hover,a.btn.plain:hover{background:var(--bg);color:var(--ink);border-color:var(--strong)}
button.danger{background:#fff;color:var(--bad);border-color:var(--bad);box-shadow:none}button.danger:hover{background:var(--bad);color:#fff}
:focus-visible{outline:2px solid var(--accent-2);outline-offset:3px;border-radius:4px}
.row{display:flex;flex-wrap:wrap;gap:.6rem 1rem;align-items:center;justify-content:space-between}.row a.btn{margin-top:0}.acct{border-top:1px solid var(--line);padding:.8rem 0}.acct:first-of-type{border-top:0}.acct button{margin-top:0}
.actions{display:flex;flex-wrap:wrap;gap:.7rem}
footer{color:var(--dim);font-size:.9rem;display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;border-top:1px solid var(--line);padding-top:1.2rem;margin-top:1rem}footer a{color:var(--dim)}form.inline{display:inline}`;

export function page(title, body, { wide = false } = {}) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#133a30">
<title>${esc(title)} · ${BRAND.title}</title><link rel="icon" href="/logo.svg" type="image/svg+xml"><style>${STYLE}</style>
<header class="site"><div><a class="brand" href="/"><img src="/logo.svg" alt="" width="30" height="30">${BRAND.short} <small>by ${BRAND.by}</small></a>
<nav aria-label="Main"><a href="/calendar">Your week</a><a href="/accounts">Your accounts</a><a href="${BRAND.site}/one-calendar">About</a></nav></div></header>
<main${wide ? ' class="wide"' : ""}>
${body}
<footer><span>© ${BRAND.by}</span><a href="/">Home</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="https://github.com/wernerotto/many-gmail-mcp">Source code</a><a href="${BRAND.site}">lutenant.com</a></footer></main></html>`;
}

export const notice = (title, text, status = "") => page(title, `<div class="card"><h1>${esc(title)}</h1><p${status ? ` class="${status}" role="alert"` : ""}>${esc(text)}</p><p><a href="/accounts">Go to your accounts</a></p></div>`);

export function home(url) {
  return page("All your Google calendars as one", `
<span class="eyebrow">Free · Early access</span>
<h1>Every Google account in one diary</h1>
<p class="lead">${BRAND.short} joins up to five Google accounts. See every calendar as one week with double bookings marked, here in your browser, and let your AI assistant check, book and send mail from the right address.</p>
<div class="actions"><a class="btn" href="/calendar">See your week</a><a class="btn plain" href="/accounts">Connect your accounts</a></div>
<div class="card"><h2>How it works</h2><ol>
<li><strong>Sign in with Google.</strong> That only tells us who you are.</li>
<li><strong>Add your accounts,</strong> and choose what each may do: see the calendar, book in it, draft or send mail.</li>
<li><strong>Open your week.</strong> Every calendar together, clashes outlined in red.</li>
<li><strong>Optional: add it to Claude</strong> as a custom connector with the address <code>${esc(url)}/mcp</code>, then ask about your week.</li></ol></div>
<div class="card"><h2>What it can do</h2><ul>
<li><strong>Calendar:</strong> one merged week, double bookings between accounts, free time inside your working hours, and booking only when the time is free everywhere.</li>
<li><strong>Mail:</strong> drafts and sending from the account you name. Reading and searching mail only on accounts where you switch it on.</li></ul>
<p class="dim small">You choose the access for each account, and Google asks you to confirm exactly that. You can remove an account or delete everything at any time.</p></div>
<div class="card"><h2>How your data is handled</h2><p>Your mail and calendar are read from Google only when you or your assistant ask, and passed straight on. We store your settings and the Google sign-ins needed to do that, encrypted. We store no mail and no calendar content. Details are in the <a href="/privacy">privacy policy</a>.</p>
<p class="dim small">The same software is open source, for running entirely on your own computer: <a href="https://github.com/wernerotto/many-gmail-mcp">github.com/wernerotto/many-gmail-mcp</a>.</p></div>`);
}

export function privacy(url) {
  return page("Privacy policy", `
<h1>Privacy policy</h1><p class="dim">${BRAND.title}, at ${esc(url)}. Last updated 17 December 2026.</p>
<div class="card"><h2>Who we are</h2><p>${BRAND.short} is run by ${BRAND.by} (<a href="${BRAND.site}">lutenant.com</a>). Contact: <a href="mailto:${BRAND.contact}">${BRAND.contact}</a>.</p></div>
<div class="card"><h2>What we access in your Google accounts</h2><p>Only the accounts you add, and only what you switch on for each:</p><ul>
<li><strong>Your email address</strong>, to know who you are and to confirm which account was added.</li>
<li><strong>Google Calendar:</strong> reading events on your own calendars. Creating events only on accounts where you allow booking.</li>
<li><strong>Gmail:</strong> creating drafts and sending mail on accounts where mail is on. Searching and reading mail only on accounts where you switch reading on.</li></ul></div>
<div class="card"><h2>How we use it</h2><p>We use this access for one purpose: to carry out what your AI assistant asks through this service, such as showing your merged calendar, checking a time, booking a meeting, or drafting, sending or reading an email. Mail and calendar content is fetched from Google at that moment and returned to your assistant. Your assistant then handles it under its own provider's terms.</p>
<p>We do not use your Google data for advertising, do not sell it, do not use it to train AI models, and no person at ${BRAND.by} reads it, except where you ask us to for support, where needed for security, or where the law requires it.</p></div>
<div class="card"><h2>What we store</h2><ul>
<li>Your settings: account nicknames, what each is used for, your time zone and working hours.</li>
<li>The email address of each account and the long-lived Google sign-in (refresh token) needed to act for it.</li></ul>
<p>Each person's record is encrypted before it is stored, in Google Cloud in the European Union. We store no mail content and no calendar content. Our server logs record that a request happened and any error, never the content of mail or events.</p></div>
<div class="card"><h2>Who we share it with</h2><p>Nobody, other than Google (whose APIs we call for you), the cloud provider that hosts the service (Google Cloud), and the AI assistant you connected, which receives the answers to its requests.</p></div>
<div class="card"><h2>Keeping and deleting</h2><p>We keep your record until you remove it. On <a href="/accounts">your accounts page</a> you can remove any account, which also withdraws our sign-in at Google, or delete everything, which erases your record at once. You can also withdraw access at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. To ask about your data or exercise your rights under data-protection law, write to <a href="mailto:${BRAND.contact}">${BRAND.contact}</a>.</p></div>
<div class="card"><h2>Google API Services User Data Policy</h2><p>${BRAND.short}'s use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p></div>
<div class="card"><h2>Changes</h2><p>If this policy changes in a way that matters, the date above changes and the new text appears here before it applies.</p></div>`);
}

export function terms(url) {
  return page("Terms of use", `
<h1>Terms of use</h1><p class="dim">${BRAND.title}, at ${esc(url)}. Last updated 17 December 2026.</p>
<div class="card"><h2>The service</h2><p>${BRAND.short} lets an AI assistant you choose act on Google accounts you connect: reading calendars, booking meetings, and drafting, sending and, where you allow it, reading email. It is provided by ${BRAND.by}.</p></div>
<div class="card"><h2>Your part</h2><ul>
<li>Connect only Google accounts that are yours or that you are allowed to use this way.</li>
<li>You are responsible for what your assistant does through the service, including every email it sends and every meeting it books. Review before you let it send.</li>
<li>Do not use the service for spam, for unlawful purposes, or to get around Google's own rules and limits.</li></ul></div>
<div class="card"><h2>Our part</h2><p>We run the service with care, handle your data as the <a href="/privacy">privacy policy</a> says, and may limit or suspend use that harms the service or other people.</p></div>
<div class="card"><h2>No guarantee</h2><p>The service is provided as it is, without warranty. It can be wrong or unavailable: an assistant can misread a request, and a calendar that could not be read is reported as such, not as free. To the extent the law allows, ${BRAND.by} is not liable for losses from using the service, such as a missed or double-booked meeting or an email sent in error. Nothing here limits rights you have by law as a consumer.</p></div>
<div class="card"><h2>Ending</h2><p>You can stop at any time by deleting your record on <a href="/accounts">your accounts page</a>. We may end the service, giving notice here where we reasonably can.</p></div>
<div class="card"><h2>Contact</h2><p><a href="mailto:${BRAND.contact}">${BRAND.contact}</a></p></div>`);
}
