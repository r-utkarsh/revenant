import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync, statSync, realpathSync, lstatSync } from 'node:fs';
import { EOL } from 'node:os';
import { resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ── Path safety ────────────────────────────────────────────────────────────────
// ROOT is derived from the script's own location so it is correct regardless
// of which directory the caller runs from.
const ROOT = realpathSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../fixtures'),
);

const MAX_FILE_BYTES = 64 * 1024 * 1024; // 64 MB

function safe(p: string): string {
  const full = resolve(ROOT, p);

  // Reject traversals before touching the filesystem.
  if (full !== ROOT && !full.startsWith(ROOT + sep)) {
    throw new Error(`Path '${p}' resolves outside fixtures/ — access denied.`);
  }

  // Reject symlinks: a symlink could point outside fixtures/ even when the
  // lexical path appears safe.
  const stat = lstatSync(full);
  if (stat.isSymbolicLink()) {
    throw new Error(`Symlinks are not allowed: '${p}'`);
  }

  // Resolve any remaining symlink components in parent directories and
  // re-check the real path.
  const real = realpathSync(full);
  if (real !== ROOT && !real.startsWith(ROOT + sep)) {
    throw new Error(`Resolved path '${p}' escapes fixtures/ — access denied.`);
  }

  return real;
}

function readCapped(path: string): Buffer {
  const stats = statSync(path);
  if (stats.size > MAX_FILE_BYTES) {
    throw new Error(
      `File exceeds the 64 MB read cap (${stats.size} bytes): '${path}'`,
    );
  }
  return readFileSync(path);
}

// ── Server ─────────────────────────────────────────────────────────────────────

const server = new McpServer({ name: 'revenant-bytes', version: '0.1.0' });

// ── Tool: hexdump ──────────────────────────────────────────────────────────────

server.registerTool(
  'hexdump',
  {
    description:
      'Hex and ASCII dump of a byte range of a fixture file. ' +
      'path is relative to fixtures/. offset defaults to 0, length defaults to 128, max 512.',
    inputSchema: {
      path: z.string().describe('Path relative to fixtures/'),
      offset: z.number().int().min(0).default(0).describe('Start offset in bytes'),
      length: z
        .number()
        .int()
        .min(1)
        .max(512)
        .default(128)
        .describe('Number of bytes to dump (max 512)'),
    },
  },
  async ({ path, offset, length }) => {
    const buf = readCapped(safe(path)).subarray(offset, offset + length);
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i += 16) {
      const row = buf.subarray(i, i + 16);
      const hex = [...row]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ')
        .padEnd(47);
      const asc = [...row]
        .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.'))
        .join('');
      lines.push(
        (offset + i).toString(16).padStart(8, '0') + '  ' + hex + '  ' + asc,
      );
    }
    return { content: [{ type: 'text', text: lines.join(EOL) }] };
  },
);

// ── Tool: find_bytes ───────────────────────────────────────────────────────────

server.registerTool(
  'find_bytes',
  {
    description:
      'Search for a hex byte sequence in a fixture file and return all offsets where it occurs. ' +
      'hex is a space-separated hex string, e.g. "46 57 53" for FWS.',
    inputSchema: {
      path: z.string().describe('Path relative to fixtures/'),
      hex: z
        .string()
        .describe('Space-separated hex bytes to find, e.g. "46 57 53"'),
    },
  },
  async ({ path, hex }) => {
    const needle = hex
      .trim()
      .split(/\s+/)
      .map((h) => {
        const v = parseInt(h, 16);
        if (isNaN(v) || v < 0 || v > 255)
          throw new Error(`Invalid hex byte: '${h}'`);
        return v;
      });

    if (needle.length === 0) throw new Error('hex must contain at least one byte');

    const buf = readCapped(safe(path));
    const offsets: number[] = [];

    outer: for (let i = 0; i <= buf.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) {
        if (buf[i + j] !== needle[j]) continue outer;
      }
      offsets.push(i);
    }

    const text =
      offsets.length === 0
        ? 'Pattern not found.'
        : offsets
            .map((o) => `0x${o.toString(16).padStart(8, '0')} (${o})`)
            .join(EOL);

    return { content: [{ type: 'text', text }] };
  },
);

// ── Tool: read_struct ──────────────────────────────────────────────────────────

type FieldType = 'u8' | 'u16le' | 'u32le' | 'ascii';

