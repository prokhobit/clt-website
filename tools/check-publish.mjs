// node tools/check-publish.mjs [baseUrl] [--live] [--known <file>] [--shots <dir>]
// The check to run before every publish. Opens every page of the staging site (--live: the real one) in headless
// Chrome on four screen sizes and reports: past dates, dead links, leftover placeholder text, script errors, files that
// don't load, sideways scrolling, a missing main heading. It only looks: no form is sent, no cookie choice is made.
// Exit code: 0 nothing new, 1 something new to fix, 2 the check itself could not finish.
// Items the owner already knows about come from a JSON list: [{ "page", "rule", "contains", "why" }].
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome, sleep } from "./lib/chrome.mjs";
import { checkLink, linkStatus, pastDates, pastEvents, placeholders, splitKnown } from "./lib/publish-rules.mjs";

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const LIVE = "https://www.commonwealthlyrictheater.com", STAGING = "https://commonwealth-lyric-theater.webflow.io";
const base = (args.find((a) => /^https?:/.test(a)) || (args.includes("--live") ? LIVE : STAGING)).replace(/\/$/, "");
const knownFile = option("--known") || join(dirname(fileURLToPath(import.meta.url)), "../../Webflow/publish-known.json");
const shots = option("--shots");
const today = new Date();
const START = ["/", "/events", "/tickets", "/about-us", "/pinocchio-for-schools", "/young-artist-program", "/press", "/contact"];
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844, mobile: true },
  { name: "small phone, reduced motion", width: 320, height: 640, mobile: true, still: true },
  { name: "tablet, reduced motion", width: 768, height: 1024, mobile: true, still: true },
];

