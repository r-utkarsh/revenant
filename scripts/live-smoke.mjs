#!/usr/bin/env node
// Dev tool: smoke test of a DEPLOYED Revenant in headless Chrome (Node 22+, loopback DevTools only).
//
//   node scripts/live-smoke.mjs https://your-app.vercel.app      (CHROME_PATH overrides the Chrome location)
//
// Read-only against the site: it loads the page, drops local fixture files into the file input (they never
// leave this machine), and checks that decode works and Ruffle plays inside the sandbox under the real headers.
// It makes no POSTs. The full local suite is scripts/e2e-browser.mjs; this is the short "is production alive" check.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const base = process.argv[2]?.replace(/\/$/, '');
if (!base || !/^https:\/\/[a-z0-9.-]+$/.test(base)) { console.error('usage: node scripts/live-smoke.mjs https://host'); process.exit(2); }
if (typeof WebSocket !== 'function') { console.error('live-smoke: needs Node 22+ (built-in WebSocket)'); process.exit(1); }
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'revenant-live-'));
const chrome = spawn(chromePath, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--no-pings', '--force-device-scale-factor=1', '--window-size=1280,1000',
  '--autoplay-policy=document-user-activation-required', 'about:blank'], { stdio: 'ignore' });
let ws = null;
async function shutdown(code) {
  try { ws?.send(JSON.stringify({ id: 999999, method: 'Browser.close', params: {} })); } catch { /* closed */ }
  await sleep(600);
  try { ws?.close(); } catch { /* closed */ }
  if (process.platform === 'win32' && chrome.pid) await new Promise((r) => spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', r).on('error', r));
  else try { chrome.kill('SIGKILL'); } catch { /* gone */ }
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* best effort */ }
  process.exit(code);
}
const deadline = setTimeout(() => { console.log('FAIL  live smoke exceeded 4 minutes'); void shutdown(1); }, 4 * 60 * 1000);

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(100);
  const f = join(profile, 'DevToolsActivePort');
  if (existsSync(f)) { const [p, path] = readFileSync(f, 'utf8').split(/\r?\n/); if (p && path) wsUrl = `ws://127.0.0.1:${p}${path}`; }
}
if (!wsUrl) { console.error('Chrome DevTools endpoint did not appear'); await shutdown(1); }
ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let nextId = 0;
const pending = new Map();
const handlers = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); clearTimeout(p.t); if (m.error) p.rej(new Error(`${p.method}: ${m.error.message}`)); else p.res(m.result); }
  else for (const h of handlers) h(m);
});
const send = (method, params = {}, sessionId) => {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((res, rej) => { const t = setTimeout(() => { pending.delete(id); rej(new Error(`${method} timed out`)); }, 20000); pending.set(id, { res, rej, method, t }); });
};

const issues = { console: [], csp: [], failed: [] };
const contexts = new Map();
const sessions = new Map();
handlers.push((m) => {
  const p = m.params || {};
  const where = sessions.get(m.sessionId) ?? 'browser';
  if (m.method === 'Target.attachedToTarget') { sessions.set(p.sessionId, `${p.targetInfo.type}:${p.targetInfo.url}`); void setup(p.sessionId); }
  else if (m.method === 'Runtime.executionContextCreated') contexts.set(`${m.sessionId}|${p.context.id}`, { sid: m.sessionId, id: p.context.id, isDefault: !!p.context.auxData?.isDefault });
  else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(`${m.sessionId}|${p.executionContextId}`);
  else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') issues.console.push({ where, text: p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300) });
  else if (m.method === 'Runtime.exceptionThrown') issues.console.push({ where, text: String(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text).slice(0, 300) });
  else if (m.method === 'Log.entryAdded' && p.entry.level === 'error') issues.console.push({ where, text: String(p.entry.text).slice(0, 300), url: p.entry.url });
  else if (m.method === 'Network.loadingFailed' && !p.canceled) issues.failed.push({ where, error: p.errorText, blocked: p.blockedReason });
  else if (m.method === 'Audits.issueAdded' && p.issue.code === 'ContentSecurityPolicyIssue') {
    const d = p.issue.details.contentSecurityPolicyIssueDetails;
    issues.csp.push({ where, directive: d.violatedDirective, blocked: d.blockedURL });
  }
});
async function setup(sid) {
  await Promise.all([send('Runtime.enable', {}, sid), send('Network.enable', {}, sid), send('Log.enable', {}, sid), send('Audits.enable', {}, sid).catch(() => {}), send('Page.enable', {}, sid).catch(() => {})]).catch(() => {});
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sid).catch(() => {});
}
await send('Target.setDiscoverTargets', { discover: true });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: page } = await send('Target.attachToTarget', { targetId, flatten: true });
sessions.set(page, 'page:top');
await setup(page);
await send('DOM.enable', {}, page);

async function evaluate(expression, sid = page, contextId) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...(contextId ? { contextId } : {}) }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function sandboxEval(expression) {
  for (const c of [...contexts.values()].reverse()) {
    if (!c.isDefault) continue;
    try { if ((await evaluate('location.pathname', c.sid, c.id)) === '/sandbox/flash.html') return await evaluate(expression, c.sid, c.id); } catch { /* stale */ }
  }
  throw new Error('sandbox frame context not found');
}
async function waitFor(fn, ms, label) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(150); }
  throw new Error(`timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}
const clickButton = (text) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
const textOnPage = () => evaluate('document.body.innerText');
async function clickAt(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, page);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, page);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, page);
}
const settle = () => evaluate('Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))).then(() => true)');
async function trustedClick(text) {
  await settle();
  const at = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
    if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!at) return false;
  await clickAt(at.x, at.y);
  return true;
}
function decodePng(buf) {
  let off = 8, width = 0, height = 0, channels = 4; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') idat.push(body);
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)); const stride = width * channels; const out = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0, b = y > 0 ? out[(y - 1) * stride + x] : 0, c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

const results = [];
const record = (name, ok, detail) => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`); };

