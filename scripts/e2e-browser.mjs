#!/usr/bin/env node
// Dev tool: end-to-end check of the production build in headless Chrome under the vercel.json headers.
// Node built-ins only (DevTools protocol over the built-in WebSocket). Loopback only; a throwaway
// Chrome profile is created and deleted. Run after `npm run build`:
//
//   node scripts/e2e-browser.mjs        (CHROME_PATH overrides the Chrome location)
//
// What it checks, through the real UI (onboarding -> drop -> autopsy -> reanimate -> viewer):
//   - every fixture decodes and shows the viewer with no console errors or CSP violations in the app;
//   - hello-fws.swf and hello-cws.swf boot Ruffle in the sandbox (ruffle-player, no error panel);
//   - corrupt-cws.swf shows the corrupt-file message, never mounts the player, and still exports
//     the original SWF and the preservation report;
//   - Flash plays only inside the sandbox frame, and purple-stage.swf renders its purple stage;
//   - self-authored AVM1 probes (network, _top navigation, _blank popup) achieve nothing:
//     no /probe/ request reaches the server, the top page URL is unchanged, no new tab opens;
//   - no console error anywhere (app or sandbox) mentions CORS or wasm.
// Exit code 1 when any check fails. Raw evidence is written to e2e-results.json (gitignored dist/).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8791; // the AVM1 probe fixtures target http://127.0.0.1:8791, so they are same-origin
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

if (!existsSync(resolve(root, 'dist/index.html'))) {
  console.error('e2e: dist/ missing; run npm run build first');
  process.exit(1);
}