// Runs in the page: what a visitor can see, plus pop-ups, which stay closed until opened.
const READ = `(() => {
  const inPopup = (e) => e.closest("dialog, [role=dialog]");
  const seen = (e) => inPopup(e) || e.checkVisibility({ visibilityProperty: true });
  const texts = [];
  const blocks = "p,li,h1,h2,h3,h4,h5,h6,a,button,label,td,dt,dd,figcaption,option,div,section,article,dialog,span,time,strong,em,blockquote";
  for (const e of document.body.querySelectorAll(blocks)) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !seen(e)) continue;
    if (e.parentElement.closest("p,li,h1,h2,h3,h4,h5,h6,a,button,label")) continue;
    const clean = (n) => n.textContent.replace(/\\s+/g, " ").trim();
    const lead = e.previousElementSibling ? clean(e.previousElementSibling) : "";
    texts.push([clean(e), lead.length < 40 && !/\\d/.test(lead) ? lead : ""]);
  }
  const attr = (sel, name) => [...document.querySelectorAll(sel)].filter(seen).map((e) => e.getAttribute(name)).filter(Boolean);
  const meta = (sel) => document.querySelector(sel)?.content || "";
  const h1 = [...document.querySelectorAll("h1")].filter((e) => e.checkVisibility());
  return {
    texts: [...new Map(texts.map((t) => [t.join("|"), t])).values()],
    quiet: [...new Set([...attr("img[alt]", "alt"), ...attr("[placeholder]", "placeholder")])],
    head: [document.title, meta("meta[name=description]"), meta("meta[property='og:title']"), meta("meta[property='og:description']")],
    title: document.title, description: meta("meta[name=description]"),
    noindex: /noindex/i.test(meta("meta[name=robots]")),
    listing: [...document.querySelectorAll("script[type='application/ld+json']")].map((s) => s.textContent),
    ids: [...document.querySelectorAll("[id]")].map((e) => e.id),
    links: [...document.querySelectorAll("a")].filter(seen).map((a) => ({ href: a.getAttribute("href") || "", text: (a.textContent.trim() || a.getAttribute("aria-label") || "").replace(/\\s+/g, " ").slice(0, 60),
      scripted: a.hasAttribute("aria-expanded") || a.hasAttribute("aria-controls") || a.getAttribute("role") === "button" || a.hasAttribute("data-clt-dialog-open") })),
    h1: h1.length,
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;
const items = [], unsure = [], site = {}, pages = [];
const add = (page, rule, text, size) => {
  const same = items.find((i) => i.page === page && i.rule === rule && i.text === text);
  if (same) { if (size && !same.sizes.includes(size)) same.sizes.push(size); } else items.push({ page, rule, text, sizes: size ? [size] : [] });
};
const NAMES = { date: "Dates", placeholder: "Placeholder text", link: "Links", script: "Script errors", file: "Files that don't load",
  layout: "Layout", page: "Page basics", listing: "Search listing data" };

const H1_SHOWN = `[...document.querySelectorAll("h1")].some((e) => {
  for (let n = e; n; n = n.parentElement) if (+getComputedStyle(n).opacity < 0.5) return false;
  return e.checkVisibility();
})`;

// One page at one size, in its own Chrome. macOS closes a windowless Chrome after about 30 seconds unless Google Chrome is
// allowed under System Settings > General > Login Items & Extensions > Allow in the Background.
// Gathers first and reports last, so a retry never counts anything twice.
async function look(path, s) {
  const chrome = await openChrome();
  try { return await visit(chrome, path, s); } finally { await chrome.close(); }
}
async function visit(chrome, path, s) {
  const seen = [];
  let status = 0;
  const frame = (await chrome.send("Page.getFrameTree")).frameTree.frame.id;
  chrome.listen((d) => {
    const p = d.params;
    if (d.method === "Runtime.exceptionThrown") seen.push(["script", (p.exceptionDetails.exception?.description || p.exceptionDetails.text).split("\n")[0]]);
    if (d.method === "Network.responseReceived") {
      if (p.type === "Document" && p.frameId === frame) status = p.response.status;
      else if (p.response.status >= 400) seen.push(["file", `${p.response.url.split("?")[0]} (${p.response.status})`]);
    }
  });
  for (const m of ["Runtime", "Network", "Page"]) await chrome.send(`${m}.enable`);
  await chrome.send("Emulation.setDeviceMetricsOverride", { width: s.width, height: s.height, deviceScaleFactor: 1, mobile: !!s.mobile });
  await chrome.send("Emulation.setEmulatedMedia", { features: [
    { name: "prefers-reduced-motion", value: s.still ? "reduce" : "no-preference" }, { name: "prefers-reduced-transparency", value: "no-preference" }] });
  const nav = await chrome.send("Page.navigate", { url: `${base}${path}?check=${Date.now()}` });
  if (nav.errorText) throw new Error(nav.errorText);
  await sleep(5000);
  if (!status) throw new Error("no answer from the site");
  if (status >= 400) return { status, seen };
  // Down the page and back, so everything that waits for scrolling loads. Home's heading only appears on the way.
  let h1Shown = await chrome.run(H1_SHOWN);
  for (let y = 0, end = 1; y < end; y += s.height * 0.8) {
    end = await chrome.run(`(scrollTo({ top: ${y}, behavior: "instant" }), document.documentElement.scrollHeight)`);
    await sleep(120);
    h1Shown ||= await chrome.run(H1_SHOWN);
  }
  await chrome.run(`scrollTo({ top: 0, behavior: "instant" })`);
  await sleep(1000);
  const r = { ...(await chrome.run(READ)), h1Shown };
  if (shots) writeFileSync(join(shots, `${path.slice(1) || "home"}-${s.width}.png`), Buffer.from((await chrome.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  return { status, seen, r };
}

try {
  if (shots) mkdirSync(shots, { recursive: true });
  const queue = [...START];
  for (let q = 0; q < queue.length; q++) {
    const path = queue[q];
    process.stderr.write(`looking at ${path}\n`);
    const views = await Promise.all(SIZES.map((s) => look(path, s).catch((e) => {
      process.stderr.write(`  ${s.name}: ${e.message}, trying once more\n`);
      return look(path, s).catch((again) => { throw new Error(`${path}, ${s.name}: ${again.message}`); });
    })));
    for (const [n, s] of SIZES.entries()) {
      const { status, seen, r } = views[n];
      if (status >= 400) { add(path, "page", `does not open (${status})`); site[base + path] = { status, ids: [] }; break; }
      for (const [rule, text] of seen) add(path, rule, text, s.name);
      if (r.wide > 1) add(path, "layout", `scrolls sideways by ${r.wide} px`, s.name);
      if (!r.h1) add(path, "layout", "no main heading to see", s.name);
      else if (!r.h1Shown) add(path, "layout", "the main heading stays invisible", s.name);
      for (const [t, label] of r.texts) {
        for (const d of pastDates(t, today, label)) add(path, "date", `"${d.text}" ${d.why}, in: ${t.slice(0, 110)}`, s.name);
        for (const p of placeholders(t)) add(path, "placeholder", p, s.name);
      }
      for (const t of r.quiet) {
        for (const d of pastDates(t, today)) add(path, "date", `"${d.text}" ${d.why}, in a picture description or form example: ${t.slice(0, 110)}`);
        for (const p of placeholders(t)) add(path, "placeholder", p);
      }
      if (s === SIZES[0]) {
        for (const t of r.head) for (const d of pastDates(t, today)) add(path, "date", `"${d.text}" ${d.why}, in the search or sharing text: ${t.slice(0, 110)}`);
        for (const e of pastEvents(r.listing, today)) add(path, "listing", e);
        if (!r.title) add(path, "page", "has no title");
        if (!r.description) add(path, "page", "has no search description");
        if (r.noindex && base === LIVE) add(path, "page", "is hidden from search engines");
        site[base + path] = { status, ids: r.ids };
        pages.push({ path, url: base + path, ids: r.ids, links: [] });
        for (const l of r.links) {
          if (!l.href || /^(#|mailto:|tel:|sms:|javascript:)/i.test(l.href)) continue;
          const u = new URL(l.href, base + path), p = u.pathname.replace(/\/$/, "") || "/";
          if (u.origin === base && !queue.includes(p) && !/\.\w{2,4}$/.test(p)) queue.push(p);
        }
      }
      pages.at(-1).links.push(...r.links.map((l) => ({ ...l, size: s.name })));
    }
  }
} catch (e) {
  console.error(`The check could not finish. ${e.message}`);
  process.exit(2);
}

// Links: our own against the pages just opened, everything else with one request each.
const outside = new Map();
for (const p of pages) for (const l of p.links) {
  const wrong = checkLink(l, p, site);
  if (wrong) add(p.path, "link", `"${l.text || "(no text)"}" ${wrong}: ${l.href || "(empty)"}`, l.size);
  else if (/^https:/.test(l.href) && !l.href.startsWith(base)) outside.set(l.href, (outside.get(l.href) || new Set()).add(p.path));
}
const ask = async (url, method) => {
  try { return (await fetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0 (link check)" } })).status; } catch { return 0; }
};
await Promise.all([...outside].map(async ([url, on]) => {
  let s = await ask(url, "HEAD");
  if (linkStatus(s) !== "ok") s = await ask(url, "GET");
  if (linkStatus(s) === "broken") for (const p of on) add(p, "link", `opens a missing page (${s}): ${url}`);
  if (linkStatus(s) === "unsure") unsure.push(`${url} (${s || "no answer"}), on ${[...on].join(", ")}`);
}));

const { fresh, known } = splitKnown(items, existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, "utf8")) : []);
const where = (i) => (i.sizes.length && i.sizes.length < SIZES.length ? ` [${i.sizes.join("; ")}]` : "");
const print = (list, line) => {
  for (const rule of Object.keys(NAMES)) {
    const group = new Map();
    for (const i of list.filter((i) => i.rule === rule)) { const t = line(i); group.set(t, [...(group.get(t) || []), i.page]); }
    if (group.size) console.log(`\n  ${NAMES[rule]}`);
    for (const [t, on] of group) console.log(`  - ${on.length === pages.length && on.length > 1 ? "every page" : on.join(", ")}: ${t}`);
  }
};
console.log(`\nChecked ${pages.length} pages on ${base} at ${SIZES.length} sizes, and ${outside.size} links to other sites, ${today.toDateString()}`);
console.log(fresh.length ? `\nTO FIX BEFORE PUBLISHING` : `\nNothing new to fix.`);
print(fresh, (i) => i.text + where(i));
if (known.length) { console.log(`\nALREADY KNOWN`); print(known, (i) => `${i.text} (${i.why})`); }
if (unsure.length) console.log(`\nCOULD NOT BE CHECKED (the other site refuses automated visits; open by hand)\n${unsure.map((u) => `  - ${u}`).join("\n")}`);
process.exit(fresh.length ? 1 : 0);
