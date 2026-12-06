// Whether a Java formatting run kept the code. google-java-format changes
// whitespace and the layout of comments, and by design also a few things in
// the code that keep its meaning. A run that changed anything else is a
// nishfmt bug, or a change google-java-format makes to the code, and its
// output is not used: formatJava prints the code of a changed file's input
// and of its output with jscPrint, and leaves the file untouched (a
// formatter fault) unless jscSame finds the prints the same.
//
// A print hashes the code tokens in order and the comments' text apart from
// them. What the comparison allows, each marked "Allowance" below:
//
// - imports: RemoveUnusedImports and ImportOrderer remove, sort and
//   de-duplicate them, so they are a set, and the output's must be some of
//   the input's; one that went must have been unused (no identifier in the
//   code names it, outside a member select), from java.lang or from the
//   file's own package;
// - comments between the package declaration and the first type, but
//   javadoc: a line comment moves with the import it follows, so they are a
//   multiset of words; and the words of an import's own comments go with
//   the import: RemoveUnusedImports deletes an unused import's text,
//   `import` to `;`, and the comments inside it (not the ones after it), and
//   ImportOrderer's set keeps the first of two equal imports, the second's
//   trailing comment lines (Import.trailing) going with it, among them the
//   lines that follow it once RemoveUnusedImports deleted the imports after
//   it (jscTrail);
// - a run of modifiers: ModifierOrderer sorts it, so it is compared sorted;
// - a redundant semicolon, one after `;`, `{`, `}` or `:` or first in the
//   file: the cleanups drop it; and one after the last import, which
//   ImportOrderer drops, so that the comments after it are among the
//   imports;
// - `@Foo()` and `(x) ->`: the cleanups write `@Foo` and `x ->`;
// - string literals joined by `+`: StringWrapper splits and re-flows them,
//   so the chain is compared by the value it spells (escapes decoded, so
//   that a split that changes an escape is caught);
// - a text block: re-indented, so compared by its value (String.stripIndent,
//   then the escapes, `\` before a line break among them);
// - `>` after `>` with no space, or with one: `List<List<T> >` loses it;
// - comments: compared without whitespace; a line comment without its
//   leading slashes (a long one is wrapped into more `//` lines); a `/**`
//   comment without each later line's leading `*`; and javadoc without the
//   paragraph markup JavadocFormatter rewrites: `<p>` (inferred at a blank
//   line, dropped before the first text, `<P>` and `<p/>` standardized),
//   the closing `</p>`, `</li>`, `</dt>` and `</dd>` it drops, and `<br>`
//   in its spellings. That markup is HTML's paragraph structure, not the
//   comment's words, and writing it is the javadoc formatter's documented
//   job, so it counts as reflow.
//
// tools/java/NOTES.md lists the guard case that holds each allowance.
//
// This is nishfmt's own code, not a port.