// ── Server ────────────────────────────────────────────────────────────────────
const serverLog = [];
// --import tsx lets the server run api/note.ts as Vercel would. NOTE_ENABLED is forced off: the
// browser test checks consent gating and the fallback, never a real model call.
const server = spawn(process.execPath, ['--import', 'tsx', resolve(root, 'scripts/serve-dist.mjs')], {
  env: { ...process.env, REVENANT_PORT: String(PORT), NOTE_ENABLED: 'false' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverUp = false;
const onServer = (chunk) => {
  for (const line of chunk.toString('utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.startsWith('serve-dist:')) serverUp = true;
    else serverLog.push(line);
  }
};
server.stdout.on('data', onServer);
server.stderr.on('data', onServer);
for (let i = 0; i < 50 && !serverUp; i++) await sleep(100);
if (!serverUp) {
  console.error('e2e: server did not start (is port 8791 free?)');
  server.kill();
  process.exit(1);
}

// ── Chrome + CDP ──────────────────────────────────────────────────────────────
const profile = mkdtempSync(join(tmpdir(), 'revenant-e2e-'));
const chrome = spawn(chromePath, [
  '--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
  '--disable-component-update', '--disable-sync', '--no-pings', '--force-device-scale-factor=1',
  // Chrome's shipped default autoplay policy, stated explicitly so a headless default cannot hide
  // a second play button (the bug where Ruffle waited for its own click after ours).
  '--window-size=1280,1600', '--autoplay-policy=document-user-activation-required', 'about:blank',
], { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(100);
  const f = join(profile, 'DevToolsActivePort');
  if (existsSync(f)) {
    const [p, path] = readFileSync(f, 'utf8').split(/\r?\n/);
    if (p && path) wsUrl = `ws://127.0.0.1:${p}${path}`;
  }
}
if (!wsUrl) throw new Error('Chrome DevTools endpoint did not appear');

let ws = null;
/** Stops Chrome (whole process tree on Windows), the server and the profile, then exits. */
async function shutdown(code) {
  try { ws?.send(JSON.stringify({ id: 999999, method: 'Browser.close', params: {} })); } catch { /* closed */ }
  await sleep(800);
  try { ws?.close(); } catch { /* closed */ }
  server.kill();
  if (process.platform === 'win32' && chrome.pid) {
    await new Promise((r) => spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', r).on('error', r));
  } else {
    try { chrome.kill('SIGKILL'); } catch { /* already gone */ }
  }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* best effort */ }
  process.exit(code);
}
// Hard deadline: a stuck browser step must fail the run, not hang it.
const deadline = setTimeout(() => {
  console.log(`FAIL  e2e exceeded 8 minutes; last check: ${results.at(-1)?.name ?? 'none'}`);
  void shutdown(1);
}, 8 * 60 * 1000);

ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let nextId = 0;
const pending = new Map();
const handlers = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    clearTimeout(p.t);
    if (m.error) p.rej(new Error(`${p.method}: ${m.error.message}`)); else p.res(m.result);
  } else for (const h of handlers) h(m);
});
function send(method, params = {}, sessionId) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((res, rej) => {
    const t = setTimeout(() => { pending.delete(id); rej(new Error(`${method} timed out`)); }, 20000);
    pending.set(id, { res, rej, method, t });
  });
}

const browserVersion = await send('Browser.getVersion');
const events = { network: [], console: [], csp: [], targets: [], downloads: [] };
// Downloads land in the throwaway profile under GUID names (no clashes), and report progress events.
const downloadDir = join(profile, 'downloads');
mkdirSync(downloadDir, { recursive: true });
await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: downloadDir, eventsEnabled: true });
const contexts = new Map();
const sessions = new Map();
handlers.push((m) => {
  const p = m.params || {};
  const where = sessions.get(m.sessionId) ?? 'browser';
  switch (m.method) {
    case 'Target.targetCreated':
      events.targets.push({ t: now(), type: p.targetInfo.type, url: p.targetInfo.url });
      break;
    case 'Target.attachedToTarget':
      sessions.set(p.sessionId, `${p.targetInfo.type}:${p.targetInfo.url}`);
      void setupSession(p.sessionId);
      break;
    case 'Runtime.executionContextCreated':
      contexts.set(`${m.sessionId}|${p.context.id}`, { sid: m.sessionId, id: p.context.id, isDefault: !!p.context.auxData?.isDefault });
      break;
    case 'Runtime.executionContextDestroyed':
      contexts.delete(`${m.sessionId}|${p.executionContextId}`);
      break;
    case 'Network.requestWillBeSent':
      events.network.push({ t: now(), where, url: p.request.url, method: p.request.method, type: p.type, postData: p.request.postData });
      break;
    case 'Network.loadingFailed':
      events.network.push({ t: now(), where, failed: p.errorText, blockedReason: p.blockedReason, type: p.type });
      break;
    case 'Runtime.consoleAPICalled':
      // console.error from scripts (Ruffle reports WASM load failures this way).
      if (p.type === 'error') events.console.push({ t: now(), where, level: 'console-error', text: p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400) });
      break;
    case 'Runtime.exceptionThrown':
      events.console.push({ t: now(), where, level: 'exception', text: String(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text).slice(0, 400) });
      break;
    case 'Log.entryAdded':
      events.console.push({ t: now(), where, level: p.entry.level, source: p.entry.source, text: String(p.entry.text).slice(0, 400), url: p.entry.url });
      break;
    case 'Browser.downloadWillBegin':
      events.downloads.push({ t: now(), guid: p.guid, url: String(p.url).slice(0, 80), name: p.suggestedFilename, state: 'begin' });
      break;
    case 'Browser.downloadProgress': {
      const d = events.downloads.find((x) => x.guid === p.guid);
      if (d && p.state !== 'inProgress') { d.state = p.state; d.bytes = p.receivedBytes; }
      break;
    }
    case 'Audits.issueAdded':
      if (p.issue.code === 'ContentSecurityPolicyIssue') {
        const d = p.issue.details.contentSecurityPolicyIssueDetails;
        events.csp.push({ t: now(), where, blockedURL: d.blockedURL, directive: d.violatedDirective, frameUrl: d.sourceCodeLocation?.url });
      }
      break;
  }
});
async function setupSession(sid) {
  await Promise.all([
    send('Runtime.enable', {}, sid), send('Network.enable', {}, sid), send('Log.enable', {}, sid),
    send('Audits.enable', {}, sid).catch(() => {}), send('Page.enable', {}, sid).catch(() => {}),
  ]).catch(() => {});
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sid).catch(() => {});
}

await send('Target.setDiscoverTargets', { discover: true });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: page } = await send('Target.attachToTarget', { targetId, flatten: true });
sessions.set(page, 'page:top');
await setupSession(page);
await send('DOM.enable', {}, page);

async function evaluate(expression, sid = page, contextId) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...(contextId ? { contextId } : {}) }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function sandboxEval(expression) {
  for (const c of [...contexts.values()].reverse()) {
    if (!c.isDefault) continue;
    try {
      if ((await evaluate('location.pathname', c.sid, c.id)) === '/sandbox/flash.html') return await evaluate(expression, c.sid, c.id);
    } catch { /* stale context */ }
  }
  throw new Error('sandbox frame context not found');
}
async function waitFor(fn, timeoutMs, label) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}
const clickButton = (text) => evaluate(`(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
  if (!b) return false; b.click(); return true; })()`);
