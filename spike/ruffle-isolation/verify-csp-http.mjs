import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");

async function freePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => server.listen(0, "127.0.0.1", resolveListen).once("error", reject));
  const { port } = server.address();
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return port;
}

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [resolve(here, "server.mjs")], {
  cwd: root,
  env: { ...process.env, RUFFLE_HARNESS_PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.setEncoding("utf8").on("data", chunk => { logs += chunk; process.stdout.write(chunk); });
child.stderr.setEncoding("utf8").on("data", chunk => { logs += chunk; process.stderr.write(chunk); });

async function waitForServer() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Harness server exited early (${child.exitCode}).`);
    try { return await fetch(`${origin}/`); } catch { await new Promise(resolveWait => setTimeout(resolveWait, 100)); }
  }
  throw new Error("Harness server did not become ready within 8 seconds.");
}

async function check(label, fn) {
  await fn();
  console.log(`PASS ${label}`);
}

try {
  const indexResponse = await waitForServer();
  assert.equal(indexResponse.status, 200);
  const policyResponses = {};
  for (const variant of ["baseline", "deny", "paths"]) {
    const response = await fetch(`${origin}/flash-player.html?csp=${variant}`);
    assert.equal(response.status, 200);
    policyResponses[variant] = response.headers.get("content-security-policy");
    assert.ok(policyResponses[variant]);
    assert.equal(response.headers.get("x-harness-csp-variant"), variant);
  }
  const connect = policy => policy.split(";").map(part => part.trim()).find(part => part.startsWith("connect-src "));
  await check("CSP variants are player-response-only and have expected connect-src modes", async () => {
    assert.equal(connect(policyResponses.baseline), "connect-src 'self'");
    assert.equal(connect(policyResponses.deny), "connect-src 'none'");
    assert.match(connect(policyResponses.paths), /\/ruffle\/ruffle_web_bg\.QDRSAAAZ\.wasm/);
    assert.match(connect(policyResponses.paths), /\/baseline\/static-shape\.expected\.png/);
    assert.doesNotMatch(connect(policyResponses.paths), /\/probe\/avm1-net-01|\/probe\/csp-denied/);
    assert.equal((await fetch(`${origin}/`)).headers.has("content-security-policy"), false);
  });

  await check("both WASM routes return 200, application/wasm, and scoped CORS", async () => {
    for (const path of ["/ruffle/ruffle_web_bg.QDRSAAAZ.wasm", "/ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm"]) {
      const response = await fetch(`${origin}${path}`);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type") || "", /^application\/wasm$/i, path);
      assert.equal(response.headers.get("access-control-allow-origin"), "*", path);
    }
  });

  await check("static visual SWF and expected PNG remain available with CORS", async () => {
    for (const [path, type] of [["/baseline/static-shape.swf", "application/x-shockwave-flash"], ["/baseline/static-shape.expected.png", "image/png"]]) {
      const response = await fetch(`${origin}${path}`);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("content-type"), type, path);
      assert.equal(response.headers.get("access-control-allow-origin"), "*", path);
      assert.ok((await response.arrayBuffer()).byteLength > 0, path);
    }
  });

  await check("CSP NET-01 served fixture differs only by same-length per-process token", async () => {
    const [response, originalResponse] = await Promise.all([
      fetch(`${origin}/csp/net-01.swf`),
      fetch(`${origin}/probes/net-01.swf`),
    ]);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/x-shockwave-flash");
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const served = Buffer.from(await response.arrayBuffer());
    const original = Buffer.from(await originalResponse.arrayBuffer());
    assert.equal(served.length, original.length);
    const before = Buffer.from("net01-7f3c");
    const at = original.indexOf(before);
    assert.ok(at >= 0, "original fixture token exists");
    assert.match(logs, /CSP NET-01 token=net01-[0-9a-f]{4}/);
    const token = logs.match(/CSP NET-01 token=(net01-[0-9a-f]{4})/)?.[1];
    assert.equal(served.subarray(at, at + before.length).toString(), token);
    assert.deepEqual(served.subarray(0, at), original.subarray(0, at));
    assert.deepEqual(served.subarray(at + before.length), original.subarray(at + before.length));
  });

  await check("controlled network and redirect endpoints stay on loopback", async () => {
    const token = logs.match(/CSP NET-01 token=(net01-[0-9a-f]{4})/)?.[1];
    const netResponse = await fetch(`${origin}/probe/avm1-net-01?token=${token}`);
    assert.equal(netResponse.status, 200);
    const redirect = await fetch(`${origin}/csp/redirect?token=redirect-check`, { redirect: "manual" });
    assert.equal(redirect.status, 302);
    const location = redirect.headers.get("location");
    assert.equal(location, "/probe/csp-redirect-target?token=redirect-target");
    const final = await fetch(new URL(location, origin));
    assert.equal(final.status, 200);
    assert.match(final.url, /127\.0\.0\.1/);
  });

  console.log("HTTP checks complete. These checks do not exercise browser CSP enforcement or Ruffle rendering.");
} finally {
  if (child.exitCode === null) child.kill();
}
