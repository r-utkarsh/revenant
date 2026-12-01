import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const file = resolve(here, "fixtures", "static-shape.swf");
const source = await readFile(file);
assert.equal(source.subarray(0, 3).toString("ascii"), "FWS", "FWS signature");
assert.equal(source[3], 6, "SWF version");
assert.equal(source.readUInt32LE(4), source.length, "declared file length");

let bit = 64;
function readBits(count) {
  let value = 0;
  for (let i = 0; i < count; i++, bit++) {
    assert.ok((bit >> 3) < source.length, "truncated bit field");
    value = value * 2 + ((source[bit >> 3] >> (7 - (bit & 7))) & 1);
  }
  return value;
}
function readSigned(count) {
  const value = readBits(count);
  return value >= 2 ** (count - 1) ? value - 2 ** count : value;
}

const rectBits = readBits(5);
const stage = Array.from({ length: 4 }, () => readSigned(rectBits));
bit = (bit + 7) & ~7;
let cursor = bit >> 3;
assert.equal(source.readUInt16LE(cursor) / 256, 24, "frame rate");
assert.equal(source.readUInt16LE(cursor + 2), 1, "frame count");
cursor += 4;

function readRect(bytes, start) {
  let offset = start * 8;
  const take = count => {
    let value = 0;
    for (let i = 0; i < count; i++, offset++) {
      assert.ok((offset >> 3) < bytes.length, "truncated RECT");
      value = value * 2 + ((bytes[offset >> 3] >> (7 - (offset & 7))) & 1);
    }
    return value;
  };
  const n = take(5);
  const fields = Array.from({ length: 4 }, () => {
    const value = take(n);
    return value >= 2 ** (n - 1) ? value - 2 ** n : value;
  });
  return { fields, next: Math.ceil(offset / 8) };
}

function parseTags(bytes, start, expectedCodes) {
  const tags = [];
  let offset = start;
  while (offset < bytes.length) {
    assert.ok(offset + 2 <= bytes.length, "truncated tag header");
    const tagStart = offset;
    const header = bytes.readUInt16LE(offset);
    const code = header >> 6;
    let length = header & 0x3f;
    offset += 2;
    if (length === 0x3f) {
      assert.ok(offset + 4 <= bytes.length, "truncated long tag length");
      length = bytes.readUInt32LE(offset);
      offset += 4;
    }
    const bodyStart = offset;
    const end = bodyStart + length;
    assert.ok(end <= bytes.length, `tag ${code} exceeds its enclosing data`);
    tags.push({ code, length, bodyStart, end, tagStart });
    offset = end;
    if (code === 0) break;
  }
  assert.equal(offset, bytes.length, "trailing bytes after End tag");
  assert.deepEqual(tags.map(tag => tag.code), expectedCodes, "exact tag sequence (also rejects imports/scripts/network tags)");
  return tags;
}

assert.deepEqual(stage, [0, 3200, 0, 2400], "160x120 stage twips");
const tags = parseTags(source, cursor, [9, 2, 26, 1, 0]);
assert.deepEqual(tags.map(tag => tag.length), [3, 39, 9, 0, 0], "exact tag lengths");
const background = source.subarray(tags[0].bodyStart, tags[0].end);
assert.deepEqual([...background], [8, 16, 32], "background RGB");

const shape = tags[1];
let offset = shape.bodyStart;
assert.equal(source.readUInt16LE(offset), 1, "shape id");
offset += 2;
const bounds = readRect(source, offset);
assert.deepEqual(bounds.fields, [0, 2240, 0, 1600], "shape-local bounds in twips");
offset = bounds.next;
assert.equal(source[offset++], 1, "one fill style");
assert.equal(source[offset++], 0, "solid fill type");
assert.deepEqual([...source.subarray(offset, offset + 3)], [255, 96, 0], "fill RGB");
offset += 3;
assert.equal(source[offset++], 0, "no line styles");
let shapeBit = offset * 8;
const shapeRead = count => {
  let value = 0;
  for (let i = 0; i < count; i++, shapeBit++) {
    assert.ok((shapeBit >> 3) < shape.end, "truncated shape records");
    value = value * 2 + ((source[shapeBit >> 3] >> (7 - (shapeBit & 7))) & 1);
  }
  return value;
};
assert.equal(shapeRead(4), 1, "NumFillBits");
assert.equal(shapeRead(4), 0, "NumLineBits");
assert.equal(shapeRead(1), 0, "StyleChangeRecord TypeFlag");
assert.equal(shapeRead(1), 0, "StateNewStyles unset");
assert.equal(shapeRead(1), 0, "StateLineStyle unset");
assert.equal(shapeRead(1), 1, "StateFillStyle1 set");
assert.equal(shapeRead(1), 0, "StateFillStyle0 unset");
assert.equal(shapeRead(1), 1, "StateMoveTo set");
const moveBits = shapeRead(5);
assert.equal(shapeRead(moveBits), 0, "shape move X");
assert.equal(shapeRead(moveBits), 0, "shape move Y");
assert.equal(shapeRead(1), 1, "select fill style 1");
const edges = [];
for (let i = 0; i < 4; i++) {
  assert.equal(shapeRead(1), 1, "EdgeRecord TypeFlag");
  assert.equal(shapeRead(1), 1, "straight edge flag");
  const n = shapeRead(4) + 2;
  assert.equal(shapeRead(1), 1, "general line edge");
  let dx = shapeRead(n), dy = shapeRead(n);
  if (dx >= 2 ** (n - 1)) dx -= 2 ** n;
  if (dy >= 2 ** (n - 1)) dy -= 2 ** n;
  edges.push([dx, dy]);
}
assert.deepEqual(edges, [[2240, 0], [0, 1600], [-2240, 0], [0, -1600]], "rectangle edge geometry");
assert.equal(shapeRead(6), 0, "EndShapeRecord");
shapeBit = (shapeBit + 7) & ~7;
assert.equal(shapeBit >> 3, shape.end, "no extra shape payload");

const placement = tags[2];
assert.equal(placement.length, 9, "PlaceObject2 tag length");
offset = placement.bodyStart;
assert.equal(source[offset++], 0x06, "PlaceObject2 has character and matrix only");
assert.equal(source.readUInt16LE(offset), 1, "placement depth");
offset += 2;
assert.equal(source.readUInt16LE(offset), 1, "placed shape id");
offset += 2;
let matrixBit = offset * 8;
const matrixRead = count => {
  let value = 0;
  for (let i = 0; i < count; i++, matrixBit++) value = value * 2 + ((source[matrixBit >> 3] >> (7 - (matrixBit & 7))) & 1);
  return value;
};
assert.equal(matrixRead(1), 0, "no scale");
assert.equal(matrixRead(1), 0, "no rotation");
const translateBits = matrixRead(5);
assert.equal(matrixRead(translateBits), 480, "translation X in twips");
assert.equal(matrixRead(translateBits), 400, "translation Y in twips");
matrixBit = (matrixBit + 7) & ~7;
assert.equal(matrixBit >> 3, placement.end, "no extra placement fields");

const hash = createHash("sha256").update(source).digest("hex");
console.log(`Static SWF structure validated: ${source.length} bytes; sha256=${hash}`);
console.log("PASS header, length, stage, rate/count, exact tags, geometry, colors, placement, forbidden-tag exclusion, and no trailing bytes.");
