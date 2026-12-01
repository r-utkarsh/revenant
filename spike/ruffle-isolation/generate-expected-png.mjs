import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const WIDTH = 160;
const HEIGHT = 120;
const BACKGROUND = [8, 16, 32, 255];
const RECTANGLE = [255, 96, 0, 255];
const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const color = x >= 24 && x < 136 && y >= 20 && y < 100 ? RECTANGLE : BACKGROUND;
    const offset = (y * WIDTH + x) * 4;
    pixels.set(color, offset);
  }
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(name, data) {
  const type = Buffer.from(name, 'ascii');
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  type.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, 8 + data.length)), 8 + data.length);
  return result;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(WIDTH, 0);
ihdr.writeUInt32BE(HEIGHT, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const scanlines = Buffer.alloc(HEIGHT * (1 + WIDTH * 4));
for (let y = 0; y < HEIGHT; y++) {
  const row = y * (1 + WIDTH * 4);
  scanlines[row] = 0;
  pixels.copy(scanlines, row + 1, y * WIDTH * 4, (y + 1) * WIDTH * 4);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(scanlines)),
  chunk('IEND', Buffer.alloc(0)),
]);
const output = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'static-shape.expected.png');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, png);
console.log(`Wrote independently generated ${WIDTH}x${HEIGHT} expected PNG.`);
