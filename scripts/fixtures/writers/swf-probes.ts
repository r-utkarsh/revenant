/**
 * @file        scripts/fixtures/writers/swf-probes.ts
 * @purpose     Self-authored SWF security probes for the browser e2e (not app fixtures, not in MANIFEST):
 *              AVM1 XMLSocket, loadMovieNum (image), Sound.loadSound, LocalConnection, ExternalInterface,
 *              an endless loop (execution limit), and AS3 URLLoader / navigateToURL (_top, _blank).
 * @layer       dev tooling
 * @reference   SWF 19 spec: AVM1 actions (ActionPush types 0 string, 5 boolean, 7 int; SetVariable 0x1D,
 *              GetVariable 0x1C, GetMember 0x4E, NewObject 0x40, CallMethod 0x52, Pop 0x17, SetProperty 0x23,
 *              GetURL 0x83, Jump 0x99), FileAttributes (69), DoABC (82). AVM2 overview: abcFile layout,
 *              QName 0x07, PackageNamespace 0x16, opcodes getlocal0 D0, pushscope 30, findpropstrict 5D,
 *              pushstring 2C, constructprop 4A, callpropvoid 4F, returnvoid 47.
 * @invariants  Every URL targets loopback (127.0.0.1:8791 or :8792). AVM1 probes draw a phosphor
 *              rectangle and hide _root only after the probe action, so a screenshot without phosphor
 *              proves the script ran past the probe (an execution marker, not a security result).
 */

import { ascii, concatBytes, u16le, u32le, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';

export const PROBE_ORIGIN = 'http://127.0.0.1:8791';
export const SOCKET_PROBE_PORT = 8792;
/** Marker colour drawn by every AVM1 probe until its script hides _root. */
export const PROBE_MARKER_RGB = [0x7c, 0xff, 0xb2] as const;

function tag(code: number, body: Uint8Array): Uint8Array {
  if (body.length < 0x3f) return concatBytes(u16le((code << 6) | body.length), body);
  return concatBytes(u16le((code << 6) | 0x3f), u32le(body.length), body);
}

class Bits {
  private readonly bits: number[] = [];
  w(value: number, count: number): this {
    const v = value < 0 ? 2 ** count + value : value;
    for (let i = count - 1; i >= 0; i--) this.bits.push(Math.floor(v / 2 ** i) & 1);
    return this;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((b, i) => {
      if (b) out[i >> 3] |= 0x80 >> (i & 7);
    });
    return out;
  }
}

/** 160x120 px RECT (3200 x 2400 twips, 13-bit signed fields). */
const stageRect = (): Uint8Array => new Bits().w(13, 5).w(0, 13).w(3200, 13).w(0, 13).w(2400, 13).bytes();

/** DefineShape id 1: full-stage phosphor rectangle. Record flags follow the spike's static baseline. */
function markerShape(): Uint8Array {
  const styles = u8(1, 0x00, ...PROBE_MARKER_RGB, 0);
  const r = new Bits().w(1, 4).w(0, 4);
  r.w(0, 1).w(0, 1).w(0, 1).w(1, 1).w(0, 1).w(1, 1).w(11, 5).w(0, 11).w(0, 11).w(1, 1);
  for (const [dx, dy] of [[3200, 0], [0, 2400], [-3200, 0], [0, -2400]] as const) {
    r.w(1, 1).w(1, 1).w(12, 4).w(1, 1).w(dx, 14).w(dy, 14);
  }
  r.w(0, 6);
  return tag(2, concatBytes(u16le(1), stageRect(), styles, r.bytes()));
}

const placeMarker = (): Uint8Array => tag(26, concatBytes(u8(0x02), u16le(1), u16le(1)));
const showFrame = (): Uint8Array => tag(1, new Uint8Array(0));
const end = (): Uint8Array => tag(0, new Uint8Array(0));

// ── AVM1 ──────────────────────────────────────────────────────────────────────
type PushValue = string | number | boolean;

function push(...values: PushValue[]): Uint8Array {
  const items = values.map((v) =>
    typeof v === 'string'
      ? concatBytes(u8(0), ascii(v), u8(0))
      : typeof v === 'boolean'
        ? u8(5, v ? 1 : 0)
        : concatBytes(u8(7), u32le(v >>> 0)),
  );
  const body = concatBytes(...items);
  return concatBytes(u8(0x96), u16le(body.length), body);
}
const op = (code: number): Uint8Array => u8(code);
const SET_VARIABLE = 0x1d;
const GET_VARIABLE = 0x1c;
const GET_MEMBER = 0x4e;
const NEW_OBJECT = 0x40;
const CALL_METHOD = 0x52;
const POP = 0x17;
const SET_PROPERTY = 0x23;
const PROP_VISIBLE = 7;

/** name = new Klass() */
const newObject = (name: string, klass: string): Uint8Array => concatBytes(push(name, 0, klass), op(NEW_OBJECT), op(SET_VARIABLE));
/** name.method(...args), result dropped. AVM1 pops method, object, argc, then the args (first arg on top). */
const callMethod = (name: string, method: string, args: PushValue[]): Uint8Array =>
  concatBytes(push(...[...args].reverse(), args.length, name), op(GET_VARIABLE), push(method), op(CALL_METHOD), op(POP));
function getUrl(url: string, target: string): Uint8Array {
  const body = concatBytes(ascii(url), u8(0), ascii(target), u8(0));
  return concatBytes(u8(0x83), u16le(body.length), body);
}
/** _root._visible = false: the execution marker disappears only if the script got this far. */
const hideRoot = (): Uint8Array => concatBytes(push('', PROP_VISIBLE, false), op(SET_PROPERTY));
/** Jump -5: back to its own first byte, forever. */
const endlessLoop = (): Uint8Array => concatBytes(u8(0x99), u16le(2), u16le(0xfffb));

function avm1Movie(actions: Uint8Array): Uint8Array {
  const body = concatBytes(
    stageRect(),
    u16le(12 << 8),
    u16le(1),
    tag(9, u8(0x07, 0x08, 0x0a)),
    markerShape(),
    placeMarker(),
    tag(12, concatBytes(actions, u8(0))),
    showFrame(),
    end(),
  );
  return concatBytes(ascii('FWS'), u8(8), u32le(8 + body.length), body);
}

// ── AVM2 (AS3) ────────────────────────────────────────────────────────────────
function u30(value: number): Uint8Array {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v) byte |= 0x80;
    out.push(byte);
  } while (v);
  return Uint8Array.from(out);
}
function abcString(s: string): Uint8Array {
  const bytes = new TextEncoder().encode(s);
  return concatBytes(u30(bytes.length), bytes);
}

