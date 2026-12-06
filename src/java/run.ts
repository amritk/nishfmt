// The Java entry point: google-java-format 2.0.0's pipeline over one file
// (Formatter.formatSource as the CLI calls it): the cleanup passes, the
// formatter, then StringWrapper.

import { sliceU8s } from "../core/arr";
import { guessSep } from "../core/files";
import { Out } from "../core/out";
import { GEngine } from "../gdoc/engine";
import { JlEngine } from "./layout/engine";
import { GInput } from "../gdoc/input";
import { JTree } from "./ast";
import { jxLexOk } from "./lexcheck";
import { lexJava, lexJavaCode } from "./lexer";
import { JParser } from "./parser";
import { JVisitor } from "./visitor";
import { rewriteJavaComment } from "./comments";
import { ImportFixer } from "./imports";
import { StringWrapper, needWrapping, replacementRanges } from "./strings";
import { partialFormat } from "./partial";
import { reorderModifiers } from "./modifiers";
import { JavaCleanups, cleanupComments } from "./cleanups";
import { fault } from "../core/fault";
import { JscPrint, jscPrint, jscSame } from "./samecode";

/** One worker's reusable Java state. */
export class JavaEngine {
  inp: GInput;
  tree: JTree;
  parser: JParser;
  g: JlEngine;
  vis: JVisitor;
  imports: ImportFixer;
  buf1: Out;
  buf2: Out;
  buf3: Out;
  wrapper: StringWrapper;
  cleanups: JavaCleanups;
  root: i32 = -1;
  debug: boolean = false;
  // A second token table, to check that a run kept the code (samecode.ts):
  // the prints of the input and of the output, and scratch for comments.
  // The input's print is made from e.inp only once needed: before a pass
  // lexes another text into it (jRelex), or at the check.
  chk: GInput;
  before: JscPrint = new JscPrint();
  printed: boolean = false;
  after: JscPrint = new JscPrint();
  scratch: Out;
  constructor() {
    this.chk = new GInput();
    this.scratch = new Out(256);
    this.imports = new ImportFixer();
    this.buf1 = new Out(1 << 12);
    this.buf2 = new Out(1 << 12);
    this.buf3 = new Out(1 << 12);
    this.inp = new GInput();
    this.tree = new JTree();
    this.parser = new JParser(this.inp, this.tree);
    this.g = new JlEngine(this.inp, new GEngine(this.inp));
    this.vis = new JVisitor(this.g, this.tree);
    this.g.rewrite = rewriteJavaComment;
    this.wrapper = new StringWrapper(this.inp, this.tree);
    this.cleanups = new JavaCleanups();
  }
}

