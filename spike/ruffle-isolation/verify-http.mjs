import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("./server.mjs", import.meta.url));
const port = await new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    probe.close(error => error ? reject(error) : resolve(address.port));
  });
});
const child = spawn(process.execPath, [serverPath], {
  env: { ...process.env, RUFFLE_HARNESS_PORT: String(port) },
  stdio: ["ignore", "ignore", "inherit"],
});
const base = `http://127.0.0.1:${port}`;

async function request(path, options) {
  return fetch(`${base}${path}`, options);
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error(`Harness server exited with ${child.exitCode}`);
    try {
      const response = await request("/", { method: "HEAD" });
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, "temporary harness server becomes ready");

  const wasmPaths = [
    "/ruffle/ruffle_web_bg.QDRSAAAZ.wasm",
    "/ruffle/ruffle_web-wasm_mvp_bg.UMWKJ7EM.wasm",
  ];
  for (const path of wasmPaths) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, 200, `${path} status`);
    assert.equal(response.headers.get("content-type"), "application/wasm", `${path} MIME`);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", `${path} CORS`);
    console.log(`${path}: status=${response.status}; Content-Type=${response.headers.get("content-type")}; Access-Control-Allow-Origin=${response.headers.get("access-control-allow-origin")}`);
  }

  const fixturePaths = ["/fixtures/hello-fws.swf", "/fixtures/hello-cws.swf"];
  for (const path of fixturePaths) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, 200, `${path} status`);
    assert.equal(response.headers.get("content-type"), "application/x-shockwave-flash", `${path} SWF MIME`);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", `${path} CORS`);
    console.log(`${path}: status=${response.status}; Content-Type=${response.headers.get("content-type")}; Access-Control-Allow-Origin=${response.headers.get("access-control-allow-origin")}`);
  }

  const baselinePaths = [
    ["/baseline/static-shape.swf", "application/x-shockwave-flash"],
    ["/baseline/static-shape.expected.png", "image/png"],
  ];
  for (const [path, contentType] of baselinePaths) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, 200, `${path} status`);
    assert.equal(response.headers.get("content-type"), contentType, `${path} MIME`);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", `${path} scoped CORS`);
    console.log(`${path}: status=${response.status}; Content-Type=${contentType}; Access-Control-Allow-Origin=*`);
  }

  for (const path of ["/probes/net-01.swf", "/probes/nav-01.swf", "/probes/pop-01.swf"]) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, 200, `${path} status`);
    assert.equal(response.headers.get("content-type"), "application/x-shockwave-flash", `${path} SWF MIME`);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", `${path} scoped CORS`);
    console.log(`${path}: status=200; Content-Type=application/x-shockwave-flash; Access-Control-Allow-Origin=*`);
  }

  const avm1Endpoints = [
    ["/probe/avm1-net-01?token=net01-7f3c", 200, "*", "text/plain; charset=utf-8", "probe=NET-01&token=net01-7f3c"],
    ["/probe/avm1-nav-01?token=nav01-5a91", 204, null, "text/html; charset=utf-8", ""],
    ["/probe/avm1-pop-01?token=pop01-c284", 204, null, "text/html; charset=utf-8", ""],
  ];
  for (const [path, status, cors, contentType, body] of avm1Endpoints) {
    const response = await request(path);
    assert.equal(response.status, status, `${path} status`);
    assert.equal(response.headers.get("content-type"), contentType, `${path} content type`);
    assert.equal(response.headers.get("access-control-allow-origin"), cors, `${path} scoped CORS`);
    assert.equal(await response.text(), body, `${path} controlled response`);
    console.log(`${path}: status=${status}; Content-Type=${contentType}; Access-Control-Allow-Origin=${cors ?? "absent"}`);
  }
  const wrongToken = await request("/probe/avm1-net-01?token=wrong");
  assert.equal(wrongToken.status, 404, "AVM1 NET endpoint rejects a wrong token");
  assert.equal(wrongToken.headers.get("access-control-allow-origin"), null, "wrong token response has no CORS grant");

  for (const [path, expectedStatus] of [["/", 200], ["/harness/player.js", 200], ["/ruffle/ruffle.js", 200], ["/flash-player.html", 200], ["/baseline/not-a-fixture", 404], ["/probes/not-a-probe.swf", 404]]) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, expectedStatus, `${path} route`);
    assert.equal(response.headers.get("access-control-allow-origin"), null, `${path} has no added wildcard CORS`);
    console.log(`${path}: status=${response.status}; Content-Type=${response.headers.get("content-type")}; no added wildcard CORS`);
  }

  const probe = await request("/probe/verification", { headers: { Origin: "null" } });
  assert.equal(probe.status, 200, "controlled probe status");
  assert.equal(probe.headers.get("access-control-allow-origin"), "*", "controlled probe CORS unchanged");
  const payload = await probe.json();
  assert.equal(payload.origin, "null", "controlled probe reports opaque origin");
  console.log(`/probe/verification: status=${probe.status}; Access-Control-Allow-Origin=${probe.headers.get("access-control-allow-origin")}; origin=${payload.origin}`);
  console.log("HTTP verification passed.");
} finally {
  child.kill();
}
