// The names google-java-format's RemoveUnusedImports takes from a doc
// comment: the simple names that start the qualifier and the parameter types
// of each reference javac 21's doc comment tree holds (`{@link}`,
// `{@linkplain}`, `{@value}`, `@see`, `@throws`, `@exception`, `@provides`,
// `@uses`, `@serialField`).
//
// Not a port: nishfmt's own code, written to make the decisions javac 21
// makes (the doc comment text of JavadocTokenizer, DocCommentParser's tree
// and ReferenceParser's signatures; GPL-2.0 WITH Classpath-exception-2.0,
// Copyright Oracle and/or its affiliates) without translating javac's code.
// It builds no tree: it walks the comment the way javac's parser does and
// keeps the names of the references the finished tree would hold, dropping
// those inside a part javac turns into an erroneous node.
//
// Where it cannot tell what javac would decide (an escaped surrogate in the
// comment, a signature in a form it does not model), `undecidable` is set and
// the caller leaves the file alone.

import { add32, bytesText, mul32, newU8s, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { JCHAR_HEX, JCHAR_NHEX, JCHAR_NRUNS, JCHAR_RUNS } from "./jchar_table";

// java.lang.Character's answers, as jchar_table.ts holds them.
const JC_WS: i32 = 1; // isWhitespace
const JC_UIS: i32 = 2; // isUnicodeIdentifierStart
const JC_UIP: i32 = 4; // isUnicodeIdentifierPart
const JC_JIS: i32 = 8; // isJavaIdentifierStart
const JC_JIP: i32 = 16; // isJavaIdentifierPart

/** The character javac's readers answer past the end of their input. */
const JD_EOI: i32 = 26;

const jdHexDigit = (c: i32): i32 => {
  if (c >= 48 && c <= 57) {
    return c - 48;
  }
  if (c >= 97 && c <= 102) {
    return c - 87;
  }
  return 0;
};

/** `n` hex digits of the run table from byte `at`. */
const jdRunHex = (at: i32, n: i32): i32 => jdTableHex(JCHAR_RUNS, at, n);

/** `n` hex digits of `runs` from byte `at`. */
const jdTableHex = (runs: string, at: i32, n: i32): i32 => {
  let v = 0;
  for (let i = 0; i < n && i < 8; i++) {
    const k = add32(at, i);
    if (k < 0 || k >= runs.length) {
      fault();
      return 0;
    }
    v = (v << 4) | jdHexDigit(runs.charCodeAt(k) & 255);
  }
  return v;
};

/**
 * Character.digit(u, 16) for the UTF-16 unit `u`, or -1: the ASCII hex
 * digits, and past ASCII the units jchar_table.ts lists (other scripts'
 * decimal digits, the fullwidth digits and letters).
 */
export const jdHexValue = (u: i32): i32 => {
  if (u >= 48 && u <= 57) {
    return u - 48;
  }
  if (u >= 97 && u <= 102) {
    return u - 87;
  }
  if (u >= 65 && u <= 70) {
    return u - 55;
  }
  if (u < 128 || u > 65535) {
    return -1;
  }
  for (let k = 0; k < JCHAR_NHEX && k < 1000; k++) {
    const at = k * 6;
    const first = jdTableHex(JCHAR_HEX, at, 4);
    const last = add32(first, jdTableHex(JCHAR_HEX, at + 5, 1));
    if (u >= first && u <= last) {
      return add32(jdTableHex(JCHAR_HEX, at + 4, 1), sub32(u, first));
    }
  }
  return -1;
};

// jdCharBits of each ASCII unit, plus 32 once looked up (0 is not yet): the
// doc comment walk asks about ASCII almost always.
const JD_ASCII_BITS = new Array<i32>(128);

/** java.lang.Character's bits for the UTF-16 unit `u` (JC_*). */
export const jdCharBits = (u: i32): i32 => {
  if (u >= 0 && u < JD_ASCII_BITS.length) {
    const m = JD_ASCII_BITS[u];
    if (m > 0) {
      return m - 32;
    }
    const bits = jdCharBitsLookup(u);
    if (bits >= 0 && bits < 32) {
      JD_ASCII_BITS[u] = bits + 32;
    }
    return bits;
  }
  return jdCharBitsLookup(u);
};

/** jdCharBits, from the run table. */
const jdCharBitsLookup = (u: i32): i32 => {
  if (u < 0 || u > 65535) {
    return 0;
  }
  // The last run starting at or before `u`; run k is bytes [6k, 6k + 6).
  let lo = 0;
  let hi = JCHAR_NRUNS - 1;
  while (lo < hi) {
    const mid = toI32((toU32(lo) + toU32(hi) + toU32(1)) >> toU32(1));
    if (mid < 0 || mid > 1000000) {
      fault();
      return 0;
    }
    if (jdRunHex(mid * 6, 4) <= u) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo < 0 || lo > 1000000) {
    fault();
    return 0;
  }
  return jdRunHex(lo * 6 + 4, 2);
};

const jdIs = (u: i32, bit: i32): boolean => (jdCharBits(u) & bit) !== 0;

/** The ASCII letters of `s` against units [a, e) of `buf`. */
const jdUnitsAre = (buf: i32[], a: i32, e: i32, s: string): boolean => {
  if (a < 0 || e > buf.length || a > e || sub32(e, a) !== toI32(s.length)) {
    return false;
  }
  for (let i = 0; i < s.length; i++) {
    const k = add32(a, i);
    if (k < 0 || k >= buf.length) {
      return false;
    }
    if (buf[k] !== s.charCodeAt(i)) {
      return false;
    }
  }
  return true;
};

/** Units [a, e) of `buf` as UTF-8 text; null when one is a surrogate. */
const jdUnitsText = (buf: i32[], a: i32, e: i32): string | null => {
  if (a < 0 || e > buf.length || a > e || e - a > 1000000) {
    fault();
    return null;
  }
  const out = newU8s(mul32(sub32(e, a), 3));
  let n = 0;
  for (let i = a; i < e && i < buf.length; i++) {
    const u = buf[i];
    if (n < 0 || n > 1000000000 || n + 3 > out.length) {
      fault();
      return null;
    }
    if (u < 128 && u >= 0) {
      out[n] = toU8(u);
      n = n + 1;
    } else if (u < 2048 && u >= 0) {
      out[n] = toU8(192 | (u >> 6));
      out[n + 1] = toU8(128 | (u & 63));
      n = n + 2;
    } else if (u >= 55296 && u <= 57343) {
      return null;
    } else {
      out[n] = toU8(224 | ((u >> 12) & 15));
      out[n + 1] = toU8(128 | ((u >> 6) & 63));
      out[n + 2] = toU8(128 | (u & 63));
      n = n + 3;
    }
  }
  return bytesText(out, 0, n);
};

// ---- The comment's text ------------------------------------------------------

/**
 * The text javac's doc comment parser reads for the comment at bytes [a, e)
 * of `src` (`/**` to `*\/`), as UTF-16 units: each line without its leading
 * whitespace and stars, the opening and the closing delimiters dropped, the
 * lines joined by `\n`. Unicode escapes are read as the characters they
 * name (javac reads the comment with a UnicodeReader of its own). Answers
 * null when the bytes are not UTF-8, or an escape is broken or names a
 * surrogate.
 */
export const jdCommentText = (src: u8[], a: i32, e: i32): i32[] | null => {
  const decoded = jdDecode(src, a, e);
  if (decoded === null) {
    return null;
  }
  const unescaped = jdUnescape(decoded);
  if (unescaped === null) {
    return null;
  }
  const raw: i32[] = unescaped;
  const n = toI32(raw.length);
  const out: i32[] = [];
  // Past `/**`; any more stars right after it, and `/***/` holds nothing.
  let p = 3;
  while (p < n && p < raw.length && p >= 0 && raw[p] === 42) {
    p++;
  }
  if (p > 3 && p < n && p < raw.length && p >= 0 && raw[p] === 47) {
    return out;
  }
  while (p < n && p >= 0 && p < raw.length && jdBlank(raw[p])) {
    p++;
  }
  if (p < n && p >= 0 && p < raw.length && raw[p] === 13) {
    p++;
  }
  if (p < n && p >= 0 && p < raw.length && raw[p] === 10) {
    p++;
  }
  let first = true;
  while (p < n) {
    // The line [p, le), and the start of the next.
    let le = p;
    while (le < n && le >= 0 && le < raw.length && raw[le] !== 10 && raw[le] !== 13) {
      le++;
    }
    let next = le;
    if (next < n && next >= 0 && next < raw.length && raw[next] === 13) {
      next++;
    }
    if (next < n && next >= 0 && next < raw.length && raw[next] === 10) {
      next++;
    }
    // The closing stars and slash end the line, and empty it when only
    // blanks come before them.
    let ls = p;
    let q = p;
    let blankSoFar = true;
    while (q < le && q >= 0 && q < raw.length) {
      const starsAt = q;
      let r = q;
      while (r < le && r >= 0 && r < raw.length && raw[r] === 42) {
        r++;
      }
      if (r > starsAt && r < le && r >= 0 && r < raw.length && raw[r] === 47) {
        if (blankSoFar) {
          ls = starsAt;
        }
        le = starsAt;
        break;
      }
      // A run of stars is passed over; the character after it counts.
      q = r;
      if (q < le && q >= 0 && q < raw.length) {
        blankSoFar = blankSoFar && jdBlank(raw[q]);
        q++;
      }
    }
    // Leading blanks and stars, unless the line has no star there.
    let s = ls;
    while (s < le && s >= 0 && s < raw.length && jdBlank(raw[s])) {
      s++;
    }
    if (s < le) {
      if (s >= 0 && s < raw.length && raw[s] === 42) {
        while (s < le && s >= 0 && s < raw.length && raw[s] === 42) {
          s++;
        }
      } else {
        s = ls;
      }
    }
    if (!first) {
      out.push(10);
    }
    first = false;
    for (let i = s; i < le && i >= 0 && i < raw.length; i++) {
      out.push(raw[i]);
    }
    if (next <= p) {
      fault();
      return null;
    }
    p = next;
  }
  return out;
};

/**
 * Units `units` with their unicode escapes read as JDK 21's UnicodeReader
 * reads them: a backslash starts an escape unless the backslash before it
 * did not (an escaped backslash does), `u`s follow, then four digits
 * Character.digit takes in base 16. Answers null for a broken escape
 * (javac's error) and an escaped surrogate (the reader's lookahead for its
 * pair leaves state this does not model).
 */
const jdUnescape = (units: i32[]): i32[] | null => {
  const out: i32[] = [];
  let wasBackslash = false;
  let wasEscape = false;
  let i = 0;
  while (i >= 0 && i < units.length) {
    let c = units[i];
    let w = 1;
    if (c === 92 && (!wasBackslash || wasEscape)) {
      const start = add32(i, 1);
      let j = start;
      while (j >= 0 && j < units.length && units[j] === 117) {
        j = add32(j, 1);
      }
      if (j === start) {
        wasEscape = false;
        wasBackslash = !wasBackslash;
      } else {
        let code = 0;
        for (let d = 0; d < 4; d++) {
          let digit = -1;
          if (j >= 0 && j < units.length) {
            digit = jdHexValue(units[j]);
          }
          if (digit < 0) {
            return null;
          }
          code = (code << 4) | digit;
          j = add32(j, 1);
        }
        if (code >= 55296 && code <= 57343) {
          return null;
        }
        c = code;
        w = sub32(j, i);
        wasEscape = true;
        wasBackslash = c === 92 && !wasBackslash;
      }
    } else {
      wasBackslash = false;
      wasEscape = false;
    }
    out.push(c);
    i = add32(i, w);
  }
  return out;
};

/** A blank of javac's comment reader: space, tab or form feed. */
const jdBlank = (c: i32): boolean => c === 32 || c === 9 || c === 12;

/** Bytes [a, e) of `src` as UTF-16 units; null when they are not UTF-8. */
const jdDecode = (src: u8[], a: i32, e: i32): i32[] | null => {
  if (a < 0 || e > src.length || a > e) {
    fault();
    return null;
  }
  const out: i32[] = [];
  let i = a;
  while (i < e && i >= 0 && i < src.length) {
    const b = toI32(src[i]);
    let cp = 0;
    let len = 0;
    if (b < 128) {
      cp = b;
      len = 1;
    } else if (b >= 194 && b <= 223) {
      cp = b & 31;
      len = 2;
    } else if (b >= 224 && b <= 239) {
      cp = b & 15;
      len = 3;
    } else if (b >= 240 && b <= 244) {
      cp = b & 7;
      len = 4;
    } else {
      return null;
    }
    if (len > e - i) {
      return null;
    }
    for (let k = 1; k < len; k++) {
      const j = add32(i, k);
      if (j < 0 || j >= src.length) {
        return null;
      }
      const c = toI32(src[j]);
      if ((c & 192) !== 128) {
        return null;
      }
      cp = (cp << 6) | (c & 63);
    }
    if ((len === 3 && (cp < 2048 || (cp >= 55296 && cp <= 57343))) || (len === 4 && (cp < 65536 || cp > 1114111))) {
      return null;
    }
    if (cp >= 65536) {
      const v = cp - 65536;
      out.push(55296 | ((v >> 10) & 1023));
      out.push(56320 | (v & 1023));
    } else {
      out.push(cp);
    }
    i = add32(i, len);
  }
  return out;
};

// ---- The doc comment's tree ----------------------------------------------------

// The tags javac knows, by how its parser reads them.
const TG_UNKNOWN: i32 = 0;
const TG_BLOCK_TEXT: i32 = 1; // author deprecated hidden serial serialData since version: content
const TG_BLOCK_REF: i32 = 2; // exception throws provides uses: a reference, then content
const TG_PARAM: i32 = 3;
const TG_RETURN: i32 = 4; // either kind
const TG_SEE: i32 = 5;
const TG_SERIAL_FIELD: i32 = 6;
const TG_SPEC: i32 = 7;
const TG_CODE: i32 = 8; // code literal: inline, whitespace kept
const TG_EMPTY: i32 = 9; // docRoot inheritDoc: inline, nothing inside
const TG_INDEX: i32 = 10;
const TG_LINK: i32 = 11; // link linkplain
const TG_SNIPPET: i32 = 12;
const TG_SUMMARY: i32 = 13;
const TG_SYSTEM_PROPERTY: i32 = 14;
const TG_VALUE: i32 = 15;

// How a reference may name a member (ReferenceParser.Mode).
const RM_DISALLOWED: i32 = 0;
const RM_OPTIONAL: i32 = 1;
const RM_REQUIRED: i32 = 2;

/**
 * Walks one doc comment's text the way javac's doc comment parser does and
 * collects the names RemoveUnusedImports counts. `run` answers the names in
 * `names[0, nNames)`; `undecidable` says it could not tell.
 */
export class JdDocRefs {
  buf: i32[] = [];
  n: i32 = 0;
  bp: i32 = 0;
  ch: i32 = 0;
  newline: boolean = true;
  names: string[] = [];
  nNames: i32 = 0;
  undecidable: boolean = false;
  // A parse error on its way to the inline or block tag it ends.
  failed: boolean = false;

  /** Collects the names of the comment whose text is `text`. */
  run(text: i32[]): void {
    this.buf = text;
    this.n = toI32(text.length);
    this.nNames = 0;
    this.undecidable = false;
    this.failed = false;
    this.newline = true;
    this.bp = -1;
    this.ch = 0;
    this.step();
    this.content();
    while (this.bp < this.n && this.ch === 64) {
      this.blockTag();
    }
  }

  private at(i: i32): i32 {
    const buf = this.buf;
    if (i >= 0 && i < this.n && i < buf.length) {
      return buf[i];
    }
    return JD_EOI;
  }

  /** The next character; a line break sets `newline`. */
  private step(): void {
    if (this.bp < this.n) {
      this.bp = add32(this.bp, 1);
    }
    const c = this.at(this.bp);
    this.ch = c;
    if (c === 10 || c === 13 || c === 12) {
      this.newline = true;
    }
  }

  private peek(): i32 {
    return this.bp < this.n ? this.at(add32(this.bp, 1)) : JD_EOI;
  }

  private more(): boolean {
    return this.bp < this.n;
  }

  /** Over characters Character.isWhitespace takes. */
  private skipSpace(): void {
    while (this.more() && jdIs(this.ch, JC_WS)) {
      this.step();
    }
  }

  private addName(s: string): void {
    const names = this.names;
    const k = this.nNames;
    if (k >= 0 && k < names.length) {
      names[k] = s;
    } else {
      names.push(s);
    }
    const k1 = add32(k, 1);
    this.nNames = k1 > 0 ? k1 : 1;
  }

  /** Names collected since `mark` go: the part that held them turned erroneous. */
  private dropSince(mark: i32): void {
    if (mark >= 0 && mark <= this.nNames) {
      this.nNames = mark;
    }
  }

  /**
   * What an erroneous node does besides replacing its part: a line break
   * among the blanks before the current character, after `from`, sets
   * `newline`.
   */
  private erroneous(from: i32): void {
    let i = sub32(this.bp, 1);
    while (i > from) {
      const c = this.at(i);
      if (c === 10 || c === 13 || c === 12) {
        this.newline = true;
      } else if (c !== 9 && c !== 32) {
        break;
      }
      i = sub32(i, 1);
    }
  }

  /** A tag's name: an identifier, with `.`, `-` and `:` too. */
  private tagName(): i32 {
    const a = this.bp;
    this.step();
    while (this.more() && (jdIs(this.ch, JC_UIP) || this.ch === 46 || this.ch === 45 || this.ch === 58)) {
      this.step();
    }
    return a;
  }

  /** Over an identifier's rest, Character.isUnicodeIdentifierPart. */
  private identRest(dash: boolean): void {
    this.step();
    while (this.more() && (jdIs(this.ch, JC_UIP) || (dash && this.ch === 45))) {
      this.step();
    }
  }

  private tagKind(a: i32, e: i32): i32 {
    const b = this.buf;
    if (jdUnitsAre(b, a, e, "author") || jdUnitsAre(b, a, e, "deprecated") || jdUnitsAre(b, a, e, "hidden")) {
      return TG_BLOCK_TEXT;
    }
    if (jdUnitsAre(b, a, e, "serial") || jdUnitsAre(b, a, e, "serialData")) {
      return TG_BLOCK_TEXT;
    }
    if (jdUnitsAre(b, a, e, "since") || jdUnitsAre(b, a, e, "version")) {
      return TG_BLOCK_TEXT;
    }
    if (jdUnitsAre(b, a, e, "exception") || jdUnitsAre(b, a, e, "throws")) {
      return TG_BLOCK_REF;
    }
    if (jdUnitsAre(b, a, e, "provides") || jdUnitsAre(b, a, e, "uses")) {
      return TG_BLOCK_REF;
    }
    if (jdUnitsAre(b, a, e, "param")) {
      return TG_PARAM;
    }
    if (jdUnitsAre(b, a, e, "return")) {
      return TG_RETURN;
    }
    if (jdUnitsAre(b, a, e, "see")) {
      return TG_SEE;
    }
    if (jdUnitsAre(b, a, e, "serialField")) {
      return TG_SERIAL_FIELD;
    }
    if (jdUnitsAre(b, a, e, "spec")) {
      return TG_SPEC;
    }
    if (jdUnitsAre(b, a, e, "code") || jdUnitsAre(b, a, e, "literal")) {
      return TG_CODE;
    }
    if (jdUnitsAre(b, a, e, "docRoot") || jdUnitsAre(b, a, e, "inheritDoc")) {
      return TG_EMPTY;
    }
    if (jdUnitsAre(b, a, e, "index")) {
      return TG_INDEX;
    }
    if (jdUnitsAre(b, a, e, "link") || jdUnitsAre(b, a, e, "linkplain")) {
      return TG_LINK;
    }
    if (jdUnitsAre(b, a, e, "snippet")) {
      return TG_SNIPPET;
    }
    if (jdUnitsAre(b, a, e, "summary")) {
      return TG_SUMMARY;
    }
    if (jdUnitsAre(b, a, e, "systemProperty")) {
      return TG_SYSTEM_PROPERTY;
    }
    if (jdUnitsAre(b, a, e, "value")) {
      return TG_VALUE;
    }
    return TG_UNKNOWN;
  }

  /**
   * A block's content (the main description, or a block tag's): text, HTML
   * and inline tags, up to the end or an `@` that starts a line. Answers
   * whether it held a node that is not blank: anything but text, or text
   * with a character Character.isWhitespace does not take.
   */
  private content(): boolean {
    let any = false;
    while (this.more()) {
      const c = this.ch;
      if (c === 10 || c === 13 || c === 12 || c === 32 || c === 9) {
        this.step();
      } else if (c === 38) {
        any = true;
        this.newline = false;
        this.entity();
      } else if (c === 60) {
        any = true;
        this.newline = false;
        this.html();
      } else if (c === 123) {
        any = true;
        this.braceOrTag();
      } else if (c === 64 && this.newline) {
        const p = this.peek();
        if (p !== 64 && p !== 42) {
          break;
        }
        // `@@` or `@*` at a line start: the second character, escaped.
        any = true;
        this.step();
        this.newline = false;
        this.step();
      } else {
        if (!jdIs(c, JC_WS)) {
          any = true;
        }
        this.newline = false;
        this.step();
      }
    }
    return any;
  }

  /** At `{`: `{@@` is an escape, `{@` an inline tag, else plain text. */
  private braceOrTag(): void {
    this.newline = false;
    this.step();
    if (this.ch !== 64) {
      return;
    }
    if (this.peek() === 64) {
      this.step();
      this.step();
      return;
    }
    this.inlineTag();
  }

  /** At the `@` after `{`. */
  private inlineTag(): void {
    const p = sub32(this.bp, 1);
    const mark = this.nNames;
    this.step();
    if (!jdIs(this.ch, JC_UIS)) {
      this.erroneous(p);
      return;
    }
    const a = this.tagName();
    const kind = this.tagKind(a, this.bp);
    if (kind !== TG_CODE) {
      this.skipSpace();
    }
    this.failed = false;
    if (kind === TG_UNKNOWN || kind === TG_BLOCK_TEXT || kind === TG_BLOCK_REF || kind === TG_PARAM) {
      this.inlineText(0);
      if (!this.failed) {
        this.step();
      }
    } else if (kind === TG_SEE || kind === TG_SERIAL_FIELD || kind === TG_SPEC) {
      this.inlineText(0);
      if (!this.failed) {
        this.step();
      }
    } else if (kind === TG_CODE) {
      this.inlineText(1);
      if (!this.failed) {
        this.step();
      }
    } else if (kind === TG_EMPTY) {
      if (this.ch === 125) {
        this.step();
      } else {
        this.inlineText(0);
        if (!this.failed) {
          this.step();
        }
        this.failed = true;
      }
    } else if (kind === TG_INDEX) {
      this.indexTag();
    } else if (kind === TG_LINK) {
      this.reference(RM_OPTIONAL);
      if (!this.failed) {
        this.inlineContent();
      }
    } else if (kind === TG_RETURN || kind === TG_SUMMARY) {
      this.inlineContent();
    } else if (kind === TG_SNIPPET) {
      this.snippetTag();
    } else if (kind === TG_SYSTEM_PROPERTY) {
      this.systemPropertyTag();
    } else if (kind === TG_VALUE) {
      this.valueTag();
    }
    if (this.failed) {
      this.failed = false;
      this.dropSince(mark);
      this.erroneous(p);
    }
  }

  /**
   * An inline tag's plain text up to its unmatched `}`, where it stops;
   * `blanks` 0 skips leading whitespace, 1 one leading space, 2 none. Sets
   * `failed` at the end of the comment.
   */
  private inlineText(blanks: i32): void {
    if (blanks === 0) {
      this.skipSpace();
    } else if (blanks === 1 && this.ch === 32) {
      this.step();
    }
    let depth = 1;
    while (this.more()) {
      const c = this.ch;
      if (c === 123) {
        this.newline = false;
        depth = add32(depth, 1);
      } else if (c === 125) {
        depth = sub32(depth, 1);
        if (depth === 0) {
          return;
        }
        this.newline = false;
      } else if (c !== 10 && c !== 13 && c !== 12 && c !== 32 && c !== 9) {
        this.newline = false;
      }
      this.step();
    }
    this.failed = true;
  }

  /**
   * An inline tag's content after its name or reference, through its `}`:
   * text, HTML and inline tags. At the end of the comment it is one
   * erroneous node, and what it held goes.
   */
  private inlineContent(): void {
    this.skipSpace();
    const from = this.bp;
    const mark = this.nNames;
    let depth = 1;
    while (this.more()) {
      const c = this.ch;
      if (c === 10 || c === 13 || c === 12 || c === 32 || c === 9) {
        this.step();
      } else if (c === 38) {
        this.newline = false;
        this.entity();
      } else if (c === 60) {
        this.newline = false;
        this.html();
      } else if (c === 123) {
        this.newline = false;
        this.step();
        if (this.ch === 64) {
          this.inlineTag();
        } else {
          depth = add32(depth, 1);
        }
      } else if (c === 125) {
        this.newline = false;
        depth = sub32(depth, 1);
        this.step();
        if (depth === 0) {
          return;
        }
      } else if (c === 64 && this.newline && (this.peek() === 64 || this.peek() === 42)) {
        this.step();
        this.newline = false;
        this.step();
      } else {
        this.step();
      }
    }
    this.dropSince(mark);
    this.erroneous(from);
  }

  /** `&name;`, `&#digits;` or `&#xhex;`; a malformed one is erroneous in place. */
  private entity(): void {
    this.step();
    if (this.ch === 35) {
      this.step();
      if (this.ch >= 48 && this.ch <= 57) {
        this.step();
        while (this.more() && this.ch >= 48 && this.ch <= 57) {
          this.step();
        }
      } else if (this.ch === 120 || this.ch === 88) {
        this.step();
        if (jdHexUnit(this.ch)) {
          this.step();
          while (this.more() && jdHexUnit(this.ch)) {
            this.step();
          }
        } else {
          return;
        }
      } else {
        return;
      }
    } else if (jdIs(this.ch, JC_UIS)) {
      this.identRest(false);
    } else {
      return;
    }
    if (this.ch === 59) {
      this.step();
    }
  }

  /**
   * At `<`: an element's start or end, a comment, a doctype or CDATA. What
   * does not parse is erroneous, and javac then reads on from just after the
   * `<` (except after `<!` with neither `--` nor a doctype).
   */
  private html(): void {
    const p = this.bp;
    const mark = this.nNames;
    this.step();
    const c = this.ch;
    if (jdIs(c, JC_UIS)) {
      this.identRest(false);
      this.attributes();
      if (this.ch === 47) {
        this.step();
      }
      if (this.ch === 62) {
        this.step();
        return;
      }
    } else if (c === 47) {
      this.step();
      if (jdIs(this.ch, JC_UIS)) {
        this.identRest(false);
        this.skipSpace();
        if (this.ch === 62) {
          this.step();
          return;
        }
      }
    } else if (c === 33) {
      this.step();
      if (this.ch === 45) {
        this.step();
        if (this.ch === 45) {
          this.step();
          while (this.more()) {
            let dashes = 0;
            while (this.more() && this.ch === 45) {
              dashes = add32(dashes, 1);
              this.step();
            }
            if (dashes >= 2 && this.ch === 62) {
              this.step();
              return;
            }
            this.step();
          }
        }
      } else if (jdIs(this.ch, JC_UIS) && this.isDoctype()) {
        this.identRest(false);
        this.step();
        this.skipSpace();
        while (this.more()) {
          if (this.ch === 62) {
            this.step();
            return;
          }
          this.step();
        }
      } else {
        // `<![CDATA[ ... ]]>`; anything else is erroneous where it stops.
        const cdata = "[CDATA[";
        for (let i = 0; i < cdata.length; i++) {
          if (this.ch !== cdata.charCodeAt(i)) {
            this.erroneous(p);
            return;
          }
          this.step();
        }
        while (this.more()) {
          if (this.ch === 93) {
            let brackets = 0;
            while (this.more() && this.ch === 93) {
              brackets = add32(brackets, 1);
              this.step();
            }
            if (brackets >= 2 && this.ch === 62) {
              this.step();
              return;
            }
          } else {
            this.step();
          }
        }
        this.erroneous(p);
        return;
      }
    }
    this.dropSince(mark);
    this.bp = add32(p, 1);
    this.ch = this.at(this.bp);
    this.erroneous(p);
  }

  /** Whether the name at the current character is `doctype`, any case; reads ahead and comes back. */
  private isDoctype(): boolean {
    const save = this.bp;
    const a = this.bp;
    this.identRest(false);
    const e = this.bp;
    let ok = sub32(e, a) === 7;
    const word = "doctype";
    for (let i = 0; ok && i < 7; i++) {
      let u = this.at(add32(a, i));
      if (u >= 65 && u <= 90) {
        u = u + 32;
      }
      ok = i < word.length && u === word.charCodeAt(i);
    }
    this.bp = save;
    this.ch = this.at(save);
    return ok;
  }

  /** An HTML start tag's attributes; inline tags in their values count. */
  private attributes(): void {
    this.skipSpace();
    while (this.more() && jdIs(this.ch, JC_UIS)) {
      this.identRest(true);
      this.skipSpace();
      if (this.ch === 61) {
        this.step();
        this.skipSpace();
        if (this.ch === 39 || this.ch === 34) {
          const quote = this.ch;
          this.newline = false;
          this.step();
          while (this.more() && this.ch !== quote) {
            if (this.newline && this.ch === 64) {
              // An unterminated value; the element cannot end here.
              return;
            }
            this.attrChar();
          }
          this.step();
        } else {
          while (this.more() && !jdUnquotedEnd(this.ch)) {
            this.attrChar();
          }
        }
        this.skipSpace();
      }
    }
  }

  private attrChar(): void {
    if (this.ch === 38) {
      this.newline = false;
      this.entity();
    } else if (this.ch === 123) {
      this.braceOrTag();
    } else {
      this.step();
    }
  }

  /** At the `@` that starts a block tag. */
  private blockTag(): void {
    this.newline = false;
    const p = this.bp;
    const mark = this.nNames;
    this.step();
    if (!jdIs(this.ch, JC_UIS)) {
      this.content();
      this.dropSince(mark);
      this.erroneous(p);
      return;
    }
    const a = this.tagName();
    const kind = this.tagKind(a, this.bp);
    this.failed = false;
    if (kind === TG_UNKNOWN || kind === TG_BLOCK_TEXT || kind === TG_RETURN) {
      this.content();
    } else if (kind === TG_BLOCK_REF) {
      this.skipSpace();
      this.reference(RM_DISALLOWED);
      if (!this.failed) {
        this.content();
      }
    } else if (kind === TG_PARAM) {
      this.paramTag();
    } else if (kind === TG_SEE) {
      this.seeTag();
    } else if (kind === TG_SERIAL_FIELD) {
      this.serialFieldTag();
    } else if (kind === TG_SPEC) {
      this.specTag();
    } else {
      // An inline-only tag as a block tag: erroneous where it stands.
      this.erroneous(p);
      return;
    }
    if (this.failed) {
      this.failed = false;
      this.content();
      this.dropSince(mark);
      this.erroneous(p);
    }
  }

  private paramTag(): void {
    this.skipSpace();
    let typaram = false;
    if (this.ch === 60) {
      typaram = true;
      this.step();
    }
    this.skipSpace();
    if (!jdIs(this.ch, JC_JIS)) {
      this.failed = true;
      return;
    }
    this.step();
    while (this.more() && jdIs(this.ch, JC_JIP)) {
      this.step();
    }
    if (typaram) {
      if (this.ch !== 62) {
        this.failed = true;
        return;
      }
      this.step();
    }
    this.skipSpace();
    this.content();
  }

  private seeTag(): void {
    this.skipSpace();
    const c = this.ch;
    if (c === 34) {
      if (this.quoted()) {
        this.skipSpace();
        if (this.ch === 64 || (this.ch === JD_EOI && this.bp === this.n)) {
          return;
        }
      }
    } else if (c === 60) {
      this.content();
      return;
    } else if (c !== 64 && c !== JD_EOI && (jdIs(c, JC_JIS) || c === 35)) {
      this.reference(RM_OPTIONAL);
      if (!this.failed) {
        this.content();
      }
      return;
    }
    this.failed = true;
  }

  private serialFieldTag(): void {
    this.skipSpace();
    if (!jdIs(this.ch, JC_JIS)) {
      this.failed = true;
      return;
    }
    this.step();
    while (this.more() && jdIs(this.ch, JC_JIP)) {
      this.step();
    }
    this.skipSpace();
    this.reference(RM_DISALLOWED);
    if (this.failed) {
      return;
    }
    if (jdIs(this.ch, JC_WS)) {
      this.skipSpace();
      this.content();
    }
  }

  private specTag(): void {
    this.skipSpace();
    // The URL: one word, which must not be empty.
    const a = this.bp;
    if (!this.word() || this.bp === a) {
      this.failed = true;
      return;
    }
    this.skipSpace();
    if (!this.content()) {
      this.failed = true;
    }
  }

  private indexTag(): void {
    this.skipSpace();
    if (this.ch === 125) {
      this.failed = true;
      return;
    }
    const ok = this.ch === 34 ? this.quoted() : this.word();
    if (!ok) {
      this.failed = true;
      return;
    }
    this.skipSpace();
    if (this.ch !== 125) {
      this.inlineContent();
    } else {
      this.step();
    }
  }

  private snippetTag(): void {
    this.skipSpace();
    // Attributes: name, then `=` and a value, which here holds no tags.
    this.skipSpace();
    while (this.more() && jdIs(this.ch, JC_UIS)) {
      this.identRest(true);
      this.skipSpace();
      if (this.ch === 61) {
        this.step();
        this.skipSpace();
        if (this.ch === 39 || this.ch === 34) {
          const quote = this.ch;
          this.newline = false;
          this.step();
          while (this.more() && this.ch !== quote) {
            this.step();
          }
          this.step();
        } else {
          while (this.more() && this.ch !== 125 && this.ch !== 58 && !jdUnquotedEnd(this.ch)) {
            this.step();
          }
        }
        this.skipSpace();
      }
    }
    if (this.ch === 125) {
      this.step();
      return;
    }
    if (this.ch === 58) {
      this.newline = false;
      this.step();
      while (this.more() && (this.ch === 32 || this.ch === 9)) {
        this.step();
      }
      if (!this.newline) {
        this.failed = true;
        return;
      }
      this.step();
      this.inlineText(2);
      if (!this.failed) {
        this.step();
      }
      return;
    }
    this.failed = true;
  }

  private systemPropertyTag(): void {
    this.skipSpace();
    if (this.ch === 125) {
      this.failed = true;
      return;
    }
    // The name; javac's loop takes a `.` even past the end.
    this.step();
    while ((this.more() && jdIs(this.ch, JC_UIP)) || this.ch === 46) {
      this.step();
    }
    this.skipSpace();
    if (this.ch !== 125) {
      this.step();
      this.failed = true;
      return;
    }
    this.step();
  }

  private valueTag(): void {
    this.skipSpace();
    if (this.ch === 37) {
      this.word();
      this.skipSpace();
    } else if (this.ch === 34) {
      this.quoted();
      this.skipSpace();
    }
    this.reference(RM_REQUIRED);
    if (this.failed) {
      return;
    }
    this.skipSpace();
    if (this.ch === 125) {
      this.step();
      return;
    }
    this.step();
    this.failed = true;
  }

  /** A quoted string from its `"`; false when it does not close (or an `@` starts a line in it). */
  private quoted(): boolean {
    this.newline = false;
    this.step();
    while (this.more()) {
      const c = this.ch;
      if (c === 34) {
        this.step();
        return true;
      }
      if (c === 64 && this.newline) {
        return false;
      }
      this.step();
    }
    return false;
  }

  /** One word, up to a blank or an unmatched `}`; false when an `@` starts a line in it or the comment ends. */
  private word(): boolean {
    let depth = 0;
    while (this.more()) {
      const c = this.ch;
      if (c === 10 || c === 13 || c === 12 || c === 32 || c === 9) {
        return true;
      }
      if (c === 64 && this.newline) {
        return false;
      }
      if (c === 123) {
        depth = add32(depth, 1);
      } else if (c === 125) {
        if (depth === 0) {
          return true;
        }
        depth = sub32(depth, 1);
      }
      this.newline = false;
      this.step();
    }
    return false;
  }

  /**
   * A reference's signature: up to a blank outside `()` and `<>`, a `}`, or
   * an `@` that starts a line. Sets `failed` where javac rejects it, and adds
   * its names when it parses.
   */
  private reference(mode: i32): void {
    const a = this.bp;
    let depth = 0;
    while (this.more()) {
      const c = this.ch;
      if (c === 10 || c === 13 || c === 12 || c === 32 || c === 9) {
        if (depth === 0) {
          break;
        }
      } else if (c === 40 || c === 60) {
        this.newline = false;
        depth = add32(depth, 1);
      } else if (c === 41 || c === 62) {
        this.newline = false;
        depth = sub32(depth, 1);
      } else if (c === 125) {
        if (this.bp === a) {
          return;
        }
        this.newline = false;
        break;
      } else if (c === 64) {
        if (this.newline) {
          break;
        }
      } else {
        this.newline = false;
      }
      this.step();
    }
    if (depth > 0) {
      this.failed = true;
      return;
    }
    const sig = new JdSig(this.buf, a, this.bp);
    const r = sig.parse(mode);
    if (r === SG_UNDECIDABLE) {
      this.undecidable = true;
      return;
    }
    if (r === SG_ERROR) {
      this.failed = true;
      return;
    }
    for (let i = 0; i < sig.nNames && i < sig.names.length; i++) {
      this.addName(sig.names[i]);
    }
  }
}

const jdHexUnit = (c: i32): boolean => (c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);

/** Where an unquoted attribute value ends. */
const jdUnquotedEnd = (c: i32): boolean =>
  c === 12 ||
  c === 10 ||
  c === 13 ||
  c === 9 ||
  c === 32 ||
  c === 34 ||
  c === 39 ||
  c === 96 ||
  c === 61 ||
  c === 60 ||
  c === 62;

// ---- References ------------------------------------------------------------

const SG_OK: i32 = 0;
const SG_ERROR: i32 = 1;
const SG_UNDECIDABLE: i32 = 2;

// Token kinds of a signature, as javac's scanner reads it.
const SK_EOF: i32 = 0;
const SK_IDENT: i32 = 1; // an identifier, a contextual keyword included
const SK_PRIMITIVE: i32 = 2; // boolean byte char short int long float double
const SK_VOID: i32 = 3;
const SK_EXTENDS: i32 = 4;
const SK_SUPER: i32 = 5;
const SK_KEYWORD: i32 = 6; // any other keyword or literal word, and `_`
const SK_PUNCT: i32 = 7; // one character of punctuation; `text` holds it
const SK_OTHER: i32 = 8; // a token no type continues with (a number, a literal)
const SK_UNSURE: i32 = 10; // a character this port does not model there

/**
 * A reference's signature (units [a, e) of a comment's text), parsed as
 * javac's ReferenceParser does: `module/`, a type, `#member`, `(params)`.
 * `parse` answers SG_*; on SG_OK, `names` holds the identifiers that start
 * the type and parameter types, the names RemoveUnusedImports counts.
 */
class JdSig {
  buf: i32[];
  a: i32;
  e: i32;
  names: string[] = [];
  nNames: i32 = 0;
  // The tokens of the part being parsed.
  kinds: i32[] = [];
  starts: i32[] = [];
  ends: i32[] = [];
  units: i32[] = [];
  k: i32 = 0;

  constructor(buf: i32[], a: i32, e: i32) {
    this.buf = buf;
    this.a = a;
    this.e = e;
  }

  private unit(i: i32): i32 {
    const buf = this.buf;
    return i >= 0 && i < buf.length ? buf[i] : JD_EOI;
  }

  /** The first `c` in [from, e), or -1. */
  private find(c: i32, from: i32): i32 {
    for (let i = from; i < this.e; i++) {
      if (this.unit(i) === c) {
        return i;
      }
    }
    return -1;
  }

  parse(mode: i32): i32 {
    const a = this.a;
    const e = this.e;
    const slash = this.find(47, a);
    const afterSlash = slash < 0 ? a : add32(slash, 1);
    const hash = this.find(35, afterSlash);
    const afterHash = add32(hash, 1);
    const lparen = this.find(40, (slash > hash ? slash : hash) < 0 ? a : add32(slash > hash ? slash : hash, 1));
    let r = SG_OK;
    if (slash === a) {
      return SG_ERROR;
    }
    if (slash > a) {
      r = jdWorst(r, this.parsePart(a, slash, 0));
    }
    if (slash > a && e === afterSlash) {
      // A module alone.
    } else if (hash < 0) {
      if (lparen < 0 && mode !== RM_REQUIRED) {
        r = jdWorst(r, this.parsePart(afterSlash, e, 1));
      } else {
        if (mode === RM_DISALLOWED) {
          return SG_ERROR;
        }
        r = jdWorst(r, this.parsePart(afterSlash, lparen >= 0 ? lparen : e, 2));
      }
    } else {
      if (mode === RM_DISALLOWED) {
        return SG_ERROR;
      }
      if (hash !== afterSlash) {
        r = jdWorst(r, this.parsePart(afterSlash, hash, 1));
      }
      if (afterHash < e && this.unit(afterHash) === 35) {
        if (mode !== RM_OPTIONAL) {
          return SG_ERROR;
        }
      } else {
        r = jdWorst(r, this.parsePart(afterHash, lparen < 0 ? e : lparen, 2));
      }
    }
    if (lparen >= 0) {
      const rparen = this.find(41, lparen);
      if (rparen !== sub32(e, 1)) {
        return SG_ERROR;
      }
      r = jdWorst(r, this.parsePart(add32(lparen, 1), rparen, 3));
    }
    return r;
  }

  /** One part: 0 a module name, 1 a type, 2 a member name, 3 parameter types. */
  private parsePart(a: i32, e: i32, what: i32): i32 {
    if (what === 3) {
      let blank = true;
      for (let i = a; i < e; i++) {
        if (!jdIs(this.unit(i), JC_WS)) {
          blank = false;
          break;
        }
      }
      if (blank) {
        return SG_OK;
      }
    }
    const lex = this.lex(a, e, what === 3);
    if (lex !== SG_OK) {
      return lex;
    }
    this.k = 0;
    if (what === 0) {
      return this.qualident();
    }
    if (what === 2) {
      if (this.kind(0) !== SK_IDENT) {
        return SG_ERROR;
      }
      this.adv();
      return this.kind(0) === SK_EOF ? SG_OK : SG_ERROR;
    }
    if (what === 1) {
      const r = this.type(false);
      if (r !== SG_OK) {
        return r;
      }
      return this.kind(0) === SK_EOF ? SG_OK : SG_ERROR;
    }
    // Parameter types, each with an optional name.
    while (true) {
      const r = this.type(true);
      if (r !== SG_OK) {
        return r;
      }
      if (this.kind(0) === SK_IDENT) {
        this.adv();
      }
      if (!this.isPunct(0, 44)) {
        break;
      }
      this.adv();
    }
    return this.kind(0) === SK_EOF ? SG_OK : SG_ERROR;
  }

  private qualident(): i32 {
    if (this.kind(0) !== SK_IDENT) {
      return SG_ERROR;
    }
    this.adv();
    while (this.isPunct(0, 46)) {
      this.adv();
      if (this.kind(0) !== SK_IDENT) {
        return this.kind(0) === SK_UNSURE ? SG_UNDECIDABLE : SG_ERROR;
      }
      this.adv();
    }
    return this.kind(0) === SK_EOF ? SG_OK : SG_ERROR;
  }

  private adv(): void {
    if (this.k < 1000000) {
      this.k = add32(this.k, 1);
    }
  }

  private kind(d: i32): i32 {
    const i = this.k + d;
    const kinds = this.kinds;
    return i >= 0 && i < kinds.length ? kinds[i] : SK_EOF;
  }

  private isPunct(d: i32, c: i32): boolean {
    const i = this.k + d;
    const kinds = this.kinds;
    const units = this.units;
    return i >= 0 && i < kinds.length && i < units.length && kinds[i] === SK_PUNCT && units[i] === c;
  }

  /**
   * A type as javac's parseType reads one: annotations aside, a primitive
   * type or `void`, or a qualified name with type arguments, then
   * dimensions. Answers SG_ERROR where javac reports an error, and
   * SG_UNDECIDABLE where javac would read on in a way not modeled here
   * (annotations, a member of an array or primitive type, `::`).
   */
  private type(inParams: boolean): i32 {
    if (this.isPunct(0, 64)) {
      // parseType's leading type annotations: an error in parameter types
      // (dc.ref.annotations.not.allowed), names in a qualifier.
      if (inParams) {
        return SG_ERROR;
      }
      const r = this.annotationNames();
      if (r !== SG_OK) {
        return r;
      }
      if (this.kind(0) !== SK_IDENT) {
        return SG_UNDECIDABLE;
      }
    }
    const k0 = this.kind(0);
    if (k0 === SK_UNSURE) {
      return SG_UNDECIDABLE;
    }
    if (k0 === SK_VOID) {
      this.adv();
      return SG_OK;
    }
    if (k0 === SK_PRIMITIVE) {
      this.adv();
      const d = this.dims(inParams);
      if (d !== SG_OK) {
        return d;
      }
      if (this.isPunct(0, 46)) {
        return this.selectRest();
      }
      if (this.isPunct(0, 64)) {
        return inParams ? SG_ERROR : SG_UNDECIDABLE;
      }
      return SG_OK;
    }
    if (k0 !== SK_IDENT) {
      return SG_ERROR;
    }
    const first = this.k;
    this.addIdent(first);
    this.adv();
    let simple = true;
    while (this.isPunct(0, 46)) {
      this.adv();
      if (this.isPunct(0, 64)) {
        return inParams ? SG_ERROR : SG_UNDECIDABLE;
      }
      if (this.kind(0) === SK_UNSURE) {
        return SG_UNDECIDABLE;
      }
      if (this.kind(0) !== SK_IDENT) {
        return SG_ERROR;
      }
      this.adv();
      simple = false;
    }
    if (this.isPunct(0, 91)) {
      const d = this.dims(inParams);
      if (d !== SG_OK) {
        return d;
      }
      if (this.isPunct(0, 46)) {
        return this.selectRest();
      }
      if (this.isPunct(0, 60) || this.isPunct(0, 64) || this.isPunct(0, 58)) {
        return inParams && this.isPunct(0, 64) ? SG_ERROR : SG_UNDECIDABLE;
      }
      return simple && this.restricted(first) ? SG_ERROR : SG_OK;
    }
    if (!this.isPunct(0, 60)) {
      if (this.isPunct(0, 64)) {
        return inParams ? SG_ERROR : this.annotationsAfterIdent();
      }
      if (this.isPunct(0, 58)) {
        return SG_UNDECIDABLE;
      }
      return simple && this.restricted(first) ? SG_ERROR : SG_OK;
    }
    // Type arguments, then more members and dimensions.
    while (true) {
      if (this.isPunct(0, 60)) {
        const r = this.typeArgs(inParams);
        if (r !== SG_OK) {
          return r;
        }
      }
      if (this.isPunct(0, 91)) {
        this.adv();
        if (!this.isPunct(0, 93)) {
          return SG_ERROR;
        }
        this.adv();
        const d = this.dims(inParams);
        // `List<T>[]::new` reads on as a method reference.
        return d === SG_OK && this.isPunct(0, 58) ? SG_UNDECIDABLE : d;
      }
      if (this.isPunct(0, 64)) {
        return inParams ? SG_ERROR : SG_UNDECIDABLE;
      }
      if (!this.isPunct(0, 46)) {
        return SG_OK;
      }
      this.adv();
      if (this.isPunct(0, 64)) {
        return inParams ? SG_ERROR : SG_UNDECIDABLE;
      }
      if (this.kind(0) === SK_UNSURE) {
        return SG_UNDECIDABLE;
      }
      if (this.kind(0) !== SK_IDENT) {
        return SG_ERROR;
      }
      this.adv();
    }
  }

  /** `[]` pairs; `[` with anything but `]` after it is an error. */
  private dims(inParams: boolean): i32 {
    while (this.isPunct(0, 91)) {
      this.adv();
      if (!this.isPunct(0, 93)) {
        return SG_ERROR;
      }
      this.adv();
    }
    if (this.isPunct(0, 64)) {
      return inParams ? SG_ERROR : SG_UNDECIDABLE;
    }
    return SG_OK;
  }

  /** `<` TypeArgument {, TypeArgument} `>`. */
  private typeArgs(inParams: boolean): i32 {
    this.adv();
    while (true) {
      if (this.isPunct(0, 64)) {
        // typeArgument's type annotations, before a type or `?`.
        if (inParams) {
          return SG_ERROR;
        }
        const r = this.annotationNames();
        if (r !== SG_OK) {
          return r;
        }
        if (this.kind(0) !== SK_IDENT && !this.isPunct(0, 63)) {
          return SG_UNDECIDABLE;
        }
      }
      if (this.isPunct(0, 63)) {
        this.adv();
        const kk = this.kind(0);
        if (kk === SK_EXTENDS || kk === SK_SUPER) {
          this.adv();
          const r = this.type(inParams);
          if (r !== SG_OK) {
            return r;
          }
        } else if (kk === SK_IDENT || this.isUnderscoreOrLax(0)) {
          return SG_ERROR;
        } else if (kk === SK_UNSURE) {
          return SG_UNDECIDABLE;
        }
      } else {
        const r = this.type(inParams);
        if (r !== SG_OK) {
          return r;
        }
      }
      if (!this.isPunct(0, 44)) {
        break;
      }
      this.adv();
    }
    if (!this.isPunct(0, 62)) {
      return this.kind(0) === SK_UNSURE ? SG_UNDECIDABLE : SG_ERROR;
    }
    this.adv();
    return SG_OK;
  }

  /** `_`, `assert` or `enum`, which javac's error recovery after `?` reads as a name. */
  private isUnderscoreOrLax(d: i32): boolean {
    const i = this.k + d;
    if (this.kind(d) !== SK_KEYWORD) {
      return false;
    }
    const starts = this.starts;
    const ends = this.ends;
    if (i < 0 || i >= starts.length || i >= ends.length) {
      return false;
    }
    const a = starts[i];
    const e = ends[i];
    return (
      jdUnitsAre(this.buf, a, e, "_") || jdUnitsAre(this.buf, a, e, "assert") || jdUnitsAre(this.buf, a, e, "enum")
    );
  }

  /** var, yield, record, sealed and permits are not types. */
  /**
   * term3Rest's selects in TYPE mode, after a primitive or array type, at
   * `.`: each `.name` makes a select; javac reports nothing for them. Answers
   * SG_UNDECIDABLE at a form it reads on in a way not modelled here (a
   * keyword such as `class` after the dot, type arguments, annotations,
   * brackets, `::`, a call).
   */
  private selectRest(): i32 {
    while (this.isPunct(0, 46)) {
      this.adv();
      if (this.kind(0) !== SK_IDENT) {
        return SG_UNDECIDABLE;
      }
      this.adv();
      if (
        this.isPunct(0, 60) ||
        this.isPunct(0, 64) ||
        this.isPunct(0, 91) ||
        this.isPunct(0, 58) ||
        this.isPunct(0, 40)
      ) {
        return SG_UNDECIDABLE;
      }
    }
    return SG_OK;
  }

  /**
   * Type annotations in a qualifier, which javac parses into the tree:
   * `@` and a qualified name, whose first identifier RemoveUnusedImports
   * counts. One with arguments, or a name this does not read as an
   * identifier, is undecidable.
   */
  private annotationNames(): i32 {
    while (this.isPunct(0, 64)) {
      this.adv();
      if (this.kind(0) !== SK_IDENT) {
        return SG_UNDECIDABLE;
      }
      this.addIdent(this.k);
      this.adv();
      while (this.isPunct(0, 46)) {
        this.adv();
        if (this.kind(0) !== SK_IDENT) {
          return SG_UNDECIDABLE;
        }
        this.adv();
      }
      if (this.isPunct(0, 40)) {
        return SG_UNDECIDABLE;
      }
    }
    return SG_OK;
  }

  /**
   * At `@` after an identifier of a qualifier's name: term3's identifier
   * loop reads type annotations there and reports them illegal unless `[` or
   * `...` follows. Each is `@` and a qualified name; one with arguments, or a
   * name this does not read as an identifier, is undecidable.
   */
  private annotationsAfterIdent(): i32 {
    while (this.isPunct(0, 64)) {
      this.adv();
      if (this.kind(0) !== SK_IDENT) {
        return SG_UNDECIDABLE;
      }
      this.adv();
      while (this.isPunct(0, 46)) {
        this.adv();
        if (this.kind(0) !== SK_IDENT) {
          return SG_UNDECIDABLE;
        }
        this.adv();
      }
      if (this.isPunct(0, 40)) {
        return SG_UNDECIDABLE;
      }
    }
    return this.isPunct(0, 91) ? SG_UNDECIDABLE : SG_ERROR;
  }

  private restricted(i: i32): boolean {
    const starts = this.starts;
    const ends = this.ends;
    if (i < 0 || i >= starts.length || i >= ends.length) {
      return false;
    }
    const a = starts[i];
    const e = ends[i];
    const b = this.buf;
    return (
      jdUnitsAre(b, a, e, "var") ||
      jdUnitsAre(b, a, e, "yield") ||
      jdUnitsAre(b, a, e, "record") ||
      jdUnitsAre(b, a, e, "sealed") ||
      jdUnitsAre(b, a, e, "permits")
    );
  }

  private addIdent(i: i32): void {
    const starts = this.starts;
    const ends = this.ends;
    if (i < 0 || i >= starts.length || i >= ends.length) {
      fault();
      return;
    }
    const s = jdUnitsText(this.buf, starts[i], ends[i]);
    if (s === null) {
      return;
    }
    const names = this.names;
    const k = this.nNames;
    if (k >= 0 && k < names.length) {
      names[k] = s;
    } else {
      names.push(s);
    }
    const k1 = add32(k, 1);
    this.nNames = k1 > 0 ? k1 : 1;
  }

  /**
   * Tokenizes units [a, e), with `...` read as `[]` in parameter types.
   * Answers SG_ERROR at a character javac's scanner rejects, SG_UNDECIDABLE at
   * one this port does not model, else SG_OK.
   */
  private lex(a: i32, e: i32, params: boolean): i32 {
    this.kinds = [];
    this.starts = [];
    this.ends = [];
    this.units = [];
    let i = a;
    while (i < e) {
      const c = this.unit(i);
      if (c === 32 || c === 9 || c === 12 || c === 10 || c === 13) {
        i++;
        continue;
      }
      const start = i;
      if (c === 46 && add32(i, 2) < e && this.unit(add32(i, 1)) === 46 && this.unit(add32(i, 2)) === 46) {
        if (!params) {
          return SG_UNDECIDABLE;
        }
        this.push(SK_PUNCT, i, add32(i, 1), 91);
        this.push(SK_PUNCT, add32(i, 1), add32(i, 3), 93);
        i = add32(i, 3);
        continue;
      }
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c >= 128) {
        if (c >= 128 && !jdIs(c, JC_JIS)) {
          return SG_UNDECIDABLE;
        }
        i++;
        while (i < e) {
          const d = this.unit(i);
          if ((d >= 65 && d <= 90) || (d >= 97 && d <= 122) || d === 95 || d === 36 || (d >= 48 && d <= 57)) {
            i++;
          } else if (d >= 128 && jdIs(d, JC_JIS)) {
            i++;
          } else if (d === 9 || d === 10 || d === 12 || d === 13) {
            break;
          } else if (d >= 128 || d < 32 || d === 127) {
            // Combining marks, ignorable controls, surrogates.
            return SG_UNDECIDABLE;
          } else {
            break;
          }
        }
        this.push(this.wordKind(start, i), start, i, 0);
        continue;
      }
      if (c >= 48 && c <= 57) {
        // A number: no type continues with one, so its exact extent does not matter.
        this.push(SK_OTHER, start, i + 1, c);
        return SG_OK;
      }
      if (
        c === 46 ||
        c === 44 ||
        c === 60 ||
        c === 62 ||
        c === 63 ||
        c === 91 ||
        c === 93 ||
        c === 64 ||
        c === 58 ||
        c === 40 ||
        c === 41 ||
        c === 38
      ) {
        this.push(SK_PUNCT, i, i + 1, c);
        i++;
        continue;
      }
      if (c === 45 || c === 43 || c === 42 || c === 61 || c === 33 || c === 126 || c === 124 || c === 94 || c === 37) {
        this.push(SK_OTHER, i, i + 1, c);
        i++;
        continue;
      }
      if (c === 59 || c === 123 || c === 125) {
        this.push(SK_OTHER, i, i + 1, c);
        i++;
        continue;
      }
      if (c === 35 || c === 92 || c === 96 || c === 34 || c === 39) {
        // `#`, `\`, a backquote or a quote: the scanner reports an error (an
        // illegal character, an unclosed literal), or reads a literal no
        // type continues with.
        return SG_ERROR;
      }
      // `/` (a comment, or a division), controls and the rest.
      return SG_UNDECIDABLE;
    }
    return SG_OK;
  }

  private push(kind: i32, a: i32, e: i32, unit: i32): void {
    this.kinds.push(kind);
    this.starts.push(a);
    this.ends.push(e);
    this.units.push(unit);
  }

  private wordKind(a: i32, e: i32): i32 {
    const b = this.buf;
    if (
      jdUnitsAre(b, a, e, "boolean") ||
      jdUnitsAre(b, a, e, "byte") ||
      jdUnitsAre(b, a, e, "char") ||
      jdUnitsAre(b, a, e, "short") ||
      jdUnitsAre(b, a, e, "int") ||
      jdUnitsAre(b, a, e, "long") ||
      jdUnitsAre(b, a, e, "float") ||
      jdUnitsAre(b, a, e, "double")
    ) {
      return SK_PRIMITIVE;
    }
    if (jdUnitsAre(b, a, e, "void")) {
      return SK_VOID;
    }
    if (jdUnitsAre(b, a, e, "extends")) {
      return SK_EXTENDS;
    }
    if (jdUnitsAre(b, a, e, "super")) {
      return SK_SUPER;
    }
    if (jdIsKeyword(b, a, e)) {
      return SK_KEYWORD;
    }
    return SK_IDENT;
  }
}

