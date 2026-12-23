// The Rust entry point: rustfmt's pipeline over one file.
//
// Ported from rustfmt 1.11.0 (MIT OR Apache-2.0, Copyright The Rust Project
// Developers): formatting.rs, source_file.rs.

import { Out } from "../core/out";
import { RsAst } from "./ast";
import { rsDump } from "./dump";
import { rsFormatSource, rsHasTrailingWhitespaceError } from "./format";
import { RsTokens, rsLex } from "./lexer";
import { RsParser } from "./parser";
import { RsCodePrint, rsCodePrint, rsKeptCode, rsSameCode, rsSameCodeWhy } from "./samecode";
import { rsConfigWithMaxWidth } from "./shape";
import { add32, newU8s } from "../core/arr";
import { fault } from "../core/fault";

/** One file's Rust state; a fresh one formats each file, in a region of its own. */
export class RustEngine {
  debug: boolean = false;
  dump: boolean = false;
  parseOnly: boolean = false;
  // Whether a run's output is checked to keep the code (samecode.ts); the
  // dev driver turns it off to show what the run wrote.
  checkCode: boolean = true;
  // nishfmt's Rust style: edition 2024, style_edition 2024, max_width 120.
  edition: i32 = 2024;
  styleEdition: i32 = 2024;
  maxWidth: i32 = 120;
  // The file's text, `String.fromBytes(src, 0, n)`: the caller sets it.
  text: string = "";
  constructor() {}
}

/** Formats `src[0, n)` into `out` as rustfmt does; answers false when the file cannot be formatted. */
export const formatRust = (e: RustEngine, path: string, src0: u8[], n0: i32, out: Out): boolean => {
  out.n = 0;
  // The file is `src0[0, n0)`.
  if (n0 < 0 || n0 > src0.length) {
    fault();
    return false;
  }
  // rustc drops a byte order mark and normalizes CRLF line endings to LF
  // when it loads a file; the newline style (Auto) then sees only LF.
  let src = src0;
  let n = n0;
  let text = e.text;
  // The caller gives the file's text with its bytes.
  if (toI32(text.length) !== n0) {
    fault();
    return false;
  }
  const bom =
    n0 >= 3 && src0.length >= 3 && toI32(src0[0]) === 0xef && toI32(src0[1]) === 0xbb && toI32(src0[2]) === 0xbf
      ? 3
      : 0;
  let hasCr = false;
  for (let i = 0; i < n0 && i + 1 < n0; i++) {
    if (toI32(src0[i]) === 13 && toI32(src0[i + 1]) === 10) {
      hasCr = true;
      break;
    }
  }
  if (hasCr || bom > 0) {
    src = newU8s(add32(n0, 1));
    if (n0 > src0.length) {
      fault();
      return false;
    }
    // The text, normalized the same way: the runs between dropped bytes.
    const parts: string[] = [];
    let from = bom;
    let k = 0;
    for (let i = bom; i >= 0 && i < n0 && i < src0.length; i++) {
      if (toI32(src0[i]) === 13 && i + 1 < n0 && i + 1 < src0.length && toI32(src0[i + 1]) === 10) {
        parts.push(text.substring(from, i));
        from = i + 1;
        continue;
      }
      // At most one byte kept a byte read.
      if (k < 0 || k >= src.length || k > i) {
        fault();
        return false;
      }
      src[k] = src0[i];
      k++;
    }
    parts.push(text.substring(from, n0));
    text = parts.join("");
    n = k;
  }
  if (e.dump || e.parseOnly) {
    const t = new RsTokens(src, n, e.edition);
    rsLex(t);
    if (t.failed) {
      return false;
    }
    const ast = new RsAst(t.nt);
    const p = new RsParser(t, ast);
    p.lenient = true;
    const root = p.parseCrate();
    if (p.failed || root < 0) {
      return false;
    }
    p.finishInnerAttrs();
    if (e.dump) {
      out.str(rsDump(ast, t, root));
    }
    return true;
  }
  const cfg = rsConfigWithMaxWidth(e.maxWidth);
  cfg.edition = e.edition;
  cfg.styleEdition = e.styleEdition;
  const r = rsFormatSource(src, n, text, cfg, false, true);
  if (r.parseFailed || r.unsupported || r.broken) {
    if (e.debug) {
      let line = 1;
      for (let i = 0; i < r.failAt && i < n && i < src.length; i++) {
        if (toI32(src[i]) === 10) {
          line = add32(line, 1);
        }
      }
      const where = r.parseFailed ? `:${line}` : "";
      const what = r.unsupported ? "unsupported: " + r.why : r.broken ? "span lookup failed: " + r.why : r.why;
      console.error(`${path}${where}: ${what}`);
    }
    return false;
  }
  // format_lines: trailing whitespace rustfmt could not remove is an error.
  if (rsHasTrailingWhitespaceError(r, false)) {
    if (e.debug) {
      console.error(`${path}: trailing whitespace left`);
    }
    return false;
  }
  // The text's bytes become the buffer, which holds them and nothing more.
  const b = rsTextBytes(r.text);
  // The run must have kept the code (samecode.ts): one that did not is a
  // nishfmt bug, and the file is left as it was.
  if (e.checkCode && !rsSameBytes(src, n, b)) {
    const t0 = r.tokens;
    const tb = t0 !== null ? t0 : new RsTokens(src, n, e.edition);
    if (t0 === null) {
      rsLex(tb);
    }
    // The frontmatter is written as it is (format.ts), byte for byte, but for
    // the blank lines before it: the print below reads its whitespace as a
    // comment's, so it is compared first.
    if (tb.front > 0 && !rsSameFront(src, b, tb.front, tb.shebang > 0)) {
      if (e.debug) {
        console.error(`${path}: formatting would change the frontmatter`);
      }
      fault();
      return false;
    }
    const nb = toI32(b.length);
    const ta = new RsTokens(b, nb, e.edition);
    rsLex(ta);
    if (!rsKeptCode(tb, ta)) {
      if (e.debug) {
        // The prints in full, to say where they differ.
        const before = new RsCodePrint();
        before.track = true;
        rsCodePrint(tb, before);
        const after = new RsCodePrint();
        after.track = true;
        rsCodePrint(ta, after);
        const why = rsSameCode(before, after) ? "the prints agree" : rsSameCodeWhy(before, after);
        console.error(`${path}: formatting would change the code: ${why}`);
      }
      fault();
      return false;
    }
  }
  out.buf = b;
  out.n = toI32(b.length);
  return true;
};

