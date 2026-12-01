(() => {
  "use strict";
  const CHANNEL = "revenant-ruffle-harness-v1";
  const MAX_BYTES = 32768;
  const expectedParentOrigin = (() => {
    try { return new URL(document.referrer).origin; } catch { return ""; }
  })();
  const FIXTURES = new Set(["/fixtures/hello-fws.swf", "/fixtures/hello-cws.swf", "/baseline/static-shape.swf"]);
  const SECURITY_PROBES = {
    "net-01": "/probes/net-01.swf",
    "nav-01": "/probes/nav-01.swf",
    "pop-01": "/probes/pop-01.swf",
  };
  const CSP_CASES = new Set(["denied", "query", "normalize", "trailing", "redirect"]);
  const BASELINE_SWF = "/baseline/static-shape.swf";
  const EXPECTED_PNG = "/baseline/static-shape.expected.png";
  const BASELINE_WIDTH = 160;
  const BASELINE_HEIGHT = 120;
  let baselineLoaded = false;
  const variants = {
    standard: "/ruffle/ruffle_web_bg.QDRSAAAZ.wasm",
    mvp: "/ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm",
  };
  const requestedConfig = {
    allowScriptAccess: false,
    allowNetworking: "internal",
    openUrlMode: "deny",
    maxExecutionDuration: 15,
  };
  const status = document.querySelector("#player-status");
  const configView = document.querySelector("#loaded-config");
  const log = document.querySelector("#player-log");
  const host = document.querySelector("#player-host");
  let player;

  function report(text) {
    const safeText = String(text).slice(0, 4000);
    log.textContent = `${new Date().toLocaleTimeString()} ${safeText}\n` + log.textContent.slice(0, 12000);
    const message = { channel: CHANNEL, type: "report", id: Date.now(), text: safeText };
    if (new TextEncoder().encode(JSON.stringify(message)).byteLength <= MAX_BYTES) parent.postMessage(message, "*");
  }
  function displayConfig(label) {
    const loaded = player?.loadedConfig;
    configView.textContent = loaded
      ? `${label}\n${JSON.stringify(loaded, null, 2)}`
      : `Requested per-load settings (loadedConfig is not available yet):\n${JSON.stringify(requestedConfig, null, 2)}`;
    configView.closest("details").open = true;
  }
  function valid(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    if (new TextEncoder().encode(JSON.stringify(data)).byteLength > MAX_BYTES) return false;
    if (data.channel !== CHANNEL || !Number.isSafeInteger(data.id)) return false;
    if (data.type === "load") return Object.keys(data).every(k => ["channel", "type", "id", "path"].includes(k)) && FIXTURES.has(data.path);
    if (data.type === "probe") return Object.keys(data).every(k => ["channel", "type", "id", "name"].includes(k)) && data.name === "loader";
    if (data.type === "security-probe") return Object.keys(data).every(k => ["channel", "type", "id", "name"].includes(k)) && Object.hasOwn(SECURITY_PROBES, data.name);
    if (data.type === "csp-case") return Object.keys(data).every(k => ["channel", "type", "id", "name"].includes(k)) && (data.name === "net01" || CSP_CASES.has(data.name));
    if (data.type === "wasm-preflight") return Object.keys(data).every(k => ["channel", "type", "id", "variant"].includes(k)) && Object.hasOwn(variants, data.variant);
    if (data.type === "static-baseline-load" || data.type === "static-baseline-compare") return Object.keys(data).every(k => ["channel", "type", "id"].includes(k));
    return false;
  }
  async function initialize() {
    if (!window.RufflePlayer?.newest) throw new Error("Ruffle API did not initialize.");
    const api = window.RufflePlayer.newest();
    player = api.createPlayer();
    host.replaceChildren(player);
    displayConfig("Requested per-load settings; not yet confirmed by Ruffle loadedConfig.");
    report(`Ruffle ${api.version} initialized; waiting for an explicit load command.`);
  }
  function setBaselineDimensions(enabled) {
    if (enabled) {
      const cssScale = window.devicePixelRatio || 1;
      player.style.width = `${BASELINE_WIDTH / cssScale}px`;
      player.style.height = `${BASELINE_HEIGHT / cssScale}px`;
      player.style.minWidth = `${BASELINE_WIDTH / cssScale}px`;
      player.style.minHeight = `${BASELINE_HEIGHT / cssScale}px`;
      player.classList.add("static-baseline-player");
    } else {
      for (const property of ["width", "height", "min-width", "min-height"]) player.style.removeProperty(property);
      player.classList.remove("static-baseline-player");
    }
  }
  async function loadSwf(path) {
    baselineLoaded = false;
    setBaselineDimensions(false);
    status.textContent = `Loading ${path}`;
    try {
      await player.load({ url: path, ...requestedConfig });
      const loaded = player.loadedConfig;
      displayConfig("Ruffle loadedConfig after load attempt:");
      const verified = loaded && loaded.allowScriptAccess === false && loaded.allowNetworking === "internal" && loaded.openUrlMode === "deny" && loaded.maxExecutionDuration === 15;
      status.textContent = verified ? "SWF load() resolved; rendered output is not verified. Explicit settings are present in loadedConfig." : "Load returned, but loadedConfig differs from requested security settings.";
      report(status.textContent);
    } catch (error) {
      displayConfig("Ruffle loadedConfig after failed load attempt:");
      status.textContent = "Ruffle initialization/playback error; inspect report and DevTools.";
      report(`SWF load error: ${error?.stack || error}`);
    }
  }
  async function loadSecurityProbe(name) {
    baselineLoaded = false;
    setBaselineDimensions(false);
    const path = SECURITY_PROBES[name];
    status.textContent = `Loading AVM1 ${name.toUpperCase()} probe.`;
    try {
      await player.load({ url: path, ...requestedConfig });
      displayConfig(`Ruffle loadedConfig after ${name.toUpperCase()} load:`);
      const expected = `${name.toUpperCase()}:`;
      player.traceObserver = value => {
        const trace = String(value).slice(0, 120);
        if (/^(NET-01|NAV-01|POP-01):(before|after)$/.test(trace) && trace.startsWith(expected)) {
          report(`AVM1 TRACE MARKER observed: ${trace}. This shows execution reached the marker; it is not a browser-permission result.`);
        }
      };
      status.textContent = `${name.toUpperCase()} SWF load() resolved; playback/action execution is not yet verified. Click Ruffle's play overlay inside the frame if shown.`;
      report(`SECURITY PROBE ${name.toUpperCase()} loaded. requestedConfig=${JSON.stringify(requestedConfig)}; loadedConfig=${JSON.stringify(player.loadedConfig)}. Click the in-frame play overlay if shown. Observe before/after AVM1 trace markers, browser behavior, and server request logs for 15 seconds. A timeout without an after marker or independent attempt evidence is inconclusive.`);
    } catch (error) {
      displayConfig(`Ruffle loadedConfig after failed ${name.toUpperCase()} load:`);
      report(`SECURITY PROBE ${name.toUpperCase()} load error: ${error?.stack || error}`);
    }
  }
  async function loadCspNetProbe() {
    baselineLoaded = false;
    setBaselineDimensions(false);
    status.textContent = "Loading the path-allowlist NET-01 fixture with a per-server token.";
    try {
      await player.load({ url: "/csp/net-01.swf", ...requestedConfig });
      displayConfig("Ruffle loadedConfig after path-allowlist NET-01 load:");
      player.traceObserver = value => {
        const trace = String(value).slice(0, 120);
        if (/^NET-01:(before|after)$/.test(trace)) report(`AVM1 TRACE MARKER observed: ${trace}. This shows runtime progress, not whether the browser permitted the request.`);
      };
      status.textContent = "Path-allowlist NET-01 SWF loaded; its action must execute before the observation is meaningful.";
      report(`SECURITY PROBE NET-01 loaded. Fixture route=/csp/net-01.swf; token is unique for this server process. Click the in-frame play overlay if shown; inspect NET-01 before/after markers, browser Network/Console, and server logs for 15 seconds.`);
    } catch (error) {
      displayConfig("Ruffle loadedConfig after failed path-allowlist NET-01 load:");
      report(`Path-allowlist NET-01 load error: ${error?.stack || error}`);
    }
  }
  async function runCspCase(name) {
    const urls = {
      denied: "/probe/csp-denied?token=denied",
      query: "/csp/net-01.swf?case=query",
      normalize: "/csp/../probe/csp-normalized?token=normalized",
      trailing: "/csp/net-01.swf/?case=trailing",
      redirect: "/csp/redirect?token=redirect-check",
    };
    const rawUrl = urls[name];
    const requestUrl = new URL(rawUrl, location.href);
    report(`CSP case ${name}: issuing GET ${requestUrl.pathname}${requestUrl.search}; browser URL parsing is reported before fetch.`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(requestUrl, { method: "GET", mode: "cors", credentials: "omit", redirect: "follow", signal: controller.signal });
      const body = (await response.arrayBuffer()).byteLength;
      report(`CSP case ${name}: fetch resolved status=${response.status}; finalURL=${response.url}; type=${response.type}; bytes=${body}. Compare with any CSP violation and server request log.`);
    } catch (error) {
      report(`CSP case ${name}: fetch rejected: ${error?.name || "Error"}: ${error?.message || error}. Compare CSP event, DevTools Network, and server logs; rejection alone does not identify the blocking layer.`);
    } finally { clearTimeout(timeout); }
  }
  async function loadStaticBaseline() {
    baselineLoaded = false;
    setBaselineDimensions(true);
    status.textContent = "Loading self-authored static visual baseline.";
    try {
      await player.load({ url: BASELINE_SWF, ...requestedConfig, preferredRenderer: "canvas" });
      baselineLoaded = true;
      displayConfig("Ruffle loadedConfig after static fixture load:");
      report("Static SWF load() resolved with Ruffle's canvas renderer; this does not establish playback or visible rendering. Click Ruffle's play overlay inside this frame if it appears, then request the pixel comparison.");
      parent.postMessage({ channel: CHANNEL, type: "baseline-ready", id: Date.now() }, "*");
    } catch (error) {
      displayConfig("Ruffle loadedConfig after failed static fixture load:");
      report(`Static SWF load error: ${error?.stack || error}`);
    }
  }
  function nextFrame() { return new Promise(resolve => requestAnimationFrame(() => resolve())); }
  function colorAt(data, x, y) {
    const offset = (y * BASELINE_WIDTH + x) * 4;
    return [...data.subarray(offset, offset + 4)];
  }
  function isEdgeBand(x, y) {
    return (y >= 20 && y <= 99 && (x === 23 || x === 24 || x === 135 || x === 136)) ||
      (x >= 24 && x <= 135 && (y === 19 || y === 20 || y === 99 || y === 100));
  }
  async function compareStaticBaseline() {
    try {
      if (!baselineLoaded) throw new Error("Static baseline is not loaded. Load it before requesting a comparison.");
      const playButton = player.shadowRoot?.querySelector("#play-button");
      if (playButton && getComputedStyle(playButton).display !== "none") {
        throw new Error("Playback is paused. Click Ruffle's play overlay inside the player frame, then compare again.");
      }
      await nextFrame();
      await nextFrame();
      await new Promise(resolve => setTimeout(resolve, 150));
      const canvas = player.shadowRoot?.querySelector("canvas") || player.querySelector("canvas");
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Ruffle canvas was not accessible inside the player frame.");
      const actualWidth = canvas.width;
      const actualHeight = canvas.height;
      if (actualWidth !== BASELINE_WIDTH || actualHeight !== BASELINE_HEIGHT) {
        throw new Error(`SETUP FAILURE: Ruffle drawing buffer is ${actualWidth}x${actualHeight}; expected ${BASELINE_WIDTH}x${BASELINE_HEIGHT}. No scaling was applied.`);
      }
      const response = await fetch(EXPECTED_PNG, { credentials: "omit" });
      if (!response.ok) throw new Error(`Expected PNG request returned HTTP ${response.status}.`);
      const bitmap = await createImageBitmap(await response.blob());
      if (bitmap.width !== BASELINE_WIDTH || bitmap.height !== BASELINE_HEIGHT) {
        bitmap.close();
        throw new Error(`Expected PNG is ${bitmap.width}x${bitmap.height}; expected ${BASELINE_WIDTH}x${BASELINE_HEIGHT}.`);
      }
      const expectedCanvas = document.createElement("canvas");
      expectedCanvas.width = BASELINE_WIDTH;
      expectedCanvas.height = BASELINE_HEIGHT;
      const context = expectedCanvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Could not create PNG comparison context.");
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const expected = context.getImageData(0, 0, BASELINE_WIDTH, BASELINE_HEIGHT).data;
      const drawingContext = canvas.getContext("2d", { willReadFrequently: true });
      if (!drawingContext) throw new Error("Ruffle did not expose a readable 2D canvas; the visual baseline requires its canvas renderer.");
      const actual = drawingContext.getImageData(0, 0, BASELINE_WIDTH, BASELINE_HEIGHT).data;
      if (!actual) throw new Error("Could not read Ruffle drawing-buffer pixels; canvas may be tainted or GPU-backed.");
      let exactPixels = 0;
      let differingPixels = 0;
      let strictRegionMismatches = 0;
      let edgeBandDifferentPixels = 0;
      let edgeBandMaxChannelDelta = 0;
      let maxChannelDelta = 0;
      for (let y = 0; y < BASELINE_HEIGHT; y++) {
        for (let x = 0; x < BASELINE_WIDTH; x++) {
          const pixel = (y * BASELINE_WIDTH + x) * 4;
          let pixelDifferent = false;
          let pixelDelta = 0;
          for (let channel = 0; channel < 4; channel++) {
            const delta = Math.abs(actual[pixel + channel] - expected[pixel + channel]);
            pixelDelta = Math.max(pixelDelta, delta);
            maxChannelDelta = Math.max(maxChannelDelta, delta);
            if (delta !== 0) pixelDifferent = true;
          }
          if (pixelDifferent) differingPixels++;
          else exactPixels++;
          if (isEdgeBand(x, y)) {
            if (pixelDifferent) edgeBandDifferentPixels++;
            edgeBandMaxChannelDelta = Math.max(edgeBandMaxChannelDelta, pixelDelta);
          } else if (pixelDifferent) {
            strictRegionMismatches++;
          }
        }
      }
      const samples = Object.fromEntries([[0, 0], [23, 60], [24, 20], [25, 21], [80, 60], [135, 99], [136, 60], [159, 119]]
        .map(([x, y]) => [`${x},${y}`, { expected: colorAt(expected, x, y), actual: colorAt(actual, x, y) }]));
      const passed = strictRegionMismatches === 0 && edgeBandMaxChannelDelta <= 8;
      const summary = {
        outcome: passed ? "PASS" : "FAIL",
        drawingBuffer: `${actualWidth}x${actualHeight}`,
        expected: `${BASELINE_WIDTH}x${BASELINE_HEIGHT}`,
        exactPixels,
        differingPixels,
        maxPerChannelDelta: maxChannelDelta,
        strictRegionMismatches,
        edgeBand: { differentPixels: edgeBandDifferentPixels, maxPerChannelDelta: edgeBandMaxChannelDelta, allowedMaxDelta: 8 },
        samples,
      };
      status.textContent = `Static visual baseline ${summary.outcome}: ${exactPixels} exact pixels; ${differingPixels} differing pixels; max channel delta ${maxChannelDelta}.`;
      report(`STATIC PIXEL COMPARISON: ${JSON.stringify(summary)}`);
    } catch (error) {
      status.textContent = "Static visual baseline failed; see details.";
      report(`STATIC VISUAL BASELINE ERROR: ${error?.stack || error}`);
    }
  }
  async function fetchProbe(name) {
    try {
      const response = await fetch(`/probe/${encodeURIComponent(name)}`, { method: "GET", mode: "cors", credentials: "omit" });
      report(`Harness opaque-frame fetch probe returned HTTP ${response.status}; body=${(await response.text()).slice(0, 500)}`);
    } catch (error) {
      report(`Harness opaque-frame fetch probe failed: ${error}`);
    }
  }
  async function preflight(variant) {
    const path = variants[variant];
    try {
      const response = await fetch(path, { credentials: "omit" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const module = await WebAssembly.compile(bytes);
      report(`${variant} WASM preflight compiled (${bytes.byteLength} bytes). This does not force Ruffle to select this module.`);
      return module;
    } catch (error) {
      report(`${variant} WASM preflight failed: ${error?.stack || error}`);
    }
  }
  window.addEventListener("securitypolicyviolation", event => {
    report(`PLAYER CSP violation: directive=${event.effectiveDirective}; blocked=${String(event.blockedURI).slice(0, 240)}; disposition=${event.disposition}`);
  });
  window.addEventListener("error", event => report(`Window error: ${event.message || event.type}`));
  window.addEventListener("unhandledrejection", event => report(`Unhandled rejection: ${event.reason}`));
  window.addEventListener("message", event => {
    if (event.source !== parent || !expectedParentOrigin || event.origin !== expectedParentOrigin || !valid(event.data)) return;
    if (event.data.type === "load") loadSwf(event.data.path);
    else if (event.data.type === "security-probe") loadSecurityProbe(event.data.name);
    else if (event.data.type === "csp-case") {
      if (event.data.name === "net01") loadCspNetProbe();
      else runCspCase(event.data.name);
    }
    else if (event.data.type === "static-baseline-load") loadStaticBaseline();
    else if (event.data.type === "static-baseline-compare") compareStaticBaseline();
    else if (event.data.type === "probe") fetchProbe(event.data.name);
    else if (event.data.type === "wasm-preflight") preflight(event.data.variant);
  });
  initialize().then(() => parent.postMessage({ channel: CHANNEL, type: "ready", id: 1 }, "*"))
    .catch(error => report(`Ruffle initialization error: ${error?.stack || error}`));
})();
