/**
 * @file        scripts/fixtures/writers/ansi.ts
 * @purpose     Deterministic ANSI/BBS art fixtures: CP437 bytes, ECMA-48 subset,
 *              SAUCE metadata, EOF marker.
 * @layer       dev tooling
 */

import { ascii, concatBytes, u8 } from '../lib.ts';
import { buildSauce, EOF_MARKER } from './sauce.ts';

/** CP437 code points for the glyphs used by the fixtures. Throws on anything else. */
const CP437: Record<string, number> = {
  ' ': 0x20, '!': 0x21, '(': 0x28, ')': 0x29, '*': 0x2a, '+': 0x2b, '-': 0x2d,
  '.': 0x2e, '/': 0x2f, ':': 0x3a, '[': 0x5b, ']': 0x5d, '=': 0x3d, '>': 0x3e, '@': 0x40,
  '0': 0x30, '1': 0x31, '2': 0x32, '3': 0x33, '4': 0x34,
  '5': 0x35, '6': 0x36, '7': 0x37, '8': 0x38, '9': 0x39,
  A: 0x41, B: 0x42, C: 0x43, D: 0x44, E: 0x45, F: 0x46, G: 0x47,
  H: 0x48, I: 0x49, J: 0x4a, K: 0x4b, L: 0x4c, M: 0x4d, N: 0x4e,
  O: 0x4f, P: 0x50, Q: 0x51, R: 0x52, S: 0x53, T: 0x54, U: 0x55,
  V: 0x56, W: 0x57, X: 0x58, Y: 0x59, Z: 0x5a,
  a: 0x61, b: 0x62, c: 0x63, d: 0x64, e: 0x65, f: 0x66, g: 0x67,
  h: 0x68, i: 0x69, j: 0x6a, k: 0x6b, l: 0x6c, m: 0x6d, n: 0x6e,
  o: 0x6f, p: 0x70, q: 0x71, r: 0x72, s: 0x73, t: 0x74, u: 0x75,
  v: 0x76, w: 0x77, x: 0x78, y: 0x79, z: 0x7a,
  // Box drawing and block glyphs.
  '╔': 0xc9, '╗': 0xbb, '╚': 0xc8, '╝': 0xbc, '═': 0xcd, '║': 0xba,
  '╠': 0xcc, '╣': 0xb9, '░': 0xb0, '▒': 0xb1, '▓': 0xb2, '█': 0xdb,
  '▀': 0xdf, '▄': 0xdc, '·': 0xfa,
};

function encodeCp437(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = CP437[text[i]];
    if (code === undefined) {
      throw new Error(`ansi fixture: no CP437 mapping for '${text[i]}' (index ${i})`);
    }
    out[i] = code;
  }
  return out;
}

interface Segment {
  /** SGR parameter string, e.g. `1;37`. */
  sgr: string;
  text: string;
}

/** Accumulates ANSI escape sequences and CP437 text into one byte stream. */
class AnsiStream {
  private readonly parts: Uint8Array[] = [];

  esc(parameters: string): this {
    this.parts.push(u8(0x1b), ascii('['), ascii(parameters));
    return this;
  }

  text(value: string): this {
    this.parts.push(encodeCp437(value));
    return this;
  }

  /** Draws `  ║ <segments padded to innerWidth> ║` in the given border colour. */
  boxedLine(borderSgr: string, segments: Segment[], innerWidth: number): this {
    this.esc(`0;${borderSgr}m`).text('  ║');
    let used = 0;
    for (const segment of segments) {
      this.esc(`0;${segment.sgr}m`).text(segment.text);
      used += segment.text.length;
    }
    this.esc(`0;${borderSgr}m`);
    this.text(' '.repeat(Math.max(0, innerWidth - used)));
    this.text('║');
    return this;
  }

  boxEdge(borderSgr: string, left: string, fill: string, right: string, innerWidth: number): this {
    this.esc(`0;${borderSgr}m`).text('  ' + left + fill.repeat(innerWidth) + right);
    return this;
  }

  toBytes(): Uint8Array {
    return concatBytes(...this.parts);
  }
}

const INNER_WIDTH = 70;