/** Whether `src[0, n)` is `b`. */
const rsSameBytes = (src: u8[], n: i32, b: u8[]): boolean => {
  if (n !== toI32(b.length) || n > src.length) {
    return false;
  }
  for (let i = 0; i < n && i < src.length && i < b.length; i++) {
    if (src[i] !== b[i]) {
      return false;
    }
  }
  return true;
};

/**
 * Whether `b` starts with the frontmatter of `a`, whose closing fence ends at
 * `n`: from the shebang before it, or else from its opening `-`, which only
 * whitespace comes before (skipFrontmatter).
 */
const rsSameFront = (a: u8[], b: u8[], n: i32, shebang: boolean): boolean => {
  let s = 0;
  while (!shebang && s < n && s < a.length && a[s] !== 45) {
    s++;
  }
  let j = 0;
  for (let i = s; i < n && i < a.length; i++) {
    if (j >= b.length || a[i] !== b[j]) {
      return false;
    }
    j++;
  }
  return n <= a.length && s < n;
};

/** The bytes of `s`: one zeroed allocation up to 65,535, else one `push` a byte. */
const rsTextBytes = (s: string): u8[] => {
  const k = toI32(s.length);
  if (k <= 65535) {
    const b = new Array<u8>(toU16(k));
    for (let i = 0; i < k && i < b.length; i++) {
      b[i] = toU8(s.charCodeAt(i));
    }
    return b;
  }
  const b: u8[] = [];
  for (let i = 0; i < k; i++) {
    b.push(toU8(s.charCodeAt(i)));
  }
  return b;
};

export const isRustName = (name: string): boolean => name.endsWith(".rs");