import { add32, bytesText, growI32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { Out } from "../core/out";
import { stableSort } from "../core/sort";
import { GInput, TF_COMMENT, TF_JAVADOC, TF_TOKEN } from "../gdoc/input";
import { GscBag, gscByte, gscCommentText, gscNonWs, gscOffset, gscRange, gscStr, gscWords } from "../gdoc/samecode";
import { JK_IDENT, JK_OP, JK_STRING, JK_TEXT_BLOCK, opLength } from "./lexer";
import { javaLines, stripIndentLines, stripTrailingJ, swLiteralValue } from "./strings";

/** A fingerprint of a lexed file's code. */
export class JscPrint {
  seq: u64 = 0; // the code tokens but the imports, in order
  nTok: i32 = 0;
  com: u64 = 0; // the comments' text, in order, but those among the imports
  words: GscBag = new GscBag(); // the words of those
  imps: u64[]; // each import declaration
  names: u64[]; // its simple name (`*` for an import on demand)
  free: boolean[]; // whether it imports from java.lang or the file's package
  // Each import's comments, as words: those inside it; its trailing comment
  // lines, and the import whose `import` they run up to (or -1); and the
  // lines that trail it once RemoveUnusedImports deleted it, and the import
  // those run up to.
  own: GscBag[];
  trail: GscBag[];
  link: i32[];
  cont: GscBag[];
  contLink: i32[];
  left: GscBag = new GscBag(); // scratch
  walk: JscWalk = new JscWalk(); // scratch
  constructor() {
    this.imps = [];
    this.names = [];
    this.free = [];
    this.own = [];
    this.trail = [];
    this.link = [];
    this.cont = [];
    this.contLink = [];
  }
}

/** A run of comment lines after an import: bytes [a, e), and where the scan stopped. */
class JscSpan {
  a: i32 = 0;
  e: i32 = 0;
  stop: i32 = 0;
}

/** The length of the line break at `src[i]` (`\r\n`, `\n` or `\r`), or 0. */
const jscBreak = (src: u8[], n: i32, i: i32): i32 => {
  const c = i >= 0 && i < n && i < src.length ? toI32(src[i]) : -1;
  if (c === 10) {
    return 1;
  }
  if (c !== 13) {
    return 0;
  }
  const k = add32(i, 1);
  return k >= 0 && k < n && k < src.length && toI32(src[k]) === 10 ? 2 : 1;
};

/** `src[i]`, or -1 past `n`. */
const jscByteAt = (src: u8[], n: i32, i: i32): i32 => (i >= 0 && i < n && i < src.length ? toI32(src[i]) : -1);

/**
 * The `//` comment lines from byte `from` of `src` that ImportOrderer's
 * scanImports reads as an import's trailing text (Import.trailing), into
 * `r`: from `from`, just after the import's `;`, its other `;`s, the spaces
 * and one line break, then each `//` comment that starts right there, with
 * the one line break after it. With `deleted`, `from` ends an import
 * RemoveUnusedImports deleted, its spaces (but no tab) and one line break
 * with it: the text after them goes on the lines that trail the import
 * before.
 */
const jscTrail = (src: u8[], n: i32, from: i32, deleted: boolean, r: JscSpan): void => {
  let i = from;
  if (!deleted) {
    while (jscByteAt(src, n, i) === 59) {
      i = add32(i, 1);
    }
  }
  for (;;) {
    const c = jscByteAt(src, n, i);
    if (c !== 32 && (deleted || (c !== 9 && c !== 12))) {
      break;
    }
    i = add32(i, 1);
  }
  i = add32(i, jscBreak(src, n, i));
  r.a = i;
  r.e = i;
  while (jscByteAt(src, n, i) === 47 && jscByteAt(src, n, add32(i, 1)) === 47) {
    while (i < n && jscByteAt(src, n, i) !== 10 && jscByteAt(src, n, i) !== 13) {
      i = add32(i, 1);
    }
    r.e = i;
    i = add32(i, jscBreak(src, n, i));
  }
  r.stop = i;
};

/** The hash of an import on demand's name, which no identifier has. */
const jscStarName = (): u64 => gscByte(gscOffset(), 42);

/** Whether bytes [a, e) of `src` are `w`. */
const jscBytesAre = (src: u8[], a: i32, e: i32, w: string): boolean => {
  const n = toI32(w.length);
  if (a < 0 || e > src.length || sub32(e, a) !== n) {
    return false;
  }
  let i = a;
  for (let j = 0; j < n; j++) {
    if (i < 0 || i >= src.length || toI32(src[i]) !== w.charCodeAt(j)) {
      return false;
    }
    i++;
  }
  return true;
};

/** javax.lang.model's Modifier ordinal of the word src[a, e), or -1 (ModifierOrderer's order). */
const jscModRank = (src: u8[], a: i32, e: i32): i32 => {
  if (a < 0 || a >= src.length || e > src.length) {
    return -1;
  }
  const len = sub32(e, a);
  if (len < 5 || len > 12) {
    return -1;
  }
  const c = toI32(src[a]);
  if (c === 112) {
    if (jscBytesAre(src, a, e, "public")) return 0;
    if (jscBytesAre(src, a, e, "protected")) return 1;
    if (jscBytesAre(src, a, e, "private")) return 2;
  } else if (c === 97) {
    if (jscBytesAre(src, a, e, "abstract")) return 3;
  } else if (c === 100) {
    if (jscBytesAre(src, a, e, "default")) return 4;
  } else if (c === 115) {
    if (jscBytesAre(src, a, e, "static")) return 5;
    if (jscBytesAre(src, a, e, "sealed")) return 6;
    if (jscBytesAre(src, a, e, "synchronized")) return 11;
    if (jscBytesAre(src, a, e, "strictfp")) return 13;
  } else if (c === 102) {
    if (jscBytesAre(src, a, e, "final")) return 8;
  } else if (c === 116) {
    if (jscBytesAre(src, a, e, "transient")) return 9;
  } else if (c === 118) {
    if (jscBytesAre(src, a, e, "volatile")) return 10;
  } else if (c === 110) {
    if (jscBytesAre(src, a, e, "native")) return 12;
  }
  return -1;
};

const jscCmpI32 = (a: i32, b: i32): i32 => (a < b ? -1 : a > b ? 1 : 0);

/** `h` with a text block's value hashed in: String.stripIndent of its content, then its escapes. */
const jscTextBlock = (h0: u64, src: u8[], a: i32, e: i32): u64 => {
  const s = bytesText(src, a, e);
  const lines = javaLines(s);
  const n = toI32(lines.length);
  if (n < 2) {
    return gscStr(h0, s);
  }
  // Every line after the opening `"""`; the last ends in the closing one.
  const body: string[] = [];
  for (let i = 1; i < n && i < lines.length; i++) {
    body.push(lines[i]);
  }
  const stripped = stripIndentLines(body);
  const m = toI32(stripped.length);
  let value = "";
  for (let i = 0; i < m && i < stripped.length; i++) {
    let l = stripped[i];
    if (i === m - 1) {
      const k = toI32(l.length) - 3;
      l = stripTrailingJ(l.substring(0, k < 0 ? 0 : k));
    }
    value = i === 0 ? l : `${value}\n${l}`;
  }
  const vb: u8[] = [];
  for (let i = 0; i < toI32(value.length); i++) {
    vb.push(toU8(value.charCodeAt(i)));
  }
  return swLiteralValue(h0, vb, 0, toI32(vb.length), true);
};

const jscIsWordChar = (c: i32): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/**
 * The length of a tag `<name ...>` (`</name ...>` with `close`) at
 * `buf[i]`, its name in any case and ending at a word boundary, as
 * JavadocLexer's `<(?:name)\b[^>]*>` matches it, or 0.
 */
const jscTagAt = (buf: u8[], i: i32, n: i32, name: string, close: boolean): i32 => {
  let j = i;
  if (j < 0 || j >= n || j >= buf.length || toI32(buf[j]) !== 60) {
    return 0;
  }
  j++;
  if (close) {
    if (j >= n || j >= buf.length || toI32(buf[j]) !== 47) {
      return 0;
    }
    j++;
  }
  for (let q = 0; q < toI32(name.length); q++) {
    if (j >= n || j >= buf.length || (toI32(buf[j]) | 32) !== name.charCodeAt(q)) {
      return 0;
    }
    j++;
  }
  if (j < n && j < buf.length && jscIsWordChar(toI32(buf[j]))) {
    return 0;
  }
  while (j < n && j < buf.length && toI32(buf[j]) !== 62) {
    j++;
  }
  if (j >= n || j >= buf.length) {
    return 0;
  }
  return j + 1 - i;
};

/** Whether the tag `buf[i, i + k)` is `<br>` as JavadocFormatter standardizes it: `<br`, a `/` and spaces. */
const jscSimpleBr = (buf: u8[], i: i32, k: i32): boolean => {
  for (let j = add32(i, 3); j < sub32(add32(i, k), 1) && j >= 0 && j < buf.length; j++) {
    const c = toI32(buf[j]);
    if (c !== 47 && c !== 32) {
      return false;
    }
  }
  return true;
};

/** `h` with javadoc text `buf[0, n)` (one space between words) hashed in, its whitespace and paragraph markup aside. */
const jscJavadoc = (h0: u64, buf: u8[], n: i32): u64 => {
  let h = h0;
  let i = 0;
  while (i >= 0 && i < n && i < buf.length) {
    const c = toI32(buf[i]);
    if (c === 32) {
      i++;
      continue;
    }
    if (c === 60) {
      // Allowance: JavadocFormatter's paragraph markup.
      let k = jscTagAt(buf, i, n, "p", false);
      if (k === 0) {
        k = jscTagAt(buf, i, n, "p", true);
      }
      if (k === 0) {
        k = jscTagAt(buf, i, n, "li", true);
      }
      if (k === 0) {
        k = jscTagAt(buf, i, n, "dt", true);
      }
      if (k === 0) {
        k = jscTagAt(buf, i, n, "dd", true);
      }
      if (k > 0) {
        i = add32(i, k);
        continue;
      }
      k = jscTagAt(buf, i, n, "br", false);
      if (k > 0 && jscSimpleBr(buf, i, k)) {
        h = gscStr(h, "<br>");
        i = add32(i, k);
        continue;
      }
    }
    h = gscByte(h, c);
    i++;
  }
  return h;
};

/** Prints the code of `inp`, already lexed, into `p`; `buf` is scratch. */
export const jscPrint = (inp: GInput, p: JscPrint, buf: Out): void => {
  const src = inp.src;
  const n = inp.n;
  // The code tokens, and whether each continues the operator before it.
  const w = p.walk;
  w.load(inp);
  const nc = w.nc;
  // The package declaration, then the imports.
  let pk = -1;
  for (let i = 0; i < nc; i++) {
    if (w.is(i, "package")) {
      pk = i;
      break;
    }
  }
  let pkg = gscOffset();
  let start = 0;
  let regionStart = 0;
  if (pk >= 0) {
    let q = add32(pk, 1);
    let first = true;
    while (q < nc && !w.isOp(q, 59)) {
      if (w.kind(q) === JK_IDENT) {
        if (!first) {
          pkg = gscByte(pkg, 46);
        }
        pkg = w.hashTok(pkg, q);
        first = false;
      }
      q++;
    }
    if (q < nc) {
      start = add32(q, 1);
      regionStart = w.end(q);
    }
  }
  let javaLang = gscStr(gscOffset(), "java");
  javaLang = gscStr(gscByte(javaLang, 46), "lang");
  p.imps = [];
  p.names = [];
  p.free = [];
  p.own = [];
  p.trail = [];
  p.link = [];
  p.cont = [];
  p.contLink = [];
  const impAt: i32[] = [];
  const impEnd: i32[] = [];
  let q = start;
  while (q < nc && (w.is(q, "import") || w.isOp(q, 59))) {
    if (w.isOp(q, 59)) {
      // Allowance: a semicolon after an import (ImportOrderer drops it),
      // which leaves the comments after it among the imports.
      q++;
      continue;
    }
    let unit = gscOffset();
    let name = gscOffset();
    let star = false;
    let k = q;
    while (k < nc && !w.isOp(k, 59)) {
      unit = w.hashTok(gscByte(unit, 1), k);
      if (k > q && w.kind(k) === JK_IDENT && !(k === add32(q, 1) && w.is(k, "static"))) {
        name = w.hashTok(gscOffset(), k);
      } else if (w.isOp(k, 42)) {
        star = true;
      }
      k++;
    }
    unit = gscByte(unit, 59);
    impAt.push(w.at(q));
    impEnd.push(k < nc ? w.end(k) : n);
    p.imps.push(unit);
    p.names.push(star ? jscStarName() : name);
    p.free.push(w.qualifierIs(q, k, star, javaLang) || (pk >= 0 && w.qualifierIs(q, k, star, pkg)));
    q = add32(k, 1);
  }
  const areaEnd = q;
  const regionEnd = q < nc ? w.at(q) : n;
  // Each import's trailing comment lines, as the input has them and once
  // it is deleted.
  const nImp = toI32(impAt.length);
  const trailAt: i32[] = [];
  const trailEnd: i32[] = [];
  const contAt: i32[] = [];
  const contEnd: i32[] = [];
  const span = new JscSpan();
  for (let j = 0; j < nImp && j < impEnd.length; j++) {
    const nx = add32(j, 1);
    const next = nx >= 0 && nx < nImp && nx < impAt.length ? impAt[nx] : -1;
    const from = impEnd[j];
    jscTrail(src, n, from, false, span);
    trailAt.push(span.a);
    trailEnd.push(span.e);
    p.link.push(span.stop === next ? nx : -1);
    jscTrail(src, n, from, true, span);
    contAt.push(span.a);
    contEnd.push(span.e);
    p.contLink.push(span.stop === next ? nx : -1);
    p.own.push(new GscBag());
    p.trail.push(new GscBag());
    p.cont.push(new GscBag());
  }
  // The code tokens.
  let h = gscOffset();
  let nTok = 0;
  let i = 0;
  while (i >= 0 && i < nc) {
    if (i === start && areaEnd > start) {
      i = areaEnd;
      continue;
    }
    const k = w.kind(i);
    if (k === JK_IDENT) {
      const rank = w.modRank(i);
      if (rank >= 0) {
        // Allowance: a run of modifiers, sorted.
        const ranks: i32[] = [];
        let j = i;
        while (j < nc) {
          const r = w.modRank(j);
          if (r < 0) {
            break;
          }
          ranks.push(r);
          j = add32(j, r === 7 ? 3 : 1);
        }
        stableSort(ranks, jscCmpI32);
        h = gscByte(h, 4);
        for (let r = 0; r < toI32(ranks.length); r++) {
          h = gscByte(h, ranks[r]);
        }
        nTok = add32(nTok, toI32(ranks.length));
        i = j;
        continue;
      }
      h = w.hashTok(gscByte(h, 1), i);
      nTok = add32(nTok, 1);
      i++;
      continue;
    }
    if (k === JK_STRING) {
      // Allowance: a chain of string literals, by its value.
      h = gscByte(h, 2);
      h = w.hashValue(h, i);
      while (add32(i, 2) < nc && w.isOp(add32(i, 1), 43) && w.kind(add32(i, 2)) === JK_STRING) {
        i = add32(i, 2);
        h = w.hashValue(h, i);
      }
      h = gscByte(h, 3);
      nTok = add32(nTok, 1);
      i = add32(i, 1);
      continue;
    }
    if (k === JK_TEXT_BLOCK) {
      // Allowance: a text block, by its value.
      h = jscTextBlock(gscByte(h, 5), src, w.at(i), w.end(i));
      nTok = add32(nTok, 1);
      i++;
      continue;
    }
    if (k === JK_OP) {
      const c = w.op(i);
      if (c === 59 && (i === 0 || w.isOp(i - 1, 59) || w.isOp(i - 1, 123) || w.isOp(i - 1, 125) || w.isOp(i - 1, 58))) {
        // Allowance: a redundant semicolon.
        i++;
        continue;
      }
      if (c === 64 && i + 1 < nc && w.kind(i + 1) === JK_IDENT && !w.is(i + 1, "interface")) {
        // An annotation's name. Allowance: `@Foo()` as `@Foo`.
        h = w.hashTok(gscByte(h, 1), i);
        let j = i + 1;
        h = w.hashTok(gscByte(h, 1), j);
        nTok = add32(nTok, 2);
        while (add32(j, 2) < nc && w.isOp(add32(j, 1), 46) && w.kind(add32(j, 2)) === JK_IDENT) {
          h = w.hashTok(gscByte(h, 1), add32(j, 1));
          h = w.hashTok(gscByte(h, 1), add32(j, 2));
          nTok = add32(nTok, 2);
          j = add32(j, 2);
        }
        if (add32(j, 2) < nc && w.isOp(add32(j, 1), 40) && w.isOp(add32(j, 2), 41)) {
          j = add32(j, 2);
        }
        i = add32(j, 1);
        continue;
      }
      if (
        c === 40 &&
        add32(i, 4) < nc &&
        w.kind(i + 1) === JK_IDENT &&
        w.isOp(add32(i, 2), 41) &&
        w.isOp(add32(i, 3), 45) &&
        w.isOp(add32(i, 4), 62) &&
        w.cont(add32(i, 4))
      ) {
        // Allowance: `(x) ->` as `x ->`.
        h = w.hashTok(gscByte(h, 1), i + 1);
        nTok = add32(nTok, 1);
        i = add32(i, 3);
        continue;
      }
      h = gscByte(h, 1);
      // An operator's later character, but a `>`: `>>` and `> >` close the
      // same type arguments (javac reads no other `> >`).
      if (c !== 62 && w.cont(i)) {
        h = gscByte(h, 6);
      }
      h = gscByte(h, c);
      nTok = add32(nTok, 1);
      i++;
      continue;
    }
    // Numbers and characters.
    h = w.hashTok(gscByte(h, 1), i);
    nTok = add32(nTok, 1);
    i++;
  }
  p.seq = h;
  p.nTok = nTok;
  // The comments.
  let com = gscOffset();
  p.words.clear();
  const coms = w.coms;
  const tPos = inp.tPos;
  const tEnd = inp.tEnd;
  const tFlags = inp.tFlags;
  for (let j = 0; j < w.nComs && j < coms.length; j++) {
    const t = coms[j];
    if (t < 0 || t >= tPos.length || t >= tEnd.length || t >= tFlags.length) {
      fault();
      return;
    }
    const a = tPos[t];
    const e = tEnd[t];
    const javadoc = (tFlags[t] & TF_JAVADOC) !== 0;
    gscCommentText(src, a, e, javadoc, buf);
    if (!javadoc && a >= regionStart && a < regionEnd) {
      // Allowance: the comments among the imports, as words.
      gscWords(p.words, buf.buf, buf.n);
      jscImportWords(a, impAt, impEnd, p.own, buf);
      jscImportWords(a, trailAt, trailEnd, p.trail, buf);
      jscImportWords(a, contAt, contEnd, p.cont, buf);
      continue;
    }
    // (No mark between comments: a wrapped line comment is two.)
    if (javadoc) {
      com = jscJavadoc(com, buf.buf, buf.n);
    } else {
      com = gscNonWs(com, buf.buf, buf.n);
    }
  }
  p.com = com;
};

/**
 * The code tokens of a lexed file, by their index among them, and its
 * comments' toks: a print's scratch, kept from one file to the next.
 */
class JscWalk {
  src: u8[];
  nc: i32 = 0;
  ats: i32[];
  ends: i32[];
  kinds: i32[];
  ops: i32[]; // an operator's character, or -1
  conts: i32[]; // 1 when the operator character continues the one before
  coms: i32[];
  nComs: i32 = 0;
  constructor() {
    this.src = [];
    this.ats = [];
    this.ends = [];
    this.kinds = [];
    this.ops = [];
    this.conts = [];
    this.coms = [];
  }

  /** Reads the code tokens (all but EOF) and the comments of `inp`. */
  load(inp: GInput): void {
    const src = inp.src;
    const n = inp.n;
    const tPos = inp.tPos;
    const tEnd = inp.tEnd;
    const tFlags = inp.tFlags;
    const tKind = inp.tKind;
    const nToks = inp.nToks;
    this.src = src;
    let nc = 0;
    let nComs = 0;
    let groupEnd = -1;
    for (let t = 0; t < nToks && t < tPos.length && t < tEnd.length && t < tFlags.length && t < tKind.length; t++) {
      const f = tFlags[t];
      const a = tPos[t];
      const e = tEnd[t];
      const k = tKind[t];
      if ((f & TF_COMMENT) !== 0) {
        if (nComs >= toI32(this.coms.length)) {
          this.coms = growI32(this.coms, add32(nComs, 64));
        }
        const coms = this.coms;
        if (nComs < 0 || nComs >= coms.length) {
          fault();
          return;
        }
        coms[nComs] = t;
        nComs++;
      }
      if ((f & TF_TOKEN) === 0) {
        continue;
      }
      if (e <= a) {
        continue; // EOF
      }
      let o = -1;
      let c = 0;
      if (k === JK_OP) {
        o = a >= 0 && a < src.length ? toI32(src[a]) : -1;
        if (a < groupEnd) {
          c = 1;
        } else {
          groupEnd = add32(a, opLength(src, a, n));
        }
      }
      if (nc >= toI32(this.ats.length)) {
        const cap = add32(nc, 256);
        this.ats = growI32(this.ats, cap);
        this.ends = growI32(this.ends, cap);
        this.kinds = growI32(this.kinds, cap);
        this.ops = growI32(this.ops, cap);
        this.conts = growI32(this.conts, cap);
      }
      const ats = this.ats;
      const ends = this.ends;
      const kinds = this.kinds;
      const ops = this.ops;
      const conts = this.conts;
      if (
        nc < 0 ||
        nc >= ats.length ||
        nc >= ends.length ||
        nc >= kinds.length ||
        nc >= ops.length ||
        nc >= conts.length
      ) {
        fault();
        return;
      }
      ats[nc] = a;
      ends[nc] = e;
      kinds[nc] = k;
      ops[nc] = o;
      conts[nc] = c;
      nc++;
    }
    this.nc = nc;
    this.nComs = nComs;
  }

  /** Where code token `i` starts. */
  at(i: i32): i32 {
    const xs = this.ats;
    if (i >= 0 && i < this.nc && i < xs.length) {
      return xs[i];
    }
    fault();
    return 0;
  }

  end(i: i32): i32 {
    const xs = this.ends;
    if (i >= 0 && i < this.nc && i < xs.length) {
      return xs[i];
    }
    fault();
    return 0;
  }

  kind(i: i32): i32 {
    const xs = this.kinds;
    if (i >= 0 && i < this.nc && i < xs.length) {
      return xs[i];
    }
    fault();
    return 0;
  }

  /** The operator character of code token `i`, or -1. */
  op(i: i32): i32 {
    const xs = this.ops;
    if (i >= 0 && i < this.nc && i < xs.length) {
      return xs[i];
    }
    fault();
    return -1;
  }

  /** Whether code token `i` is an operator's later character. */
  cont(i: i32): boolean {
    const xs = this.conts;
    if (i >= 0 && i < this.nc && i < xs.length) {
      return xs[i] !== 0;
    }
    fault();
    return false;
  }

  is(i: i32, s: string): boolean {
    return jscBytesAre(this.src, this.at(i), this.end(i), s);
  }

  isOp(i: i32, c: i32): boolean {
    return i >= 0 && i < this.nc && this.op(i) === c;
  }

  hashTok(h: u64, i: i32): u64 {
    return gscRange(h, this.src, this.at(i), this.end(i));
  }

  /** A string literal's value, without its quotes. */
  hashValue(h: u64, i: i32): u64 {
    return swLiteralValue(h, this.src, add32(this.at(i), 1), sub32(this.end(i), 1), false);
  }

  /** A modifier's rank at code token `i` (7 for `non-sealed`, three tokens), or -1. */
  modRank(i: i32): i32 {
    if (i < 0 || i >= this.nc || this.kind(i) !== JK_IDENT) {
      return -1;
    }
    const a = this.at(i);
    const e = this.end(i);
    const src = this.src;
    if (jscBytesAre(src, a, e, "non")) {
      return add32(i, 2) < this.nc && this.isOp(add32(i, 1), 45) && this.is(add32(i, 2), "sealed") ? 7 : -1;
    }
    return jscModRank(src, a, e);
  }

  /** Whether the import declaration of code tokens [q, k) imports from the package `qual` hashes. */
  qualifierIs(q: i32, k: i32, star: boolean, qual: u64): boolean {
    let h = gscOffset();
    let first = true;
    // The names but the last (an import on demand's names are all its qualifier).
    let last = -1;
    for (let j = q + 1; j < k; j++) {
      if (this.kind(j) === JK_IDENT && !(j === q + 1 && this.is(j, "static"))) {
        last = j;
      }
    }
    for (let j = q + 1; j < k; j++) {
      if (this.kind(j) !== JK_IDENT || (j === q + 1 && this.is(j, "static")) || (j === last && !star)) {
        continue;
      }
      if (!first) {
        h = gscByte(h, 46);
      }
      h = this.hashTok(h, j);
      first = false;
    }
    return !first && h === qual;
  }
}

/** Adds the words of comment text `buf` at byte `a` to `bags[j]`, for the range [`ats[j]`, `ends[j]`) that holds `a`. */
const jscImportWords = (a: i32, ats: i32[], ends: i32[], bags: GscBag[], buf: Out): void => {
  for (let j = 0; j < ats.length && j < ends.length && j < bags.length; j++) {
    if (a >= ats[j] && a < ends[j]) {
      gscWords(bags[j], buf.buf, buf.n);
      return;
    }
  }
};

/**
 * The words of the comments among the imports of `a` (the input's print)
 * that the output keeps, given its imports `bi`, into `a.left`: all but
 * those of an import that went (RemoveUnusedImports deletes the text of
 * an unused import, comments inside it included) and of a repeated
 * import (ImportOrderer's ImmutableSortedSet keeps the first of two equal
 * imports, and only its trailing comment lines).
 */
const jscKeptWords = (a: JscPrint, bi: u64[]): boolean => {
  const ai = a.imps;
  const left = a.left;
  left.copy(a.words);
  const own = a.own;
  const trail = a.trail;
  const link = a.link;
  const cont = a.cont;
  const contLink = a.contLink;
  const m = ai.length;
  if (own.length !== m || trail.length !== m || link.length !== m || cont.length !== m || contLink.length !== m) {
    fault();
    return false;
  }
  for (let j = 0; j < ai.length && j < own.length && j < trail.length && j < link.length; j++) {
    const u = ai[j];
    const oj = own[j];
    const tj = trail[j];
    let x = link[j];
    if (bi.indexOf(u) < 0) {
      left.take(oj);
      continue;
    }
    if (ai.indexOf(u) === j) {
      continue;
    }
    left.take(oj);
    left.take(tj);
    // The lines of the deleted imports after it trail it too.
    while (x > j && x >= 0 && x < ai.length && x < cont.length && x < contLink.length) {
      const ux = ai[x];
      const cx = cont[x];
      const next = contLink[x];
      if (bi.indexOf(ux) >= 0) {
        break;
      }
      left.take(cx);
      x = next;
    }
  }
  return true;
};

/**
 * Whether an identifier of the lexed file `inp`, outside its package and
 * import declarations, hashes to `name`: RemoveUnusedImports keeps an import
 * whose simple name is an identifier of the code. A member's name after `.`
 * or `::` is not one, nor is a class's declared name.
 */
const jscNameUsed = (inp: GInput, name: u64): boolean => {
  const src = inp.src;
  const tPos = inp.tPos;
  const tEnd = inp.tEnd;
  const tFlags = inp.tFlags;
  const tKind = inp.tKind;
  let skip = false;
  let prev = -1; // the last code token's operator character, or -1
  let prev2 = -1;
  let declares = false; // whether the last code token was `class`, `interface`, `enum` or `record`
  for (let t = 0; t < inp.nToks && t < tPos.length && t < tEnd.length && t < tFlags.length && t < tKind.length; t++) {
    if ((tFlags[t] & TF_TOKEN) === 0) {
      continue;
    }
    const a = tPos[t];
    const e = tEnd[t];
    if (e <= a || a < 0 || a >= src.length) {
      continue;
    }
    const k = tKind[t];
    const c = k === JK_OP ? toI32(src[a]) : -1;
    let decl = false;
    if (skip) {
      skip = c !== 59;
    } else if (k === JK_IDENT) {
      if (jscBytesAre(src, a, e, "import") || jscBytesAre(src, a, e, "package")) {
        skip = true;
      } else if (
        !declares &&
        prev !== 46 &&
        !(prev === 58 && prev2 === 58) &&
        gscRange(gscOffset(), src, a, e) === name
      ) {
        return true;
      }
      decl =
        jscBytesAre(src, a, e, "class") ||
        jscBytesAre(src, a, e, "interface") ||
        jscBytesAre(src, a, e, "enum") ||
        jscBytesAre(src, a, e, "record");
    }
    declares = decl;
    prev2 = prev;
    prev = c;
  }
  return false;
};

/**
 * Whether `b` (the output's print, `outInp` its lexed text) keeps the code
 * of `a` (the input's): 0 when it does, else what differs, for FFDEBUG: 1 the
 * code tokens, 2 the comments, 3 the comments among the imports, 4 an
 * import the input has not, 5 an import that went while in use.
 */
export const jscSame = (a: JscPrint, b: JscPrint, outInp: GInput): i32 => {
  if (a.seq !== b.seq || a.nTok !== b.nTok) {
    return 1;
  }
  if (a.com !== b.com) {
    return 2;
  }
  const ai = a.imps;
  const bi = b.imps;
  if (!jscKeptWords(a, bi) || !a.left.same(b.words)) {
    return 3;
  }
  for (let j = 0; j < toI32(bi.length); j++) {
    if (ai.indexOf(bi[j]) < 0) {
      return 4;
    }
  }
  const names = a.names;
  const free = a.free;
  for (let j = 0; j < ai.length; j++) {
    if (j >= names.length || j >= free.length) {
      fault();
      return 6;
    }
    const name = names[j];
    if (free[j] || bi.indexOf(ai[j]) >= 0) {
      continue;
    }
    if (name === jscStarName() || jscNameUsed(outInp, name)) {
      return 5;
    }
  }
  return 0;
};
