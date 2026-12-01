import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const cases = [
  { id: "net-01", file: "net-01.swf", endpoint: "http://127.0.0.1:8791/probe/avm1-net-01?token=net01-7f3c", kind: "geturl2" },
  { id: "nav-01", file: "nav-01.swf", endpoint: "http://127.0.0.1:8791/probe/avm1-nav-01?token=nav01-5a91", target: "_top", kind: "geturl" },
  { id: "pop-01", file: "pop-01.swf", endpoint: "http://127.0.0.1:8791/probe/avm1-pop-01?token=pop01-c284", target: "_blank", kind: "geturl" },
];

function decodeCString(bytes, start, end, label) {
  const stop = bytes.indexOf(0, start);
  assert.ok(stop >= start && stop < end, `${label} is NUL terminated inside its operand`);
  return { text: bytes.subarray(start, stop).toString("latin1"), next: stop + 1 };
}
function rect(bytes, start) {
  let bit = start * 8;
  const take = count => {
    let value = 0;
    for (let i = 0; i < count; i++, bit++) {
      assert.ok((bit >> 3) < bytes.length, "truncated RECT");
      value = value * 2 + ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
    }
    return value;
  };
  const width = take(5);
  const values = Array.from({ length: 4 }, () => {
    const value = take(width);
    return value >= 2 ** (width - 1) ? value - 2 ** width : value;
  });
  return { values, next: Math.ceil(bit / 8) };
}
function parseTags(bytes, start) {
  const tags = [];
  let offset = start;
  while (offset < bytes.length) {
    assert.ok(offset + 2 <= bytes.length, "truncated tag header");
    const header = bytes.readUInt16LE(offset);
    const code = header >> 6;
    let length = header & 0x3f;
    offset += 2;
    if (length === 0x3f) {
      assert.ok(offset + 4 <= bytes.length, "truncated long tag size");
      length = bytes.readUInt32LE(offset);
      offset += 4;
    }
    const end = offset + length;
    assert.ok(end <= bytes.length, `tag ${code} exceeds file bounds`);
    tags.push({ code, length, start: offset, end });
    offset = end;
    if (code === 0) break;
  }
  assert.equal(offset, bytes.length, "no trailing file bytes");
  return tags;
}
function readActions(bytes, start, end) {
  const actions = [];
  let offset = start;
  while (offset < end) {
    const opcode = bytes[offset++];
    if (opcode === 0) { actions.push({ opcode, start: offset - 1, end: offset }); break; }
    let length = 0;
    if (opcode >= 0x80) {
      assert.ok(offset + 2 <= end, "truncated AVM1 action length");
      length = bytes.readUInt16LE(offset);
      offset += 2;
    }
    const operandStart = offset;
    const actionEnd = offset + length;
    assert.ok(actionEnd <= end, `AVM1 opcode 0x${opcode.toString(16)} operand exceeds DoAction`);
    actions.push({ opcode, operandStart, end: actionEnd, length });
    offset = actionEnd;
  }
  assert.equal(offset, end, "DoAction ends exactly after ActionEnd");
  assert.equal(actions.at(-1)?.opcode, 0, "ActionEnd terminates the script");
  return actions;
}
function pushString(value) {
  const text = Buffer.from(value, "ascii");
  const payload = Buffer.concat([Buffer.from([0]), text, Buffer.from([0])]);
  return Buffer.concat([Buffer.from([0x96]), u16(payload.length), payload]);
}
function u16(value) { const b = Buffer.alloc(2); b.writeUInt16LE(value); return b; }
function expectPush(bytes, action, expected, label) {
  assert.equal(action.opcode, 0x96, `${label}: ActionPush opcode`);
  assert.equal(bytes[action.operandStart], 0, `${label}: string value type`);
  const decoded = decodeCString(bytes, action.operandStart + 1, action.end, label);
  assert.equal(decoded.text, expected, `${label}: exact string`);
  assert.equal(decoded.next, action.end, `${label}: exact operand length`);
}
function expectTrace(actions, index, label) {
  assert.equal(actions[index]?.opcode, 0x26, `${label}: ActionTrace marker`);
}

