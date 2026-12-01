// Disposable CDP driver for the Ruffle isolation harness. Node built-ins only.
// Starts the loopback harness server and a throwaway headless Chrome profile, runs the
// three CSP variants, and writes raw evidence to spike/ruffle-isolation/results/.
// It records observations; it does not decide PASS/FAIL for security questions.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const here = fileURLToPath(new URL(".", import.meta.url));
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
  });
}

// ── Harness server ────────────────────────────────────────────────────────────
// NET-01's fixture hardcodes http://127.0.0.1:8791, so same-origin results need port 8791.
const harnessPort = process.env.RUFFLE_HARNESS_PORT ? Number(process.env.RUFFLE_HARNESS_PORT) : await freePort();
const serverLines = [];
let token = null;
const server = spawn(process.execPath, [join(here, "server.mjs")], {
  env: { ...process.env, RUFFLE_HARNESS_PORT: String(harnessPort) },
  stdio: ["ignore", "pipe", "pipe"],
});
const onServerData = chunk => {
  for (const line of chunk.toString("utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    serverLines.push(line);
    const m = line.match(/token=(net01-[0-9a-f]{4})/);
    if (m && !token) token = m[1];
  }
};
server.stdout.on("data", onServerData);
server.stderr.on("data", onServerData);
for (let i = 0; i < 50 && !token; i++) await sleep(100);
if (!token) throw new Error("Harness server did not start");

// ── Chrome ────────────────────────────────────────────────────────────────────
const profile = mkdtempSync(join(tmpdir(), "ruffle-harness-"));
const chrome = spawn(chromePath, [
  "--headless", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--disable-domain-reliability", "--no-pings", "--force-device-scale-factor=1",
  "--window-size=1280,2400", "about:blank",
], { stdio: "ignore" });

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(100);
  const f = join(profile, "DevToolsActivePort");
  if (existsSync(f)) {
    const [p, path] = readFileSync(f, "utf8").split(/\r?\n/);
    if (p && path) wsUrl = `ws://127.0.0.1:${p}${path}`;
  }
}
if (!wsUrl) throw new Error("Chrome DevTools endpoint did not appear");

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = [];
    ws.addEventListener("message", e => this.onMessage(JSON.parse(e.data)));
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.ws.send(JSON.stringify(msg));
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error(`${method} timed out`)); }, 20000);
      this.pending.set(id, { res, rej, method, t });
    });
  }
  onMessage(m) {
    if (m.id) {
      const p = this.pending.get(m.id);
      if (!p) return;
      clearTimeout(p.t); this.pending.delete(m.id);
      if (m.error) p.rej(new Error(`${p.method}: ${m.error.message}`)); else p.res(m.result);
    } else for (const h of this.handlers) h(m);
  }
}

const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
const cdp = new Cdp(ws);
const version = await cdp.send("Browser.getVersion");

// ── Evidence capture ──────────────────────────────────────────────────────────
const sessions = new Map();
const contexts = new Map();
const network = [];
const consoleEntries = [];
const issues = [];
const now = () => new Date().toISOString();
const kind = sid => sessions.get(sid)?.label || "unknown";

async function setupSession(sid, label) {
  sessions.set(sid, { label });
  await Promise.all([
    cdp.send("Runtime.enable", {}, sid), cdp.send("Network.enable", {}, sid),
    cdp.send("Log.enable", {}, sid), cdp.send("Audits.enable", {}, sid).catch(() => {}),
    cdp.send("Page.enable", {}, sid).catch(() => {}),
  ]);
  await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sid).catch(() => {});
  await cdp.send("Runtime.runIfWaitingForDebugger", {}, sid).catch(() => {});
}

