import { RevenantError } from './types.ts';
import type { FileProbe } from './types.ts';

const HEAD_BYTES = 4096;
const TAIL_BYTES = 4096;
const SOFT_SIZE_LIMIT = 64 * 1024 * 1024; // 64 MB

export async function probeFile(file: File): Promise<FileProbe> {
  if (file.size > SOFT_SIZE_LIMIT) {
    throw new RevenantError(
      'TOO_LARGE',
      `File is ${file.size} bytes, which exceeds the 64 MB limit`,
    );
  }

  const headEnd = Math.min(HEAD_BYTES, file.size);
  const tailStart = Math.max(headEnd, file.size - TAIL_BYTES);

  const [headBuf, tailBuf] = await Promise.all([
    file.slice(0, headEnd).arrayBuffer(),
    file.slice(tailStart).arrayBuffer(),
  ]);

  return {
    name: file.name,
    size: file.size,
    head: new Uint8Array(headBuf),
    tail: new Uint8Array(tailBuf),
  };
}
