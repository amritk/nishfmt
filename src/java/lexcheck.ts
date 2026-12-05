// Where javac 21 reads nishfmt's literals and comments differently: a
// number javac ends elsewhere (`08` is `0` and `8`), a string or comment a
// unicode escape ends earlier than its raw text does, a string template
// (`\{`), a string that escapes its line break, and a text block whose
// `"""` is not followed by a line terminator. nishfmt skips those files. A
// lexical error inside a token javac reads as nishfmt does (`0x`, `1_`, an
// illegal escape, an empty or unclosed character literal) only makes
// google-java-format reject the file: the token's text stays as it was and
// decides no layout, so nishfmt formats it (tools/java/NOTES.md).
//
// Not a port: nishfmt's own code, written to make the decisions javac 21's
// JavaTokenizer and UnicodeReader make (GPL-2.0 WITH
// Classpath-exception-2.0, Copyright Oracle and/or its affiliates) without
// translating javac's code.

import { GInput } from "../gdoc/input";
import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { jdHexValue } from "./docrefs";
import { JK_CHAR, JK_COMMENT, JK_NUMBER, JK_STRING, JK_TEXT_BLOCK } from "./lexer";

/** The character javac's reader answers past the end of its input. */
const JX_EOI: i32 = 26;

/**
 * javac's view of the source: UTF-16 characters with unicode escapes
 * translated, read the way JDK 21's UnicodeReader reads them, including its
 * backslash bookkeeping (a `\` after an odd run of backslashes starts no
 * escape) and the state a failed surrogate-pair lookahead leaves behind.
 * Positions are byte offsets in `src`; a supplementary character is one
 * character here, which reads the same since javac pairs its surrogates.
 */
class JxReader {
  src: u8[];
  n: i32 = 0;
  pos: i32 = 0; // where the current character starts
  w: i32 = 0; // its width in bytes
  ch: i32 = 0; // the current character
  wasBackslash: boolean = false;
  wasEscape: boolean = false;
  // javac reads the text differently, or it has a form this does not model.
  bad: boolean = false;
  // javac reports a lexical error in the current token.
  err: boolean = false;

  constructor(src: u8[], n: i32) {
    this.src = src;
    this.n = n;
  }

  /** The next code unit at pos + w, raw. */
  private nextCodeUnit(): void {
    const src = this.src;
    const n = this.n;
    const idx = add32(this.pos, this.w);
    if (idx >= n || idx < 0 || idx >= src.length || n > src.length) {
      this.ch = JX_EOI;
      return;
    }
    const b = toI32(src[idx]);
    if (b < 128) {
      this.ch = b;
      this.w = add32(this.w, 1);
      return;
    }
    // The file is UTF-8 (formatJava checks first): a lead byte and its continuation bytes.
    let len = 4;
    let cp = b & 7;
    if (b < 224) {
      len = 2;
      cp = b & 31;
    } else if (b < 240) {
      len = 3;
      cp = b & 15;
    }
    if (idx > 2147483600) {
      this.bad = true;
      this.ch = JX_EOI;
      return;
    }
    for (let k = 1; k < len; k++) {
      const j = idx + k;
      if (j >= n || j >= src.length) {
        this.bad = true;
        this.ch = JX_EOI;
        return;
      }
      cp = (cp << 6) | (toI32(src[j]) & 63);
    }
    this.ch = cp;
    this.w = add32(this.w, len);
  }

  /**
   * After the backslash at pos: a unicode escape's character (1) or a plain
   * backslash (0). A broken escape is an error, and javac reads it as a
   * backslash up to its first bad digit.
   */
  private unicodeEscape(): i32 {
    const src = this.src;
    const n = this.n;
    const start = add32(this.pos, 1);
    this.ch = 92;
    this.w = 1;
    let index = start;
    while (index >= 0 && index < n && index < src.length && toI32(src[index]) === 117) {
      index++;
    }
    if (index === start) {
      return 0;
    }
    let code = 0;
    for (let i = 0; i < 4; i++) {
      // Character.digit(c, 16) of the next UTF-16 unit; a character past
      // U+FFFF is a surrogate pair, whose first unit is no digit.
      let digit = -1;
      let len = 1;
      if (index >= 0 && index < n && index < src.length) {
        const c = toI32(src[index]);
        if (c < 128) {
          digit = jdHexValue(c);
        } else if (c >= 194 && c <= 239 && index < 2147483600) {
          len = c < 224 ? 2 : 3;
          let cp = c < 224 ? c & 31 : c & 15;
          for (let k = 1; k < len; k++) {
            const j = add32(index, k);
            if (j >= 0 && j < n && j < src.length) {
              cp = (cp << 6) | (toI32(src[j]) & 63);
            }
          }
          digit = jdHexValue(cp);
        }
      }
      if (digit < 0) {
        // "illegal unicode escape".
        this.err = true;
        this.w = sub32(index, this.pos);
        return 1;
      }
      code = (code << 4) | digit;
      index = add32(index, len);
    }
    this.w = sub32(index, this.pos);
    this.ch = code;
    return 1;
  }

