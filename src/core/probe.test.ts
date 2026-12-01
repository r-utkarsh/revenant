import { describe, it, expect } from 'vitest';
import { probeFile } from './probe.ts';

// jsdom 24 does not implement Blob.prototype.arrayBuffer(). Patch it once so
// probeFile (which calls file.slice().arrayBuffer()) can read bytes in tests.
if (typeof Blob.prototype.arrayBuffer !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- jsdom shim for tests
  (Blob.prototype as any).arrayBuffer = async function (this: Blob): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(this);
    });
  };
}

function fileWith(bytes: Uint8Array, name = 'test.bin'): File {
  return new File([bytes.buffer as ArrayBuffer], name);
}

describe('probeFile', () => {
  it('throws TOO_LARGE for a file above 64 MB', async () => {
    const bigFile = new File([], 'big.bin');
    Object.defineProperty(bigFile, 'size', { value: 64 * 1024 * 1024 + 1 });

    await expect(probeFile(bigFile)).rejects.toMatchObject({
      code: 'TOO_LARGE',
    });
  });

  it('head and tail both contain the entire file when smaller than 4096 bytes', async () => {
    const data = new Uint8Array([70, 87, 83, 1]); // FWS\x01
    const probe = await probeFile(fileWith(data, 'tiny.swf'));

    expect(probe.size).toBe(4);
    expect(probe.head).toEqual(data);
    expect(probe.tail).toEqual(data);
    expect(probe.name).toBe('tiny.swf');
  });

  it('tail is the last 4096 bytes for larger files', async () => {
    const data = new Uint8Array(5000);
    data.fill(0);
    data[4999] = 0xab; // last byte marker
    const probe = await probeFile(fileWith(data, 'big.bin'));

    expect(probe.size).toBe(5000);
    expect(probe.head.length).toBe(4096);
    expect(probe.tail.length).toBe(4096);
    expect(probe.tail[4095]).toBe(0xab);
    expect(probe.tail[0]).toBe(data[904]); // 5000 - 4096 = 904
  });

  it('overlap is allowed for files under 8192 bytes', async () => {
    const data = new Uint8Array(6000);
    data.fill(0);
    data[5999] = 0xcd;
    const probe = await probeFile(fileWith(data, 'mid.bin'));

    expect(probe.size).toBe(6000);
    expect(probe.head.length).toBe(4096);
    expect(probe.tail.length).toBe(4096);
    expect(probe.tail[4095]).toBe(0xcd);
  });

  it('sanitises the filename', async () => {
    const probe = await probeFile(fileWith(new Uint8Array([1]), 'evil\u202Ename.swf'));
    expect(probe.name).toBe('evilname.swf');
  });

  it('does not read the full file for sniffing', async () => {
    // head is capped at 4096 even for a multi-MB file
    const data = new Uint8Array(100_000);
    data[0] = 0x46; // 'F'
    data[99999] = 0xab;
    const probe = await probeFile(fileWith(data, 'large.bin'));

    expect(probe.size).toBe(100_000);
    expect(probe.head.length).toBe(4096);
    expect(probe.head[0]).toBe(0x46);
    expect(probe.tail.length).toBe(4096);
    expect(probe.tail[4095]).toBe(0xab);
  });
});