/** 80-column BBS logon screen with SAUCE metadata, EOF marker and iCE blink demo. */
function buildBbsArt(): Uint8Array {
  const s = new AnsiStream();
  s.esc('0m').esc('2J').esc('1;1H');
  s.boxEdge('36', '╔', '═', '╗', INNER_WIDTH);
  s.esc('2;1H').boxedLine(
    '36',
    [
      { sgr: '1;37', text: 'R E V E N A N T   B B S' },
      { sgr: '0;33', text: '   ·   ' },
      { sgr: '0;37', text: 'e s t .  1 9 9 3' },
    ],
    INNER_WIDTH,
  );
  s.esc('3;1H').boxEdge('36', '╠', '═', '╣', INNER_WIDTH);
  s.esc('4;1H').boxedLine(
    '36',
    [{ sgr: '1;32', text: ' [A] Archive    [F] Files    [M] Messages    [G] Goodbye' }],
    INNER_WIDTH,
  );
  s.esc('5;1H').boxEdge('36', '╚', '═', '╝', INNER_WIDTH);

  s.esc('7;1H').esc('0;37m').text('  SysOp: ');
  s.esc('1;37m').text('The Undertaker');
  s.esc('0;37m').text('   Node: ');
  s.esc('1;37m').text('1');
  s.esc('0;37m').text('   Baud: ');
  s.esc('1;37m').text('14400');

  // iCE / blink demo: blink + blue background, bright white text on row 8.
  s.esc('8;1H').esc('0;44m').text(' '.repeat(80));
  s.esc('8;3H').esc('5;37;44m').text('iCE COLOUR DEMO');
  s.esc('0;44m').text('  blink on blue - toggled by the iCE switch');
  s.esc('0m');

  s.esc('9;1H').esc('1;31m').text('  WARNING:');
  s.esc('0;37m').text(' This board is haunted. Every file here outlived its software.');

  s.esc('10;1H').esc('0;33m').text('  ');
  s.text('░▒▓██████████▓▒░  ');
  s.esc('0;32m').text('the dead speak in cp437');
  s.esc('0;33m').text('  ░▒▓██████████▓▒░');

  s.esc('11;1H').esc('0;32m').text('  Press ');
  s.esc('1;33m').text('[ENTER]');
  s.esc('0;32m').text(' to resurrect a file...');
  s.esc('K');

  // Column 7 + 68 characters ends at column 74, inside the 80-column screen (it used to wrap).
  s.esc('13;7H').esc('0;35m').text('Bulletin: the archive is open. All files verified by 1993 standards.');
  s.esc('0m');

  const art = s.toBytes();
  return concatBytes(
    art,
    u8(EOF_MARKER),
    buildSauce({
      fileSize: art.length,
      title: 'Revenant BBS Demo Art',
      author: 'The Undertaker',
      group: 'Revenant',
      date: '20261123',
      dataType: 1,
      fileType: 1,
      tInfo1: 80,
      tInfo2: 13,
      tFlags: 0, // blink enabled (tFlags bit 0 clear)
    }),
  );
}

/** 80-column menu screen: no SAUCE, heavy cursor addressing, save/restore, shading. */
function buildDialupMenu(): Uint8Array {
  const s = new AnsiStream();
  s.esc('0m').esc('2J').esc('1;1H');
  s.esc('0;44m').text(' '.repeat(80));
  s.esc('2;1H').esc('1;33;44m').text('  MAIN MENU');
  s.esc('0;37;44m').text(' '.repeat(61));
  s.esc('0m');

  s.esc('4;3H').esc('s');
  s.esc('0;37m').text('[');
  s.esc('1;37m').text('1');
  s.esc('0;37m').text('] ');
  s.esc('1;32m').text('Message Bases');
  s.esc('0;37m').text('    ');
  s.esc('0;37m').text('[');
  s.esc('1;37m').text('2');
  s.esc('0;37m').text('] ');
  s.esc('1;32m').text('File Areas');

  s.esc('6;3H').esc('0;37m').text('[');
  s.esc('1;37m').text('3');
  s.esc('0;37m').text('] ');
  s.esc('1;32m').text('Door Games');
  s.esc('0;37m').text('     ');
  s.esc('0;37m').text('[');
  s.esc('1;37m').text('4');
  s.esc('0;37m').text('] ');
  s.esc('1;32m').text('Goodbye');

  s.esc('8;1H').esc('0;36m').text('  ');
  s.text('▀▀▀▀▀▀▀▀▀▀');
  s.esc('0;34m').text('▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄');
  s.esc('0;35m').text('▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀');
  s.esc('0m');

  s.esc('10;3H').esc('0;31m').text('(c) 1993 Revenant BBS  ·  Node 1  ·  14400 baud');
  s.esc('K');
  s.esc('u');
  s.esc('11;1H').esc('0;37m').text('  Selection: ');
  s.esc('0m');

  return s.toBytes();
}

export interface AnsiFixture {
  path: string;
  formatId: string;
  bytes: Uint8Array;
  notes: string;
}

export function buildAnsiFixtures(): AnsiFixture[] {
  return [
    {
      path: 'fixtures/ansi/bbs-art.ans',
      formatId: 'ansi',
      bytes: buildBbsArt(),
      notes:
        '80x13 logon screen; CP437 box drawing and blocks; blink/iCE row; ESC[K; ' +
        'SAUCE v00 with title/author/group; EOF marker before SAUCE.',
    },
    {
      path: 'fixtures/ansi/dialup-menu.ans',
      formatId: 'ansi',
      bytes: buildDialupMenu(),
      notes:
        '80x11 menu; background SGR colours; cursor addressing; ESC[s/ESC[u ' +
        'save-restore; ESC[K. No SAUCE record.',
    },
  ];
}