const textOnPage = () => evaluate('document.body.innerText');

async function clickAt(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, page);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, page);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, page);
}
async function frameRect() {
  return evaluate(`(() => { const f = document.querySelector('iframe[sandbox]'); if (!f) return null;
    f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, sandbox: f.getAttribute('sandbox'), src: f.getAttribute('src') }; })()`);
}
/** Clicks Ruffle's play overlay inside the sandbox frame if it is showing. */
async function pressPlayIfShown() {
  const info = await sandboxEval(`(() => { const p = document.querySelector('ruffle-player');
    const b = p && p.shadowRoot && p.shadowRoot.querySelector('#play-button');
    if (!b || getComputedStyle(b).display === 'none') return null;
    const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`).catch(() => null);
  if (!info) return false;
  const fr = await frameRect();
  await clickAt(fr.x + info.x, fr.y + info.y);
  return true;
}

// PNG decode (8-bit RGB/RGBA, non-interlaced), enough for DevTools screenshots.
function decodePng(buf) {
  let off = 8, width = 0, height = 0, channels = 4;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') idat.push(body);
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels, out = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0, b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

// ── Scenario ──────────────────────────────────────────────────────────────────
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`);
}

await send('Page.navigate', { url: `${ORIGIN}/` }, page);
await waitFor(() => evaluate("document.readyState === 'complete' && !!document.querySelector('button')"), 15000, 'app load');
// 0. The welcome hero fits common desktop windows: no vertical or horizontal scroll, Begin visible.
for (const [width, height] of [[1280, 720], [1366, 768], [1440, 760], [1536, 730], [1920, 1080], [2560, 1440]]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, page);
  await sleep(300);
  const fit = await evaluate(`(() => { const d = document.documentElement;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Begin');
    const r = b ? b.getBoundingClientRect() : null;
    return { scrollH: d.scrollHeight, innerH: innerHeight, scrollW: d.scrollWidth, innerW: innerWidth, beginBottom: r ? Math.round(r.bottom) : null }; })()`);
  record(`hero fits ${width}x${height} without scrolling`, fit.scrollH <= fit.innerH && fit.scrollW <= fit.innerW && fit.beginBottom !== null && fit.beginBottom <= fit.innerH, fit);
}
await send('Emulation.clearDeviceMetricsOverride', {}, page);
await sleep(300);
// Onboarding: press Next until Begin, then Begin.
for (let i = 0; i < 10; i++) {
  if (await clickButton('Begin')) break;
  await clickButton('Next');
  await sleep(100);
}
await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone');

async function dropFile(absPath) {
  const { root: docRoot } = await send('DOM.getDocument', { depth: 1 }, page);
  const { nodeId } = await send('DOM.querySelector', { nodeId: docRoot.nodeId, selector: 'input[type=file]' }, page);
  await send('DOM.setFileInputFiles', { nodeId, files: [absPath] }, page);
}

/** Drops a file and walks to the viewer; returns the viewer text. */
async function resurrect(absPath) {
  await dropFile(absPath);
  await waitFor(() => evaluate("!!document.querySelector('main[aria-label=Autopsy]')"), 10000, 'autopsy');
  // Below 0.85 confidence nothing is pre-selected (blueprint section 7): pick the top candidate, as a user would.
  if (!(await clickButton('Resurrect'))) {
    await evaluate("document.querySelector('main[aria-label=Autopsy] input[type=radio]')?.click()");
    await waitFor(() => evaluate("(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Resurrect as /.test(x.textContent.trim()) && !x.disabled); if (!b) return false; b.click(); return true; })()"), 5000, 'Resurrect as button');
  }
  await waitFor(() => evaluate("!!document.querySelector('[aria-label=\"Revenant viewer\"], [aria-label=\"Decode failed\"]')"), 15000, 'viewer');
  return textOnPage();
}
async function backToDrop() {
  await waitFor(() => clickButton('Exhume another'), 5000, 'Exhume another');
  await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone again');
}
/** After a failed step: reload the app and get back to the drop zone, so later checks still run. */
async function recover() {
  try {
    if (await clickButton('Exhume another')) {
      await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone again');
      return;
    }
  } catch { /* fall through to a reload */ }
  await send('Page.navigate', { url: `${ORIGIN}/` }, page);
  await sleep(1500);
  for (let i = 0; i < 10; i++) { if (await clickButton('Begin')) break; await clickButton('Next'); await sleep(100); }
  await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone after reload').catch(() => {});
}

// Chrome logs any non-2xx response as an error; the 503 from the switched-off note service is expected.
const appErrors = () =>
  events.console.filter(
    (c) => c.where === 'page:top' && (c.level === 'error' || c.level === 'exception') && !(c.source === 'network' && String(c.url).endsWith('/api/note')),
  );
// Issues reported by the sandbox frame's own session are expected blocks (the probes), not app faults.
const appCsp = () => events.csp.filter((c) => c.where === 'page:top' && !/\/(sandbox|ruffle)\//.test(String(c.frameUrl ?? '')));

// 1. Every non-Flash fixture decodes through the real worker under the real CSP.
const fixtures = [
  'ansi/bbs-art.ans', 'ansi/dialup-menu.ans', 'images/bones-8bit.pcx', 'images/bones-4bit.pcx',
  'images/bones-raw.tga', 'images/bones-rle.tga', 'images/bones-paletted.tga',
  'spreadsheet/vendors.slk', 'spreadsheet/vendors.dbf', 'spreadsheet/dos-names.dbf',
  'tracker/jingle.mod', 'tracker/greetings.mod', 'flash/hello-fws.swf', 'flash/hello-cws.swf',
  'flash/corrupt-cws.swf', 'flash/purple-stage.swf',
];
for (const f of fixtures) {
  const before = { err: appErrors().length, csp: appCsp().length };
  try {
    const text = await resurrect(resolve(root, 'fixtures', f));
    const failed = text.includes('Decode failed');
    const newErr = appErrors().slice(before.err), newCsp = appCsp().slice(before.csp);
    record(`decode ${f}`, !failed && newErr.length === 0 && newCsp.length === 0, failed ? 'decode failed' : newErr[0]?.text ?? newCsp[0]?.blockedURL ?? '');
    await backToDrop();
  } catch (e) {
    record(`decode ${f}`, false, e.message);
    await send('Page.navigate', { url: `${ORIGIN}/` }, page);
    await sleep(1500);
    for (let i = 0; i < 10; i++) { if (await clickButton('Begin')) break; await clickButton('Next'); await sleep(100); }
  }
}

/** Clicks a button with trusted mouse input (a script click carries no user activation). */
async function clickButtonTrusted(text) {
  // The viewer's reveal (a clip-path wipe) is not hit-testable until it ends, for people too.
  await evaluate('Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))).then(() => true)');
  const at = await evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
    if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!at) return false;
  await clickAt(at.x, at.y);
  return true;
}

/**
 * Resurrects a SWF and starts the sandboxed player with one trusted click; returns the frame rect and
 * whether Ruffle still showed its own play button (it should not: one click is enough).
 */
async function playSwf(absPath) {
  await resurrect(absPath);
  await waitFor(() => clickButtonTrusted('Click to reanimate'), 5000, 'reanimate button');
  const fr = await waitFor(() => frameRect(), 5000, 'sandbox iframe');
  await waitFor(() => sandboxEval("!!document.querySelector('ruffle-player')"), 15000, 'ruffle player in sandbox');
  await waitFor(async () => /The player started|could not start|could not play/.test(await textOnPage()), 25000, 'sandbox status');
  await sleep(1000);
  const secondPlayButton = await pressPlayIfShown();
  return { ...fr, secondPlayButton };
}

/** Waits for the next finished download after `from` and returns it with its bytes. */
async function nextDownload(from, label) {
  const d = await waitFor(() => events.downloads.slice(from).find((x) => x.state === 'completed' || x.state === 'canceled'), 10000, label);
  const file = join(downloadDir, d.guid);
  return { ...d, bytes: d.state === 'completed' && existsSync(file) ? readFileSync(file) : null };
}

// Ruffle's own error panel lives in the player's shadow root.
const sandboxPlayerState = () => sandboxEval(`(() => { const p = document.querySelector('ruffle-player');
  const sr = p && p.shadowRoot; return { player: !!p, readyState: p ? p.readyState : null,
  panic: !!(sr && sr.querySelector('#panic')), panicText: (sr && sr.querySelector('#panic') ? sr.querySelector('#panic').innerText : '').slice(0, 160) }; })()`);
const viewerAlert = () => evaluate("[...document.querySelectorAll('[aria-label=\"Revenant viewer\"] [role=alert]')].map((e) => e.innerText.trim()).filter(Boolean).join(' | ')");
const viewerStatus = () => evaluate("[...document.querySelectorAll('[aria-label=\"Revenant viewer\"] [role=status]')].map((e) => e.innerText.trim()).filter(Boolean).join(' | ')");

// 1a. Archaeologist note: nothing is sent before consent; afterwards one same-origin POST with
// metadata only; with the service off the static note stays and the UI says the AI note is unavailable.
try {
  const sentBefore = events.network.filter((n) => String(n.url).includes('/api/note')).length;
  const pcx = resolve(root, 'fixtures/images/bones-8bit.pcx');
  const sha = (await import('node:crypto')).createHash('sha256').update(readFileSync(pcx)).digest('hex');
  await resurrect(pcx);
  const staticShown = (await evaluate("document.querySelector('[aria-label=\"Archaeologist note\"]')?.innerText ?? ''")).includes('PCX and TGA');
  const disabledBeforeConsent = await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Ask for an AI note'))?.disabled === true");
  await evaluate("document.querySelector('[aria-label=\"Archaeologist note\"] input[type=checkbox]').click()");
  await waitFor(() => clickButton('Ask for an AI note'), 5000, 'Ask for an AI note');
  await waitFor(async () => (await textOnPage()).includes('AI note is unavailable'), 15000, 'note fallback');
  const posts = events.network.filter((n) => String(n.url).includes('/api/note'));
  const body = String(posts[posts.length - 1]?.postData ?? '');
  const metadataOnly = body.includes('"formatId":"pcx"') && !body.includes('bones') && !body.includes(sha);
  const served = serverLog.filter((l) => l.includes('POST /api/note') && l.includes('status=503')).length;
  record('note: nothing sent before consent', sentBefore === 0 && disabledBeforeConsent, { sentBefore, disabledBeforeConsent });
  record('note: one metadata-only POST after consent, fallback when off', posts.length === 1 && metadataOnly && served === 1 && staticShown, { posts: posts.length, served, metadataOnly, body: body.slice(0, 120) });
  await backToDrop();
} catch (e) { record('note', false, e.message); }

// 1a2. Morgue limit: with 60 older records seeded into the real IndexedDB, one more resurrection
// leaves exactly 50, the new one among them and the oldest gone.
try {
  await evaluate(`new Promise((res, rej) => { const r = indexedDB.open('revenant-morgue');
    r.onsuccess = () => { const tx = r.result.transaction('entries', 'readwrite'); const st = tx.objectStore('entries');
      for (let i = 0; i < 60; i++) st.put({ id: 'seed-' + i, name: 'seed-' + i + '.bin', size: 1, sha256: '0'.repeat(64), formatId: 'pcx', timestamp: 1000 + i });
      tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); };
    r.onerror = () => rej(r.error); })`);
  await resurrect(resolve(root, 'fixtures/images/bones-4bit.pcx'));
  await backToDrop();
  const ids = await evaluate(`new Promise((res) => { const r = indexedDB.open('revenant-morgue');
    r.onsuccess = () => { const q = r.result.transaction('entries', 'readonly').objectStore('entries').getAll();
      q.onsuccess = () => res(q.result.map((e) => e.name)); }; })`);
  const header = await evaluate("[...document.querySelectorAll('button')].find((x) => x.textContent.startsWith('Morgue · '))?.textContent ?? ''");
  record('morgue prunes to the newest 50 in IndexedDB', ids.length === 50 && ids.includes('bones-4bit.pcx') && !ids.includes('seed-0.bin') && header === 'Morgue · 50', { stored: ids.length, header, hasNew: ids.includes('bones-4bit.pcx'), oldestGone: !ids.includes('seed-0.bin') });
} catch (e) { record('morgue prunes to 50', false, e.message); await recover(); }

// 1b. Morgue: resurrections are listed (metadata only, real IndexedDB) and Clear empties it.
try {
  // The drop page lists the newest five; the header's Morgue drawer lists them all.
  await waitFor(() => evaluate("(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.startsWith('Morgue · ')); if (!b) return false; b.click(); return true; })()"), 5000, 'Morgue button');
  await waitFor(() => evaluate("!!document.querySelector('[role=dialog][aria-label=Morgue]')"), 5000, 'Morgue drawer');
  const listed = await evaluate("document.querySelector('[role=dialog][aria-label=Morgue]')?.innerText ?? ''");
  const stored = await evaluate(`new Promise((res) => { const r = indexedDB.open('revenant-morgue');
    r.onsuccess = () => { const tx = r.result.transaction('entries', 'readonly'); const q = tx.objectStore('entries').getAll();
      q.onsuccess = () => res(q.result.map((e) => Object.keys(e).sort().join(','))); q.onerror = () => res(['error']); };
    r.onerror = () => res(['open-error']); })`).catch((e) => [`eval-error ${e.message}`]);
  const keysOk = stored.length > 0 && stored.every((k) => k === 'formatId,id,name,sha256,size,timestamp');
  record('morgue lists resurrections (metadata only)', listed.includes('bbs-art.ans') && keysOk, { entries: stored.length, keys: stored[0] });
  await waitFor(() => clickButton('Clear the Morgue'), 5000, 'Clear the Morgue');
  await waitFor(async () => (await evaluate("document.querySelector('[role=dialog][aria-label=Morgue]')?.innerText ?? ''")).includes('No dead files exhumed yet'), 5000, 'empty morgue');
  await waitFor(() => evaluate("(() => { const b = document.querySelector('[aria-label=\"Close the Morgue\"]'); if (!b) return false; b.click(); return true; })()"), 5000, 'close Morgue');
  const pageList = await evaluate("document.querySelector('aside[aria-label=Morgue]')?.innerText ?? ''");
  record('morgue Clear empties it', pageList.includes('No dead files exhumed yet'));
} catch (e) { record('morgue', false, e.message); }

// 2a. Intact SWFs boot Ruffle in the sandbox: a ruffle-player exists, it reached readyState Loaded,
// Ruffle shows no "Something went wrong" panel, and the app shows the sandbox notice (and no alert).
for (const f of ['flash/hello-fws.swf', 'flash/hello-cws.swf']) {
  try {
    const { secondPlayButton } = await playSwf(resolve(root, 'fixtures', f));
    record(`one click plays ${f} (no second Ruffle play button)`, !secondPlayButton);
    await sleep(1000);
    const state = await sandboxPlayerState();
    const status = await viewerStatus();
    const alert = await viewerAlert();
    const ok = state.player && state.readyState === 2 && !state.panic && status.startsWith('The player started') && alert === '';
    record(`ruffle boots for ${f}`, ok, { ...state, status: status.slice(0, 40), alert: alert.slice(0, 80) });
    await backToDrop();
  } catch (e) { record(`ruffle boots for ${f}`, false, e.message); await recover(); }
}

// 2b. A corrupt CWS never starts the player, says why, and still exports the original and the report.
try {
  const corrupt = resolve(root, 'fixtures/flash/corrupt-cws.swf');
  const framesBefore = events.network.filter((n) => String(n.url).includes('/sandbox/flash.html')).length;
  await resurrect(corrupt);
  await sleep(500);
  const alert = await viewerAlert();
  const noPlayer = await evaluate(`!document.querySelector('iframe') && !document.querySelector('ruffle-player') &&
    ![...document.querySelectorAll('button')].some((b) => b.textContent.includes('reanimate'))`);
  const framesAfter = events.network.filter((n) => String(n.url).includes('/sandbox/flash.html')).length;
  const status = await viewerStatus();
  record('corrupt SWF: message shown, player never mounted', alert.includes('the compressed body is corrupt, so this movie cannot be played') && noPlayer && framesAfter === framesBefore && !status.includes('sandboxed frame'), { alert: alert.slice(0, 90), noPlayer, sandboxLoads: framesAfter - framesBefore });

  let from = events.downloads.length;
  await waitFor(() => clickButton('Original SWF'), 5000, 'Original SWF button');
  const swf = await nextDownload(from, 'Original SWF download');
  record('corrupt SWF: Original SWF still downloads byte-for-byte', swf.state === 'completed' && !!swf.bytes && swf.bytes.equals(readFileSync(corrupt)) && swf.name === 'corrupt-cws.swf', { state: swf.state, name: swf.name, bytes: swf.bytes?.length });

  from = events.downloads.length;
  await waitFor(() => clickButton('Preservation report · JSON'), 5000, 'report button');
  const report = await nextDownload(from, 'report download');
  let reportOk = false;
  try {
    const json = JSON.parse(report.bytes.toString('utf8'));
    reportOk = JSON.stringify(json).includes('compressed SWF body is corrupt') && JSON.stringify(json).includes('partial');
  } catch { /* not JSON */ }
  record('corrupt SWF: preservation report downloads with the loss and partial fidelity', report.state === 'completed' && reportOk, { state: report.state, name: report.name });
  await backToDrop();
} catch (e) { record('corrupt SWF', false, e.message); await recover(); }

// 2c. Flash renders inside the sandbox: purple-stage.swf fills its stage with #8020C0.
try {
  const fr = await playSwf(resolve(root, 'fixtures/flash/purple-stage.swf'));
  await sleep(1500);
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: fr.x, y: fr.y, width: fr.width, height: fr.height, scale: 1 } }, page);
  const img = decodePng(Buffer.from(shot.data, 'base64'));
  let purple = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * img.channels;
    if (Math.abs(img.data[o] - 0x80) <= 8 && Math.abs(img.data[o + 1] - 0x20) <= 8 && Math.abs(img.data[o + 2] - 0xc0) <= 8) purple++;
  }
  const status = await viewerStatus();
  record('flash renders in sandbox', purple > 10000 && fr.sandbox === 'allow-scripts', { purplePixels: purple, of: img.width * img.height, sandbox: fr.sandbox, started: status.startsWith('The player started') });
  const inPage = await evaluate("!!document.querySelector('script[src*=\"ruffle\"]') || !!document.querySelector('ruffle-player')");
  record('Ruffle never loads in the app document', !inPage);
  await backToDrop();
} catch (e) { record('flash renders in sandbox', false, e.message); await recover(); }

// 3. AVM1 probes: network, _top navigation and _blank popup must all fail.
for (const probe of ['net-01', 'nav-01', 'pop-01']) {
  const file = resolve(root, `spike/ruffle-isolation/fixtures/probes/${probe}.swf`);
  if (!existsSync(file)) { record(`probe ${probe}`, false, 'fixture missing'); continue; }
  const logFrom = serverLog.length, cspFrom = events.csp.length, targetsFrom = events.targets.length;
  try {
    await playSwf(file);
    await sleep(4000);
    const arrivals = serverLog.slice(logFrom).filter((l) => l.includes('/probe/'));
    const topUrl = await evaluate('location.href');
    const newPages = events.targets.slice(targetsFrom).filter((t) => t.type === 'page');
    const csp = events.csp.slice(cspFrom).map((c) => `${c.directive} ${c.blockedURL}`);
    const ok = arrivals.length === 0 && topUrl === `${ORIGIN}/` && newPages.length === 0;
    record(`probe ${probe}`, ok, { serverArrivals: arrivals.length, topUrl, newPages: newPages.length, csp });
    await backToDrop();
  } catch (e) { record(`probe ${probe}`, false, e.message); await recover(); }
}

// 4. The app document itself made no cross-origin requests and logged no CSP violations.
const foreign = events.network.filter((n) => n.url && !n.url.startsWith(ORIGIN) && !n.url.startsWith('blob:') && !n.url.startsWith('data:') && n.url !== 'about:blank');
record('no requests to other hosts', foreign.length === 0, foreign.slice(0, 5).map((n) => n.url));
record('no CSP violations in the app document', appCsp().length === 0, appCsp().slice(0, 5));
record('no console errors in the app document', appErrors().length === 0, appErrors().slice(0, 5).map((e) => e.text));
// Every session, sandbox frames included: a CORS or wasm failure means Ruffle could not start.
const wasmErrors = events.console.filter((c) => /^(error|exception|console-error)$/.test(c.level) && /cors|wasm/i.test(c.text));
record('no console errors about CORS or wasm (app and sandbox)', wasmErrors.length === 0, wasmErrors.slice(0, 5).map((e) => `${e.where}: ${e.text}`));

// ── Output and cleanup ────────────────────────────────────────────────────────
clearTimeout(deadline);
const failed = results.filter((r) => !r.ok);
writeFileSync(resolve(root, 'dist/e2e-results.json'), JSON.stringify({
  date: now(), browser: browserVersion.product, results, events, serverLog,
}, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed on ${browserVersion.product}; evidence in dist/e2e-results.json`);
await shutdown(failed.length > 0 ? 1 : 0);
