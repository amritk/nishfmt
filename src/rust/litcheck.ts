// Ported from rustc-literal-escaper 0.0.8, the crate rustc_parse 1.100.1 uses
// to check literals (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): `check_for_errors` and the unescaping it runs, reduced to
// whether a string literal's contents raise an error. Its two warnings
// (whitespace after a string continuation) are not errors, so they pass.
//
// Only an ABI string is checked: rustc drops one its lexer rejects
// (parse_abi), while any other literal error leaves the token as it is.

import { add32 } from "../core/arr";
import { fault } from "../core/fault";

/** The length of the UTF-8 char whose first byte is `b0`. */
const lcLen = (b0: i32): i32 => (b0 < 192 ? 1 : b0 < 224 ? 2 : b0 < 240 ? 3 : 4);

/** The value of ASCII hex digit `c` (char::to_digit(16)), or -1. */
const lcHex = (c: i32): i32 => {
  if (c >= 48 && c <= 57) {
    return c - 48;
  }
  if (c >= 97 && c <= 102) {
    return c - 87;
  }
  if (c >= 65 && c <= 70) {
    return c - 55;
  }
  return -1;
};

/** `src[i]`, or -1 at or past `e`. */
const lcAt = (src: u8[], i: i32, e: i32): i32 => (i >= 0 && i < e && i < src.length ? toI32(src[i]) : -1);

/**
 * Unescape::unescape_1 in a string after a backslash, from the char at `i`:
 * the offset after the escape, or -1 for an error (LoneSlash, InvalidEscape,
 * the hex and unicode escape errors).
 */
const lcEscape = (src: u8[], i: i32, e: i32): i32 => {
  const c = lcAt(src, i, e);
  if (c < 0) {
    return -1;
  }
  // simple_escape: 0 " n r t \ '
  if (c === 48 || c === 34 || c === 110 || c === 114 || c === 116 || c === 92 || c === 39) {
    return add32(i, 1);
  }
  if (c === 120) {
    const hi = lcHex(lcAt(src, add32(i, 1), e));
    const lo = lcHex(lcAt(src, add32(i, 2), e));
    if (hi < 0 || lo < 0) {
      return -1; // TooShortHexEscape, InvalidCharInHexEscape
    }
    if (hi > 7) {
      return -1; // OutOfRangeHexEscape
    }
    return add32(i, 3);
  }
  if (c !== 117) {
    return -1; // InvalidEscape
  }
  // unicode_escape: `{`, a hex digit, then hex digits and `_` up to `}`.
  let j = add32(i, 1);
  if (lcAt(src, j, e) !== 123) {
    return -1;
  }
  j = add32(j, 1);
  const first = lcAt(src, j, e);
  const d0 = lcHex(first);
  if (first < 0 || first === 95 || first === 125 || d0 < 0) {
    return -1;
  }
  // Read only while below 0x100000, so it stays below 2^24.
  let value: u32 = toU32(d0);
  let digits = 1;
  j = add32(j, 1);
  for (;;) {
    const ch = lcAt(src, j, e);
    if (ch < 0) {
      return -1; // UnclosedUnicodeEscape
    }
    j = add32(j, 1);
    if (ch === 95) {
      continue;
    }
    if (ch === 125) {
      break;
    }
    const d = lcHex(ch);
    if (d < 0) {
      return -1;
    }
    if (digits < 7) {
      digits++;
    }
    // Past six digits the value is no longer read: the escape is overlong.
    if (digits <= 6 && value < 1048576) {
      value = value * 16 + toU32(d & 15);
    }
  }
  if (digits > 6) {
    return -1; // OverlongUnicodeEscape
  }
  if (value > 1114111 || (value >= 55296 && value <= 57343)) {
    return -1;
  }
  return j;
};

/**
 * check_for_errors: whether the contents [a, e) of a string literal (without
 * its prefix, quotes and hashes), raw or not, raise no error.
 */
export const rsStrContentOk = (src: u8[], a: i32, e: i32, raw: boolean): boolean => {
  if (a < 0 || e > src.length || a > e) {
    fault();
    return false;
  }
  let i = a;
  while (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    if (raw) {
      // check_raw: a bare CR.
      if (c === 13) {
        return false;
      }
      i = add32(i, lcLen(c));
      continue;
    }
    if (c === 92) {
      if (lcAt(src, i + 1, e) === 10) {
        // A string continuation: the newline and the ASCII whitespace after it.
        i = add32(i, 2);
        for (;;) {
          const w = lcAt(src, i, e);
          if (w !== 32 && w !== 9 && w !== 10 && w !== 13) {
            break;
          }
          i = add32(i, 1);
        }
        continue;
      }
      const j = lcEscape(src, i + 1, e);
      if (j < 0) {
        return false;
      }
      i = j;
      continue;
    }
    if (c === 34 || c === 13) {
      return false; // EscapeOnlyChar, BareCarriageReturn
    }
    i = add32(i, lcLen(c));
  }
  return true;
};
