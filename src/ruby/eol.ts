// A Ruby source's line endings on Windows. RuboCop's cops read the buffer's
// source, whose line feeds have no carriage return before them (the parser
// gem's Buffer#raw_source=), but a few read processed_source.raw_source, the
// file as it is. After a correction pass the raw source is the corrected one
// as `File.write` leaves it, which on Windows ends every line in CRLF
// (Util.emulate_write_read_cycle), and so is the file.
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov) and the parser gem 3.3.14.0 (MIT License, Copyright (c) 2013-2024
// parser contributors).

import { add32 } from "../core/arr";

/** What a source's raw form holds that its buffer's does not. */
export class RbEol {
  /** The carriage returns before its line feeds. */
  crs: i32 = 0;
  /** Where the buffer has the first line feed with none before it, or -1 (always -1 off Windows). */
  bare: i32 = -1;
}

/**
 * The buffer's source of a file's code points, its line endings left in
 * `eol`. Null for a file with a carriage return that ends no line, or, off
 * Windows, with any: nishfmt leaves those alone.
 */
export const rbReadEol = (raw: i32[], eol: RbEol): i32[] | null => {
  const windows = process.platform === "win32";
  const out: i32[] = [];
  let cr = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (cr && c !== 10) {
      return null;
    }
    if (c === 13) {
      if (!windows) {
        return null;
      }
      cr = true;
      eol.crs = add32(eol.crs, 1);
      continue;
    }
    if (c === 10 && !cr && windows && eol.bare < 0) {
      eol.bare = toI32(out.length);
    }
    cr = false;
    out.push(c);
  }
  return cr ? null : out;
};

/** The line endings of a corrected source `pts` once written and read back. */
export const rbWrittenEol = (pts: i32[]): RbEol => {
  const eol = new RbEol();
  if (process.platform === "win32") {
    for (const c of pts) {
      if (c === 10) {
        eol.crs = add32(eol.crs, 1);
      }
    }
  }
  return eol;
};

/**
 * Where ReparsedEquivalence#corrected_scope_fragment ends the scope that ends
 * at `end`, in a corrected source `len` long: `scope.end + delta`, `delta`
 * being what the correction added to the buffer's `n` code points. RuboCop
 * takes the length of the raw source from it instead, so each carriage return
 * cuts one character off the fragment; and a negative end counts from the
 * end of the corrected source.
 */
export const rbFragmentEnd = (end: i32, len: i32, n: i32, eol: RbEol): i32 => {
  let e = toI64(end) + toI64(len) - toI64(n) - toI64(eol.crs);
  if (e < toI64(0)) {
    // (In u64, exact: e is below 0 and len is not.)
    e = toI64(toU64(e) + toU64(toI64(len)));
  }
  if (e < toI64(0)) {
    return 0;
  }
  return e > toI64(len) ? len : toI32(e);
};