/** Formats `src[0, n)` into `out`; answers false when the file cannot be formatted. */
export const formatJava = (e: JavaEngine, path: string, src0: u8[], n0: i32, out: Out): boolean => {
  let src = src0;
  let n = n0;
  // An empty file has an empty character range, so Formatter replaces nothing.
  if (n === 0) {
    out.n = 0;
    return true;
  }
  // google-java-format reads the file as UTF-8 and writes U+FFFD for bytes
  // that are not, which would change the program (tools/java/NOTES.md).
  if (!jIsUtf8(src, n)) {
    if (e.debug) {
      console.error(`${path}: not UTF-8`);
    }
    return false;
  }
  // Cleanups.apply: the passes Cleanups.enabledPasses turns on for the CLI,
  // in its order, each on the text the one before left.
  if (!lexJava(e.inp, src, n)) {
    if (e.debug) {
      console.error(`${path}: lex error`);
    }
    return false;
  }
  if (!jxLexOk(e.inp, src, n)) {
    if (e.debug) {
      console.error(`${path}: javac reads a literal or a comment differently`);
    }
    return false;
  }
  // The input's code, for the check at the end (jKeptCode), is printed
  // from this lex once needed (jPrintInput).
  e.printed = false;
  if (!parseJava(e, path)) {
    return false;
  }
  // Whether a pass after the last parse changed the text.
  let changed = false;
  // REMOVE_UNUSED_IMPORTS.
  const removed = e.imports.removeUnused(e.inp, e.tree, e.root, e.buf1);
  if (removed < 0) {
    if (e.debug) {
      console.error(`${path}: cannot tell what a doc comment references`);
    }
    return false;
  }
  if (removed > 0) {
    src = sliceU8s(e.buf1.buf, 0, e.buf1.n);
    n = e.buf1.n;
    if (!jRelex(e, src, n) || !parseJava(e, path)) {
      return false;
    }
  }
  // AST_CLEANUPS.
  if (e.cleanups.run(e.inp, e.tree, e.root, e.buf1)) {
    const comments = cleanupComments(e.inp);
    src = sliceU8s(e.buf1.buf, 0, e.buf1.n);
    n = e.buf1.n;
    changed = true;
    if (!jRelex(e, src, n)) {
      return false;
    }
    // verifyCommentsPreserved: "error: cleanups modified comments".
    if (cleanupComments(e.inp) !== comments) {
      if (e.debug) {
        console.error(`${path}: cleanups modified comments`);
      }
      return false;
    }
  }
  // REORDER_MODIFIERS, on the tokens.
  if (reorderModifiers(e.inp, e.buf1)) {
    src = sliceU8s(e.buf1.buf, 0, e.buf1.n);
    n = e.buf1.n;
    changed = true;
    if (!jRelex(e, src, n)) {
      return false;
    }
  }
  // SORT_IMPORTS, on the text.
  if (e.imports.reorder(e.inp, e.buf1)) {
    // ImportOrderer writes the text again whenever there are imports; the
    // same text again leaves its lex and tree standing.
    if (!jSameBytes(src, n, e.buf1.buf, e.buf1.n)) {
      src = sliceU8s(e.buf1.buf, 0, e.buf1.n);
      n = e.buf1.n;
      changed = true;
      if (!jRelex(e, src, n)) {
        return false;
      }
    }
  } else if (e.imports.failure !== "") {
    if (e.debug) {
      console.error(`${path}: ${e.imports.failure}`);
    }
    return false;
  }
  // The tree of the last parse still fits text no pass changed since.
  if (changed && !parseJava(e, path)) {
    return false;
  }
  const root = e.root;
  const g = e.g;
  g.reset();
  e.vis.reset();
  e.vis.scan(root);
  g.sync(n);
  g.drain();
  if (!g.layout()) {
    if (e.debug) {
      console.error(`${path}: ${g.failure}`);
    }
    return false;
  }
  // StringWrapper, on the formatted text.
  let res = g.out;
  if (needWrapping(g.out.buf, g.out.n)) {
    let fmt = sliceU8s(g.out.buf, 0, g.out.n);
    if (jRelex(e, fmt, toI32(fmt.length))) {
      const root2 = e.parser.parse();
      if (!e.parser.err) {
        // (A replacement that would change a string's value is not made.)
        let repls = e.wrapper.keepingValues(e.wrapper.replacements("\n"));
        if (repls.length > 0) {
          // getFormatReplacements(input, ranges): the text is formatted again
          // and the regions around the ranges are taken from that.
          g.partial = true;
          g.reset();
          e.vis.reset();
          e.vis.scan(root2);
          g.sync(toI32(fmt.length));
          g.drain();
          const ok = g.layout();
          g.partial = false;
          if (!ok) {
            if (e.debug) {
              console.error(`${path}: partial format: ${g.failure}`);
            }
            return false;
          }
          const partialChanged = partialFormat(e.inp, g, replacementRanges(repls), e.buf2);
          if (partialChanged < 0) {
            if (e.debug) {
              console.error(`${path}: partial format failed`);
            }
            return false;
          }
          if (partialChanged === 1) {
            fmt = sliceU8s(e.buf2.buf, 0, e.buf2.n);
            if (!jRelex(e, fmt, toI32(fmt.length))) {
              return false;
            }
            e.parser.parse();
            if (e.parser.err) {
              return false;
            }
            repls = e.wrapper.keepingValues(e.wrapper.replacements("\n"));
          }
          e.wrapper.apply(repls, e.buf3);
          res = e.buf3;
        }
      }
    }
  }
  out.n = 0;
  // JavaOutput's line separator, guessed from the text the cleanups left.
  const sep = guessSep(src, n);
  if (sep === "\n") {
    out.range(res.buf, 0, res.n);
  } else {
    const rb = res.buf;
    const rn = res.n;
    if (rn > rb.length) {
      fault();
      return false;
    }
    for (let i = 0; i < rn && i < rb.length; i++) {
      const c = toI32(rb[i]);
      if (c === 10) {
        out.str(sep);
      } else {
        out.byte(c);
      }
    }
  }
  // A run that changed the file must have kept its code: one that did not
  // is a nishfmt bug or a change google-java-format makes to the code, and
  // the file is left as it was.
  if (!jSameBytes(src0, n0, out.buf, out.n)) {
    const differs = jKeptCode(e, src0, n0, out);
    if (differs !== 0) {
      if (e.debug) {
        console.error(`${path}: the output's code is not the input's (${differs})`);
      }
      fault();
      return false;
    }
  }
  return true;
};

