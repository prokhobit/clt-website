// node tools/check-checkout-consent.mjs [baseUrl] [--cdn]
// Loads /tickets with a showtime chosen and the local tickets.js swapped in, under each cookie
// choice, then reports the checkout frame's trackingConsent and every Meta event. Meta's event
// requests are blocked, so no test data reaches the pixel. Nothing is added to a basket.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = process.argv.find((a) => a.startsWith("http")) || "https://www.commonwealthlyrictheater.com";
const useCdn = process.argv.includes("--cdn");
const js = readFileSync(join(root, "pages/tickets/tickets.js"));
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stored = (ads) => `try{localStorage.setItem('clt-consent',JSON.stringify({v:1,measure:${ads},ads:${ads},at:Date.now()}))}catch(e){}`;

async function scenario(label, script, after) {
  const port = 9000 + Math.floor(Math.random() * 300);
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "cdp-"))}`, "about:blank"], { stdio: "ignore" });
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(250);
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); let events = []; const errors = [];
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); return; }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method !== "Fetch.requestPaused") return;
    const { url } = d.params.request; const requestId = d.params.requestId;
    if (url.includes("facebook.com/tr")) {
      const q = new URL(url).searchParams;
      const from = (d.params.request.headers.Referer || d.params.request.headers.referer || "").includes("tickets.") ? "checkout" : "site";
      events.push(`${q.get("ev")}/${from}`);
      return send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    }
    if (url.includes("/pages/tickets/tickets.min.js") && !useCdn) {
      return send("Fetch.fulfillRequest", { requestId, responseCode: 200, body: js.toString("base64"),
        responseHeaders: [{ name: "Content-Type", value: "application/javascript" }, { name: "Access-Control-Allow-Origin", value: "*" }] });
    }
    send("Fetch.continueRequest", { requestId });
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Network.setUserAgentOverride", { userAgent: UA });
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*facebook.com/tr*" }, { urlPattern: "*/pages/tickets/tickets.min.js*" }] });
  if (script) await send("Page.addScriptToEvaluateOnNewDocument", { source: script });
  await send("Page.navigate", { url: `${base}/tickets?date=2027-01-09&time=1pm&cb=${Date.now()}` });
  await sleep(13000);
  const read = async () => (await send("Runtime.evaluate", { returnByValue: true, expression: `(() => {
    const f = document.querySelector('[data-tk-mount] iframe, #tk-sheet iframe');
    const l = f && new URL(f.src);
    return { frame: l ? l.searchParams.get('trackingConsent') : null, ref: l ? l.searchParams.get('ref') : null };
  })()` })).result.value;
  const report = async (name) => {
    const r = await read();
    console.log(`== ${name}\n  checkout frame trackingConsent=${r.frame}  ref=${r.ref}\n  Meta events: ${events.length ? events.join(", ") : "none"}` +
      (errors.length ? `\n  JS errors: ${errors.join(" | ")}` : ""));
  };
  await report(label);
  if (after) {
    events = [];
    await send("Runtime.evaluate", { expression: after, returnByValue: true });
    await sleep(11000);
    await report(`${label}, then ${after.includes("ads:true") ? "accepts" : "declines"} on the page`);
  }
  chrome.kill();
}

// The stored choice changes and clt:consent fires, as Accept / Decline in the banner do.
const change = (ads) => `(localStorage.setItem('clt-consent',JSON.stringify({v:1,measure:${ads},ads:${ads},at:Date.now()})),document.dispatchEvent(new CustomEvent('clt:consent')),true)`;
await scenario("no choice yet", null, change(true));
await scenario("declined", stored(false));
await scenario("accepted", stored(true), change(false));
process.exit(0);
