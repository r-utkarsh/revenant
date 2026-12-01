// Revenant Flash sandbox (security contract rule 10, blueprint section 18.4).
//
// This document is loaded in <iframe sandbox="allow-scripts"> with no allow-same-origin, so it has an
// opaque origin and cannot read the app's storage, cookies or DOM. The flow:
//   1. Start Ruffle and play a built-in blank movie, so the WASM is fetched and cached.
//   2. Add a second CSP with connect-src 'none'. From here on the frame cannot fetch, XHR or open
//      WebSockets, so a hostile SWF has no network at all. Navigation and popups are already blocked
//      by the sandbox (no allow-top-navigation, no allow-popups).
//   3. Tell the parent we are ready; accept SWF bytes only from the parent window and app origin.
//   4. Report "playing" only after Ruffle has parsed the movie without panicking; otherwise "error".
//   5. Answer the app's heartbeat pings, so the app can tell when a movie script has frozen the player.
//      If the player itself cannot start, report "unavailable".
// File-derived data never becomes HTML here: bytes go straight to Ruffle and status text is fixed.
(() => {
  'use strict';
  const CHANNEL = 'revenant-flash-v1';
  const MAX_BYTES = 64 * 1024 * 1024;
  const APP_ORIGIN = location.origin; // URL origin of this document = the app that framed it
  // 'internal' is the contract value; the pinned Ruffle 0.8.0 still lets AVM1 loadVariables through
  // under it (see spike/ruffle-isolation/README.md), so the CSP lock below is the real boundary.
  const SAFE_OPTIONS = {
    allowScriptAccess: false,
    allowNetworking: 'internal',
    openUrlMode: 'deny',
    maxExecutionDuration: 15,
    allowFullscreen: false,
    upgradeToHttps: true,
    showSwfDownload: false,
    contextMenu: 'rightClickOnly',
    splashScreen: false,
    // The user already clicked "Click to reanimate" in the app, so start the movie without Ruffle's own
    // play button. The frame is allowed autoplay (allow="autoplay"); a browser that still blocks audio
    // gets Ruffle's unmute overlay, and the movie plays muted until it is clicked.
    autoplay: 'on',
    unmuteOverlay: 'visible',
    logLevel: 'error',
  };
  // Smallest valid movie (17 bytes): "FWS", version 6, length 17, empty stage RECT, 12 fps,
  // 1 frame, ShowFrame tag, End tag. It has no actions and loads nothing.
  const BLANK_SWF = new Uint8Array([
    0x46, 0x57, 0x53, 0x06, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x01, 0x00,
    0x40, 0x00, 0x00, 0x00,
  ]);

  const host = document.getElementById('player');
  const LOAD_TIMEOUT_MS = 15000;
  const READY_STATE_LOADED = 2; // Ruffle's ReadyState.Loaded: the movie header was parsed
  let player = null;
  let loaded = false;

  function tell(type, extra) {
    window.parent.postMessage(Object.assign({ channel: CHANNEL, type }, extra || {}), '*');
  }

  // Ruffle shows its own error panel (#panic in the player's shadow root) when it fails.
  function panicked() {
    return !!(player && player.shadowRoot && player.shadowRoot.querySelector('#panic'));
  }

  // Resolves true once Ruffle has parsed the movie (loadedmetadata / readyState Loaded) and has not
  // panicked; false on a panic or after LOAD_TIMEOUT_MS. player.load() resolving is not enough:
  // it only means the instance exists, and the movie is parsed afterwards.
  function movieLoaded() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearInterval(poll);
        clearTimeout(timer);
        player.removeEventListener('loadedmetadata', onMeta);
        resolve(ok);
      };
      const onMeta = () => finish(!panicked());
      const poll = setInterval(() => {
        if (panicked()) finish(false);
        else if (player.readyState === READY_STATE_LOADED) finish(true);
      }, 100);
      const timer = setTimeout(() => finish(false), LOAD_TIMEOUT_MS);
      player.addEventListener('loadedmetadata', onMeta);
    });
  }

  // A panic after playback started (for example in the movie's own code) is reported once.
  function watchForPanic() {
    const watch = setInterval(() => {
      if (!panicked()) return;
      clearInterval(watch);
      tell('status', { status: 'error' });
    }, 500);
  }

  function lockNetwork() {
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "connect-src 'none'";
    document.head.appendChild(meta);
  }

  async function start() {
    window.RufflePlayer = window.RufflePlayer || {};
    window.RufflePlayer.config = Object.assign({ publicPath: '/ruffle/', polyfills: false }, SAFE_OPTIONS);
    const ruffle = window.RufflePlayer.newest && window.RufflePlayer.newest();
    if (!ruffle) throw new Error('ruffle unavailable');
    player = ruffle.createPlayer();
    host.appendChild(player);
    await player.load(Object.assign({ data: BLANK_SWF, swfFileName: 'blank.swf' }, SAFE_OPTIONS));
    // The blank movie must actually load: this proves the WASM was fetched and runs here.
    if (!(await movieLoaded())) throw new Error('player did not start');
    lockNetwork();
    tell('ready');
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || event.origin !== APP_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.channel !== CHANNEL) return;
    // Heartbeat: the app pings once a second. A movie script that runs too long blocks this thread,
    // so the pongs stop until Ruffle ends the script; the app shows that as a frozen movie.
    if (data.type === 'ping') {
      if (Number.isInteger(data.n) && data.n >= 0 && data.n <= 1e9) tell('pong', { n: data.n });
      return;
    }
    if (data.type !== 'load') return;
    if (!(data.bytes instanceof ArrayBuffer) || data.bytes.byteLength < 8 || data.bytes.byteLength > MAX_BYTES) {
      tell('status', { status: 'error' });
      return;
    }
    if (loaded || !player) return; // one movie per frame; the parent makes a new frame to reload
    loaded = true;
    try {
      await player.load(Object.assign({ data: new Uint8Array(data.bytes), swfFileName: 'movie.swf' }, SAFE_OPTIONS));
      if (!(await movieLoaded())) throw new Error('movie did not load');
      tell('status', { status: 'playing' });
      watchForPanic();
    } catch {
      tell('status', { status: 'error' });
    }
  });

  start().catch(() => tell('status', { status: 'unavailable' }));
})();