cdp.handlers.push(m => {
  const sid = m.sessionId;
  const p = m.params || {};
  switch (m.method) {
    case "Target.attachedToTarget":
      if (!sessions.has(p.sessionId)) setupSession(p.sessionId, `${p.targetInfo.type}:${p.targetInfo.url.slice(0, 80)}`).catch(e => consoleEntries.push({ t: now(), source: "driver", text: `setup failed: ${e.message}` }));
      break;
    case "Target.detachedFromTarget":
      for (const [k, c] of contexts) if (c.sid === p.sessionId) contexts.delete(k);
      break;
    case "Runtime.executionContextCreated":
      contexts.set(`${sid}|${p.context.id}`, { sid, id: p.context.id, isDefault: !!p.context.auxData?.isDefault });
      break;
    case "Runtime.executionContextDestroyed":
      contexts.delete(`${sid}|${p.executionContextId}`);
      break;
    case "Runtime.executionContextsCleared":
      for (const [k, c] of contexts) if (c.sid === sid) contexts.delete(k);
      break;
    case "Network.requestWillBeSent":
      network.push({ t: now(), target: kind(sid), event: "request", id: p.requestId, method: p.request.method, url: p.request.url, type: p.type,
        redirectedFrom: p.redirectResponse ? { status: p.redirectResponse.status, url: p.redirectResponse.url } : undefined });
      break;
    case "Network.responseReceived":
      network.push({ t: now(), target: kind(sid), event: "response", id: p.requestId, url: p.response.url, status: p.response.status, mime: p.response.mimeType,
        cspVariant: p.response.headers?.["X-Harness-CSP-Variant"] || p.response.headers?.["x-harness-csp-variant"],
        csp: p.response.headers?.["Content-Security-Policy"] || p.response.headers?.["content-security-policy"] });
      break;
    case "Network.loadingFailed":
      network.push({ t: now(), target: kind(sid), event: "failed", id: p.requestId, type: p.type, errorText: p.errorText, blockedReason: p.blockedReason, corsError: p.corsErrorStatus?.corsError });
      break;
    case "Log.entryAdded":
      consoleEntries.push({ t: now(), target: kind(sid), source: p.entry.source, level: p.entry.level, text: String(p.entry.text).slice(0, 600), url: p.entry.url });
      break;
    case "Runtime.consoleAPICalled":
      consoleEntries.push({ t: now(), target: kind(sid), source: "console-api", level: p.type, text: p.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 600) });
      break;
    case "Runtime.exceptionThrown":
      consoleEntries.push({ t: now(), target: kind(sid), source: "exception", level: "error", text: String(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text).slice(0, 600) });
      break;
    case "Audits.issueAdded":
      issues.push({ t: now(), target: kind(sid), code: p.issue.code, details: p.issue.details });
      break;
  }
});

const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
const { sessionId: page } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
await setupSession(page, "page:top");

async function evalIn(sid, expression, contextId) {
  const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...(contextId ? { contextId } : {}) }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const parentEval = expr => evalIn(page, expr);
async function playerEval(expr) {
  for (const c of [...contexts.values()].reverse()) {
    if (!c.isDefault) continue;
    try {
      if ((await evalIn(c.sid, "location.pathname", c.id)) === "/flash-player.html") return await evalIn(c.sid, expr, c.id);
    } catch { /* stale context */ }
  }
  throw new Error("player frame context not found");
}

// Parent event stream, captured through a MutationObserver injected by DevTools evaluation.
const harnessUrl = `http://127.0.0.1:${harnessPort}/`;
await cdp.send("Page.navigate", { url: harnessUrl }, page);
for (let i = 0; i < 100; i++) {
  await sleep(100);
  try { if (await parentEval("!!document.querySelector('#events') && document.readyState === 'complete'")) break; } catch { /* navigating */ }
}
await parentEval(`(() => {
  window.__log = [];
  const ol = document.querySelector('#events');
  for (const li of [...ol.children].reverse()) window.__log.push(li.textContent);
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) window.__log.push(n.textContent); }).observe(ol, { childList: true });
  return true;
})()`);

let logCursor = 0;
async function logs(from = 0) { return (await parentEval(`window.__log.slice(${from})`)) || []; }
async function waitFor(patterns, timeoutMs, from) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const lines = await logs(from);
    const hit = lines.find(l => patterns.some(p => p.test(l)));
    if (hit) return hit;
    await sleep(200);
  }
  return null;
}
const click = sel => parentEval(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'missing'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`);

async function clickPlayOverlay() {
  for (let i = 0; i < 25; i++) {
    let info;
    try {
      info = await playerEval(`(() => {
        const p = document.querySelector('ruffle-player');
        const b = p?.shadowRoot?.querySelector('#play-button');
        if (!b) return { shown: false, reason: 'no #play-button' };
        const cs = getComputedStyle(b);
        if (cs.display === 'none' || cs.visibility === 'hidden') return { shown: false, display: cs.display };
        let r = b.getBoundingClientRect();
        if (!r.width || !r.height) r = p.getBoundingClientRect();
        return { shown: true, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
    } catch (e) { info = { shown: false, reason: e.message }; }
    if (info.shown) {
      const fr = await parentEval(`(() => { const f = document.querySelector('#frame-host iframe'); f.scrollIntoView({ block: 'start' }); const r = f.getBoundingClientRect(); return { x: r.left + f.clientLeft, y: r.top + f.clientTop }; })()`);
      const x = fr.x + info.x, y = fr.y + info.y;
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, page);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, page);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, page);
      return { clicked: true, x, y };
    }
    if (i === 24) return { clicked: false, ...info };
    await sleep(200);
  }
}

// ── Phases ────────────────────────────────────────────────────────────────────
const phases = [];
async function phase(name, fn) {
  const start = { log: (await logs()).length, server: serverLines.length, net: network.length, con: consoleEntries.length, iss: issues.length, t: now() };
  const notes = {};
  try { await fn(notes); } catch (e) { notes.driverError = e.message; }
  await sleep(500);
  phases.push({
    name, startedAt: start.t, notes,
    harnessEvents: await logs(start.log),
    serverLog: serverLines.slice(start.server),
    network: network.slice(start.net),
    console: consoleEntries.slice(start.con),
    issues: issues.slice(start.iss),
  });
  console.log(`done: ${name}`);
}

