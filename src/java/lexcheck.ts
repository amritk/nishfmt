// The lexical errors javac 21 reports that nishfmt's lexer lets through:
// malformed numbers (`0x`, `0b`, `1_`, `08`), integer literals out of range,
// floating-point literals that round to zero or infinity, character literals
// that are empty or hold more than one character, illegal escapes, string
// templates (`\{`), a text block whose `"""` is not followed by a line
// terminator, illegal unicode escapes, and unicode escapes that end a
// comment or a literal earlier than its raw text does. google-java-format
// rejects each of these files, so nishfmt must skip them.
//
// Not a port: nishfmt's own code, written to make the decisions javac 21's
// JavaTokenizer, UnicodeReader and JavacParser.literal make (GPL-2.0 WITH
// Classpath-exception-2.0, Copyright Oracle and/or its affiliates) without
// translating javac's code.

import { GInput } from "../gdoc/input";
import { add32, bytesText, sub32 } from "../core/arr";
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
  // javac reports an error, or the text has a form this does not model.
  bad: boolean = false;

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
   * After the backslash at pos: a unicode escape's character (1), a plain
   * backslash (0), or a broken escape (-1, an error).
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
        this.bad = true;
        return -1;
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
      } else if (r > 0) {
        this.wasEscape = true;
        this.wasBackslash = this.ch === 92 && !this.wasBackslash;
      } else {
        // javac reports the broken escape; the caller gives up.
        this.ch = JX_EOI;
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

  /** One character of a literal, or an escape; sets bad on an illegal one. */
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
        this.bad = true;
        return;
      default:
        // An illegal escape, or `\{`, a string template google-java-format rejects.
        this.bad = true;
    }
  }

  /** Where javac ends the comment starting at `a` (`//` or `/*`), or -1. */
  commentEnd(a: i32): i32 {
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

  /** Where javac ends the character literal starting at `a`, or -1 on an error. */
  charEnd(a: i32): i32 {
    this.reset(a);
    this.next();
    if (this.is(39) || this.isEoln()) {
      return -1;
    }
    this.litChar(false);
    if (this.bad || !this.accept(39)) {
      return -1;
    }
    return this.bad ? -1 : this.pos;
  }

  /** Where javac ends the string or text block starting at `a`, or -1 on an error. */
  stringEnd(a: i32): i32 {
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

/** The scan of one numeric literal: its end, and whether javac reports an error. */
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

  /** scanDigits: a run of digits and underscores, which must not start or end with `_`. */
  digits(radix: i32): void {
    const leading = this.at() === 95;
    let trailing = false;
    do {
      trailing = this.at() === 95;
      this.adv();
    } while (this.i < this.n && (this.dig(radix) >= 0 || this.at() === 95));
    if (leading || trailing) {
      this.bad = true;
    }
  }

  noUnderscore(): void {
    if (this.at() === 95) {
      this.bad = true;
    }
  }

  suffix(a: i32, b: i32): void {
    const c = this.at();
    if (c === a || c === b) {
      this.adv();
    }
  }

  hexExponentAndSuffix(): void {
    const c = this.at();
    if (c === 112 || c === 80) {
      this.adv();
      this.noUnderscore();
      this.suffix(43, 45);
      this.noUnderscore();
      if (this.dig(10) >= 0) {
        this.digits(10);
      } else {
        this.bad = true;
      }
    } else {
      this.bad = true;
    }
    const s = this.at();
    if (s === 102 || s === 70 || s === 100 || s === 68) {
      this.adv();
    }
  }

  fractionAndSuffix(): void {
    this.noUnderscore();
    if (this.dig(10) >= 0) {
      this.digits(10);
    }
    const e = this.at();
    if (e === 101 || e === 69) {
      this.adv();
      this.noUnderscore();
      this.suffix(43, 45);
      this.noUnderscore();
      if (this.dig(10) >= 0) {
        this.digits(10);
      } else {
        this.bad = true;
      }
    }
    const s = this.at();
    if (s === 102 || s === 70 || s === 100 || s === 68) {
      this.adv();
    }
  }

  /** scanNumber, from i, for a literal starting at `start`. */
  number(radix: i32, start: i32): void {
    const digitRadix = radix === 8 ? 10 : radix;
    const first = this.dig(digitRadix > 10 ? digitRadix : 10);
    let seen = first >= 0;
    const seenValid = seen && first < digitRadix;
    if (seen) {
      this.digits(digitRadix);
    }
    const c = this.at();
    if (radix === 16 && c === 46) {
      this.adv();
      this.noUnderscore();
      if (this.dig(16) >= 0) {
        seen = true;
        this.digits(16);
      }
      if (!seen) {
        this.bad = true;
      } else {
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
      if (!seenValid && (radix === 2 || radix === 16)) {
        this.bad = true;
      }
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
        this.noUnderscore();
        this.number(16, a);
      } else if (x === 98 || x === 66) {
        this.adv();
        this.noUnderscore();
        this.number(2, a);
      } else {
        if (x === 95) {
          while (this.at() === 95) {
            this.adv();
          }
          if (this.dig(10) < 0) {
            this.bad = true;
          }
        }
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

/** Whether javac 21 reads `inp`'s literals and comments as its toks have them, with no error. */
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
      if (rd.charEnd(a) !== e) {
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

// ---- Literal values (JavacParser.literal) -----------------------------------

/** A hex digit's value, or -1. */
const jxHexValue = (c: i32): i32 => {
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

/**
 * Whether javac 21 takes the integer literal `src[a, e)` (int, or long with
 * an `l`/`L` suffix): a decimal must fit the signed type, with one more
 * after a unary minus (`neg`); a hex, octal or binary one the unsigned width.
 */
export const jxIntegerOk = (src: u8[], a: i32, e: i32, neg: boolean): boolean => {
  if (a < 0 || e < 1 || e > src.length || a >= e || a >= src.length) {
    fault();
    return false;
  }
  let end = e;
  const li = e - 1;
  if (li < 0 || li >= src.length) {
    fault();
    return false;
  }
  const last = toI32(src[li]);
  let bits = 32;
  if (last === 108 || last === 76) {
    bits = 64;
    end = e - 1;
  }
  let i = a;
  let radix = 10;
  const a1 = a + 1;
  if (toI32(src[a]) === 48 && a1 < end && a1 < src.length) {
    const x = toI32(src[a1]);
    if (x === 120 || x === 88) {
      radix = 16;
      i = a1 + 1;
    } else if (x === 98 || x === 66) {
      radix = 2;
      i = a1 + 1;
    } else {
      radix = 8;
    }
  }
  // The significant digits: no underscores, no leading zeros (at most 100 counted).
  let nd = 0;
  let firstDigit = 0;
  const digits: i32[] = [];
  for (let j = i; j < end && j < src.length; j++) {
    const c = toI32(src[j]);
    if (c === 95) {
      continue;
    }
    const d = jxHexValue(c);
    if (d < 0) {
      fault();
      return false;
    }
    if (nd === 0 && d === 0) {
      continue;
    }
    if (nd === 0) {
      firstDigit = d;
    }
    if (nd < 100) {
      digits.push(d);
      nd++;
    }
  }
  if (nd === 0) {
    return true;
  }
  if (radix !== 10) {
    // Convert.string2int / string2long: every value of the unsigned width.
    const k = radix === 16 ? 4 : radix === 8 ? 3 : 1;
    let lead = 0;
    let f = firstDigit;
    while (f > 0 && lead < 8) {
      lead++;
      f = f >> 1;
    }
    if (nd > 64) {
      return false;
    }
    if (nd < 1 || k < 1 || k > 4 || lead < 0 || lead > 8) {
      fault();
      return false;
    }
    return (nd - 1) * k + lead <= bits;
  }
  // Integer.parseInt / Long.parseLong of the digits, with a "-" after a unary minus.
  const max: u8[] = [];
  const maxText =
    bits === 32 ? (neg ? "2147483648" : "2147483647") : neg ? "9223372036854775808" : "9223372036854775807";
  for (let j = 0; j < maxText.length; j++) {
    max.push(toU8(maxText.charCodeAt(j)));
  }
  if (nd !== max.length) {
    return nd < max.length;
  }
  for (let j = 0; j < max.length && j < digits.length; j++) {
    const m = toI32(max[j]) - 48;
    const d = digits[j];
    if (d !== m) {
      return d < m;
    }
  }
  return true;
};

/**
 * Whether javac 21 takes the floating-point literal `src[a, e)`: 1 if so, 0
 * if it rounds to infinity, or to zero without being zero (as a float with
 * an `f`/`F` suffix, else a double). -1 where rounding the text to f64
 * cannot tell how it rounds to f32 (the f64 is a midpoint at one of f32's ends).
 */
export const jxFloatOk = (src: u8[], a: i32, e: i32): i32 => {
  if (a < 0 || e < 1 || e > src.length || a >= e || a >= src.length) {
    fault();
    return 0;
  }
  let end = e;
  const li = e - 1;
  if (li < 0 || li >= src.length) {
    fault();
    return 0;
  }
  const last = toI32(src[li]);
  if (last === 102 || last === 70 || last === 100 || last === 68) {
    end = e - 1;
  }
  const a1 = a + 1;
  let hex = false;
  if (a1 < end && a1 < src.length && toI32(src[a]) === 48) {
    const x = toI32(src[a1]);
    hex = x === 120 || x === 88;
  }
  // The text without underscores, as Float.valueOf / Double.valueOf get it,
  // and isZero: past the 0x, nothing but zeros and dots before a digit.
  const text: u8[] = [];
  let zero = true;
  let decided = false;
  for (let j = a; j < end && j < src.length; j++) {
    const c = toI32(src[j]);
    if (c === 95) {
      continue;
    }
    text.push(src[j]);
    if (decided || (hex && j <= a1) || c === 48 || c === 46) {
      continue;
    }
    decided = true;
    zero = !((c >= 49 && c <= 57) || (hex && jxHexValue(c) >= 0));
  }
  const v: f64 = parseFloat(bytesText(text, 0, toI32(text.length)));
  if (!(v >= 0) && !(v < 0)) {
    fault();
    return 0;
  }
  const huge: f64 = 1.7976931348623157e308;
  if (last === 102 || last === 70) {
    // Rounding to f64 and then to f32 rounds as the text straight to f32
    // would, unless the f64 lands on the midpoint past f32's largest value
    // or under its smallest (2^128 - 2^103 and 2^-150).
    if (v === 3.4028235677973366e38 || v === 7.006492321624085e-46) {
      return -1;
    }
    const f: f64 = toF64(toF32(v));
    if (f === 0 && !zero) {
      return 0;
    }
    return f > huge ? 0 : 1;
  }
  if (v === 0 && !zero) {
    return 0;
  }
  return v > huge ? 0 : 1;
};
