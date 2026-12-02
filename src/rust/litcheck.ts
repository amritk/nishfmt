// Ported from rustc-literal-escaper 0.0.8, the crate rustc_parse 1.99.1 uses
// to check literals (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): `check_for_errors` and the unescaping it runs, reduced to
// whether a literal's contents raise an error. Its two warnings (whitespace
// after a string continuation) are not errors, so they pass.

import { add32 } from "../core/arr";
import { fault } from "../core/fault";

/** The literal modes of rustc_literal_escaper::Mode. */
export const LM_CHAR: i32 = 0;
export const LM_BYTE: i32 = 1;
export const LM_STR: i32 = 2;
export const LM_BSTR: i32 = 3;
export const LM_CSTR: i32 = 4;
export const LM_RSTR: i32 = 5;
export const LM_RBSTR: i32 = 6;
export const LM_RCSTR: i32 = 7;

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
 * Unescape::unescape_1 after a backslash, from the char at `i`: the offset
 * after the escape, or -1 for an error (LoneSlash, InvalidEscape, the hex and
 * unicode escape errors, UnicodeEscapeInByte, NulInCStr).
 */
const lcEscape = (src: u8[], i: i32, e: i32, mode: i32): i32 => {
  const c = lcAt(src, i, e);
  if (c < 0) {
    return -1;
  }
  if (c === 48) {
    return mode === LM_CSTR ? -1 : add32(i, 1);
  }
  // simple_escape: " n r t \ '
  if (c === 34 || c === 110 || c === 114 || c === 116 || c === 92 || c === 39) {
    return add32(i, 1);
  }
  if (c === 120) {
    const hi = lcHex(lcAt(src, add32(i, 1), e));
    const lo = lcHex(lcAt(src, add32(i, 2), e));
    if (hi < 0 || lo < 0) {
      return -1; // TooShortHexEscape, InvalidCharInHexEscape
    }
    const v = (hi & 15) * 16 + (lo & 15);
    if ((mode === LM_CHAR || mode === LM_STR) && v > 127) {
      return -1; // OutOfRangeHexEscape
    }
    if (mode === LM_CSTR && v === 0) {
      return -1;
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
  if (mode === LM_BYTE || mode === LM_BSTR) {
    return -1; // UnicodeEscapeInByte
  }
  if (mode === LM_CSTR && value === 0) {
    return -1;
  }
  return j;
};

/**
 * check_for_errors: whether the contents [a, e) of a literal (without its
 * prefix, quotes and suffix) raise no error in `mode`.
 */
export const rsLitContentOk = (src: u8[], a: i32, e: i32, mode: i32): boolean => {
  if (a < 0 || e > src.length || a > e) {
    fault();
    return false;
  }
  if (mode === LM_CHAR || mode === LM_BYTE) {
    // unescape_single
    const c0 = lcAt(src, a, e);
    if (c0 < 0) {
      return false; // ZeroChars
    }
    let j = a;
    if (c0 === 92) {
      j = lcEscape(src, add32(a, 1), e, mode);
      if (j < 0) {
        return false;
      }
    } else if (c0 === 10 || c0 === 9 || c0 === 39 || c0 === 13) {
      return false; // EscapeOnlyChar, BareCarriageReturn
    } else if (mode === LM_BYTE && c0 >= 128) {
      return false; // NonAsciiCharInByte
    } else {
      j = add32(a, lcLen(c0));
    }
    return j === e; // MoreThanOneChar
  }
  let i = a;
  while (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    if (mode === LM_RSTR || mode === LM_RBSTR || mode === LM_RCSTR) {
      // check_raw: a bare CR; a non-ASCII char in bytes; a NUL in a C string.
      if (c === 13 || (mode === LM_RBSTR && c >= 128) || (mode === LM_RCSTR && c === 0)) {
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
      const j = lcEscape(src, i + 1, e, mode);
      if (j < 0) {
        return false;
      }
      i = j;
      continue;
    }
    if (c === 34 || c === 13) {
      return false; // EscapeOnlyChar, BareCarriageReturn
    }
    if ((mode === LM_BSTR && c >= 128) || (mode === LM_CSTR && c === 0)) {
      return false;
    }
    i = add32(i, lcLen(c));
  }
  return true;
};