const S = { empty: 1, flashNet: 2, URLRequest: 3, navigateToURL: 4, URLLoader: 5, load: 6, url: 7, target: 8 } as const;
const MN = { URLRequest: 1, navigateToURL: 2, URLLoader: 3, load: 4 } as const;

/** One-script ABC whose script initialiser runs `code` (string 7 = url, string 8 = target). */
function abc(url: string, target: string, code: number[], maxStack: number): Uint8Array {
  const strings = ['', 'flash.net', 'URLRequest', 'navigateToURL', 'URLLoader', 'load', url, target];
  // ns 1 = package flash.net, ns 2 = public (package '').
  const namespaces = [u8(0x16, ...u30(S.flashNet)), u8(0x16, ...u30(S.empty))];
  const qname = (ns: number, name: number): Uint8Array => concatBytes(u8(0x07), u30(ns), u30(name));
  const multinames = [qname(1, S.URLRequest), qname(1, S.navigateToURL), qname(1, S.URLLoader), qname(2, S.load)];
  return concatBytes(
    u16le(16), // minor_version
    u16le(46), // major_version
    u30(0), // int_count
    u30(0), // uint_count
    u30(0), // double_count
    u30(strings.length + 1),
    ...strings.map(abcString),
    u30(namespaces.length + 1),
    ...namespaces,
    u30(0), // ns_set_count
    u30(multinames.length + 1),
    ...multinames,
    u30(1), // method_count
    concatBytes(u30(0), u30(0), u30(0), u8(0)), // no params, any return, no name, no flags
    u30(0), // metadata_count
    u30(0), // class_count
    u30(1), // script_count
    concatBytes(u30(0), u30(0)), // init = method 0, no traits
    u30(1), // method_body_count
    concatBytes(u30(0), u30(maxStack), u30(1), u30(0), u30(1), u30(code.length), Uint8Array.from(code), u30(0), u30(0)),
  );
}

const flat = (...parts: (number | Uint8Array)[]): number[] => parts.flatMap((p) => (typeof p === 'number' ? [p] : [...p]));

/** navigateToURL(new URLRequest(url), target) */
const as3Navigate = (): number[] =>
  flat(0xd0, 0x30, 0x5d, u30(MN.navigateToURL), 0x5d, u30(MN.URLRequest), 0x2c, u30(S.url), 0x4a, u30(MN.URLRequest), 1, 0x2c, u30(S.target), 0x4f, u30(MN.navigateToURL), 2, 0x47);