/** The worse of two results: an error over an undecidable part over success. */
const jdWorst = (a: i32, b: i32): i32 => {
  if (a === SG_ERROR || b === SG_ERROR) {
    return SG_ERROR;
  }
  if (a === SG_UNDECIDABLE || b === SG_UNDECIDABLE) {
    return SG_UNDECIDABLE;
  }
  return SG_OK;
};

/** javac 21's reserved words (primitive types, void, extends and super aside), literals and `_`. */
const jdIsKeyword = (b: i32[], a: i32, e: i32): boolean => {
  const words =
    "_ abstract assert break case catch class const continue default do else enum final finally for goto if implements import instanceof interface native new package private protected public return static strictfp switch synchronized this throw throws transient try volatile while true false null";
  if (a < 0 || e > b.length || a > e) {
    return false;
  }
  const len = sub32(e, a);
  let s = 0;
  while (s >= 0 && s < words.length) {
    let t = s;
    while (t < words.length && words.charCodeAt(t) !== 32) {
      t++;
    }
    if (sub32(t, s) === len) {
      let same = true;
      for (let i = 0; i < len; i++) {
        const k = add32(a, i);
        const w = add32(s, i);
        if (k < 0 || k >= b.length || w < 0 || w >= words.length || b[k] !== words.charCodeAt(w)) {
          same = false;
          break;
        }
      }
      if (same) {
        return true;
      }
    }
    s = add32(t, 1);
  }
  return false;
};
