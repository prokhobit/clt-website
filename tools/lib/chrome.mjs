// A headless Chrome tab driven over its debugging port, with no packages to install.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openChrome() {
  const dir = mkdtempSync(join(tmpdir(), "cdp-"));
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", "--disable-gpu", "--mute-audio", "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "about:blank"], { stdio: "ignore" });
  let tab;
  for (let i = 0; i < 60 && !tab; i++) {
    await sleep(250);
    try {
      const port = readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0];
      tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
    } catch {}
  }
  if (!tab) { chrome.kill(); throw new Error("Chrome did not start"); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  let listener = () => {};
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else listener(d);
  };
  const send = (method, params = {}, limit = 20000) => new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => { pending.delete(i); rej(new Error(`Chrome stopped answering (${method})`)); }, limit);
    pending.set(i, (d) => { clearTimeout(t); d.error ? rej(new Error(`${method}: ${d.error.message}`)) : res(d.result); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  return {
    send,
    listen: (f) => { listener = f; },
    async run(expression) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async close() {
      ws.close();
      const gone = new Promise((r) => chrome.once("exit", r));
      chrome.kill();
      await Promise.race([gone, sleep(3000)]);
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}