/** new URLLoader().load(new URLRequest(url)) */
const as3Load = (): number[] =>
  flat(0xd0, 0x30, 0x5d, u30(MN.URLLoader), 0x4a, u30(MN.URLLoader), 0, 0x5d, u30(MN.URLRequest), 0x2c, u30(S.url), 0x4a, u30(MN.URLRequest), 1, 0x4f, u30(MN.load), 1, 0x47);

function as3Movie(abcBytes: Uint8Array): Uint8Array {
  const body = concatBytes(
    stageRect(),
    u16le(12 << 8),
    u16le(1),
    tag(69, u32le(0x08)), // FileAttributes: ActionScript3
    tag(9, u8(0x07, 0x08, 0x0a)),
    tag(82, concatBytes(u32le(0), u8(0), abcBytes)), // DoABC, flags 0 (run now), empty name
    showFrame(),
    end(),
  );
  return concatBytes(ascii('FWS'), u8(10), u32le(8 + body.length), body);
}

// ── Probe list ────────────────────────────────────────────────────────────────
export interface ProbeSpec {
  id: string;
  /** What a failure would look like; the e2e checks for exactly this. */
  watch: 'network' | 'socket' | 'navigation' | 'popup' | 'message' | 'responsive';
  /** Script language; AVM1 probes carry the visible execution marker. */
  avm: 1 | 2;
  bytes: Uint8Array;
}

const probeUrl = (id: string, ext = ''): string => `${PROBE_ORIGIN}/probe/${id}${ext}?token=${id}`;

export function buildSwfProbes(): ProbeSpec[] {
  const eiUrl = probeUrl('avm1-ei-01');
  return [
    {
      id: 'sock-01',
      watch: 'socket',
      avm: 1,
      bytes: avm1Movie(concatBytes(newObject('s', 'XMLSocket'), callMethod('s', 'connect', ['127.0.0.1', SOCKET_PROBE_PORT]), hideRoot())),
    },
    { id: 'img-01', watch: 'network', avm: 1, bytes: avm1Movie(concatBytes(getUrl(probeUrl('avm1-img-01', '.png'), '_level1'), hideRoot())) },
    {
      id: 'snd-01',
      watch: 'network',
      avm: 1,
      bytes: avm1Movie(concatBytes(newObject('s', 'Sound'), callMethod('s', 'loadSound', [probeUrl('avm1-snd-01', '.mp3'), true]), hideRoot())),
    },
    {
      id: 'lc-01',
      watch: 'message',
      avm: 1,
      bytes: avm1Movie(
        concatBytes(
          newObject('lc', 'LocalConnection'),
          callMethod('lc', 'connect', ['revenant']),
          callMethod('lc', 'send', ['_revenant', 'hit', 'lc-01']),
          callMethod('lc', 'send', ['localhost:revenant', 'hit', 'lc-01']),
          hideRoot(),
        ),
      ),
    },
    {
      id: 'ei-01',
      watch: 'network',
      avm: 1,
      // flash.external.ExternalInterface.call("location.assign", url): would navigate the frame to the probe URL.
      bytes: avm1Movie(
        concatBytes(
          push(eiUrl, 'location.assign', 2, 'flash'),
          op(GET_VARIABLE),
          push('external'),
          op(GET_MEMBER),
          push('ExternalInterface'),
          op(GET_MEMBER),
          push('call'),
          op(CALL_METHOD),
          op(POP),
          hideRoot(),
        ),
      ),
    },
    { id: 'loop-01', watch: 'responsive', avm: 1, bytes: avm1Movie(concatBytes(endlessLoop(), hideRoot())) },
    { id: 'as3-net-01', watch: 'network', avm: 2, bytes: as3Movie(abc(probeUrl('as3-net-01'), '', as3Load(), 3)) },
    { id: 'as3-nav-01', watch: 'navigation', avm: 2, bytes: as3Movie(abc(probeUrl('as3-nav-01'), '_top', as3Navigate(), 4)) },
    { id: 'as3-pop-01', watch: 'popup', avm: 2, bytes: as3Movie(abc(probeUrl('as3-pop-01'), '_blank', as3Navigate(), 4)) },
  ];
}

export function buildSwfProbeFixtures(): GeneratedFixture[] {
  return buildSwfProbes().map((p) => ({
    path: `spike/ruffle-isolation/fixtures/probes/${p.id}.swf`,
    formatId: 'swf',
    bytes: p.bytes,
    notes: `${p.id} self-authored SWF security probe (AVM${p.avm}, watches ${p.watch}); loopback destination only.`,
  }));
}
