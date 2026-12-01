// Sanitisation for file-derived strings (security contract rule 7).
// Strips C0/C1 control characters and bidi overrides, caps length, and makes
// filenames safe to display, store and use as download names.
//
// sanitiseString(raw, maxLength)  — display-safe string, no fallback
// sanitiseFilename(raw)           — display-safe filename, idempotent, fallback 'unnamed'

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
const BIDI_OVERRIDES = /[\u202A-\u202E\u2066-\u2069]/g;
const PATH_SEPARATORS = /[\\/]/g;
const COLONS = /:/g;
const DRIVE_PREFIX = /^[A-Za-z]:/;
const LEADING_TRAVERSAL = /^\.{2,}/;

export const MAX_STRING_LENGTH = 256;
export const UNNAMED = 'unnamed';

/** Strip control and bidi characters, then cap at maxLength characters. */
export function sanitiseString(raw: string, maxLength = MAX_STRING_LENGTH): string {
  const stripped = raw.replace(CONTROL_CHARS, '').replace(BIDI_OVERRIDES, '');
  return stripped.length > maxLength ? stripped.slice(0, maxLength) : stripped;
}

/**
 * Filename sanitiser. Removes path separators, Windows drive prefixes and leading
 * `..` traversal, trims whitespace, caps at 256 characters and falls back to
 * 'unnamed' when nothing is left. Idempotent: f(f(x)) === f(x).
 */
export function sanitiseFilename(raw: string): string {
  let name = raw.replace(CONTROL_CHARS, '').replace(BIDI_OVERRIDES, '');
  name = name.replace(PATH_SEPARATORS, '');
  name = name.replace(DRIVE_PREFIX, '');
  name = name.replace(COLONS, '');
  // Trim and strip leading dots/whitespace until stable, so " ..a" and "..a" both become "a".
  let previous;
  do {
    previous = name;
    name = name.trim().replace(LEADING_TRAVERSAL, '');
  } while (name !== previous);

  if (name.length > MAX_STRING_LENGTH) {
    name = name.slice(0, MAX_STRING_LENGTH);
  }
  name = name.trimEnd();

  return name.length > 0 ? name : UNNAMED;
}