const jSameBytes = (a: u8[], an: i32, b: u8[], bn: i32): boolean => {
  if (an !== bn) {
    return false;
  }
  for (let i = 0; i < an && i < a.length && i < b.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return an <= a.length && an <= b.length;
};

/**
 * Prints the input's code into `e.before` from `e.inp`, unless it is
 * printed already. Every lex into `e.inp` after the input's goes through
 * jRelex, which calls this first, so an unprinted `e.inp` still holds the
 * input's lex.
 */
const jPrintInput = (e: JavaEngine): void => {
  if (!e.printed) {
    jscPrint(e.inp, e.before, e.scratch);
    e.printed = true;
  }
};

/** Lexes `src[0, n)` into `e.inp` after the input's lex, once the input's code is printed. */
const jRelex = (e: JavaEngine, src: u8[], n: i32): boolean => {
  jPrintInput(e);
  return lexJava(e.inp, src, n);
};

/**
 * 0 when `out` keeps the code of the input `src0[0, n0)`, else what differs
 * (samecode.ts's jscSame; -1, a text that does not lex; -2, no lex of the
 * input left to print).
 */
const jKeptCode = (e: JavaEngine, src0: u8[], n0: i32, out: Out): i32 => {
  if (!e.printed && (e.inp.src !== src0 || e.inp.n !== n0)) {
    // A lex into e.inp that bypassed jRelex: the input's lex is gone.
    fault();
    return -2;
  }
  jPrintInput(e);
  const chk = e.chk;
  if (!lexJavaCode(chk, out.buf, out.n)) {
    return -1;
  }
  jscPrint(chk, e.after, e.scratch);
  return jscSame(e.before, e.after, chk);
};

/** Parses the lexed text into `e.root`; answers false on a syntax error. */
const parseJava = (e: JavaEngine, path: string): boolean => {
  e.root = e.parser.parse();
  if (e.parser.err) {
    if (e.debug) {
      const kTok = e.inp.kTok;
      const at = e.parser.errAt;
      const tPos = e.inp.tPos;
      if (at >= 0 && at < kTok.length) {
        const t = kTok[at];
        if (t >= 0 && t < tPos.length) {
          console.error(`${path}: parse error at byte ${tPos[t]} '${e.inp.text(t)}'`);
        }
      }
    }
    return false;
  }
  return true;
};

/**
 * Whether bytes [0, n) of `src` are UTF-8 as Java's decoder takes it: no
 * stray continuation byte, no overlong form, no surrogate, nothing past
 * U+10FFFF, no sequence cut short.
 */
const jIsUtf8 = (src: u8[], n: i32): boolean => {
  let i = 0;
  while (i < n && i >= 0 && i < src.length) {
    const b = toI32(src[i]);
    if (b < 128) {
      i++;
      continue;
    }
    let len = 0;
    let lo = 128;
    let hi = 191;
    if (b >= 194 && b <= 223) {
      len = 2;
    } else if (b >= 224 && b <= 239) {
      len = 3;
      if (b === 224) {
        lo = 160;
      } else if (b === 237) {
        hi = 159;
      }
    } else if (b >= 240 && b <= 244) {
      len = 4;
      if (b === 240) {
        lo = 144;
      } else if (b === 244) {
        hi = 143;
      }
    } else {
      return false;
    }
    // (No file comes near 2 GB; under it, i plus a sequence's length fits.)
    if (len > n - i || i > 2147483600) {
      return false;
    }
    for (let k = 1; k < len; k++) {
      const j = i + k;
      if (j < 0 || j >= src.length) {
        return false;
      }
      const c = toI32(src[j]);
      if (c < (k === 1 ? lo : 128) || c > (k === 1 ? hi : 191)) {
        return false;
      }
    }
    i = i + len;
  }
  return true;
};

export const isJavaName = (name: string): boolean => name.endsWith(".java");