interface Field {
  name: string;
  type: FieldType;
  length?: number; // only for 'ascii'
}

const MAX_FIELDS = 32;
const MAX_ASCII_LENGTH = 256;

const FieldSchema = z.object({
  name: z.string(),
  type: z.enum(['u8', 'u16le', 'u32le', 'ascii']),
  length: z.number().int().min(1).max(MAX_ASCII_LENGTH).optional(),
});

server.registerTool(
  'read_struct',
  {
    description:
      'Read a sequence of typed fields from a fixture file starting at offset. ' +
      `Each field has a name, type (u8|u16le|u32le|ascii), and an optional length (for ascii, max ${MAX_ASCII_LENGTH}). ` +
      `Maximum ${MAX_FIELDS} fields per call. Returns a table of name=value pairs.`,
    inputSchema: {
      path: z.string().describe('Path relative to fixtures/'),
      offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe('Start offset in bytes'),
      fields: z
        .array(FieldSchema)
        .min(1)
        .max(MAX_FIELDS)
        .describe(`Fields to read in order (max ${MAX_FIELDS})`),
    },
  },
  async ({ path, offset, fields }) => {
    const buf = readCapped(safe(path));
    const results: string[] = [];
    let cursor = offset;

    for (const field of fields as Field[]) {
      let value: string | number;

      switch (field.type) {
        case 'u8': {
          if (cursor >= buf.length)
            throw new Error(`Offset ${cursor} out of bounds`);
          value = buf[cursor];
          cursor += 1;
          break;
        }
        case 'u16le': {
          if (cursor + 2 > buf.length)
            throw new Error(`Offset ${cursor} out of bounds for u16le`);
          value = buf[cursor] | (buf[cursor + 1] << 8);
          cursor += 2;
          break;
        }
        case 'u32le': {
          if (cursor + 4 > buf.length)
            throw new Error(`Offset ${cursor} out of bounds for u32le`);
          value =
            (buf[cursor] |
              (buf[cursor + 1] << 8) |
              (buf[cursor + 2] << 16) |
              (buf[cursor + 3] << 24)) >>>
            0; // keep unsigned
          cursor += 4;
          break;
        }
        case 'ascii': {
          const len = field.length ?? 1;
          // len is already capped at MAX_ASCII_LENGTH by the zod schema above
          if (cursor + len > buf.length)
            throw new Error(
              `Offset ${cursor} out of bounds for ascii[${len}]`,
            );
          value = buf.subarray(cursor, cursor + len).toString('ascii');
          cursor += len;
          break;
        }
      }

      const hex =
        typeof value === 'number'
          ? ` (0x${value.toString(16).toUpperCase()})`
          : '';
      results.push(`${field.name} = ${JSON.stringify(value)}${hex}`);
    }

    return { content: [{ type: 'text', text: results.join(EOL) }] };
  },
);

// ── Tool: file_stats ───────────────────────────────────────────────────────────

server.registerTool(
  'file_stats',
  {
    description:
      'Returns size (bytes), Shannon entropy (bits per byte, 0–8) and printable-ASCII ratio for a fixture file.',
    inputSchema: {
      path: z.string().describe('Path relative to fixtures/'),
    },
  },
  async ({ path }) => {
    const fullPath = safe(path);
    const stat = statSync(fullPath);
    const buf = readCapped(fullPath);

    // Shannon entropy over byte values
    const freq = new Float64Array(256);
    for (const b of buf) freq[b]++;
    let entropy = 0;
    for (const f of freq) {
      if (f > 0) {
        const p = f / buf.length;
        entropy -= p * Math.log2(p);
      }
    }

    // Printable ASCII: 0x20–0x7E
    let printable = 0;
    for (const b of buf) {
      if (b >= 0x20 && b <= 0x7e) printable++;
    }
    const printableRatio = buf.length > 0 ? printable / buf.length : 0;

    const lines = [
      `size            = ${stat.size} bytes`,
      `shannon_entropy = ${entropy.toFixed(4)} bits/byte`,
      `printable_ratio = ${(printableRatio * 100).toFixed(2)}%`,
    ];

    return { content: [{ type: 'text', text: lines.join(EOL) }] };
  },
);

// ── Connect ────────────────────────────────────────────────────────────────────

await server.connect(new StdioServerTransport());
