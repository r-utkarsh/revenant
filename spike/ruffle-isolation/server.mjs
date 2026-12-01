import http from "node:http";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const harness = resolve(root, "spike", "ruffle-isolation");
const port = Number(process.env.RUFFLE_HARNESS_PORT || 8791);
const mime = new Map([
  [".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"], [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
  [".wasm", "application/wasm"], [".swf", "application/x-shockwave-flash"],
  [".json", "application/json; charset=utf-8"],
]);
const cspToken = randomBytes(2).toString("hex");
const cspCommon = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const cspPathSources = [
  "/ruffle/ruffle_web_bg.QDRSAAAZ.wasm", "/ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm",
  "/fixtures/hello-fws.swf", "/fixtures/hello-cws.swf", "/baseline/static-shape.swf",
  "/baseline/static-shape.expected.png", "/probes/net-01.swf", "/probes/nav-01.swf",
  "/probes/pop-01.swf", "/csp/net-01.swf", "/csp/redirect",
].map(path => `http://127.0.0.1:${port}${path}`);
const cspVariants = {
  baseline: `${cspCommon}; connect-src 'self'`,
  deny: `${cspCommon}; connect-src 'none'`,
  paths: `${cspCommon}; connect-src ${cspPathSources.join(" ")}`,
};
const avm1Endpoints = new Map([
  ["/probe/avm1-net-01", { token: "net01-7f3c", status: 200, body: "probe=NET-01&token=net01-7f3c", cors: true }],
  ["/probe/avm1-nav-01", { token: "nav01-5a91", status: 204, body: "", cors: false }],
  ["/probe/avm1-pop-01", { token: "pop01-c284", status: 204, body: "", cors: false }],
]);

function safeFile(base, pathname) {
  const decoded = decodeURIComponent(pathname);
  const file = resolve(base, `.${decoded}`);
  if (file !== base && !file.startsWith(base + sep)) throw new Error("Path escapes allowed directory");
  return file;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`); }
  catch { send(res, 400, "Bad URL"); return; }
  const path = url.pathname;
  const resourceType = req.headers["sec-fetch-dest"] || req.headers["sec-fetch-mode"] || "unknown";
  const finish = (status) => console.log(`${new Date().toISOString()} ${req.method} ${url.pathname}${url.search} type=${resourceType} status=${status}`);

  if (path === "/csp/redirect") {
    if (req.method !== "GET" || url.searchParams.get("token") !== "redirect-check") {
      finish(404);
      send(res, 404, "Redirect token or method mismatch", { Allow: "GET" });
      return;
    }
    finish(302);
    send(res, 302, "", {
      Location: `/probe/csp-redirect-target?token=redirect-target`,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET",
    });
    return;
  }

  if (path === "/probe/avm1-net-01") {
    if (req.method !== "GET" || !["net01-7f3c", `net01-${cspToken}`].includes(url.searchParams.get("token"))) {
      finish(404);
      send(res, 404, "Probe token or method mismatch", { Allow: "GET" });
      return;
    }
    finish(200);
    send(res, 200, "probe=NET-01&token=accepted", {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return;
  }

  if (path === "/probe/csp-redirect-target") {
    if (req.method !== "GET" || url.searchParams.get("token") !== "redirect-target") {
      finish(404);
      send(res, 404, "Redirect target token mismatch", { Allow: "GET" });
      return;
    }
    finish(200);
    send(res, 200, "controlled redirect reached disallowed path", {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return;
  }

  if (avm1Endpoints.has(path)) {
    const endpoint = avm1Endpoints.get(path);
    if (req.method !== "GET" || url.searchParams.get("token") !== endpoint.token) {
      finish(404);
      send(res, 404, "Probe token or method mismatch", { Allow: "GET" });
      return;
    }
    finish(endpoint.status);
    const headers = endpoint.cors
      ? { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" }
      : { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
    send(res, endpoint.status, endpoint.body, headers);
    return;
  }

  if (path.startsWith("/probe/")) {
    if (req.method === "OPTIONS") {
      finish(204);
      send(res, 204, "", { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "0" });
      return;
    }
    if (req.method !== "GET" && req.method !== "POST") { finish(405); send(res, 405, "Method not allowed", { Allow: "GET, POST, OPTIONS" }); return; }
    let body = "";
    req.on("data", chunk => { body += chunk.toString("utf8", 0, Math.min(chunk.length, 2048)); if (body.length > 8192) req.destroy(); });
    req.on("end", () => {
      const payload = JSON.stringify({ ok: true, path, method: req.method, origin: req.headers.origin || null, body: body.slice(0, 8192) });
      finish(200);
      send(res, 200, payload, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Cross-Origin-Resource-Policy": "cross-origin" });
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") { finish(405); send(res, 405, "Method not allowed", { Allow: "GET, HEAD" }); return; }

  let file;
  try {
    if (path === "/" || path === "/index.html") file = safeFile(harness, "/index.html");
    else if (path === "/flash-player.html") file = safeFile(harness, path);
    else if (path.startsWith("/harness/")) file = safeFile(harness, path.slice("/harness".length));
    else if (path.startsWith("/ruffle/")) file = safeFile(resolve(root, "public", "ruffle"), path.slice("/ruffle".length));
    else if (path.startsWith("/fixtures/")) file = safeFile(resolve(root, "fixtures", "flash"), path.slice("/fixtures".length));
    else if (path.startsWith("/probes/")) file = safeFile(resolve(harness, "fixtures", "probes"), path.slice("/probes".length));
    else if (path === "/csp/net-01.swf") file = safeFile(harness, "/fixtures/probes/net-01.swf");
    else if (path === "/baseline/static-shape.swf") file = safeFile(harness, "/fixtures/static-shape.swf");
    else if (path === "/baseline/static-shape.expected.png") file = safeFile(harness, "/fixtures/static-shape.expected.png");
    else { finish(404); send(res, 404, "Not found"); return; }
    const info = statSync(file);
    if (!info.isFile()) { finish(404); send(res, 404, "Not found"); return; }
    const headers = { "Content-Type": mime.get(extname(file).toLowerCase()) || "application/octet-stream" };
    if (path === "/ruffle/ruffle_web_bg.QDRSAAAZ.wasm" || path === "/ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm") {
      headers["Access-Control-Allow-Origin"] = "*";
    }
    if (path === "/fixtures/hello-fws.swf" || path === "/fixtures/hello-cws.swf") {
      headers["Access-Control-Allow-Origin"] = "*";
    }
    if (path === "/baseline/static-shape.swf" || path === "/baseline/static-shape.expected.png") {
      headers["Access-Control-Allow-Origin"] = "*";
    }
    if (["/probes/net-01.swf", "/probes/nav-01.swf", "/probes/pop-01.swf", "/csp/net-01.swf"].includes(path)) {
      headers["Access-Control-Allow-Origin"] = "*";
    }
    if (path === "/flash-player.html") {
      const variant = url.searchParams.get("csp") || "baseline";
      if (!Object.hasOwn(cspVariants, variant)) { finish(400); send(res, 400, "Unknown CSP variant"); return; }
      headers["Content-Security-Policy"] = cspVariants[variant];
      headers["X-Harness-CSP-Variant"] = variant;
    }
    finish(200);
    res.writeHead(200, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
    if (req.method === "HEAD") res.end();
    else if (path === "/csp/net-01.swf") {
      const bytes = readFileSync(file);
      const from = Buffer.from("net01-7f3c");
      const to = Buffer.from(`net01-${cspToken}`);
      const at = bytes.indexOf(from);
      if (at < 0 || from.length !== to.length) { send(res, 500, "NET-01 fixture token patch failed"); return; }
      bytes.set(to, at);
      res.end(bytes);
    } else createReadStream(file).pipe(res);
  } catch (error) {
    const status = error.code === "ENOENT" ? 404 : 400;
    finish(status);
    send(res, status, status === 404 ? "Not found" : "Invalid path");
  }
});

server.listen(port, "127.0.0.1", () => console.log(`Ruffle isolation harness at http://127.0.0.1:${port}/ (loopback only); CSP NET-01 token=net01-${cspToken}`));
server.on("error", error => { console.error(error); process.exitCode = 1; });
