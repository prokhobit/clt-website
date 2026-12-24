// node tools/check-forms.mjs [baseUrl] [--cdn]
// Loads /contact and /pinocchio-for-schools in headless Chrome with the local
// clt-form-guard.js (injected) and clt-tracking.js (swapped in), fills each form
// as a bot and as a person, and reports what would have been sent. Nothing is
// submitted: requests to Webflow's form endpoint are captured and answered here.
// --cdn: use the clt-form-guard / clt-tracking / clt-core the page itself loads.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = process.argv.find((a) => a.startsWith("http")) || "https://www.commonwealthlyrictheater.com";
const useCdn = process.argv.includes("--cdn");
const guard = readFileSync(join(root, "global/clt-form-guard.js"), "utf8");
const swap = useCdn ? {} : {
  "clt-tracking.min.js": ["application/javascript", readFileSync(join(root, "global/clt-tracking.js"), "utf8")],
  "clt-core.min.js": ["application/javascript", readFileSync(join(root, "global/clt-core.js"), "utf8")],
};
const port = 9600 + Math.floor(Math.random() * 300);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "cdp-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 40 && !page; i++) {
  await sleep(250);
  try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const errors = []; const posts = [];
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); return; }
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === "Fetch.requestPaused") {
    const { url, postData } = d.params.request;
    if (url.includes("/api/v1/form/")) {
      posts.push(Object.fromEntries(new URLSearchParams(postData || "")));
      // Answer for Webflow so the page shows its real success state.
      return send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Access-Control-Allow-Origin", value: "*" }],
        body: Buffer.from(JSON.stringify({ code: 200, msg: "ok" })).toString("base64") });
    }
    const hit = Object.keys(swap).find((k) => url.includes(k));
    if (!hit) return send("Fetch.continueRequest", { requestId: d.params.requestId });
    send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: swap[hit][0] }, { name: "Access-Control-Allow-Origin", value: "*" }],
      body: Buffer.from(swap[hit][1]).toString("base64") });
  }
};
await send("Runtime.enable");
await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/v1/form/*" }, ...Object.keys(swap).map((k) => ({ urlPattern: `*${k}*` }))] });
await send("Page.enable");

const eval_ = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

// Fill the page's form by element id (selects: first real option), submit, report.
const run = (values, extra = "") => `(async () => {
  const form = document.querySelector('.w-form form');
  const vals = ${JSON.stringify(values)};
  for (const [id, v] of Object.entries(vals)) {
    const el = document.getElementById(id);
    el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  form.querySelectorAll('select[required]').forEach((s) => { if (!s.value) { s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); } });
  ${extra}
  form.requestSubmit();
  await new Promise((r) => setTimeout(r, 1500));
  const wrap = form.closest('.w-form');
  return {
    spam: wrap.getAttribute('data-clt-spam'),
    done: getComputedStyle(wrap.querySelector('.w-form-done')).display !== 'none',
    errors: [...form.querySelectorAll('.clt-field[data-state=error]')].map((f) => (f.querySelector('.clt-field__error, .clt-field__error-text') || {}).textContent),
    leads: window.__leads,
    trapBack: !!form.querySelector('.clt-hp input[name=website]'),
  };
})()`;

const prep = `window.__leads = 0; if (window.CLT && CLT.track) { const t = CLT.track; CLT.track = (n, d) => { if (n === 'Lead') window.__leads++; return t(n, d); }; } true`;

async function scenario(path, label, values, { extra = "", waitMs = 0 } = {}) {
  errors.length = 0; posts.length = 0;
  await send("Page.navigate", { url: base + path + "?cb=" + Date.now() });
  await sleep(5000);
  if (!useCdn) await eval_(guard + ";true");
  await eval_(prep);
  if (waitMs) await sleep(waitMs);
  const r = await eval_(run(values, extra));
  const sent = posts[0];
  console.log(`== ${path} · ${label}\n  sent to Webflow: ${sent ? "YES" : "no"}${sent ? "  fields: " + Object.keys(sent).filter((k) => k.startsWith("fields[")).map((k) => k.slice(7, -1)).join(", ") : ""}` +
    `\n  spam: ${r.spam || "-"}  success shown: ${r.done}  Lead events: ${r.leads}  trap restored: ${r.trapBack}` +
    (r.errors.length ? `\n  field errors: ${r.errors.join(" | ")}` : "") +
    (errors.length ? `\n  JS errors: ${errors.join(" | ")}` : ""));
}

const contactBot = { "ev-name": "kqPfyrIljFowpVgZesv", "ev-email": "a.bc.de.fg.hi89@example.com", "ev-phone": "5554202322", "ev-message": "iYNKaZLBXJFQBvhZVKPnF" };
const contactPerson = { "ev-name": "Maria Lopez", "ev-email": "maria@example.org", "ev-phone": "(617) 555-0123", "ev-message": "Is there wheelchair seating on Jan 10?" };
const schoolBot = { "pfs-school": "vCaPbroAiRQxsdSf", "pfs-contact": "Cafva Zkuafmwa", "pfs-title": "XHeNDtAsiJhxKZCjVsUbgB", "pfs-email": "a.bc.de.fg.hi89@example.com",
  "pfs-phone": "6175550199", "pfs-city": "Favsgsmpfj", "pfs-state": "Aejtkok", "pfs-dates": "RLOMDrPCkhFhsZyDzJbYh", "pfs-notes": "ZnNYSWbhKklombgoO" };
const schoolPerson = { "pfs-school": "Brookline Day School", "pfs-contact": "Maria Lopez", "pfs-title": "Music Teacher", "pfs-email": "maria@example.org",
  "pfs-phone": "617-555-0123", "pfs-city": "Brookline", "pfs-state": "MA", "pfs-dates": "March 2027", "pfs-notes": "Gym only, no stage." };

await scenario("/contact", "bot payload", contactBot);
await scenario("/contact", "person", contactPerson);
await scenario("/contact", "person, honeypot filled", contactPerson, { extra: "form.querySelector('.clt-hp input').value = 'http://x.example';" });
await scenario("/contact", "person, bad phone", { ...contactPerson, "ev-phone": "555-0123" });
await scenario("/pinocchio-for-schools", "bot payload (too fast)", schoolBot);
await scenario("/pinocchio-for-schools", "bot payload, slow", schoolBot, { waitMs: 7000 });
await scenario("/pinocchio-for-schools", "person, state 'Mass'", { ...schoolPerson, "pfs-state": "Mass" }, { waitMs: 7000 });
await scenario("/pinocchio-for-schools", "person", { ...schoolPerson, "pfs-state": "Massachusetts" }, { waitMs: 7000 });
chrome.kill();
process.exit(0);
