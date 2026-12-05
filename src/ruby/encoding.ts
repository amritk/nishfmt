// The encoding RuboCop reads a source in, and whether this port reads it the
// same way. ProcessedSource hands the file to Parser::Source::Buffer#source=,
// which looks for a magic encoding comment (Buffer.recognize_encoding): an
// ASCII-8BIT source stays binary, and Prism then parses it as binary, with
// columns counted in bytes and string values in ASCII-8BIT; any other
// encoding is transcoded to UTF-8 (an invalid byte, or an unknown name, makes
// the source unparsable) and Prism parses the result as UTF-8, ignoring the
// comment. This port reads every source as UTF-8, so it formats a file whose
// comment names another encoding only where RuboCop's reading is the same:
// ASCII text whose string and regexp values are ASCII too.
//
// Ported from the parser gem 3.3.13.0 (MIT License, Copyright (c) 2013-2024
// parser contributors) and rubocop-ast 1.52.0 (MIT License, Copyright (c)
// 2012-24 Bozhidar Batsov).

import { add32 } from "../core/arr";
import { NT_BEGIN, NT_DSTR, NT_DSYM, NT_REGEXP, NT_XSTR, RbAst, V_NIL, VT_STR, VT_SYM, vTag } from "./ast";
import { RbSource } from "./source";

/** No magic comment, or one naming UTF-8 (or what Encoding.find makes UTF-8 under LC_ALL=C.UTF-8). */
export const RB_ENC_UTF8: i32 = 0;
/** ASCII-8BIT: the buffer stays binary. */
export const RB_ENC_BINARY: i32 = 1;
/** Another ASCII-compatible encoding: transcoded to UTF-8. */
export const RB_ENC_OTHER: i32 = 2;
/** An encoding Ruby does not know (UnknownEncodingInMagicComment), or one that is not ASCII-compatible. */
export const RB_ENC_SKIP: i32 = 3;

// Encoding.name_list of Ruby 3.3, by what Encoding.find answers for each
// name under LC_ALL=C.UTF-8 ("internal" finds nil: no encoding recognized).
const RB_ENC_NAMES_UTF8: string = ",utf-8,cp65001,locale,external,filesystem,internal,";
const RB_ENC_NAMES_BINARY: string = ",ascii-8bit,binary,";
const RB_ENC_NAMES_OTHER: string =
  ",us-ascii,utf8-mac,euc-jp,windows-31j,big5,big5-hkscs,big5-uao,cesu-8,cp949,emacs-mule,euc-kr,euc-tw,gb18030,gbk," +
  "iso-8859-1,iso-8859-2,iso-8859-3,iso-8859-4,iso-8859-5,iso-8859-6,iso-8859-7,iso-8859-8,iso-8859-9,iso-8859-10," +
  "iso-8859-11,iso-8859-13,iso-8859-14,iso-8859-15,iso-8859-16,koi8-r,koi8-u,shift_jis,windows-1250,windows-1251," +
  "windows-1252,windows-1253,windows-1254,windows-1257,ibm437,cp437,ibm720,cp720,ibm737,cp737,ibm775,cp775,cp850," +
  "ibm850,ibm852,cp852,ibm855,cp855,ibm857,cp857,ibm860,cp860,ibm861,cp861,ibm862,cp862,ibm863,cp863,ibm864,cp864," +
  "ibm865,cp865,ibm866,cp866,ibm869,cp869,windows-1258,cp1258,gb1988,maccenteuro,maccroatian,maccyrillic,macgreek," +
  "maciceland,macroman,macromania,macthai,macturkish,macukraine,cp950,cp951,stateless-iso-2022-jp,eucjp,eucjp-ms," +
  "euc-jp-ms,cp51932,euc-jis-2004,euc-jisx0213,euckr,euctw,gb2312,euc-cn,euccn,gb12345,cp936,iso8859-1,iso8859-2," +
  "iso8859-3,iso8859-4,iso8859-5,iso8859-6,windows-1256,cp1256,iso8859-7,iso8859-8,windows-1255,cp1255,iso8859-9," +
  "iso8859-10,iso8859-11,tis-620,windows-874,cp874,iso8859-13,iso8859-14,iso8859-15,iso8859-16,cp878,macjapanese," +
  "macjapan,ascii,646,utf-8-mac,utf-8-hfs,cp932,cswindows31j,sjis,pck,cp1250,cp1251,cp1252,cp1253,cp1254,cp1257," +
  "utf8-docomo,sjis-docomo,utf8-kddi,sjis-kddi,stateless-iso-2022-jp-kddi,utf8-softbank,sjis-softbank,";

/** ENCODING_RE's name characters: [A-Za-z0-9_-]. */
const rbEncNameChar = (c: i32): boolean =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 45;