  private nextInputCharacter(): void {
    this.pos = add32(this.pos, this.w);
    this.w = 0;
    this.nextCodeUnit();
    if (this.ch === 92 && (!this.wasBackslash || this.wasEscape)) {
      const r = this.unicodeEscape();
      if (r === 0) {
        this.wasEscape = false;
        this.wasBackslash = !this.wasBackslash;
      } else {
        this.wasEscape = true;
        this.wasBackslash = this.ch === 92 && !this.wasBackslash;
      }
    } else {
      this.wasBackslash = false;
      this.wasEscape = false;
    }
  }

  next(): void {
    if (this.bad) {
      this.ch = JX_EOI;
      return;
    }
    this.nextInputCharacter();
    const hi = this.ch;
    if (hi < 55296 || hi > 56319 || this.bad) {
      return;
    }
    // A high surrogate (only an escape makes one here): pair it with a low one,
    // or restore it, keeping the backslash state the lookahead left.
    const savePos = this.pos;
    const saveW = this.w;
    this.nextInputCharacter();
    const lo = this.ch;
    this.pos = savePos;
    if (lo >= 56320 && lo <= 57343) {
      this.w = add32(this.w, saveW);
      this.ch = add32(65536, ((hi & 1023) << 10) | (lo & 1023));
    } else {
      this.w = saveW;
      this.ch = hi;
    }
  }

  reset(p: i32): void {
    this.pos = p;
    this.w = 0;
    this.wasBackslash = false;
    this.wasEscape = false;
    this.next();
  }

  available(): boolean {
    return this.pos < this.n && !this.bad;
  }

  is(c: i32): boolean {
    return this.ch === c;
  }

  accept(c: i32): boolean {
    if (this.ch === c) {
      this.next();
      return true;
    }
    return false;
  }

  isEoln(): boolean {
    return this.ch === 10 || this.ch === 13;
  }

  /** accept("\"\"\""), which restarts the reader where it stood on a mismatch. */
  acceptTripleQuote(): boolean {
    if (this.ch !== 34) {
      return false;
    }
    const saved = this.pos;
    this.next();
    for (let i = 1; i < 3; i++) {
      if (this.ch !== 34) {
        this.reset(saved);
        return false;
      }
      this.next();
    }
    return true;
  }

  skipLineTerminator(): void {
    this.accept(13);
    this.accept(10);
  }

  /** One character of a literal, or an escape; sets err on an illegal one. */
  litChar(textBlock: boolean): void {
    if (!this.accept(92)) {
      this.next();
      return;
    }
    const c = this.ch;
    if (c >= 48 && c <= 55) {
      this.next();
      if (this.ch >= 48 && this.ch <= 55) {
        this.next();
        if (c <= 51 && this.ch >= 48 && this.ch <= 55) {
          this.next();
        }
      }
      return;
    }
    switch (c) {
      case 98: // b t n f r ' " \ s
      case 116:
      case 110:
      case 102:
      case 114:
      case 39:
      case 34:
      case 92:
      case 115:
        this.next();
        return;
      case 10:
      case 13:
        if (textBlock) {
          this.skipLineTerminator();
          return;
        }
        // A string that escapes its line break: nishfmt's lexer reads on.
        this.bad = true;
        return;
      case 123:
        // `\{`, a string template, which google-java-format rejects.
        this.bad = true;
        return;
      default:
        // "illegal escape character": javac reads on from the character after the backslash.
        this.err = true;
    }
  }

  /** Where javac ends the comment starting at `a` (`//` or `/*`), or -1. */
  commentEnd(a: i32): i32 {
    this.err = false;
    this.reset(a);
    this.next();
    if (this.accept(47)) {
      while (this.available() && !this.isEoln()) {
        this.next();
      }
      return this.bad ? -1 : this.pos;
    }
    if (!this.accept(42)) {
      return -1;
    }
    let empty = false;
    if (this.accept(42) && this.is(47)) {
      empty = true;
    }
    if (!empty) {
      while (this.available()) {
        if (this.accept(42)) {
          if (this.is(47)) {
            break;
          }
        } else {
          this.next();
        }
      }
    }
    if (this.bad || !this.accept(47)) {
      return -1;
    }
    return this.bad ? -1 : this.pos;
  }