async function drop(file) {
  const { root: doc } = await send('DOM.getDocument', { depth: 1 }, page);
  const { nodeId } = await send('DOM.querySelector', { nodeId: doc.nodeId, selector: 'input[type=file]' }, page);
  await send('DOM.setFileInputFiles', { nodeId, files: [resolve(root, 'fixtures', file)] }, page);
}
async function resurrect(file) {
  await drop(file);
  await waitFor(() => evaluate("!!document.querySelector('main[aria-label=Autopsy]')"), 15000, 'autopsy');
  if (!(await clickButton('Resurrect'))) {
    await evaluate("document.querySelector('main[aria-label=Autopsy] input[type=radio]')?.click()");
    await waitFor(() => evaluate("(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Resurrect as /.test(x.textContent.trim()) && !x.disabled); if (!b) return false; b.click(); return true; })()"), 5000, 'Resurrect as');
  }
  await waitFor(() => evaluate("!!document.querySelector('[aria-label=\"Revenant viewer\"], [aria-label=\"Decode failed\"]')"), 20000, 'viewer');
  return textOnPage();
}
const backToDrop = async () => { await waitFor(() => clickButton('Exhume another'), 5000, 'Exhume another'); await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone'); };

try {
  await send('Page.navigate', { url: `${base}/` }, page);
  await waitFor(() => evaluate("document.readyState === 'complete' && !!document.querySelector('button')"), 20000, 'app load');
  record('app loads and shows the welcome screen', (await textOnPage()).includes('Drop a dead file'));
  for (let i = 0; i < 10; i++) { if (await clickButton('Begin')) break; await clickButton('Next'); await sleep(100); }
  await waitFor(() => evaluate("!!document.querySelector('input[type=file]')"), 5000, 'drop zone');

  for (const f of ['ansi/bbs-art.ans', 'spreadsheet/vendors.dbf', 'images/bones-8bit.pcx', 'tracker/jingle.mod']) {
    try {
      const text = await resurrect(f);
      record(`decode ${f} through the worker`, !text.includes('Decode failed'));
      await backToDrop();
    } catch (e) { record(`decode ${f}`, false, e.message); await send('Page.navigate', { url: `${base}/` }, page); await sleep(1500); for (let i = 0; i < 10; i++) { if (await clickButton('Begin')) break; await clickButton('Next'); await sleep(100); } }
  }

  // Flash: one trusted click, Ruffle in the sandbox frame under the real headers, purple stage rendered.
  await resurrect('flash/purple-stage.swf');
  await waitFor(() => trustedClick('Click to reanimate'), 5000, 'reanimate button');
  const fr = await waitFor(() => evaluate(`(() => { const f = document.querySelector('iframe[sandbox]'); if (!f) return null; f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, sandbox: f.getAttribute('sandbox') }; })()`), 5000, 'sandbox iframe');
  await waitFor(() => sandboxEval("!!document.querySelector('ruffle-player')"), 20000, 'ruffle player');
  await waitFor(async () => /The player started|could not start|could not play/.test(await textOnPage()), 30000, 'player status');
  await sleep(1500);
  const status = await evaluate("[...document.querySelectorAll('[aria-label=\"Revenant viewer\"] [role=status]')].map((e) => e.innerText.trim()).filter(Boolean).join(' | ')");
  const state = await sandboxEval(`(() => { const p = document.querySelector('ruffle-player'); const sr = p && p.shadowRoot;
    return { readyState: p?.readyState, panic: !!(sr && sr.querySelector('#panic')), playButton: !!(sr && sr.querySelector('#play-button') && getComputedStyle(sr.querySelector('#play-button')).display !== 'none') }; })()`);
  record('flash: player started in the sandbox with one click (no second play button)', status.startsWith('The player started') && state.readyState === 2 && !state.panic && !state.playButton, { status: status.slice(0, 30), ...state, sandbox: fr.sandbox });
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: fr.x, y: fr.y, width: fr.width, height: fr.height, scale: 1 } }, page);
  const img = decodePng(Buffer.from(shot.data, 'base64'));
  let purple = 0;
  for (let i = 0; i < img.width * img.height; i++) { const o = i * img.channels; if (Math.abs(img.data[o] - 0x80) <= 8 && Math.abs(img.data[o + 1] - 0x20) <= 8 && Math.abs(img.data[o + 2] - 0xc0) <= 8) purple++; }
  record('flash: purple-stage.swf renders its purple stage', purple > 10000, { purplePixels: purple, of: img.width * img.height });

  const foreign = issues.failed.filter((f) => !/ERR_ABORTED/.test(f.error ?? ''));
  const appCsp = issues.csp.filter((c) => c.where === 'page:top');
  const errs = issues.console.filter((c) => !/\/api\/note/.test(c.url ?? ''));
  record('no CSP violations in the app document', appCsp.length === 0, appCsp.slice(0, 4));
  record('no failed network requests', foreign.length === 0, foreign.slice(0, 4));
  record('no console errors (app and sandbox)', errs.length === 0, errs.slice(0, 4));
} catch (e) { record('live smoke', false, e.message); }

clearTimeout(deadline);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} live smoke checks passed on ${base}`);
await shutdown(failed.length ? 1 : 0);
