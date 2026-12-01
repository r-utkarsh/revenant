// Revenant Flash sandbox (security contract rule 10, blueprint section 18.4).
//
// This document is loaded in <iframe sandbox="allow-scripts"> with no allow-same-origin, so it has an
// opaque origin and cannot read the app's storage, cookies or DOM. The flow:
//   1. Start Ruffle and play a built-in blank movie, so the WASM is fetched and cached.
//   2. Add a second CSP with connect-src 'none'. From here on the frame cannot fetch, XHR or open
//      WebSockets, so a hostile SWF has no network at all. Navigation and popups are already blocked
//      by the sandbox (no allow-top-navigation, no allow-popups).
//   3. Tell the parent we are ready; accept SWF bytes only from the parent window and app origin.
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
    logLevel: 'error',
  };
  // Smallest valid movie (17 bytes): "FWS", version 6, length 17, empty stage RECT, 12 fps,
  // 1 frame, ShowFrame tag, End tag. It has no actions and loads nothing.
  const BLANK_SWF = new Uint8Array([
    0x46, 0x57, 0x53, 0x06, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x01, 0x00,
    0x40, 0x00, 0x00, 0x00,
  ]);

  const host = document.getElementById('player');
  let player = null;
  let loaded = false;

  function tell(type, extra) {
    window.parent.postMessage(Object.assign({ channel: CHANNEL, type }, extra || {}), '*');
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
    lockNetwork();
    tell('ready');
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || event.origin !== APP_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.channel !== CHANNEL || data.type !== 'load') return;
    if (!(data.bytes instanceof ArrayBuffer) || data.bytes.byteLength < 8 || data.bytes.byteLength > MAX_BYTES) {
      tell('status', { status: 'error' });
      return;
    }
    if (loaded || !player) return; // one movie per frame; the parent makes a new frame to reload
    loaded = true;
    try {
      await player.load(Object.assign({ data: new Uint8Array(data.bytes), swfFileName: 'movie.swf' }, SAFE_OPTIONS));
      tell('status', { status: 'playing' });
    } catch {
      tell('status', { status: 'error' });
    }
  });

  start().catch(() => tell('status', { status: 'unavailable' }));
})();