  /**
   * Where javac ends the character literal starting at `a`, or -1; err says
   * whether javac reports it empty, unclosed or holding a line break.
   */
  charEnd(a: i32): i32 {
    this.err = false;
    this.reset(a);
    this.next();
    if (this.accept(39)) {
      // "empty character literal".
      this.err = true;
      return this.bad ? -1 : this.pos;
    }
    if (this.isEoln()) {
      // "illegal line end in character literal".
      this.err = true;
    }
    this.litChar(false);
    if (!this.accept(39)) {
      // "unclosed character literal".
      this.err = true;
    }
    return this.bad ? -1 : this.pos;
  }

  /** Where javac ends the string or text block starting at `a`, or -1. */
  stringEnd(a: i32): i32 {
    this.err = false;
    this.reset(a);
    if (this.acceptTripleQuote()) {
      while (this.ch === 32 || this.ch === 9 || this.ch === 12) {
        this.next();
      }
      if (!this.isEoln()) {
        // "illegal text block open delimiter sequence, missing line terminator".
        return -1;
      }
      this.skipLineTerminator();
      while (this.available()) {
        if (this.acceptTripleQuote()) {
          return this.bad ? -1 : this.pos;
        }
        if (this.isEoln()) {
          this.skipLineTerminator();
        } else {
          this.litChar(true);
        }
      }
      return -1;
    }
    this.next();
    while (this.available()) {
      if (this.accept(34)) {
        return this.bad ? -1 : this.pos;
      }
      if (this.isEoln()) {
        return -1;
      }
      this.litChar(false);
    }
    return -1;
  }
}

/** `src[i]` as a digit of `radix` (javac's digit), -1 if none, -2 if non-ASCII (not modelled). */
const jxDigit = (src: u8[], i: i32, n: i32, radix: i32): i32 => {
  if (i < 0 || i >= n || i >= src.length) {
    return -1;
  }
  const c = toI32(src[i]);
  if (c >= 48 && c <= 57) {
    return c - 48 < radix ? c - 48 : -1;
  }
  if (c >= 128) {
    return -2;
  }
  if (radix === 16) {
    if (c >= 97 && c <= 102) {
      return c - 87;
    }
    if (c >= 65 && c <= 70) {
      return c - 55;
    }
  }
  return -1;
};

const jxAt = (src: u8[], i: i32, n: i32): i32 => {
  if (i < 0 || i >= n || i >= src.length) {
    return -1;
  }
  return toI32(src[i]);
};

/**
 * The scan of one numeric literal, as javac's scanNumber reads it: its end,
 * and whether a non-ASCII character follows it (not modelled). A malformed
 * literal (`0x`, `0b`, `1_`, `1e`) javac reports as an error ends where
 * nishfmt's lexer ends it, so only the end is computed.
 */
class JxNum {
  src: u8[];
  n: i32 = 0;
  i: i32 = 0;
  bad: boolean = false;

  constructor(src: u8[], n: i32) {
    this.src = src;
    this.n = n;
  }

  at(): i32 {
    return jxAt(this.src, this.i, this.n);
  }

  dig(radix: i32): i32 {
    const d = jxDigit(this.src, this.i, this.n, radix);
    if (d === -2) {
      this.bad = true;
    }
    return d;
  }

  adv(): void {
    const i = this.i;
    const n = this.n;
    if (i >= 0 && i < n) {
      this.i = i + 1;
    }
  }

  /** scanDigits: a run of digits and underscores. */
  digits(radix: i32): void {
    do {
      this.adv();
    } while (this.i < this.n && (this.dig(radix) >= 0 || this.at() === 95));
  }

  /** skipIllegalUnderscores: an error javac reads past. */
  skipUnderscores(): void {
    while (this.at() === 95) {
      this.adv();
    }
  }

  suffix(a: i32, b: i32): void {
    const c = this.at();
    if (c === a || c === b) {
      this.adv();
    }
  }

  /** An exponent's sign and digits, after its `e` or `p`. */
  exponent(): void {
    this.skipUnderscores();
    this.suffix(43, 45);
    this.skipUnderscores();
    if (this.dig(10) >= 0) {
      this.digits(10);
    }
  }

