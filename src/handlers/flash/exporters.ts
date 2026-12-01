/**
 * @file        src/handlers/flash/exporters.ts
 * @purpose     Flash embalm exports: original SWF bytes and a small same-origin embed snippet that
 *              expects a self-hosted Ruffle build at /ruffle/ruffle.js.
 * @layer       handlers/flash (pure: no I/O; Blob only at the Exporter interface edge)
 * @keyFunctions
 *   - swfExporter: Exporter<SwfPayload>
 *   - embedExporter: Exporter<SwfPayload>
 * @invariants  Original SWF bytes are exported unchanged; embed HTML references only same-origin /ruffle/.
 * @security    No file-derived HTML injection; embed is a static template; no external hosts.
 * @tests       src/handlers/flash/exporters.test.ts
 * @spec        handler-flash spec (REQ-FL-5), blueprint §8.1, §14
 */

import type { Decoded, Exporter } from '../../core/types.ts';
import type { SwfPayload } from './decode.ts';

export function toEmbedHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Revenant SWF embed</title>
  <style>html,body{margin:0;height:100%;background:#07080a}#player{width:100%;height:100%}</style>
</head>
<body>
  <div id="player"></div>
  <script src="/ruffle/ruffle.js"></script>
  <script>
    window.addEventListener('load', function () {
      var RufflePlayer = window.RufflePlayer && window.RufflePlayer.newest ? window.RufflePlayer.newest() : null;
      if (!RufflePlayer) return;
      var player = RufflePlayer.createPlayer();
      var host = document.getElementById('player');
      host.appendChild(player);
      // Same restrictions as Revenant's sandbox: no JS bridge, no URL opening, internal networking only.
      player.load({
        url: 'movie.swf',
        allowScriptAccess: false,
        allowNetworking: 'internal',
        openUrlMode: 'deny',
        maxExecutionDuration: 15,
        allowFullscreen: false
      });
    });
  </script>
</body>
</html>
`;
}

export const swfExporter: Exporter<SwfPayload> = {
  id: 'swf',
  label: 'Original SWF',
  mime: 'application/x-shockwave-flash',
  extension: 'swf',
  async run(decoded: Decoded<SwfPayload>): Promise<Blob> {
    return new Blob([decoded.payload.bytes as BlobPart], { type: 'application/x-shockwave-flash' });
  },
};

export const embedExporter: Exporter<SwfPayload> = {
  id: 'swf-embed',
  label: 'Embed snippet',
  mime: 'text/html',
  extension: 'html',
  async run(_decoded: Decoded<SwfPayload>): Promise<Blob> {
    void _decoded;
    return new Blob([toEmbedHtml()], { type: 'text/html;charset=utf-8' });
  },
};

export const flashExporters: Exporter<SwfPayload>[] = [swfExporter, embedExporter];