/** Regexp \s: space, \t, \n, \v, \f, \r. */
const rbEncSpace = (c: i32): boolean => c === 32 || (c >= 9 && c <= 13);

/** The code point at `i` of `pts` below `e`, or -1. */
const rbEncAt = (pts: i32[], i: i32, e: i32): i32 => (i >= 0 && i < e && i < pts.length ? pts[i] : -1);

/** Whether `pts` holds the ASCII text `lit` at `i`, below `e`. */
const rbEncHas = (pts: i32[], i: i32, e: i32, lit: string): boolean => {
  const k = toI32(lit.length);
  for (let j = 0; j < k; j++) {
    if (toI64(i) + toI64(j) >= toI64(e)) {
      return false;
    }
    if (rbEncAt(pts, add32(i, j), e) !== lit.charCodeAt(j)) {
      return false;
    }
  }
  return true;
};

/** The lowercased ASCII text of [s, e). */
const rbEncLower = (pts: i32[], s: i32, e: i32): string => {
  const parts: string[] = [];
  for (let i = s; i >= 0 && i < e && i < pts.length; i++) {
    const c = pts[i];
    parts.push(String.fromCharCode((c >= 65 && c <= 90 ? c + 32 : c) & 127));
  }
  return parts.join("");
};

/**
 * ENCODING_RE matched in the line [s, e): the encoding name, or "" when it
 * does not match.
 *
 *   /[\s#](en)?coding\s*[:=]\s*((utf8-mac)|([A-Za-z0-9_-]+?)(-unix|-dos|-mac)|([A-Za-z0-9_-]+))/x
 */
const rbEncMagicName = (pts: i32[], s: i32, e: i32): string => {
  for (let i = s; i >= 0 && i < e; i++) {
    const c = rbEncAt(pts, i, e);
    if (c !== 35 && !rbEncSpace(c)) {
      continue;
    }
    // (en)? is greedy: "en" then "coding", or "coding" alone.
    let p = -1;
    if (rbEncHas(pts, i + 1, e, "encoding")) {
      p = add32(i, 9);
    } else if (rbEncHas(pts, i + 1, e, "coding")) {
      p = add32(i, 7);
    }
    if (p < 0) {
      continue;
    }
    while (p < e && rbEncSpace(rbEncAt(pts, p, e))) {
      p++;
    }
    const sep = rbEncAt(pts, p, e);
    if (sep !== 58 && sep !== 61) {
      continue;
    }
    p = add32(p, 1);
    while (p < e && rbEncSpace(rbEncAt(pts, p, e))) {
      p++;
    }
    if (rbEncHas(pts, p, e, "utf8-mac")) {
      return "utf8-mac";
    }
    let q = p;
    while (q < e && rbEncNameChar(rbEncAt(pts, q, e))) {
      q++;
    }
    if (q === p) {
      continue;
    }
    // The lazy alternative: the shortest name followed by an emacs suffix.
    for (let k = p; k < q; k++) {
      const m = k + 1;
      if (rbEncHas(pts, m, e, "-unix") || rbEncHas(pts, m, e, "-dos") || rbEncHas(pts, m, e, "-mac")) {
        const name = rbEncLower(pts, p, m);
        // Ruby's own parser finds no encoding in `binary-mac` or
        // `ascii-8bit-dos` (Lint/Syntax: unknown or invalid encoding), though
        // it takes the other names with a suffix: an unknown name, skipped.
        if (RB_ENC_NAMES_BINARY.indexOf(`,${name},`) >= 0) {
          return "?";
        }
        return name;
      }
    }
    return rbEncLower(pts, p, q);
  }
  return "";
};

/** Buffer.recognize_encoding, classified (RB_ENC_*). */
export const rbSourceEncoding = (pts: i32[]): i32 => {
  const n = toI32(pts.length);
  if (n === 0) {
    return RB_ENC_UTF8;
  }
  // string =~ /\A(.*)\n?(.*\n)?/: the second line only with its newline.
  let e1 = 0;
  while (e1 < n && pts[e1] !== 10) {
    e1++;
  }
  if (rbEncAt(pts, 0, n) === 0xfeff) {
    return RB_ENC_UTF8;
  }
  let ls = 0;
  let le = e1;
  if (rbEncAt(pts, 0, n) === 35 && rbEncAt(pts, 1, n) === 33) {
    if (e1 >= n) {
      return RB_ENC_UTF8;
    }
    ls = e1 + 1;
    le = ls;
    while (le < n && pts[le] !== 10) {
      le++;
    }
    if (le >= n) {
      return RB_ENC_UTF8;
    }
  }
  if (rbEncAt(pts, ls, le) !== 35) {
    return RB_ENC_UTF8;
  }
  const name = rbEncMagicName(pts, ls, le);
  if (name.length === 0) {
    return RB_ENC_UTF8;
  }
  const key = `,${name},`;
  if (RB_ENC_NAMES_UTF8.indexOf(key) >= 0) {
    return RB_ENC_UTF8;
  }
  if (RB_ENC_NAMES_BINARY.indexOf(key) >= 0) {
    return RB_ENC_BINARY;
  }
  if (RB_ENC_NAMES_OTHER.indexOf(key) >= 0) {
    return RB_ENC_OTHER;
  }
  return RB_ENC_SKIP;
};