  hexExponentAndSuffix(): void {
    const c = this.at();
    if (c === 112 || c === 80) {
      this.adv();
      this.exponent();
    }
    const s = this.at();
    if (s === 102 || s === 70 || s === 100 || s === 68) {
      this.adv();
    }
  }

  fractionAndSuffix(): void {
    this.skipUnderscores();
    if (this.dig(10) >= 0) {
      this.digits(10);
    }
    const e = this.at();
    if (e === 101 || e === 69) {
      this.adv();
      this.exponent();
    }
    const s = this.at();
    if (s === 102 || s === 70 || s === 100 || s === 68) {
      this.adv();
    }
  }

  /** scanNumber, from i, for a literal starting at `start`. */
  number(radix: i32, start: i32): void {
    const digitRadix = radix === 8 ? 10 : radix;
    let seen = this.dig(digitRadix > 10 ? digitRadix : 10) >= 0;
    if (seen) {
      this.digits(digitRadix);
    }
    const c = this.at();
    if (radix === 16 && c === 46) {
      this.adv();
      this.skipUnderscores();
      if (this.dig(16) >= 0) {
        seen = true;
        this.digits(16);
      }
      if (seen) {
        this.hexExponentAndSuffix();
      }
    } else if (seen && radix === 16 && (c === 112 || c === 80)) {
      this.hexExponentAndSuffix();
    } else if (digitRadix === 10 && c === 46) {
      this.adv();
      this.fractionAndSuffix();
    } else if (digitRadix === 10 && (c === 101 || c === 69 || c === 102 || c === 70 || c === 100 || c === 68)) {
      this.fractionAndSuffix();
    } else {
      if (radix === 8) {
        // Not a floating-point literal: rescanned as octal from the 0.
        this.i = start;
        this.digits(8);
      }
      this.suffix(108, 76);
    }
  }

  /** The literal starting at `a` (a digit, or `.` and a digit). */
  scan(a: i32): void {
    this.i = a;
    this.bad = false;
    const c = this.at();
    if (c === 48) {
      this.adv();
      const x = this.at();
      if (x === 120 || x === 88) {
        this.adv();
        this.skipUnderscores();
        this.number(16, a);
      } else if (x === 98 || x === 66) {
        this.adv();
        this.skipUnderscores();
        this.number(2, a);
      } else {
        this.skipUnderscores();
        this.number(8, a);
      }
    } else if (c === 46) {
      this.adv();
      this.fractionAndSuffix();
    } else {
      this.number(10, a);
    }
    // A non-ASCII character right after it: javac reads a non-ASCII digit
    // into the literal (and reports it); either way not modelled.
    if (jxAt(this.src, this.i, this.n) >= 128) {
      this.bad = true;
    }
  }
}

/** Whether `src[a, b)` holds a backslash. */
const jxHasBackslash = (src: u8[], a: i32, b: i32): boolean => {
  for (let i = a; i >= 0 && i < b && i < src.length; i++) {
    if (toI32(src[i]) === 92) {
      return true;
    }
  }
  return false;
};

/**
 * Whether javac 21 reads `inp`'s literals and comments as its toks have
 * them. A character literal javac reports an error in is one malformed
 * token, wherever javac ends it.
 */
export const jxLexOk = (inp: GInput, src: u8[], n: i32): boolean => {
  if (n > src.length) {
    fault();
    return false;
  }
  const rd = new JxReader(src, n);
  const num = new JxNum(src, n);
  const tPos = inp.tPos;
  const tEnd = inp.tEnd;
  const tKind = inp.tKind;
  const nToks = inp.nToks;
  for (let t = 0; t < nToks && t < tPos.length && t < tEnd.length && t < tKind.length; t++) {
    const k = tKind[t];
    const a = tPos[t];
    const e = tEnd[t];
    if (k === JK_NUMBER) {
      num.scan(a);
      if (num.bad || num.i !== e) {
        return false;
      }
    } else if (k === JK_CHAR) {
      const end = rd.charEnd(a);
      if (end < 0 || (end !== e && !rd.err)) {
        return false;
      }
    } else if (k === JK_STRING || k === JK_TEXT_BLOCK) {
      if (rd.stringEnd(a) !== e) {
        return false;
      }
    } else if (k === JK_COMMENT && jxHasBackslash(src, a, e)) {
      if (rd.commentEnd(a) !== e) {
        return false;
      }
    }
  }
  return true;
};
