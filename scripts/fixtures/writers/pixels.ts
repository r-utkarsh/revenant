/**
 * @file        scripts/fixtures/writers/pixels.ts
 * @purpose     Deterministic pixel source shared by the PCX and TGA fixtures so a
 *              human can see the same motif in every image format.
 * @layer       dev tooling
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Role of a pixel in the motif: 0 background, 1 frame, 2 moon, 3 stone, 4 ground. */
export type Role = 0 | 1 | 2 | 3 | 4;

/** 16-colour EGA palette (index value = classic PC palette). */
export const PALETTE16: Rgb[] = [
  { r: 0, g: 0, b: 0 },
  { r: 0, g: 0, b: 170 },
  { r: 0, g: 170, b: 0 },
  { r: 0, g: 170, b: 170 },
  { r: 170, g: 0, b: 0 },
  { r: 170, g: 0, b: 170 },
  { r: 170, g: 85, b: 0 },
  { r: 170, g: 170, b: 170 },
  { r: 85, g: 85, b: 85 },
  { r: 85, g: 85, b: 255 },
  { r: 85, g: 255, b: 85 },
  { r: 85, g: 255, b: 255 },
  { r: 255, g: 85, b: 85 },
  { r: 255, g: 85, b: 255 },
  { r: 255, g: 255, b: 85 },
  { r: 255, g: 255, b: 255 },
];

/** Crypt palette: role colours at fixed indices 0-4, then a 6x6x6 cube and a grey ramp. */
export const PALETTE256: Rgb[] = (() => {
  const palette: Rgb[] = [
    { r: 0x07, g: 0x08, b: 0x0a }, // 0 background --bg
    { r: 0x7c, g: 0xff, b: 0xb2 }, // 1 phosphor frame
    { r: 0xff, g: 0x6a, b: 0x3d }, // 2 ember moon
    { r: 0xe8, g: 0xe2, b: 0xd0 }, // 3 bone headstone
    { r: 0x3a, g: 0x3f, b: 0x4b }, // 4 grave ground
  ];
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette.push({ r: r * 51, g: g * 51, b: b * 51 });
      }
    }
  }
  for (let i = 0; i < 35; i++) {
    const v = Math.round((i / 34) * 255);
    palette.push({ r: v, g: v, b: v });
  }
  return palette.slice(0, 256);
})();

/** Maps a motif role onto the 256-colour palette (roles sit at indices 0-4). */
export const ROLE_TO_256: number[] = [0, 1, 2, 3, 4];
/** Maps a motif role onto the EGA 16-colour palette. */
export const ROLE_TO_16: number[] = [0, 10, 12, 7, 8];

/** RGB for a motif role (used by true-colour TGA fixtures). */
export const ROLE_TO_RGB: Rgb[] = [
  PALETTE256[0],
  PALETTE256[1],
  PALETTE256[2],
  PALETTE256[3],
  PALETTE256[4],
];

/** Deterministic crypt motif. All arithmetic is integer so output is byte-stable. */
export function motifRole(x: number, y: number, width: number, height: number): Role {
  const w = width - 1;
  const h = height - 1;
  // 2px frame around the whole image.
  if (x < 2 || y < 2 || x > w - 2 || y > h - 2) return 1;

  // Moon: circle at (0.72w, 0.30h), radius 0.18h.
  const moonX = Math.round(w * 0.72);
  const moonY = Math.round(h * 0.3);
  const moonR = Math.round(h * 0.18);
  const dx = x - moonX;
  const dy = y - moonY;
  if (dx * dx + dy * dy <= moonR * moonR) return 2;

  // Ground band below 88% height.
  if (y > Math.round(h * 0.88)) return 4;

  // Headstone: rounded arch from 0.26w to 0.50w, top at 0.34h, bottom in the ground.
  const left = Math.round(w * 0.26);
  const right = Math.round(w * 0.5);
  const top = Math.round(h * 0.34);
  const bottom = Math.round(h * 0.9);
  if (y >= top && y <= bottom && x >= left && x <= right) {
    const archRadius = (right - left) / 2;
    const archY = top + archRadius;
    if (y < archY) {
      const ax = x - (left + archRadius);
      const ay = y - archY;
      if (ax * ax + ay * ay <= archRadius * archRadius) return 3;
      return 0;
    }
    return 3;
  }

  // Diagonal phosphor stripe for texture: every 11th diagonal.
  if ((x + y) % 11 === 0) return 1;

  return 0;
}
