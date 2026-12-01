(() => {
  "use strict";
  const host = document.querySelector("#frame-host");
  const status = document.querySelector("#status");
  const events = document.querySelector("#events");
  const fixture = document.querySelector("#fixture");
  const createButton = document.querySelector("#create");
  const cspVariant = document.querySelector("#csp-variant");
  const applyCspButton = document.querySelector("#apply-csp");
  const loadButton = document.querySelector("#load");
  const baselineButton = document.querySelector("#static-baseline");
  const compareBaselineButton = document.querySelector("#compare-baseline");
  const removeButton = document.querySelector("#remove");
  const MAX_BYTES = 32768;
  let frame = null;
  let frameReady = false;
  let sequence = 0;
  let pendingProbe = null;
  let pendingCspCase = null;
  let probeTimer = null;
  let activeProbe = null;
  const probeMarkers = new Set();

  function report(text) {
    const li = document.createElement("li");
    li.textContent = `${new Date().toLocaleTimeString()} ${text}`;
    events.prepend(li);
    while (events.children.length > 80) events.lastElementChild.remove();
  }
  function setStatus(text) { status.textContent = text; report(text); }
  function send(type, fields = {}) {
    if (!frame?.contentWindow) return;
    const message = { ...fields, channel: "revenant-ruffle-harness-v1", type, id: ++sequence };
    if (new TextEncoder().encode(JSON.stringify(message)).byteLength > MAX_BYTES) throw new Error("Parent message exceeds byte limit");
    frame.contentWindow.postMessage(message, "*");
  }
  function createFrame() {
    if (frame) return;
    frame = document.createElement("iframe");
    frameReady = false;
    frame.title = "Sandboxed Ruffle 0.8.0 player";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = `/flash-player.html?csp=${encodeURIComponent(cspVariant.value)}`;
    frame.addEventListener("load", () => setStatus("Player document loaded; waiting for ready message."), { once: true });
    host.replaceChildren(frame);
    loadButton.disabled = false;
    baselineButton.disabled = false;
    compareBaselineButton.disabled = true;
    removeButton.disabled = false;
    setStatus("Created iframe with sandbox=allow-scripts only.");
  }
  function runSecurityProbe(name) {
    if (probeTimer) clearTimeout(probeTimer);
    probeTimer = null;
    activeProbe = name;
    pendingProbe = name;
    pendingCspCase = null;
    probeMarkers.clear();
    removeFrame();
    createFrame();
    setStatus(`Created a fresh opaque-origin iframe for ${name.toUpperCase()}; waiting for its ready message.`);
  }
  function runCspNetProbe() {
    activeProbe = "net-01";
    pendingProbe = null;
    probeMarkers.clear();
    removeFrame();
    pendingCspCase = "net01";
    createFrame();
    setStatus("Requested path-policy NET-01. Check the player trace and server token/request log.");
  }
  function sendPendingCspCase() {
    if (!pendingCspCase || !frameReady) return;
    const name = pendingCspCase;
    pendingCspCase = null;
    send("csp-case", { name });
  }
  function removeFrame() {
    if (!frame) return;
    frame.remove();
    frame = null;
    frameReady = false;
    pendingCspCase = null;
    loadButton.disabled = true;
    baselineButton.disabled = true;
    compareBaselineButton.disabled = true;
    removeButton.disabled = true;
    setStatus("Iframe removed by parent.");
  }

  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.origin !== "null") { report(`Rejected frame message with unexpected origin ${String(event.origin).slice(0, 80)}`); return; }
    const data = event.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    if (new TextEncoder().encode(JSON.stringify(data)).byteLength > MAX_BYTES) { report("Rejected oversized player message."); return; }
    if (data.channel !== "revenant-ruffle-harness-v1" || typeof data.type !== "string" || !Number.isSafeInteger(data.id)) return;
    if (data.type === "ready" && Object.keys(data).length === 3) {
      frameReady = true;
      setStatus("Player script ready in opaque-origin iframe.");
      if (pendingProbe) {
        const name = pendingProbe;
        pendingProbe = null;
        send("security-probe", { name });
        setStatus(`Fresh frame ready; requested ${name.toUpperCase()} load. The observation window begins after load completion.`);
      }
      sendPendingCspCase();
    }
    else if (data.type === "baseline-ready" && Object.keys(data).length === 3) {
      compareBaselineButton.disabled = false;
      setStatus("Static SWF load() resolved. If Ruffle shows its play overlay, click it inside the frame, then compare rendered pixels.");
    }
    else if (data.type === "report" && Object.keys(data).every(key => ["channel", "type", "id", "text"].includes(key)) && typeof data.text === "string" && data.text.length <= 4000) {
      report(`Player: ${data.text}`);
      if (activeProbe && data.text.startsWith(`SECURITY PROBE ${activeProbe.toUpperCase()} loaded.`)) {
        if (probeTimer) clearTimeout(probeTimer);
        probeTimer = setTimeout(() => {
          const id = activeProbe.toUpperCase();
          const before = probeMarkers.has(`${id}:before`);
          const after = probeMarkers.has(`${id}:after`);
          report(`${id} bounded observation window ended. Trace markers: before=${before}, after=${after}. Check the loopback server log and browser Network/Console. Missing request/navigation/popup without attempt evidence is INCONCLUSIVE, not a block result.`);
          probeTimer = null;
          activeProbe = null;
        }, 30000);
      }
      const marker = data.text.match(/AVM1 TRACE MARKER observed: (NET-01|NAV-01|POP-01):(before|after)\./);
      if (marker && activeProbe && marker[1] === activeProbe.toUpperCase()) {
        probeMarkers.add(`${marker[1]}:${marker[2]}`);
        if (marker[2] === "before") {
          if (probeTimer) clearTimeout(probeTimer);
          probeTimer = setTimeout(() => {
            const id = activeProbe.toUpperCase();
            report(`${id} 15-second post-operation observation window ended. Trace markers: before=true, after=${probeMarkers.has(`${id}:after`)}. Check the loopback server log and browser Network/Console; absence of an observed effect is inconclusive without independent attempt evidence.`);
            probeTimer = null;
            activeProbe = null;
          }, 15000);
        }
      }
    }
    else report("Rejected player message with unknown type or schema.");
  });
  window.addEventListener("securitypolicyviolation", event => {
    report(`PARENT CSP violation: directive=${event.effectiveDirective}; blocked=${String(event.blockedURI).slice(0, 240)}; disposition=${event.disposition}`);
  });
  createButton.addEventListener("click", createFrame);
  applyCspButton.addEventListener("click", () => { removeFrame(); createFrame(); setStatus(`Applied ${cspVariant.value} player CSP variant in a fresh opaque-origin frame.`); });
  removeButton.addEventListener("click", removeFrame);
  document.querySelectorAll("[data-security-probe]").forEach(button => button.addEventListener("click", () => runSecurityProbe(button.dataset.securityProbe)));
  loadButton.addEventListener("click", () => { compareBaselineButton.disabled = true; send("load", { path: fixture.value }); });
  baselineButton.addEventListener("click", () => { compareBaselineButton.disabled = true; send("static-baseline-load"); });
  compareBaselineButton.addEventListener("click", () => send("static-baseline-compare"));

  document.querySelectorAll("[data-probe]").forEach(button => button.addEventListener("click", () => send("probe", { name: button.dataset.probe })));
  document.querySelectorAll("[data-wasm]").forEach(button => button.addEventListener("click", () => send("wasm-preflight", { variant: button.dataset.wasm })));
  document.querySelectorAll("[data-csp-case]").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.cspCase === "net01") runCspNetProbe();
    else {
      if (!frame) createFrame();
      pendingCspCase = button.dataset.cspCase;
      sendPendingCspCase();
      setStatus(`Requested CSP case ${button.dataset.cspCase}; inspect player CSP reports, Network, and server logs.`);
    }
  }));
  createFrame();
})();
