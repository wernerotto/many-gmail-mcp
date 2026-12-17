// The pages of the shared service: plain HTML, no scripts.
export const BRAND = { name: "one-calendar", title: "One Calendar by Lutenant", short: "One Calendar", by: "Lutenant", site: "https://lutenant.com", icon: "https://lutenant.com/assets/icon-512.png", contact: "werner@lutenant.com" };

export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `
:root{--bg:#f2f4f6;--card:#fff;--ink:#18212b;--dim:#5d6a78;--line:#d9dfe5;--accent:#1f5f6b;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#11161c;--card:#19212a;--ink:#e7ecf1;--dim:#9aa7b4;--line:#2b3642;--accent:#6fc3d1;--bad:#ff8a80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,"Segoe UI",sans-serif}
main{max-width:44rem;margin:0 auto;padding:2rem 1.1rem 4rem;display:flex;flex-direction:column;gap:1.1rem}
header.top{display:flex;align-items:center;gap:.6rem;color:var(--dim)}header.top img{border-radius:6px}header.top a{color:inherit;text-decoration:none;font-weight:600}
h1{font-size:1.6rem;line-height:1.2;margin:.2rem 0}h2{font-size:1.1rem;margin:0 0 .5rem}p,ul,ol{margin:0 0 .6rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:1.1rem 1.2rem}
.dim{color:var(--dim)}.small{font-size:.9rem}.err{color:var(--bad);font-weight:600}
a{color:var(--accent)}code{background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:.05rem .35rem;overflow-wrap:anywhere}
label{display:block;font-weight:600;margin-top:.7rem}label.tick{font-weight:400;display:flex;gap:.5rem;align-items:baseline}
input[type=text],select{font:inherit;width:100%;padding:.5rem .6rem;margin-top:.25rem;border-radius:7px;border:1px solid var(--dim);background:var(--card);color:var(--ink)}
button,a.btn{font:inherit;display:inline-block;margin-top:.8rem;padding:.55rem 1rem;border-radius:7px;border:1px solid var(--accent);background:var(--accent);color:var(--card);cursor:pointer;text-decoration:none;font-weight:600}
button.plain{background:transparent;color:var(--ink);border-color:var(--dim)}button.danger{background:transparent;color:var(--bad);border-color:var(--bad)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:.6rem 1rem;align-items:center;justify-content:space-between}.acct{border-top:1px solid var(--line);padding:.7rem 0}.acct:first-of-type{border-top:0}
footer{color:var(--dim);font-size:.9rem;display:flex;flex-wrap:wrap;gap:.4rem 1rem}form.inline{display:inline}`;

export function page(title, body, { wide = false } = {}) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${BRAND.short}</title><style>${STYLE}</style>
<main${wide ? ' class="wide"' : ""}><header class="top"><img src="${BRAND.icon}" alt="" width="28" height="28"><a href="/">${BRAND.title}</a></header>
${body}
<footer><a href="/">About</a><a href="/calendar">Your week</a><a href="/accounts">Your accounts</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="${BRAND.site}">${BRAND.by}</a></footer></main></html>`;
}

export const notice = (title, text, status = "") => page(title, `<div class="card"><h1>${esc(title)}</h1><p${status ? ` class="${status}" role="alert"` : ""}>${esc(text)}</p><p><a href="/accounts">Go to your accounts</a></p></div>`);

export function home(url) {
  return page("All your Google calendars as one", `
<h1>All your Google calendars as one, and mail from the right address</h1>
<p>${BRAND.short} connects up to five of your Google accounts to your AI assistant. The assistant can then see every calendar as one, warn you before you are double booked, find time that is free on all of them, book meetings, and draft or send email from the address that fits.</p>
<div class="card"><h2>Use it with Claude</h2><ol>
<li>In Claude, open Settings, then Connectors, and add a custom connector with this address: <code>${esc(url)}/mcp</code></li>
<li>Sign in with Google when asked. That only tells us who you are.</li>
<li>Add the Google accounts you want it to cover, and choose what each may do.</li></ol>
<a class="btn" href="/accounts">Sign in and manage your accounts</a></div>
<div class="card"><h2>What it can do</h2><ul>
<li><strong>Calendar:</strong> one merged view, double bookings between accounts, free time inside your working hours, and booking only when the time is free everywhere.</li>
<li><strong>Mail:</strong> drafts and sending from the account you name. Reading and searching mail only on accounts where you switch it on.</li></ul>
<p class="dim small">You choose the access for each account, and Google asks you to confirm exactly that. You can remove an account or delete everything at any time.</p></div>
<div class="card"><h2>How your data is handled</h2><p>Your mail and calendar are read from Google only when your assistant asks, and passed straight to it. We store your settings and the Google sign-ins needed to do that, encrypted. We store no mail and no calendar content. Details are in the <a href="/privacy">privacy policy</a>.</p>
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
