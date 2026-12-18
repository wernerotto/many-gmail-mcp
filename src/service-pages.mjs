// The pages of the shared service: plain HTML, no scripts. Lutenant's look throughout.
export const BRAND = { name: "one-calendar", title: "One Calendar by Lutenant", short: "One Calendar", by: "Lutenant", site: "https://lutenant.com", icon: "https://lutenant.com/assets/icon-512.png", contact: "werner@lutenant.com" };

export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One colour per account, in the order the accounts were added. Green and brass first, as on lutenant.com. */
export const COLOURS = ["#1d5a49", "#b07a2a", "#3f6fa8", "#8a4f8f", "#5d6b2f"];

const PATHS = {
  calendar: `<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>`,
  clash: `<rect x="3" y="5" width="11" height="9" rx="2"/><rect x="10" y="10" width="11" height="9" rx="2"/>`,
  spark: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7l8.5 6 8.5-6"/>`,
  shield: `<path d="M12 3l8 3v6c0 4.6-3.2 8-8 9-4.8-1-8-4.400-8-9V6z"/><path d="M8.800 12l2.300 2.300 4.200-4.600"/>`,
  check: `<path d="M5 12.500l4.500 4.500L19 7.500"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.200 2"/>`,
  plug: `<path d="M9 3v5M15 3v5M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0zM12 17v4"/>`,
  alert: `<path d="M12 4l9 15.500H3z"/><path d="M12 10v4.500M12 17.200v.300"/>`,
  arrow: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  lock: `<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>`,
  code: `<path d="M8.500 7L3.500 12l5 5M15.500 7l5 5-5 5"/>`,
};
/** A small line icon. Decorative: the text beside it carries the meaning. */
export const icon = (name, size = 20) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ""}</svg>`;

const STYLE = `
@font-face{font-family:"Newsreader";src:url("/fonts/newsreader.woff2") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:"Inter";src:url("/fonts/inter.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{--bg:#f4f6f4;--card:#fff;--ink:#0f1a17;--dim:#5f6b66;--soft:#46524e;--line:#e2e7e4;--strong:#cfd7d3;--accent:#133a30;--accent-2:#1d5a49;--tint:#e8f1ed;--brass:#86642c;--brass-tint:#f6efe2;--bad:#a8321f;--bad-tint:#fbe9e4;
--serif:"Newsreader","Iowan Old Style",Georgia,serif;--sans:"Inter",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
--shadow:0 1px 2px rgba(15,26,23,.04),0 8px 24px rgba(15,26,23,.06);--shadow-lg:0 2px 4px rgba(15,26,23,.05),0 24px 48px rgba(15,26,23,.12);--r:14px}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:16px/1.6 var(--sans);-webkit-font-smoothing:antialiased;font-feature-settings:"cv11","ss01"}
.ic{flex:none;vertical-align:-.22em}
.wrap{width:100%;max-width:72rem;margin:0 auto;padding:0 1.5rem}
.site{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.9);backdrop-filter:saturate(180%) blur(12px);-webkit-backdrop-filter:saturate(180%) blur(12px);border-bottom:1px solid var(--line)}
.site .wrap{min-height:64px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.2rem 1.2rem}
.brand{display:flex;align-items:center;gap:.6rem;text-decoration:none;color:var(--ink);font-family:var(--serif);font-size:1.4rem;font-weight:600;letter-spacing:-.02em}.brand:hover{color:var(--ink)}.brand small{font-family:var(--sans);font-size:.78rem;font-weight:500;letter-spacing:0;color:var(--dim)}
.site nav{display:flex;align-items:center;gap:.3rem;font-size:.92rem;font-weight:500}
.site nav a{text-decoration:none;color:var(--soft);padding:.45rem .8rem;border-radius:8px}.site nav a:hover{color:var(--ink);background:var(--bg)}
.site nav a[aria-current=page]{color:var(--accent);background:var(--tint);font-weight:600}
main{flex:1;width:100%;max-width:46rem;margin:0 auto;padding:2.8rem 1.5rem 4rem;display:flex;flex-direction:column;gap:1.3rem}
main.wide{max-width:72rem}main.landing{max-width:none;padding:0;gap:0}main.center{max-width:32rem;justify-content:center;padding-top:3.5rem}
h1,h2,h3{font-family:var(--serif);font-weight:500;letter-spacing:-.02em;text-wrap:balance;color:var(--ink);margin:0}
h1{font-size:clamp(2rem,4.4vw,2.8rem);line-height:1.08}h2{font-size:1.35rem;line-height:1.2;margin-bottom:.5rem}h3{font-size:1.15rem;line-height:1.25;margin-bottom:.35rem}
p,ul,ol{margin:0 0 .7rem}li{margin-bottom:.3rem}strong{font-weight:600}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:.76rem;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--accent-2)}.eyebrow::before{content:"";width:18px;height:1.5px;background:currentColor}
.head{display:flex;flex-direction:column;gap:.5rem}.head p{margin:0}
.lead{font-size:1.15rem;line-height:1.6;color:var(--soft)}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:1.4rem 1.5rem;box-shadow:var(--shadow)}.card>:last-child{margin-bottom:0}
.card.quiet{box-shadow:none;background:transparent}.card.tinted{background:var(--tint);border-color:#d3e4dc;box-shadow:none}
.card.warn{background:var(--bad-tint);border-color:#f0c9bf;box-shadow:none}
.cardhead{display:flex;align-items:center;gap:.6rem;margin-bottom:.7rem}.cardhead h2{margin:0}.cardhead .count{margin-left:auto;font-size:.85rem;color:var(--dim)}
.badge{display:inline-flex;align-items:center;justify-content:center;width:2.2rem;height:2.2rem;border-radius:10px;background:var(--tint);color:var(--accent-2);flex:none}.badge.brass{background:var(--brass-tint);color:var(--brass)}.badge.bad{background:var(--bad-tint);color:var(--bad)}
.dim{color:var(--dim)}.small{font-size:.88rem}.err{color:var(--bad);font-weight:600}
a{color:var(--accent-2);text-underline-offset:3px;text-decoration-thickness:1px}a:hover{color:var(--accent)}
code{font-size:.88em;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:.1rem .4rem;overflow-wrap:anywhere}
.copy{display:block;margin:.5rem 0;padding:.7rem .9rem;background:var(--bg);border:1px solid var(--strong);border-radius:10px;font:500 .88rem ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere;user-select:all}
label{display:block;font-weight:600;font-size:.88rem;margin-top:.9rem;color:var(--soft)}label.tick{font-weight:400;font-size:.95rem;color:var(--ink);display:flex;gap:.55rem;align-items:baseline}
label .hint{font-weight:400;color:var(--dim)}
input[type=text],select{font:inherit;width:100%;padding:.6rem .75rem;margin-top:.3rem;border-radius:9px;border:1px solid var(--strong);background:#fff;color:var(--ink)}
input[type=text]:hover,select:hover{border-color:var(--dim)}input[type=text]:focus,select:focus{outline:none;border-color:var(--accent-2);box-shadow:0 0 0 3px rgba(29,90,73,.16)}input[type=checkbox]{accent-color:var(--accent);width:1rem;height:1rem;flex:none;transform:translateY(.15rem)}
.fields{display:grid;grid-template-columns:1fr 1fr;gap:0 1rem}.fields .full{grid-column:1/-1}
button,a.btn{font:inherit;font-size:.95rem;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:.5rem;margin-top:1rem;padding:.7rem 1.25rem;border-radius:10px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer;text-decoration:none;box-shadow:0 1px 2px rgba(15,26,23,.12);transition:background .15s,border-color .15s,transform .15s}
button:hover,a.btn:hover{background:var(--accent-2);border-color:var(--accent-2);color:#fff;transform:translateY(-1px)}
button.plain,a.btn.plain{background:#fff;color:var(--ink);border-color:var(--strong);box-shadow:none}button.plain:hover,a.btn.plain:hover{background:var(--bg);color:var(--ink);border-color:var(--dim)}
button.small,a.btn.small{font-size:.85rem;padding:.4rem .8rem;border-radius:8px;margin-top:0}
button.danger{background:#fff;color:var(--bad);border-color:#e3b6ab;box-shadow:none}button.danger:hover{background:var(--bad);border-color:var(--bad);color:#fff}
button.block,a.btn.block{display:flex;width:100%}
:focus-visible{outline:2px solid var(--accent-2);outline-offset:3px;border-radius:4px}
.row{display:flex;flex-wrap:wrap;gap:.6rem 1rem;align-items:center;justify-content:space-between}.row a.btn,.row button{margin-top:0}
.actions{display:flex;flex-wrap:wrap;gap:.7rem}.actions a.btn,.actions button{margin-top:0}
.chips{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.4rem}.chip{display:inline-flex;align-items:center;gap:.3rem;font-size:.78rem;font-weight:500;padding:.15rem .6rem;border-radius:99px;background:var(--bg);border:1px solid var(--line);color:var(--soft)}
.acct{display:flex;gap:.9rem;align-items:flex-start;border-top:1px solid var(--line);padding:1rem 0}.acct:first-of-type{border-top:0;padding-top:.3rem}.acct:last-child{padding-bottom:0}
.acct .who{flex:1;min-width:0;overflow-wrap:anywhere}.avatar{display:inline-flex;align-items:center;justify-content:center;width:2.4rem;height:2.4rem;border-radius:50%;background:var(--c,var(--dim));color:#fff;font-weight:600;text-transform:uppercase;flex:none}
.empty{text-align:center;padding:1.6rem 1rem;color:var(--dim)}.empty .badge{margin:0 auto .6rem}
.cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:1.3rem;align-items:start}.stack{display:flex;flex-direction:column;gap:1.3rem;min-width:0}
.path{display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem}.path a,.path div{display:flex;gap:.7rem;align-items:center;padding:.8rem 1rem;border:1px solid var(--line);border-radius:12px;background:var(--card);text-decoration:none;color:var(--ink);font-weight:500;font-size:.93rem}
.path a:hover{border-color:var(--accent-2)}.path i{display:inline-flex;align-items:center;justify-content:center;width:1.7rem;height:1.7rem;border-radius:50%;font-style:normal;font-size:.8rem;font-weight:600;background:var(--bg);color:var(--dim);border:1px solid var(--line);flex:none}
.path .done i{background:var(--accent-2);border-color:var(--accent-2);color:#fff}.path small{display:block;font-weight:400;color:var(--dim);font-size:.8rem}
ol.steps{list-style:none;counter-reset:s;padding:0;margin:0}ol.steps li{counter-increment:s;position:relative;padding:0 0 .9rem 2.4rem;margin:0}ol.steps li:last-child{padding-bottom:0}
ol.steps li::before{content:counter(s);position:absolute;left:0;top:.05rem;width:1.6rem;height:1.6rem;border-radius:50%;background:var(--tint);color:var(--accent-2);font-size:.8rem;font-weight:600;display:flex;align-items:center;justify-content:center}
ul.ticks{list-style:none;padding:0;margin:0}ul.ticks li{display:flex;gap:.6rem;align-items:flex-start;margin-bottom:.55rem}ul.ticks .ic{color:var(--accent-2);margin-top:.2rem}
hr{border:0;border-top:1px solid var(--line);margin:1.1rem 0}
main.doc .card{box-shadow:none;border:0;border-top:1px solid var(--line);border-radius:0;padding:1.5rem 0 .4rem;background:none}main.doc{gap:.2rem}main.doc h1{margin-bottom:.4rem}
.foot{border-top:1px solid var(--line);background:#fff;color:var(--dim);font-size:.88rem}.foot .wrap{display:flex;flex-wrap:wrap;gap:.4rem 1.3rem;align-items:center;padding-top:1.3rem;padding-bottom:1.3rem}.foot a{color:var(--dim);text-decoration:none}.foot a:hover{color:var(--ink);text-decoration:underline}.foot span{margin-right:auto}
form.inline{display:inline}
/* landing */
.band{padding:4.5rem 0}.band.white{background:#fff;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.hero{position:relative;overflow:hidden;padding:4.5rem 0 5rem;background:radial-gradient(ellipse 70% 80% at 88% 22%,rgba(29,90,73,.12),transparent 68%),radial-gradient(ellipse 45% 50% at 8% 90%,rgba(134,100,44,.07),transparent 60%),#f7f9f7}
.hero .wrap{display:grid;grid-template-columns:1.05fr .95fr;gap:3.5rem;align-items:center}.hero h1{font-size:clamp(2.4rem,5vw,3.7rem);margin:.9rem 0 1.1rem}.hero h1 em{font-style:italic;color:var(--accent-2)}
.hero .actions{margin-top:1.6rem}.trust{display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;margin-top:1.5rem;font-size:.88rem;color:var(--dim)}.trust span{display:inline-flex;gap:.35rem;align-items:center}.trust .ic{color:var(--accent-2)}
.shot{background:#fff;border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow-lg);overflow:hidden}.shot-bar{display:flex;align-items:center;gap:6px;padding:.7rem .9rem;border-bottom:1px solid var(--line);background:#fbfcfb;font-size:.78rem;color:var(--dim)}.shot-bar i{width:9px;height:9px;border-radius:50%;background:#d5dcd8}.shot-bar span{margin-left:.5rem}
.mock{padding:1rem;font-size:.74rem}.mock-top{display:flex;flex-wrap:wrap;gap:.8rem;align-items:center;margin-bottom:.8rem;color:var(--soft)}.mock-top i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px}.mock-top .flag{margin-left:auto}
.mock-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;min-height:13rem}.mock-grid>div{border-left:1px solid var(--line);padding-left:5px}.mock-grid b{display:block;color:var(--dim);font-weight:600;margin-bottom:2px}
.mock-grid span{display:block;padding:4px 6px;border-radius:6px;line-height:1.25;white-space:nowrap;text-overflow:ellipsis;border-left:3px solid var(--c);background:color-mix(in srgb,var(--c) 16%,#fff);overflow:hidden}.mock-grid .x{outline:2px solid var(--bad);outline-offset:-1px;position:relative}
.flag{display:inline-flex;align-items:center;gap:.35rem;padding:.3rem .8rem;border-radius:99px;font-weight:600;font-size:.85rem}.flag.bad{background:var(--bad-tint);color:var(--bad)}.flag.ok{background:var(--tint);color:var(--accent-2)}
.sechead{max-width:40rem;margin-bottom:2.2rem}.sechead h2{font-size:clamp(1.7rem,3.2vw,2.3rem);margin-top:.7rem}
.trio{display:grid;grid-template-columns:repeat(3,1fr);gap:1.2rem}@media (min-width:861px){.trio.five{grid-template-columns:repeat(6,1fr)}.trio.five>*{grid-column:span 2}.trio.five>:nth-child(n+4){grid-column:span 3}}.trio .card{padding:1.6rem}.trio .badge{margin-bottom:1rem}.trio p{color:var(--soft);margin:0}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:3rem;align-items:start}
.cta{background:radial-gradient(ellipse 60% 90% at 50% 0%,rgba(255,255,255,.09),transparent 70%),var(--accent);color:#fff;text-align:center;padding:4.5rem 0}.cta h2{color:#fff;font-size:clamp(1.8rem,3.6vw,2.6rem)}.cta p{color:#c9dbd3;max-width:34rem;margin:.8rem auto 0}
.cta a.btn{background:#fff;color:var(--accent);border-color:#fff;margin-top:1.6rem}.cta a.btn:hover{background:var(--tint);color:var(--accent)}
@media (max-width:860px){.hero .wrap,.duo,.cols{grid-template-columns:1fr}.hero{padding:3rem 0 3.5rem}.hero .wrap{gap:2.2rem}.trio,.path{grid-template-columns:1fr}.band,.cta{padding:3.2rem 0}}
@media (max-width:560px){.acct{flex-wrap:wrap}.acct .who{flex-basis:calc(100% - 3.4rem)}.acct form{padding-left:3.3rem}.fields{grid-template-columns:1fr}.site nav a{padding:.4rem .55rem}.brand small{display:none}main{padding-top:2rem}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

/**
 * Every page. `active` marks the current place in the header; `kind` picks the layout:
 * "wide" (app pages), "landing" (full-width bands), "center" (one small card) or "doc" (long text).
 */
export function page(title, body, { kind = "", active = "", wide = false } = {}) {
  const cls = kind || (wide ? "wide" : "");
  const link = (href, label, key) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#133a30">
<title>${esc(title)} · ${BRAND.title}</title><link rel="icon" href="/logo.svg" type="image/svg+xml"><style>${STYLE}</style>
<header class="site"><div class="wrap"><a class="brand" href="/"><img src="/logo.svg" alt="" width="30" height="30">${BRAND.short} <small>by ${BRAND.by}</small></a>
<nav aria-label="Main">${link("/calendar", "Your week", "week")}${link("/accounts", "Accounts", "accounts")}${link(`${BRAND.site}/one-calendar`, "About", "about")}</nav></div></header>
<main${cls ? ` class="${cls}"` : ""}>
${body}
</main>
<footer class="foot"><div class="wrap"><span>© ${BRAND.by} · ${BRAND.short} is in early access</span><a href="/">Home</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="https://github.com/wernerotto/many-gmail-mcp">Source code</a><a href="${BRAND.site}">lutenant.com</a></div></footer></html>`;
}

/** A short message on its own: something expired, failed or finished. */
export const notice = (title, text, status = "") => page(title, `<div class="card" style="text-align:center;padding:2.2rem 1.8rem"><span class="badge${status === "err" ? " bad" : ""}" style="margin:0 auto 1rem">${icon(status === "err" ? "alert" : "check")}</span><h1 style="font-size:1.7rem;margin-bottom:.6rem">${esc(title)}</h1><p${status ? ` class="${status}" role="alert"` : ' class="dim"'}>${esc(text)}</p><a class="btn" href="/accounts">Go to your accounts</a></div>`, { kind: "center" });

const mockWeek = `<div class="shot" role="img" aria-label="Illustration of the week view: meetings from a personal and a company account together, with one overlap on Wednesday outlined in red.">
<div class="shot-bar"><i></i><i></i><i></i><span>Your week, all accounts</span></div><div class="mock">
<div class="mock-top"><span><i style="background:${COLOURS[0]}"></i>Personal</span><span><i style="background:${COLOURS[1]}"></i>Company</span><span class="flag bad">1 double booking</span></div>
<div class="mock-grid">
<div><b>Mon</b><span style="--c:${COLOURS[0]};margin-top:6px;height:34px">Coaching call</span><span style="--c:${COLOURS[1]};margin-top:30px;height:50px">Client review</span></div>
<div><b>Tue</b><span style="--c:${COLOURS[1]};margin-top:38px;height:34px">Team check-in</span><span style="--c:${COLOURS[0]};margin-top:46px;height:34px">Dentist</span></div>
<div><b>Wed</b><span class="x" style="--c:${COLOURS[0]};margin-top:20px;height:46px">Coaching call</span><span class="x" style="--c:${COLOURS[1]};margin-top:-20px;margin-left:12px;height:46px">Sales call</span></div>
<div><b>Thu</b><span style="--c:${COLOURS[1]};margin-top:6px;height:64px">Workshop</span><span style="--c:${COLOURS[0]};margin-top:40px;height:34px">School run</span></div>
<div><b>Fri</b><span style="--c:${COLOURS[1]};margin-top:54px;height:34px">Proposal due</span></div>
</div></div></div>`;

export function home(url) {
  return page("All your Google calendars as one", `
<section class="hero"><div class="wrap"><div>
<span class="eyebrow">Free · Early access</span>
<h1>Every Google account in <em>one diary.</em></h1>
<p class="lead">${BRAND.short} joins up to five Google accounts into a single week, with double bookings marked. Connect your AI assistant as well, and it checks every diary before it books and sends mail from the right address.</p>
<div class="actions"><a class="btn" href="/calendar">See your week ${icon("arrow", 18)}</a><a class="btn plain" href="/accounts">Connect your accounts</a></div>
<div class="trust"><span>${icon("check", 16)}Free while in early access</span><span>${icon("lock", 16)}Stores no mail or calendar content</span><span>${icon("code", 16)}Open source</span></div>
</div><figure style="margin:0">${mockWeek}<figcaption class="dim small" style="margin-top:.7rem">An illustration, with made-up meetings.</figcaption></figure></div></section>

<section class="band"><div class="wrap">
<div class="sechead"><span class="eyebrow">What you get</span><h2>One place to see where your time really goes.</h2></div>
<div class="trio five">
<div class="card"><span class="badge">${icon("calendar")}</span><h3>One week, every account</h3><p>Personal, company, side business: every calendar in one grid, each account in its own colour. Nothing to install.</p></div>
<div class="card"><span class="badge bad">${icon("clash")}</span><h3>Double bookings marked</h3><p>Meetings that overlap across accounts are outlined in red and listed, so you see the problem before the day arrives.</p></div>
<div class="card"><span class="badge">${icon("lock")}</span><h3>Busy blocks</h3><p>One click puts a private "Busy" entry in your other calendars for each meeting, so colleagues and booking tools see you as taken. A shared family calendar can get them too.</p></div>
<div class="card"><span class="badge brass">${icon("arrow")}</span><h3>A free-time link</h3><p>Send one link that shows when you are free across every calendar. It shows free time only, never what your meetings are.</p></div>
<div class="card"><span class="badge brass">${icon("spark")}</span><h3>An assistant that sees it all</h3><p>Add it to Claude and it finds time that is free everywhere, books in the right diary, and writes from the right address.</p></div>
</div></div></section>

<section class="band white"><div class="wrap duo">
<div><div class="sechead" style="margin-bottom:1.4rem"><span class="eyebrow">How it works</span><h2>Set up in about two minutes.</h2></div>
<ol class="steps">
<li><strong>Sign in with Google.</strong> That only tells us who you are.</li>
<li><strong>Add your accounts</strong> and choose what each may do: see the calendar, book in it, draft or send mail.</li>
<li><strong>Open your week.</strong> Every calendar together, clashes outlined in red.</li>
<li><strong>Optional: add it to Claude</strong> as a custom connector, then ask about your week.<span class="copy">${esc(url)}/mcp</span></li></ol></div>
<div class="card tinted"><div class="cardhead"><span class="badge" style="background:#fff">${icon("shield")}</span><h2>How your data is handled</h2></div>
<ul class="ticks">
<li>${icon("check", 18)}<span>Your mail and calendar are read from Google only when you or your assistant ask, when someone opens your free-time link or your week link, or to keep busy blocks current if you switch that on, and passed straight on.</span></li>
<li>${icon("check", 18)}<span>We store your settings and the Google sign-ins needed to do that, encrypted. No mail and no calendar content is stored.</span></li>
<li>${icon("check", 18)}<span>You choose the access for each account, and Google asks you to confirm exactly that.</span></li>
<li>${icon("check", 18)}<span>Remove an account or delete everything at any time, in one step.</span></li></ul>
<p class="small" style="margin-top:.9rem"><a href="/privacy">Read the privacy policy</a> · <a href="https://github.com/wernerotto/many-gmail-mcp">Read the code</a></p></div>
</div></section>

<section class="cta"><div class="wrap"><h2>See your whole week in one place.</h2><p>Sign in with Google, add your accounts, and your week is there. Nothing in your calendars changes unless you ask for it.</p><a class="btn" href="/calendar">See your week ${icon("arrow", 18)}</a></div></section>`, { kind: "landing" });
}

export function privacy(url) {
  return page("Privacy policy", `
<span class="eyebrow">Legal</span><h1>Privacy policy</h1><p class="dim">${BRAND.title}, at ${esc(url)}. Last updated 17 December 2026.</p>
<div class="card"><h2>Who we are</h2><p>${BRAND.short} is run by ${BRAND.by} (<a href="${BRAND.site}">lutenant.com</a>). Contact: <a href="mailto:${BRAND.contact}">${BRAND.contact}</a>.</p></div>
<div class="card"><h2>What we access in your Google accounts</h2><p>Only the accounts you add, and only what you switch on for each:</p><ul>
<li><strong>Your email address</strong>, to know who you are and to confirm which account was added.</li>
<li><strong>Google Calendar:</strong> reading the list of your calendars, and events on your own calendars and on any calendar shared with you that you choose to include, such as a family calendar. Creating events only on accounts where you allow booking.</li>
<li><strong>Calendars outside Google:</strong> if you add an iCloud calendar by its public link, we fetch that link from Apple to read its events, whenever your Google calendars are read. We never write to it.</li>
<li><strong>Gmail:</strong> creating drafts and sending mail on accounts where mail is on. Searching and reading mail only on accounts where you switch reading on.</li></ul></div>
<div class="card"><h2>How we use it</h2><p>We use this access for one purpose: to carry out what you or your AI assistant ask through this service, such as showing your merged calendar, checking a time, booking a meeting, or drafting, sending or reading an email. Mail and calendar content is fetched from Google at that moment and returned to your assistant. Your assistant then handles it under its own provider's terms.</p>
<p>Two features act only if you switch them on. <strong>Busy blocks</strong>: when you press the button, or about every half hour if you switch on automatic updates, we read your calendars and add private entries called "Busy" to the accounts you allowed changes on, at the times of meetings in your other accounts. If you choose a shared calendar to receive them, such as a family calendar, the same entries are added there, with your name if you give one, and everyone who shares that calendar can see them. They carry no meeting details unless you switch on meeting names: then each entry carries the name of the meeting, never its place, guests or notes, and everyone who shares a calendar you chose can read those names. We change or remove only entries we added. <strong>The free-time link</strong>: when someone opens your link, we read your calendars and show them the times you are free inside your working hours, and the name you chose to show. We never show them meeting names, details, or which accounts you have. We keep that list of free times in memory for up to five minutes so the page loads quickly. You can replace the link or switch it off at any time.</p>
<p><strong>The week link</strong>, also only if you switch it on: when someone opens it, we read your calendars and show them your whole week as you see it, with meeting names, times and which calendar each is in, and the name you chose to show. Anyone who has the link can see this, so give it only to someone you trust. We keep each week shown in memory for up to a minute. You can replace the link or switch it off at any time.</p>
<p>We do not use your Google data for advertising, do not sell it, do not use it to train AI models, and no person at ${BRAND.by} reads it, except where you ask us to for support, where needed for security, or where the law requires it.</p></div>
<div class="card"><h2>What we store</h2><ul>
<li>Your settings: account nicknames, what each is used for, your time zone and working hours, the names and Google ids of the calendars you chose to include, the name to put on busy blocks and whether they carry meeting names, any calendar links you added and their short names, whether automatic updates are on and whether the last one worked, when you last updated busy blocks and, if you switch it on, your free-time link and its settings, and your week link.</li>
<li>The email address of each account and the long-lived Google sign-in (refresh token) needed to act for it.</li></ul>
<p>Each person's record is encrypted before it is stored, in Google Cloud in the European Union. We store no mail content and no calendar content. Our server logs record that a request happened and any error, never the content of mail or events.</p></div>
<div class="card"><h2>Who we share it with</h2><p>Nobody, other than Google (whose APIs we call for you), Apple if you added an iCloud calendar link (we request that link, and send nothing else), the cloud provider that hosts the service (Google Cloud), and the AI assistant you connected, which receives the answers to its requests.</p></div>
<div class="card"><h2>Keeping and deleting</h2><p>We keep your record until you remove it. On <a href="/accounts">your accounts page</a> you can remove any account, which also withdraws our sign-in at Google, or delete everything, which erases your record at once. You can also withdraw access at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. To ask about your data or exercise your rights under data-protection law, write to <a href="mailto:${BRAND.contact}">${BRAND.contact}</a>.</p></div>
<div class="card"><h2>Google API Services User Data Policy</h2><p>${BRAND.short}'s use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p></div>
<div class="card"><h2>Changes</h2><p>If this policy changes in a way that matters, the date above changes and the new text appears here before it applies.</p></div>`, { kind: "doc" });
}

export function terms(url) {
  return page("Terms of use", `
<span class="eyebrow">Legal</span><h1>Terms of use</h1><p class="dim">${BRAND.title}, at ${esc(url)}. Last updated 17 December 2026.</p>
<div class="card"><h2>The service</h2><p>${BRAND.short} lets an AI assistant you choose act on Google accounts you connect: reading calendars, booking meetings, and drafting, sending and, where you allow it, reading email. It is provided by ${BRAND.by}.</p></div>
<div class="card"><h2>Your part</h2><ul>
<li>Connect only Google accounts that are yours or that you are allowed to use this way.</li>
<li>You are responsible for what your assistant does through the service, including every email it sends and every meeting it books. Review before you let it send.</li>
<li>Do not use the service for spam, for unlawful purposes, or to get around Google's own rules and limits.</li></ul></div>
<div class="card"><h2>Our part</h2><p>We run the service with care, handle your data as the <a href="/privacy">privacy policy</a> says, and may limit or suspend use that harms the service or other people.</p></div>
<div class="card"><h2>No guarantee</h2><p>The service is provided as it is, without warranty. It can be wrong or unavailable: an assistant can misread a request, and a calendar that could not be read is reported as such, not as free. To the extent the law allows, ${BRAND.by} is not liable for losses from using the service, such as a missed or double-booked meeting or an email sent in error. Nothing here limits rights you have by law as a consumer.</p></div>
<div class="card"><h2>Ending</h2><p>You can stop at any time by deleting your record on <a href="/accounts">your accounts page</a>. We may end the service, giving notice here where we reasonably can.</p></div>
<div class="card"><h2>Contact</h2><p><a href="mailto:${BRAND.contact}">${BRAND.contact}</a></p></div>`, { kind: "doc" });
}
