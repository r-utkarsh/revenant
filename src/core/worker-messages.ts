// Hand-written worker message validators — no zod, no browser bundle impact.
// Only plain structural checks; every string is length-capped.

import type { Decoded, RevenantError } from './types.ts';

const MAX_STRING = 256;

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

function capString(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, MAX_STRING) : '';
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
      decoded: msg.decoded as unknown as Decoded<unknown>,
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
  const facts = decoded.facts;
  if (!isPlainObject(facts)) {
    throw new Error('invalid decoded payload: facts must be an object');
  }
  const losses = decoded.losses;
  if (!Array.isArray(losses) || !losses.every((l) => typeof l === 'string')) {
    throw new Error('invalid decoded payload: losses must be string[]');
  }
  return {
    payload: decoded.payload,
    facts,
    fidelity,
    losses,
  } as Decoded<unknown>;
}