async function applyVariant(variant, notes) {
  const from = (await logs()).length;
  await parentEval(`(() => { document.querySelector('#csp-variant').value = ${JSON.stringify(variant)}; document.querySelector('#apply-csp').click(); })()`);
  notes.ready = await waitFor([/Player script ready/, /Ruffle initialization error/], 20000, from);
  notes.sandbox = await parentEval("document.querySelector('#frame-host iframe')?.getAttribute('sandbox')");
}
async function wasm(variant, notes) {
  const from = (await logs()).length;
  notes[`click_${variant}`] = await click(`[data-wasm="${variant}"]`);
  notes[`wasm_${variant}`] = await waitFor([new RegExp(`${variant} WASM preflight`)], 20000, from);
}
async function staticBaseline(notes) {
  const from = (await logs()).length;
  notes.clickLoad = await click("#static-baseline");
  notes.load = await waitFor([/Static SWF load\(\) resolved/, /Static SWF load error/], 30000, from);
  notes.overlay = await clickPlayOverlay();
  await sleep(1500);
  const from2 = (await logs()).length;
  notes.clickCompare = await click("#compare-baseline");
  notes.compare = await waitFor([/STATIC PIXEL COMPARISON/, /STATIC VISUAL BASELINE ERROR/], 20000, from2);
  if (notes.compare && /Playback is paused/.test(notes.compare)) {
    notes.overlayRetry = await clickPlayOverlay();
    await sleep(1500);
    const from3 = (await logs()).length;
    await click("#compare-baseline");
    notes.compareRetry = await waitFor([/STATIC PIXEL COMPARISON/, /STATIC VISUAL BASELINE ERROR/], 20000, from3);
  }
}
async function net01(notes) {
  const from = (await logs()).length;
  const serverFrom = serverLines.length;
  notes.token = token;
  notes.click = await click('[data-csp-case="net01"]');
  notes.loaded = await waitFor([/SECURITY PROBE NET-01 loaded/, /NET-01 load error/], 30000, from);
  notes.overlay = await clickPlayOverlay();
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const l = await logs(from);
    if (l.some(x => /NET-01:after/.test(x)) && serverLines.slice(serverFrom).some(x => x.includes(token))) break;
    await sleep(250);
  }
  await sleep(2000);
  const l = await logs(from);
  notes.before = l.some(x => /TRACE MARKER observed: NET-01:before/.test(x));
  notes.after = l.some(x => /TRACE MARKER observed: NET-01:after/.test(x));
  notes.serverArrival = serverLines.slice(serverFrom).filter(x => x.includes("/probe/avm1-net-01"));
}
async function cspCase(name, notes) {
  const from = (await logs()).length;
  notes[`click_${name}`] = await click(`[data-csp-case="${name}"]`);
  notes[name] = await waitFor([new RegExp(`CSP case ${name}: fetch (resolved|rejected)`)], 10000, from);
}

await phase("baseline: apply variant", n => applyVariant("baseline", n));
await phase("baseline: WASM standard", n => wasm("standard", n));
await phase("baseline: WASM mvp", n => wasm("mvp", n));
await phase("baseline: static pixel comparison", staticBaseline);
await phase("baseline: tokenized NET-01", net01);

await phase("deny: apply variant", n => applyVariant("deny", n));
await phase("deny: WASM standard", n => wasm("standard", n));
await phase("deny: WASM mvp", n => wasm("mvp", n));
await phase("deny: static baseline load", staticBaseline);

await phase("paths: apply variant", n => applyVariant("paths", n));
await phase("paths: WASM standard", n => wasm("standard", n));
await phase("paths: WASM mvp", n => wasm("mvp", n));
await phase("paths: static pixel comparison", staticBaseline);
await phase("paths: tokenized NET-01", net01);
await phase("paths: recreate frame for direct cases", n => applyVariant("paths", n));
for (const c of ["denied", "query", "normalize", "trailing", "redirect"]) await phase(`paths: case ${c}`, n => cspCase(c, n));

// ── Output and cleanup ────────────────────────────────────────────────────────
const outDir = resolve(here, "results");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `run-${now().replace(/[:.]/g, "-")}.json`);
writeFileSync(outFile, JSON.stringify({
  browser: version, os: `${process.platform} ${process.arch}`, node: process.version, date: now(),
  harnessUrl, net01Token: token, headless: true, phases,
}, null, 2));
console.log(`results: ${outFile}`);

await cdp.send("Browser.close").catch(() => {});
ws.close();
server.kill();
await sleep(1000);
try { chrome.kill(); } catch { /* already exited */ }
await sleep(500);
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { console.log(`profile cleanup failed: ${e.message}`); }
