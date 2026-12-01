// File probe for identification: reads only the first and last 4096 bytes plus
// the exact size. Filenames are sanitised before they reach the UI or the Morgue.
//
// probeFile(file) -> FileProbe | throws RevenantError('TOO_LARGE')

import { RevenantError } from './types.ts';
import type { FileProbe } from './types.ts';
import { sanitiseFilename } from './sanitise.ts';

const HEAD_BYTES = 4096;
const TAIL_BYTES = 4096;
export const SOFT_SIZE_LIMIT = 64 * 1024 * 1024; // 64 MB, blueprint §6

export async function probeFile(file: File): Promise<FileProbe> {
  if (file.size > SOFT_SIZE_LIMIT) {
    throw new RevenantError(
      'TOO_LARGE',
      `File is ${file.size} bytes, which exceeds the 64 MB limit`,
    );
  }

  const size = file.size;
  const headEnd = Math.min(HEAD_BYTES, size);
  // Always the final min(4096, size) bytes. For files under 8 KB this overlaps
  // with the head, which is allowed and gives tail-based sniffers (SAUCE, TGA)
  // the bytes they need.
  const tailStart = Math.max(0, size - TAIL_BYTES);

  const [headBuf, tailBuf] = await Promise.all([
    file.slice(0, headEnd).arrayBuffer(),
    file.slice(tailStart, size).arrayBuffer(),
  ]);

  return {
    name: sanitiseFilename(file.name),
    size,
    head: new Uint8Array(headBuf),
    tail: new Uint8Array(tailBuf),
  };
}