// What a regexp's escapes past ASCII make of a UTF-8 reading (rbEncRegexp).
const RB_RX_PLAIN: i32 = 0; // none, or bytes that form UTF-8 characters, or a binary (n) regexp
const RB_RX_INVALID: i32 = 1; // bytes that are not UTF-8: Prism refuses the regexp
const RB_RX_UNKNOWN: i32 = 2; // an EUC-JP, Windows-31J or UTF-8 flag, `\M-`, or interpolation: not decided here

/** The value of the hex digit `c`, or -1. */
const rbEncHex = (c: i32): i32 => {
  if (c >= 48 && c <= 57) {
    return c - 48;
  }
  if (c >= 65 && c <= 70) {
    return c - 55;
  }
  if (c >= 97 && c <= 102) {
    return c - 87;
  }
  return -1;
};

/**
 * How Prism reads the regexp literal [s, e) of an ASCII source as UTF-8:
 * the bytes its `\xHH` and three-digit octal escapes spell must form UTF-8
 * characters where they stand together, unless the `n` flag makes it
 * binary. The other encoding flags are not decided here.
 */
const rbEncRegexp = (pts: i32[], s: i32, e0: i32): i32 => {
  // The flags: the letters after the closing delimiter.
  let e = e0;
  let flagN = false;
  let flagOther = false;
  while (e > s && e > 0 && rbEncAt(pts, e - 1, e0) >= 97 && rbEncAt(pts, e - 1, e0) <= 122) {
    const f = rbEncAt(pts, e - 1, e0);
    if (f === 110) {
      flagN = true;
    } else if (f === 101 || f === 115 || f === 117) {
      flagOther = true;
    }
    e--;
  }
  let high = false;
  let interp = false;
  let need = 0; // continuation bytes the current character still needs
  let lo = 128; // the range the next continuation byte must lie in
  let hi = 191;
  let invalid = false;
  let i = s;
  while (i >= 0 && i < e && i < pts.length) {
    const c = pts[i];
    let byte = -1; // a byte past ASCII an escape spells
    let step = 1;
    if (c === 35 && rbEncAt(pts, add32(i, 1), e) === 123) {
      interp = true;
    }
    if (c === 92) {
      const d = rbEncAt(pts, add32(i, 1), e);
      step = 2;
      if (d === 120) {
        const h1 = rbEncHex(rbEncAt(pts, add32(i, 2), e));
        const h2 = rbEncHex(rbEncAt(pts, add32(i, 3), e));
        if (h1 >= 0 && h2 >= 0) {
          byte = (h1 << 4) | h2;
          step = 4;
        } else if (h1 >= 0) {
          step = 3;
        }
      } else if (d >= 50 && d <= 51) {
        const o2 = rbEncAt(pts, add32(i, 2), e);
        const o3 = rbEncAt(pts, add32(i, 3), e);
        if (o2 >= 48 && o2 <= 55 && o3 >= 48 && o3 <= 55) {
          byte = ((d & 7) << 6) | ((o2 & 7) << 3) | (o3 & 7);
          step = 4;
        }
      } else if (d === 77 && rbEncAt(pts, add32(i, 2), e) === 45) {
        return RB_RX_UNKNOWN;
      }
    }
    if (byte >= 128) {
      high = true;
      if (need > 0) {
        if (byte < lo || byte > hi) {
          invalid = true;
        }
        need--;
        lo = 128;
        hi = 191;
      } else if (byte >= 0xc2 && byte <= 0xdf) {
        need = 1;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        need = 2;
        lo = byte === 0xe0 ? 0xa0 : 128;
        hi = byte === 0xed ? 0x9f : 191;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        need = 3;
        lo = byte === 0xf0 ? 0x90 : 128;
        hi = byte === 0xf4 ? 0x8f : 191;
      } else {
        invalid = true;
      }
    } else if (need > 0) {
      // A character cut short by something else.
      invalid = true;
      need = 0;
    }
    i = add32(i, step);
  }
  if (need > 0) {
    invalid = true;
  }
  if (!high || flagN) {
    return RB_RX_PLAIN;
  }
  if (flagOther || interp) {
    return RB_RX_UNKNOWN;
  }
  return invalid ? RB_RX_INVALID : RB_RX_PLAIN;
};

