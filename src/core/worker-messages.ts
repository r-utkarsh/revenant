// Hand-written worker message validators — no zod, no browser bundle impact.
// Only plain structural checks; every string is length-capped.

import type { Decoded, RevenantError } from './types.ts';
import { sanitiseString } from './sanitise.ts';

const MAX_STRING = 256;
const MAX_FACTS = 64;
const MAX_FACT_KEY = 64;
const MAX_LOSSES = 32;

type ToWorkerMsg =
  | { type: 'decode'; handlerId: string; bytes: Uint8Array; filename: string }
  | { type: 'abort' };

type FromWorkerMsg =
  | { type: 'progress'; fraction: number; note?: string }
  | { type: 'done'; decoded: Decoded<unknown>; sha256: string }
  | { type: 'error'; code: RevenantError['code']; message: string };

const VALID_CODES: ReadonlySet<RevenantError['code']> = new Set([
  'CORRUPT',
  'UNSUPPORTED',
  'TOO_LARGE',
  'ABORTED',
]);

const SHA256_RE = /^[0-9a-f]{64}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isUint8Array(v: unknown): v is Uint8Array {
  return v instanceof Uint8Array;
}

/** Strips control and bidi characters and caps length (contract rule 7). */
function capString(v: unknown): string {
  return typeof v === 'string' ? sanitiseString(v, MAX_STRING) : '';
}

/** Validates a main → worker message. Throws a plain Error on invalid input. */
export function validateToWorker(msg: unknown): ToWorkerMsg {
  if (!isPlainObject(msg)) {
    throw new Error('invalid to-worker message: not an object');
  }
  const type = msg.type;
  if (type === 'abort') {
    return { type: 'abort' };
  }
  if (type === 'decode') {
    const handlerId = capString(msg.handlerId);
    const filename = capString(msg.filename);
    if (!handlerId) {
      throw new Error("invalid to-worker 'decode': handlerId must be non-empty");
    }
    if (!isUint8Array(msg.bytes)) {
      throw new Error("invalid to-worker 'decode': bytes must be Uint8Array");
    }
    return { type: 'decode', handlerId, bytes: msg.bytes, filename };
  }
  throw new Error("invalid to-worker message: unknown type '" + String(type) + "'");
}

/** Validates a worker → main message. Throws a plain Error on invalid input. */
export function validateFromWorker(msg: unknown): FromWorkerMsg {
  if (!isPlainObject(msg)) {
    throw new Error('invalid from-worker message: not an object');
  }
  const type = msg.type;
  if (type === 'progress') {
    const fraction = msg.fraction;
    if (!isFiniteNumber(fraction) || fraction < 0 || fraction > 1) {
      throw new Error("invalid from-worker 'progress': fraction must be in [0, 1]");
    }
    const note = capString(msg.note);
    return { type: 'progress', fraction, ...(note ? { note } : {}) };
  }
  if (type === 'done') {
    if (!isPlainObject(msg.decoded)) {
      throw new Error("invalid from-worker 'done': decoded must be an object");
    }
    const sha256 = capString(msg.sha256);
    if (!SHA256_RE.test(sha256)) {
      throw new Error("invalid from-worker 'done': sha256 must be 64-char lowercase hex");
    }
    return {
      type: 'done',
      decoded: validateDecoded(msg.decoded),
      sha256,
    };
  }
  if (type === 'error') {
    const code = msg.code as RevenantError['code'];
    if (!VALID_CODES.has(code)) {
      throw new Error(`invalid from-worker 'error': unknown code '${String(code)}'`);
    }
    const message = capString(msg.message);
    if (!message) {
      throw new Error("invalid from-worker 'error': message must be non-empty");
    }
    return { type: 'error', code, message };
  }
  throw new Error("invalid from-worker message: unknown type '" + String(type) + "'");
}

/** Validates a decoded payload before it crosses into the UI. */
export function validateDecoded(decoded: unknown): Decoded<unknown> {
  if (!isPlainObject(decoded)) {
    throw new Error('invalid decoded payload: not an object');
  }
  const fidelity = decoded.fidelity;
  if (fidelity !== 'full' && fidelity !== 'partial' && fidelity !== 'degraded') {
    throw new Error("invalid decoded payload: fidelity must be 'full' | 'partial' | 'degraded'");
  }
  const rawFacts = decoded.facts;
  if (!isPlainObject(rawFacts)) {
    throw new Error('invalid decoded payload: facts must be an object');
  }
  const rawLosses = decoded.losses;
  if (!Array.isArray(rawLosses) || !rawLosses.every((l) => typeof l === 'string')) {
    throw new Error('invalid decoded payload: losses must be string[]');
  }
  // Facts and losses are file-derived and shown in the UI and report: sanitise, cap and copy into
  // a prototype-free object so a key such as "__proto__" stays plain data (rule 9).
  const facts: Record<string, string | number> = Object.create(null);
  for (const [key, value] of Object.entries(rawFacts).slice(0, MAX_FACTS)) {
    const safeKey = sanitiseString(key, MAX_FACT_KEY);
    if (!safeKey) continue;
    if (typeof value === 'string') facts[safeKey] = sanitiseString(value, MAX_STRING);
    else if (isFiniteNumber(value)) facts[safeKey] = value;
  }
  const losses = rawLosses
    .slice(0, MAX_LOSSES)
    .map((l) => sanitiseString(l, MAX_STRING))
    .filter((l) => l.length > 0);
  return {
    payload: decoded.payload,
    facts,
    fidelity,
    losses,
  } as Decoded<unknown>;
}