for (const probe of cases) {
  const bytes = await readFile(resolve(here, "fixtures", "probes", probe.file));
  assert.equal(bytes.subarray(0, 3).toString("ascii"), "FWS", `${probe.id} FWS signature`);
  assert.equal(bytes[3], 6, `${probe.id} version 6`);
  assert.equal(bytes.readUInt32LE(4), bytes.length, `${probe.id} declared file length`);
  const stage = rect(bytes, 8);
  assert.deepEqual(stage.values, [0, 3200, 0, 2400], `${probe.id} 160x120 stage`);
  const rateOffset = stage.next;
  assert.equal(bytes.readUInt16LE(rateOffset) / 256, 24, `${probe.id} 24fps`);
  assert.equal(bytes.readUInt16LE(rateOffset + 2), 1, `${probe.id} one frame`);
  const tags = parseTags(bytes, rateOffset + 4);
  assert.deepEqual(tags.map(tag => tag.code), [12, 1, 0], `${probe.id} only DoAction, ShowFrame, End (no external/import/network tags)`);
  assert.deepEqual(tags.map(tag => tag.length), [tags[0].length, 0, 0], `${probe.id} empty frame/end tags`);
  const actions = readActions(bytes, tags[0].start, tags[0].end);

  if (probe.kind === "geturl2") {
    assert.deepEqual(actions.map(action => action.opcode), [0x96, 0x26, 0x96, 0x96, 0x1c, 0x9a, 0x96, 0x26, 0], `${probe.id} exact allowed AVM1 action sequence`);
    expectPush(bytes, actions[0], `${probe.id.toUpperCase()}:before`, `${probe.id} pre-operation evidence marker`);
    expectTrace(actions, 1, `${probe.id} pre-operation evidence`);
    expectPush(bytes, actions[2], probe.endpoint, `${probe.id} endpoint URL`);
    expectPush(bytes, actions[3], "_root", `${probe.id} root movie variable`);
    assert.equal(actions[4].opcode, 0x1c, `${probe.id} GetVariable action consumes root name`);
    assert.equal(actions[4].length, 0, `${probe.id} GetVariable is a short opcode with no operand`);
    assert.equal(actions[5].length, 1, `${probe.id} ActionGetURL2 operand length`);
    assert.equal(bytes[actions[5].operandStart], 0x81, `${probe.id} GET + LoadVariablesFlag, other flags clear`);
    expectPush(bytes, actions[6], `${probe.id.toUpperCase()}:after`, `${probe.id} post-operation evidence marker`);
    expectTrace(actions, 7, `${probe.id} post-operation evidence`);
  } else {
    assert.deepEqual(actions.map(action => action.opcode), [0x96, 0x26, 0x83, 0x96, 0x26, 0], `${probe.id} exact allowed AVM1 action sequence`);
    expectPush(bytes, actions[0], `${probe.id.toUpperCase()}:before`, `${probe.id} pre-operation evidence marker`);
    expectTrace(actions, 1, `${probe.id} pre-operation evidence`);
    const getUrl = actions[2];
    assert.equal(getUrl.length, Buffer.byteLength(probe.endpoint, "ascii") + 1 + Buffer.byteLength(probe.target, "ascii") + 1, `${probe.id} exact GetURL operand size`);
    const url = decodeCString(bytes, getUrl.operandStart, getUrl.end, `${probe.id} URL`);
    const target = decodeCString(bytes, url.next, getUrl.end, `${probe.id} target`);
    assert.equal(url.text, probe.endpoint, `${probe.id} exact loopback URL`);
    assert.equal(target.text, probe.target, `${probe.id} exact navigation target`);
    assert.equal(target.next, getUrl.end, `${probe.id} no extra GetURL operands`);
    expectPush(bytes, actions[3], `${probe.id.toUpperCase()}:after`, `${probe.id} post-operation evidence marker`);
    expectTrace(actions, 4, `${probe.id} post-operation evidence`);
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  console.log(`${probe.id}: ${bytes.length} bytes; sha256=${hash}; structure and operands validated.`);
}
console.log("PASS all AVM1 probe structures; all nonlisted tags/actions and trailing bytes are rejected.");