/**
 * Whether RuboCop reads `src` as this port does: false for an encoding it
 * cannot match, so that the file is left as it is. A source in another
 * encoding is read the same only when it is ASCII (RuboCop transcodes it, or
 * finds it invalid). Prism then reads it as UTF-8, and refuses a regexp
 * whose escapes spell bytes that are not UTF-8: RuboCop leaves such a file
 * as it is, and so does this port. A binary source parses as binary, but its
 * scope fragments reparse as UTF-8: see rbEncReparseUnequal.
 */
export const rbEncodingHandled = (src: RbSource): boolean => {
  const enc = rbSourceEncoding(src.pts);
  if (enc === RB_ENC_UTF8) {
    return true;
  }
  if (enc === RB_ENC_SKIP) {
    return false;
  }
  const pts = src.pts;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i] >= 128) {
      return false;
    }
  }
  const a = src.a;
  if (src.root === V_NIL) {
    return true;
  }
  // A binary source parses as binary, where any escape stands; its scope
  // fragments reparse as UTF-8 (rbEncReparseUnequal). A literal past ASCII
  // interpolated in a binary source is a valid binary string to
  // Lint/LiteralInInterpolation, which writes its value in raw bytes
  // (`"#{"\xe9"}"` becomes byte 0xE9): this port cannot, so the file is left alone.
  const binary = enc === RB_ENC_BINARY;
  if (binary && rbEncHighInterpolated(a, pts, src.root)) {
    return false;
  }
  for (const n of src.pre) {
    if (a.type(n) !== NT_REGEXP) {
      continue;
    }
    const k = rbEncRegexp(pts, a.exS(n), a.exE(n));
    if (k === RB_RX_UNKNOWN || (k === RB_RX_INVALID && !binary)) {
      return false;
    }
  }
  return true;
};

/**
 * Whether an interpolation under `n` (`#{...}` in a string, symbol, command
 * or regexp) ends in a literal that holds a value past ASCII.
 */
const rbEncHighInterpolated = (a: RbAst, pts: i32[], n: i32): boolean => {
  const t = a.type(n);
  const lit = t === NT_DSTR || t === NT_DSYM || t === NT_XSTR || t === NT_REGEXP;
  for (let i = 0; i < a.nKid(n); i++) {
    const k = a.kid(n, i);
    if (!a.isNode(k)) {
      continue;
    }
    if (lit && a.type(k) === NT_BEGIN && a.nKid(k) > 0) {
      const last = a.kid(k, -1);
      if (a.isNode(last) && rbEncHighValue(a, pts, last)) {
        return true;
      }
    }
    if (rbEncHighInterpolated(a, pts, k)) {
      return true;
    }
  }
  return false;
};

/**
 * Whether the node `n` holds a string or symbol value with a byte past
 * ASCII, or a regexp a UTF-8 reading refuses.
 */
const rbEncHighValue = (a: RbAst, pts: i32[], n: i32): boolean => {
  if (a.type(n) === NT_REGEXP && rbEncRegexp(pts, a.exS(n), a.exE(n)) !== RB_RX_PLAIN) {
    return true;
  }
  for (let i = 0; i < a.nKid(n); i++) {
    const k = a.kid(n, i);
    if (a.isNode(k)) {
      if (rbEncHighValue(a, pts, k)) {
        return true;
      }
      continue;
    }
    const t = vTag(k);
    if (k !== V_NIL && (t === VT_STR || t === VT_SYM)) {
      const v = a.text(k);
      for (let j = 0; j < toI32(v.length); j++) {
        if (v.charCodeAt(j) >= 128) {
          return true;
        }
      }
    }
  }
  return false;
};

/**
 * Whether ReparsedEquivalence finds the reparsed scope `scope` unequal to
 * its original node, whatever the correction. In a binary source the
 * original's string and symbol values are ASCII-8BIT, while a scope
 * fragment, which has no magic comment, reparses in UTF-8: a value with a
 * byte past ASCII then compares unequal (String#== across encodings), and a
 * regexp whose escapes are not UTF-8 does not reparse, so no correction in
 * that scope is verified. The whole source (scope nil) keeps
 * its magic comment, and a scope holding `__LINE__` is reparsed on both
 * sides, so the callers ask only about a scope whose original is the node.
 */
export const rbEncReparseUnequal = (src: RbSource, scope: i32): boolean =>
  scope !== V_NIL && rbSourceEncoding(src.pts) === RB_ENC_BINARY && rbEncHighValue(src.a, src.pts, scope);
