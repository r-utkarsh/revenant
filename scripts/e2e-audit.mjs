// ── Audit helpers (accessibility, motion, probes) ─────────────────────────────
// Kept in a separate module so e2e-browser.mjs stays readable; it gets the driver primitives injected.

/** In-page script: WCAG 2.x contrast of every visible text element against its composited background. */
export const CONTRAST_SCRIPT = `(() => {
  const parse = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null;
    const p = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  function background(el) {
    const chain = []; let uncertain = '';
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none' && !uncertain) uncertain = 'background image/gradient';
      if (parseFloat(s.opacity) < 1 && !uncertain) uncertain = 'ancestor opacity ' + s.opacity;
      const c = parse(s.backgroundColor); if (c && c.a > 0) chain.push(c); if (c && c.a >= 1) break;
    }
    let bg = { r: 7, g: 8, b: 10, a: 1 }; // --bg under everything
    for (const c of chain.reverse()) bg = over(c, bg);
    return { bg, uncertain };
  }
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[aria-hidden=true], svg, canvas, iframe, ruffle-player')) continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    if (!own) continue;
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (s.visibility === 'hidden' || s.display === 'none' || r.width < 2 || r.height < 2) continue;
    if (s.position === 'absolute' && s.clip === 'rect(0px, 0px, 0px, 0px)') continue; // sr-only
    if (el.closest('[hidden]')) continue;
    const fg0 = parse(s.color); if (!fg0) continue;
    const { bg, uncertain } = background(el);
    const fg = over(fg0, bg);
    const size = parseFloat(s.fontSize), weight = parseInt(s.fontWeight, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const disabled = !!el.closest('button:disabled, [aria-disabled=true]');
    const need = large ? 3 : 4.5;
    const key = hex(fg) + hex(bg) + size + disabled;
    const value = Math.round(ratio(fg, bg) * 100) / 100;
    const item = { text: own.slice(0, 40), ratio: value, need, fg: hex(fg), bg: hex(bg), size, uncertain, disabled };
    if (!seen.has(key) || value < need) { seen.add(key); out.push(item); }
  }
  return out;
})()`;

/** In-page script: what has focus now, and whether a focus indicator is drawn. */
export const FOCUS_SCRIPT = `(() => { const el = document.activeElement; if (!el || el === document.body || el === document.documentElement) return null;
  const s = getComputedStyle(el); const r = el.getBoundingClientRect();
  const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
  const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 48);
  return { name, tag: el.tagName, ring, inDialog: !!el.closest('[role=dialog]'), visible: r.width > 0 && r.height > 0,
  pressed: el.getAttribute('aria-pressed'), group: el.closest('[role=group]')?.getAttribute('aria-label') ?? null }; })()`;

/** In-page script: names of every visible control a keyboard user should reach. */
export const CONTROLS_SCRIPT = `(() => [...document.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]):not([tabindex="-1"]), select, textarea, [tabindex]:not([tabindex="-1"])')]
  .filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden]'); })
  .map((el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 48)))()`;

const KEY_CODES = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

export function makeAudit({ send, evaluate, page, sleep }) {
  async function pressKey(key, shift = false) {
    const base = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: KEY_CODES[key], nativeVirtualKeyCode: KEY_CODES[key], modifiers: shift ? 8 : 0 };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }, page);
    if (key === 'Enter' || key === ' ') await send('Input.dispatchKeyEvent', { type: 'char', text: key === 'Enter' ? '\r' : ' ', ...base }, page);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, page);
    await sleep(40);
  }

  /** Tabs from the top of the page until focus comes back round (or `limit`); returns the stops. */
  async function tabWalk(limit = 60) {
    await evaluate('(document.activeElement && document.activeElement.blur(), window.scrollTo(0, 0), true)');
    const stops = [];
    for (let i = 0; i < limit; i += 1) {
      await pressKey('Tab');
      const f = await evaluate(FOCUS_SCRIPT);
      if (!f) continue;
      if (stops.length > 0 && f.name === stops[0].name && f.tag === stops[0].tag) break;
      stops.push(f);
    }
    return stops;
  }

  /** Tab-walks the page; every visible control must be reached and draw a focus indicator. */
  async function keyboardAudit() {
    const controls = await evaluate(CONTROLS_SCRIPT);
    const stops = await tabWalk(controls.length * 2 + 6);
    const reached = new Set(stops.map((s) => s.name));
    return {
      stops: stops.length,
      unreachable: controls.filter((c) => !reached.has(c)),
      noRing: stops.filter((s) => !s.ring).map((s) => `${s.tag} ${s.name}`),
      order: stops.map((s) => s.name),
    };
  }

  /** Moves focus forward until `match(focus)` is true. */
  async function focusWhere(match, limit = 60) {
    await evaluate('(document.activeElement && document.activeElement.blur(), true)');
    for (let i = 0; i < limit; i += 1) {
      await pressKey('Tab');
      const f = await evaluate(FOCUS_SCRIPT);
      if (f && match(f)) return f;
    }
    return null;
  }

  async function contrastAudit() {
    const items = await evaluate(CONTRAST_SCRIPT);
    return {
      measured: items.length,
      failing: items.filter((i) => !i.disabled && !i.uncertain && i.ratio < i.need),
      uncertain: items.filter((i) => i.uncertain && i.ratio < i.need),
      lowest: [...items].filter((i) => !i.disabled).sort((a, b) => a.ratio - b.ratio).slice(0, 3),
    };
  }

  return { pressKey, tabWalk, keyboardAudit, focusWhere, contrastAudit };
}
