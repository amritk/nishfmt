// Whether a Kotlin formatting run kept the code. ktfmt changes whitespace
// and the layout of comments, and by design also a few things in the code
// that keep its meaning. A run that changed anything else is a nishfmt bug,
// or a change ktfmt makes to the code, and its output is not used:
// formatKotlin prints the code of a changed file's input and of its output
// with kscPrint, and leaves the file untouched (a formatter fault) unless
// kscSame finds the prints the same.
//
// A print hashes the code tokens in order and the comments' text apart from
// them. What the comparison allows, each marked "Allowance" below:
//
// - imports: sortedAndDistinctImports sorts and de-duplicates them and
//   dropRedundantElements removes the unused ones, so they are a set, and
//   the output's must be some of the input's (their names read without
//   backticks, as sortedAndDistinctImports' canonicalText reads them); one
//   that went must not be a wildcard, nor named by a reference of the
//   output's code (kscNameUsed), unless it imports from the file's own
//   package without an alias;
// - comments between the package directive and the first declaration, but
//   KDoc: sortedAndDistinctImports moves the import list's comments before
//   the imports, so they are a multiset of words; and the words of an
//   import directive's own comments, those inside it and those after it on
//   its line (the parser's TrailingCommentsBinder binds them to it), go
//   with the directive: sortedAndDistinctImports keeps the first of two
//   equal imports (distinctBy) and dropRedundantElements deletes an unused
//   one, each the directive's whole text;
// - a semicolon: dropRedundantElements drops it, but one before a lambda
//   (`{`, or a label or annotations before it), one after `else` and one
//   after the `)` of an `if`, `while` (not a `do`'s) or `for` header (an
//   empty body), which it keeps, but before an `else` (`if (c) ; else x` is
//   `if (c) else x`);
// - a trailing comma, before `)`, `]`, `>`, `}`, `->` or `;`: dropped and
//   added by the trailing comma management;
// - a raw string that `.trimIndent()` or `.trimMargin()` is called on:
//   MultilineStringFormatter re-indents it, so it is compared by the value
//   the call returns, read off its text, each template a placeholder (the
//   formatter re-indents a string whose templates its pattern does not
//   see, as `${'"'}`), and the templates' code tokens hashed as code; and
//   `?.` before the call as `.` (the formatter rewrites the string up to
//   the call's name, and a literal is never null);
// - comments: compared without whitespace, a line comment without its
//   slashes (a long one is wrapped into more `//` lines), a `/**`-shaped
//   block comment without each later line's leading `*`; and KDoc as a
//   multiset of its words, as the KDoc formatter reflows it, moves its
//   tags into their order and its TODOs to the end, without the stars and
//   spaces before its `*/` (a closing `**/` comes out as `* */`), and
//   without the Markdown punctuation it redraws or the stars it moves
//   (kscDocWords);
// - the trailing whitespace of a shebang line, which ktfmt trims;
// - a byte order mark: not code, so the input's is left out (ktfmt writes a
//   changed file without it; tools/kotlin/NOTES.md, `bom_changed`).
//
// tools/kotlin/NOTES.md lists the guard case that holds each allowance.
//
// This is nishfmt's own code, not a port.

import { add32, atI32, atU8, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { Out } from "../core/out";
import {
  GscBag,
  gscByte,
  gscCommentText,
  gscIsWs,
  gscNonWs,
  gscOffset,
  gscRange,
  gscU64,
  gscWords,
} from "../gdoc/samecode";
import { KLexemes } from "./lexer";
import {
  T_ARROW,
  T_AS_KEYWORD,
  T_AT,
  T_BLOCK_COMMENT,
  T_BREAK_KEYWORD,
  T_CONTINUE_KEYWORD,
  T_IN_KEYWORD,
  T_QUEST,
  T_RETURN_KEYWORD,
  T_SUPER_KEYWORD,
  T_THIS_KEYWORD,
  T_WHEN_KEYWORD,
  T_CLOSING_QUOTE,
  T_COLON,
  T_COMMA,
  T_DO_KEYWORD,
  T_DOC_COMMENT,
  T_DOT,
  T_ELSE_KEYWORD,
  T_EOL_COMMENT,
  T_FOR_KEYWORD,
  T_GT,
  T_IDENTIFIER,
  T_EQ,
  T_LT,
  T_TYPE_ALIAS_KEYWORD,
  T_INTERFACE_KEYWORD,
  T_OBJECT_KEYWORD,
  T_CLASS_KEYWORD,
  T_VAR_KEYWORD,
  T_VAL_KEYWORD,
  T_FUN_KEYWORD,
  T_IF_KEYWORD,
  T_ALL_KEYWORD,
  T_FILE_KEYWORD,
  T_INTERPOLATION_PREFIX,
  T_LBRACE,
  T_LBRACKET,
  T_LPAR,
  T_MUL,
  T_OPEN_QUOTE,
  T_PACKAGE_KEYWORD,
  T_RBRACE,
  T_RBRACKET,
  T_RPAR,
  T_SAFE_ACCESS,
  T_REGULAR_STRING_PART,
  T_SHORT_TEMPLATE_ENTRY_START,
  T_LONG_TEMPLATE_ENTRY_START,
  T_SEMICOLON,
  T_SHEBANG_COMMENT,
  T_WHILE_KEYWORD,
  T_WHITE_SPACE,
} from "./types";

/** A fingerprint of a lexed file's code. */
export class KscPrint {
  seq: u64 = 0; // the code tokens but the imports, in order
  nTok: i32 = 0;
  com: u64 = 0; // the comments' text, in order, but those among the imports
  words: GscBag = new GscBag(); // the words of those
  doc: GscBag = new GscBag(); // scratch: one KDoc's words
  imps: u64[]; // each import directive
  names: u64[]; // the name it imports (its alias, else its last name; 0 for a wildcard)
  free: boolean[]; // whether it imports from the file's package, without an alias
  own: GscBag[]; // the words of its comments, inside it and after it on its line
  left: GscBag = new GscBag(); // scratch
  constructor() {
    this.imps = [];
    this.names = [];
    this.free = [];
    this.own = [];
  }
}

/**
 * A lexeme's type with a soft keyword (`T_FILE_KEYWORD` to `T_ALL_KEYWORD`,
 * but the interpolation prefix) read as an identifier: the parser retypes
 * the input's lexemes in place, and the output's are as the lexer wrote them.
 */
const kscType = (ty: i32): i32 =>
  ty >= T_FILE_KEYWORD && ty <= T_ALL_KEYWORD && ty !== T_INTERPOLATION_PREFIX ? T_IDENTIFIER : ty;

const kscIsComment = (ty: i32): boolean =>
  ty === T_EOL_COMMENT || ty === T_BLOCK_COMMENT || ty === T_DOC_COMMENT || ty === T_SHEBANG_COMMENT;

/** Reads the code tokens of a lexed file by their index among them. */
class KscWalk {
  lx: KLexemes;
  src: u8[];
  code: i32[];
  constructor(lx: KLexemes, code: i32[]) {
    this.lx = lx;
    this.src = lx.src;
    this.code = code;
  }

  lex(i: i32): i32 {
    const code = this.code;
    if (i >= 0 && i < code.length) {
      return code[i];
    }
    fault();
    return 0;
  }

  ty(i: i32): i32 {
    const code = this.code;
    if (i >= 0 && i < code.length) {
      return kscType(atI32(this.lx.type, code[i]));
    }
    return -1;
  }

  at(i: i32): i32 {
    return atI32(this.lx.start, this.lex(i));
  }

  end(i: i32): i32 {
    return atI32(this.lx.end, this.lex(i));
  }

  /** Whether code token `i` is the identifier `w`. */
  isWord(i: i32, w: string): boolean {
    return this.ty(i) === T_IDENTIFIER && kscBytesAre(this.src, this.at(i), this.end(i), w);
  }

  /** `h` with code token `i` hashed in: its type, then its text. */
  hashTok(h0: u64, i: i32): u64 {
    const ty = this.ty(i);
    const h = gscByte(gscByte(h0, ty), ty >> 8);
    return gscRange(h, this.src, this.at(i), this.end(i));
  }

  /** `h` with identifier `i` hashed in without its backticks. */
  hashName(h: u64, i: i32): u64 {
    let a = this.at(i);
    let e = this.end(i);
    const src = this.src;
    if (
      sub32(e, a) >= 2 &&
      a >= 0 &&
      a < src.length &&
      e <= src.length &&
      e > 0 &&
      toI32(src[a]) === 96 &&
      toI32(src[e - 1]) === 96
    ) {
      a = add32(a, 1);
      e = sub32(e, 1);
    }
    return gscRange(h, src, a, e);
  }

  /** The code token after the qualified name `a.b.c` at `i` (no name: `i`). An `import` after it is no part of it. */
  skipName(i: i32): i32 {
    if (this.ty(i) !== T_IDENTIFIER) {
      return i;
    }
    let j = add32(i, 1);
    while (this.ty(j) === T_DOT && this.ty(add32(j, 1)) === T_IDENTIFIER) {
      j = add32(j, 2);
    }
    return j;
  }

  /** The code token after the bracketed group that opens at `i` (`open`, closed by `close`). */
  skipGroup(i: i32, open: i32, close: i32): i32 {
    let depth = 0;
    let j = i;
    const nc = toI32(this.code.length);
    while (j >= 0 && j < nc) {
      const ty = this.ty(j);
      if (ty === open) {
        depth = add32(depth, 1);
      } else if (ty === close) {
        depth = sub32(depth, 1);
        if (depth <= 0) {
          return add32(j, 1);
        }
      }
      j++;
    }
    return nc;
  }
}

/** Whether `c` is whitespace inside a line, as Char.isWhitespace reads ASCII. */
const kscIsBlank = (c: i32): boolean => c === 32 || c === 9 || c === 11 || c === 12;

/**
 * `h` with the value of `"""src[a, e)""".trimIndent()` (`margin`:
 * `.trimMargin()`) hashed in: Kotlin's replaceIndent and replaceIndentByMargin.
 */
const kscTrimmed = (h0: u64, src: u8[], a: i32, e: i32, margin: boolean): u64 => {
  // The lines, each [ls[k], le[k]) without its line break.
  const ls: i32[] = [];
  const le: i32[] = [];
  let s = a;
  for (let i = a; i >= 0 && i < e && i < src.length; i++) {
    if (toI32(src[i]) === 10) {
      ls.push(s);
      le.push(i > s && atU8(src, sub32(i, 1)) === 13 ? sub32(i, 1) : i);
      s = i + 1;
    }
  }
  ls.push(s);
  le.push(e);
  const m = toI32(ls.length);
  // Each line's indent, or -1 for a blank line.
  const ind: i32[] = [];
  let minIndent = 2147483647;
  for (let k = 0; k < m && k < ls.length && k < le.length; k++) {
    let j = ls[k];
    const end = le[k];
    while (j >= 0 && j < end && j < src.length && kscIsBlank(toI32(src[j]))) {
      j++;
    }
    const w = sub32(j, ls[k]);
    if (j >= end) {
      ind.push(-1);
    } else {
      ind.push(w);
      if (w < minIndent) {
        minIndent = w;
      }
    }
  }
  if (minIndent === 2147483647) {
    minIndent = 0;
  }
  let h = h0;
  let first = true;
  const last = sub32(m, 1);
  for (let k = 0; k < m && k < ls.length && k < le.length && k < ind.length; k++) {
    const blank = ind[k] < 0;
    if ((k === 0 || k === last) && blank) {
      continue;
    }
    if (!first) {
      h = gscByte(h, 10);
    }
    first = false;
    let from = ls[k];
    const to = le[k];
    if (margin) {
      // From after the `|` that starts the line's text, if one does.
      if (!blank) {
        const at = add32(from, ind[k]);
        if (at >= 0 && at < to && at < src.length && toI32(src[at]) === 124) {
          from = add32(at, 1);
        }
      }
    } else {
      // line.drop(minCommonIndent).
      const cut = add32(from, minIndent);
      from = cut < to ? cut : to;
    }
    h = gscRange(h, src, from, to);
  }
  return h;
};

/**
 * The code token after the import directive at `q` (`import`), with it
 * hashed into the print; `pkg` hashes the file's package.
 */
const kscImport = (w: KscWalk, q: i32, pkg: u64, p: KscPrint): i32 => {
  const nc = toI32(w.code.length);
  let unit = gscOffset();
  let name: u64 = 0;
  let qual = gscOffset(); // the names before the last, joined by `.`
  let lastName = gscOffset();
  let names = 0;
  let star = false;
  let alias = false;
  let k = add32(q, 1);
  while (k < nc) {
    const ty = w.ty(k);
    if (ty === T_IDENTIFIER) {
      if (names > 0) {
        if (names > 1) {
          qual = gscByte(qual, 46);
        }
        qual = w.hashName(qual, sub32(k, 2));
      }
      lastName = w.hashName(gscOffset(), k);
      names = add32(names, 1);
    } else if (ty === T_MUL) {
      star = true;
    } else if (ty !== T_DOT) {
      break;
    }
    // ktfmt's canonicalText reads the names unquoted: a.`B` is a.B.
    unit = w.hashName(gscByte(gscByte(unit, 1), ty), k);
    const nx = add32(k, 1);
    if (ty !== T_DOT && w.ty(nx) !== T_DOT) {
      k = nx;
      break;
    }
    k = nx;
  }
  name = lastName;
  if (w.ty(k) === T_AS_KEYWORD && w.ty(add32(k, 1)) === T_IDENTIFIER) {
    unit = w.hashTok(gscByte(unit, 1), k);
    unit = w.hashName(gscByte(gscByte(unit, 1), T_IDENTIFIER), add32(k, 1));
    name = w.hashName(gscOffset(), add32(k, 1));
    alias = true;
    k = add32(k, 2);
  }
  p.imps.push(unit);
  p.names.push(star ? toU64(0) : name);
  p.free.push(!star && !alias && qual === pkg);
  return k;
};

/**
 * Whether the code from token `j` on is a lambda, labeled or annotated
 * (`{`, `l@{`, `@A {`, `@A(x) l@{`): a `;` before one is no redundant
 * semicolon, as without it the lambda is the call's before (an annotated
 * lambda with a label is a trailing lambda too).
 */
const kscLambdaNext = (w: KscWalk, j0: i32): boolean => {
  const nc = toI32(w.code.length);
  let j = j0;
  while (j >= 0 && j < nc) {
    const ty = w.ty(j);
    if (ty === T_LBRACE) {
      return true;
    }
    if (ty === T_IDENTIFIER && w.ty(add32(j, 1)) === T_AT && kscTouch(w, j)) {
      j = add32(j, 2);
      continue;
    }
    if (ty !== T_AT) {
      return false;
    }
    j = add32(j, 1);
    if (w.ty(j) === T_LBRACKET) {
      j = w.skipGroup(j, T_LBRACKET, T_RBRACKET);
      continue;
    }
    if (w.ty(j) !== T_IDENTIFIER) {
      return false;
    }
    j = w.skipName(j);
    if (w.ty(j) === T_LPAR) {
      j = w.skipGroup(j, T_LPAR, T_RPAR);
    }
  }
  return false;
};

/**
 * Where the comments that TrailingCommentsBinder binds to an element end:
 * the end of the last comment (`//` or block) among the lexemes from
 * `t0` on that are whitespace without a line break or comments, or `e`,
 * the element's end, for none.
 */
const kscBoundEnd = (lx: KLexemes, t0: i32, e: i32): i32 => {
  const type = lx.type;
  const start = lx.start;
  const end = lx.end;
  const src = lx.src;
  let r = e;
  for (let t = t0; t >= 0 && t < lx.count && t < type.length && t < start.length && t < end.length; t++) {
    const ty = type[t];
    if (ty === T_WHITE_SPACE) {
      for (let k = start[t]; k >= 0 && k < end[t] && k < src.length; k++) {
        const c = toI32(src[k]);
        if (c === 10 || c === 13) {
          return r;
        }
      }
    } else if (ty === T_EOL_COMMENT || ty === T_BLOCK_COMMENT) {
      r = end[t];
    } else {
      return r;
    }
  }
  return r;
};

/** Whether lexeme `t` of `lx` is a code token: no whitespace, comment or empty lexeme. */
const kscIsCode = (lx: KLexemes, t: i32): boolean => {
  const ty = atI32(lx.type, t);
  return ty !== T_WHITE_SPACE && !kscIsComment(ty) && atI32(lx.end, t) > atI32(lx.start, t);
};

/** The lexemes of `lx` that are code tokens, in order. */
const kscCode = (lx: KLexemes): i32[] => {
  const code: i32[] = [];
  for (let t = 0; t < lx.count; t++) {
    if (kscIsCode(lx, t)) {
      code.push(t);
    }
  }
  return code;
};

/** Prints the code of `lx`, already lexed, into `p`; `buf` is scratch. */
export const kscPrint = (lx: KLexemes, p: KscPrint, buf: Out): void => {
  const src = lx.src;
  const type = lx.type;
  const start = lx.start;
  const end = lx.end;
  const count = lx.count;
  const code = kscCode(lx);
  const w = new KscWalk(lx, code);
  const nc = toI32(code.length);
  // The header: file annotations, the package directive, the imports.
  let i = 0;
  while (w.ty(i) === T_AT && w.isWord(add32(i, 1), "file") && w.ty(add32(i, 2)) === T_COLON) {
    i = add32(i, 3);
    if (w.ty(i) === T_LBRACKET) {
      i = w.skipGroup(i, T_LBRACKET, T_RBRACKET);
      continue;
    }
    i = w.skipName(i);
    if (w.ty(i) === T_LPAR) {
      i = w.skipGroup(i, T_LPAR, T_RPAR);
    }
  }
  let pkg = gscOffset();
  let regionStart = 0;
  if (w.ty(i) === T_PACKAGE_KEYWORD) {
    i = add32(i, 1);
    const e = w.skipName(i);
    for (let k = i; k < e; k++) {
      if (w.ty(k) === T_IDENTIFIER) {
        if (k > i) {
          pkg = gscByte(pkg, 46);
        }
        pkg = w.hashName(pkg, k);
      }
    }
    i = e;
    regionStart = i > 0 ? w.end(sub32(i, 1)) : 0;
  }
  const areaStart = i;
  p.imps = [];
  p.names = [];
  p.free = [];
  p.own = [];
  const impOwnAt: i32[] = [];
  const impOwnEnd: i32[] = [];
  while (i < nc) {
    if (w.ty(i) === T_SEMICOLON) {
      // Allowance: a semicolon after the package directive or an import.
      i++;
    } else if (w.isWord(i, "import") && w.ty(add32(i, 1)) === T_IDENTIFIER) {
      const q = i;
      i = kscImport(w, i, pkg, p);
      // The directive ends after its `;`, and binds the comments after it
      // on its line.
      const last = w.ty(i) === T_SEMICOLON ? i : sub32(i, 1);
      impOwnAt.push(w.at(q));
      impOwnEnd.push(kscBoundEnd(lx, add32(w.lex(last), 1), w.end(last)));
      p.own.push(new GscBag());
    } else {
      break;
    }
  }
  const areaEnd = i;
  const regionEnd = i < nc ? w.at(i) : lx.n;
  // The code tokens. closes[k]: whether code token k is the `)` of an `if`,
  // `while` or `for` header (`(`s pushed with whether they open one).
  const opens: boolean[] = [];
  let depth = 0; // the open `(`s: opens[0, depth)
  const closes: boolean[] = [];
  let braces = 0; // the open `{`s
  // The `do`s waiting for their `while` (the first nDo), by the braces and
  // parentheses open at each; and whether the last `while` is a `do`'s.
  const doBraces: i32[] = [];
  const doDepth: i32[] = [];
  let nDo = 0;
  let doWhile = false;
  // The `?` of a raw string's trim call `?.trimIndent()`, or -1.
  let trimQuest = -1;
  let h = gscOffset();
  let nTok = 0;
  for (let k = 0; k < nc; k++) {
    closes.push(false);
  }
  // The parts of the raw string hashed by its value, own[ownAt] the next.
  let own: i32[] = [];
  let ownAt = 0;
  i = 0;
  while (i >= 0 && i < nc) {
    if (i === areaStart && areaEnd > areaStart) {
      i = areaEnd;
      continue;
    }
    const ty = w.ty(i);
    const prev = i > 0 ? w.ty(sub32(i, 1)) : -1;
    if (ty === T_DO_KEYWORD) {
      if (nDo >= 0 && nDo < doBraces.length && nDo < doDepth.length) {
        doBraces[nDo] = braces;
        doDepth[nDo] = depth;
      } else {
        doBraces.push(braces);
        doDepth.push(depth);
      }
      nDo = add32(nDo, 1);
    } else if (ty === T_WHILE_KEYWORD) {
      // A `do`'s `while`, as the parser reads it: parseDoWhile parses the
      // body (none before `while`), then takes the `while`; one that follows
      // the `)` of a header, `else` or `->` is in the body.
      const top = sub32(nDo, 1);
      const pi = sub32(i, 1);
      const afterHeader = pi >= 0 && pi < closes.length && closes[pi];
      doWhile =
        top >= 0 &&
        top < doBraces.length &&
        top < doDepth.length &&
        doBraces[top] === braces &&
        doDepth[top] === depth &&
        (prev === T_DO_KEYWORD || (!afterHeader && prev !== T_ELSE_KEYWORD && prev !== T_ARROW));
      if (doWhile) {
        nDo = top;
      }
    } else if (ty === T_LBRACE) {
      braces = add32(braces, 1);
    } else if (ty === T_RBRACE) {
      braces = sub32(braces, 1);
      // A `do` left open inside the block is no longer waiting.
      while (nDo > 0) {
        const top = sub32(nDo, 1);
        if (top >= 0 && top < doBraces.length && doBraces[top] <= braces) {
          break;
        }
        nDo = top;
      }
    }
    if (ty === T_LPAR) {
      // Not the `while` of a `do`-`while`.
      const header = prev === T_IF_KEYWORD || prev === T_FOR_KEYWORD || (prev === T_WHILE_KEYWORD && !doWhile);
      if (depth >= 0 && depth < opens.length) {
        opens[depth] = header;
      } else {
        opens.push(header);
      }
      depth = add32(depth, 1);
    } else if (ty === T_RPAR && depth > 0) {
      depth = sub32(depth, 1);
      if (depth >= 0 && depth < opens.length && opens[depth] && i < closes.length) {
        closes[i] = true;
      }
    }
    if (ty === T_SEMICOLON) {
      const next = add32(i, 1) < nc ? w.ty(add32(i, 1)) : -1;
      const pi = sub32(i, 1);
      const prevCloses = pi >= 0 && pi < closes.length && closes[pi];
      if (!kscLambdaNext(w, add32(i, 1)) && prev !== T_ELSE_KEYWORD && (!prevCloses || next === T_ELSE_KEYWORD)) {
        // Allowance: a redundant semicolon.
        i++;
        continue;
      }
    }
    if (ty === T_COMMA) {
      const next = add32(i, 1) < nc ? w.ty(add32(i, 1)) : -1;
      if (
        next === T_RPAR ||
        next === T_RBRACKET ||
        next === T_GT ||
        next === T_RBRACE ||
        next === T_ARROW ||
        next === T_SEMICOLON
      ) {
        // Allowance: a trailing comma.
        i++;
        continue;
      }
    }
    if (i === trimQuest) {
      // Allowance: `"""..."""?.trimIndent()` as `.trimIndent()`: the
      // receiver is a literal, never null, and MultilineStringFormatter
      // rewrites the string up to the selector, the `?` with it.
      i++;
      continue;
    }
    if (ownAt >= 0 && ownAt < own.length) {
      if (own[ownAt] === i) {
        // A part of the raw string hashed by its value.
        ownAt = add32(ownAt, 1);
        i++;
        continue;
      }
    } else if (ty === T_OPEN_QUOTE && sub32(w.end(i), w.at(i)) === 3) {
      // A raw string: to its closing quote, past the strings in its
      // templates; its text, with a 1 for each template, and its parts.
      let c = add32(i, 1);
      let depth = 0;
      const text: u8[] = [];
      const parts: i32[] = [];
      while (c < nc) {
        const ct = w.ty(c);
        if (ct === T_OPEN_QUOTE) {
          depth = add32(depth, 1);
        } else if (ct === T_CLOSING_QUOTE) {
          if (depth === 0) {
            break;
          }
          depth = sub32(depth, 1);
        } else if (depth === 0 && ct === T_REGULAR_STRING_PART) {
          for (let b = w.at(c); b >= 0 && b < w.end(c) && b < src.length; b++) {
            text.push(src[b]);
          }
          parts.push(c);
        } else if (depth === 0 && (ct === T_SHORT_TEMPLATE_ENTRY_START || ct === T_LONG_TEMPLATE_ENTRY_START)) {
          text.push(1);
        }
        c++;
      }
      // The call's `.`, or the `?` and `.` the lexer reads `?.` as.
      let quest = -1;
      let sel = add32(c, 1);
      if (w.ty(sel) === T_QUEST && w.ty(add32(sel, 1)) === T_DOT && kscTouch(w, sel)) {
        quest = sel;
        sel = add32(sel, 1);
      }
      if (
        c < nc &&
        w.ty(sel) === T_DOT &&
        (w.isWord(add32(sel, 1), "trimIndent") || w.isWord(add32(sel, 1), "trimMargin")) &&
        w.ty(add32(sel, 2)) === T_LPAR &&
        w.ty(add32(sel, 3)) === T_RPAR
      ) {
        // Allowance: a raw string a trim call re-indents, by its value
        // (its templates' code tokens are hashed in order after it).
        const margin = w.isWord(add32(sel, 1), "trimMargin");
        h = kscTrimmed(gscByte(h, 2), text, 0, toI32(text.length), margin);
        nTok = add32(nTok, 1);
        trimQuest = quest;
        own = parts;
        ownAt = 0;
        i++;
        continue;
      }
    }
    h = w.hashTok(gscByte(h, 1), i);
    nTok = add32(nTok, 1);
    i++;
  }
  p.seq = h;
  p.nTok = nTok;
  // The comments.
  let com = gscOffset();
  p.words.clear();
  const doc = p.doc;
  for (let t = 0; t < count && t < type.length && t < start.length && t < end.length; t++) {
    const ty = type[t];
    if (!kscIsComment(ty)) {
      continue;
    }
    const a = start[t];
    const e = end[t];
    if (ty === T_SHEBANG_COMMENT) {
      // Allowance: the shebang line's trailing whitespace (ktfmt trims it).
      let se = e;
      while (se > a && se > 0 && se <= src.length && gscIsWs(toI32(src[se - 1]))) {
        se = sub32(se, 1);
      }
      com = gscRange(gscByte(com, 1), src, a, se);
      continue;
    }
    const kdoc = ty === T_DOC_COMMENT;
    gscCommentText(src, a, e, kdoc, buf);
    if (kdoc) {
      // Allowance: KDoc, as a multiset of its words.
      doc.clear();
      kscDocWords(doc, buf.buf, buf.n);
      com = gscU64(gscU64(gscU64(gscByte(com, 2), doc.sum), doc.mix), toU64(doc.n));
      continue;
    }
    if (a >= regionStart && a < regionEnd) {
      // Allowance: the comments among the imports, as words.
      gscWords(p.words, buf.buf, buf.n);
      for (let j = 0; j < impOwnAt.length && j < impOwnEnd.length && j < p.own.length; j++) {
        if (a >= impOwnAt[j] && a < impOwnEnd[j]) {
          gscWords(p.own[j], buf.buf, buf.n);
          break;
        }
      }
      continue;
    }
    // (No mark between comments: a wrapped line comment is two.)
    com = gscNonWs(com, buf.buf, buf.n);
  }
  p.com = com;
};

/**
 * Adds the words of KDoc text `buf[0, n)` to `bag`, but the Markdown
 * punctuation the KDoc formatter redraws: `|` reads as a space (it
 * re-aligns a table's cells, and spaces a `|` inside one), and a word of
 * `-` and `:` alone (a table's separator row) or of `>` alone (a block
 * quote's marker, the quote reflowed) is left out, and so is a word of
 * `*` alone (the KDoc formatter keeps a banner's stars, but moves them:
 * `/**` and five more stars come out as `/** *****`).
 */
const kscDocWords = (bag: GscBag, buf: u8[], n: i32): void => {
  let h = gscOffset();
  let inWord = false;
  let rule = true; // whether the word so far is `-` and `:` alone
  let quote = true; // whether it is `>` alone
  let stars = true; // whether it is `*` alone
  for (let i = 0; i >= 0 && i <= n && i <= buf.length; i = add32(i, 1)) {
    const c = i < n && i < buf.length ? toI32(buf[i]) : 32;
    if (c === 32 || c === 124 || c === 9 || c === 10 || c === 13) {
      if (inWord && !rule && !quote && !stars) {
        bag.add(h);
      }
      inWord = false;
      continue;
    }
    if (!inWord) {
      h = gscOffset();
      inWord = true;
      rule = true;
      quote = true;
      stars = true;
    }
    rule = rule && (c === 45 || c === 58);
    quote = quote && c === 62;
    stars = stars && c === 42;
    h = gscByte(h, c);
  }
};

/** Whether bytes [a, e) of `src` are `w`. */
const kscBytesAre = (src: u8[], a: i32, e: i32, w: string): boolean => {
  const n = toI32(w.length);
  if (a < 0 || e > src.length || sub32(e, a) !== n) {
    return false;
  }
  let p = a;
  for (let j = 0; j < n; j++) {
    if (p < 0 || p >= src.length || toI32(src[p]) !== w.charCodeAt(j)) {
      return false;
    }
    p++;
  }
  return true;
};

/** The lexeme after `t` that is not whitespace or a comment, or -1. */
const kscNextCode = (lx: KLexemes, t: i32): i32 => {
  const type = lx.type;
  for (let u = add32(t, 1); u >= 0 && u < lx.count && u < type.length; u++) {
    const ty = type[u];
    if (ty !== T_WHITE_SPACE && !kscIsComment(ty)) {
      return u;
    }
  }
  return -1;
};

/** Whether code tokens `a` and `a + 1` touch: `l@`, `@l`. */
const kscTouch = (w: KscWalk, a: i32): boolean => {
  const b = add32(a, 1);
  return a >= 0 && b < toI32(w.code.length) && w.end(a) === w.at(b);
};

/**
 * Whether the name at code token `i`, before `:`, is the subject of a
 * `where` clause's constraint (`where T : A`, a reference), read back to
 * `where` or to what no constraint holds.
 */
const kscInWhere = (w: KscWalk, i: i32): boolean => {
  for (let j = sub32(i, 1); j >= 0; j--) {
    const ty = w.ty(j);
    if (ty === T_IDENTIFIER && w.isWord(j, "where")) {
      return true;
    }
    if (
      ty === T_LBRACE ||
      ty === T_RBRACE ||
      ty === T_SEMICOLON ||
      ty === T_EQ ||
      ty === T_FUN_KEYWORD ||
      ty === T_CLASS_KEYWORD ||
      ty === T_INTERFACE_KEYWORD ||
      ty === T_OBJECT_KEYWORD ||
      ty === T_TYPE_ALIAS_KEYWORD ||
      ty === T_VAL_KEYWORD ||
      ty === T_VAR_KEYWORD ||
      ty === -1
    ) {
      return false;
    }
  }
  return false;
};

/**
 * Whether the name at code token `i` (before `,` or `>`) declares a type
 * parameter: in the `<...>` after `fun`, `val` or `var`, or after the name
 * of a class, an interface or a type alias; not in a bound's type.
 */
const kscTypeParam = (w: KscWalk, i: i32): boolean => {
  const nt = w.ty(add32(i, 1));
  if (nt !== T_COMMA && nt !== T_GT) {
    return false;
  }
  let g = 0;
  let d = 0;
  for (let j = sub32(i, 1); j >= 0; j--) {
    const ty = w.ty(j);
    if (ty === T_LT) {
      if (g === 0) {
        if (d !== 0) {
          return false;
        }
        const b = sub32(j, 1);
        const bt = w.ty(b);
        if (bt === T_FUN_KEYWORD || bt === T_VAL_KEYWORD || bt === T_VAR_KEYWORD) {
          return true;
        }
        const ct = w.ty(sub32(b, 1));
        return (
          bt === T_IDENTIFIER && (ct === T_CLASS_KEYWORD || ct === T_INTERFACE_KEYWORD || ct === T_TYPE_ALIAS_KEYWORD)
        );
      }
      g = sub32(g, 1);
    } else if (ty === T_GT) {
      g = add32(g, 1);
    } else if (ty === T_RPAR) {
      d = add32(d, 1);
    } else if (ty === T_LPAR) {
      if (d === 0) {
        return false;
      }
      d = sub32(d, 1);
    } else if (
      ty !== T_IDENTIFIER &&
      ty !== T_COMMA &&
      ty !== T_DOT &&
      ty !== T_QUEST &&
      ty !== T_COLON &&
      ty !== T_ARROW &&
      ty !== T_MUL &&
      ty !== T_AT &&
      ty !== T_IN_KEYWORD
    ) {
      return false;
    }
  }
  return false;
};

/**
 * Whether the name at code token `i` (after `(` or `,`, before `,` or `)`)
 * is an entry of a destructuring declaration: `val (a, b) =`, `for ((a, b)
 * in xs)`.
 */
const kscDestructured = (w: KscWalk, i: i32): boolean => {
  const nt = w.ty(add32(i, 1));
  if (nt !== T_COMMA && nt !== T_RPAR) {
    return false;
  }
  let g = 0;
  for (let j = sub32(i, 1); j >= 0; j--) {
    const ty = w.ty(j);
    if (ty === T_LPAR) {
      const b = sub32(j, 1);
      const bt = w.ty(b);
      return bt === T_VAL_KEYWORD || bt === T_VAR_KEYWORD || (bt === T_LPAR && w.ty(sub32(b, 1)) === T_FOR_KEYWORD);
    }
    if (ty === T_LT) {
      if (g === 0) {
        return false;
      }
      g = sub32(g, 1);
    } else if (ty === T_GT) {
      g = add32(g, 1);
    } else if (ty !== T_IDENTIFIER && ty !== T_COMMA && ty !== T_DOT && ty !== T_QUEST && ty !== T_COLON) {
      return false;
    }
  }
  return false;
};

/** Whether a lambda's parameters may hold token type `ty` (but parentheses and angle brackets). */
const kscParamTok = (ty: i32): boolean =>
  ty === T_IDENTIFIER || ty === T_COMMA || ty === T_COLON || ty === T_DOT || ty === T_QUEST || ty === T_MUL;

/**
 * Whether the name at code token `i` (after `{`, `,` or `(`) is a lambda's
 * parameter, or an entry of one's destructured parameter: the tokens from
 * the lambda's `{` to its `->` are parameters, and the `{` is no `when`'s.
 */
const kscLambdaParam = (w: KscWalk, i: i32): boolean => {
  // Back to the `{`, through one destructuring `(` that holds the name.
  let inner = false;
  let d = 0;
  let g = 0;
  let o = -1;
  for (let j = sub32(i, 1); j >= 0; j--) {
    const ty = w.ty(j);
    if (ty === T_LBRACE) {
      if (d !== 0 || g !== 0) {
        return false;
      }
      o = j;
      break;
    }
    if (ty === T_LPAR) {
      if (d === 0) {
        const bt = w.ty(sub32(j, 1));
        if (inner || g !== 0 || (bt !== T_LBRACE && bt !== T_COMMA)) {
          return false;
        }
        inner = true;
      } else {
        d = sub32(d, 1);
      }
    } else if (ty === T_RPAR) {
      d = add32(d, 1);
    } else if (ty === T_LT) {
      if (g === 0) {
        return false;
      }
      g = sub32(g, 1);
    } else if (ty === T_GT) {
      g = add32(g, 1);
    } else if (!kscParamTok(ty)) {
      return false;
    }
  }
  if (o < 0) {
    return false;
  }
  // On to the `->`.
  let d2 = inner ? 1 : 0;
  let g2 = 0;
  const nc = toI32(w.code.length);
  let found = false;
  for (let j = add32(i, 1); j < nc; j++) {
    const ty = w.ty(j);
    if (ty === T_ARROW) {
      if (d2 === 0 && g2 === 0) {
        found = true;
        break;
      }
      if (d2 <= 0) {
        return false;
      }
    } else if (ty === T_LPAR) {
      d2 = add32(d2, 1);
    } else if (ty === T_RPAR) {
      if (d2 === 0) {
        return false;
      }
      d2 = sub32(d2, 1);
    } else if (ty === T_LT) {
      g2 = add32(g2, 1);
    } else if (ty === T_GT) {
      if (g2 === 0) {
        return false;
      }
      g2 = sub32(g2, 1);
    } else if (!kscParamTok(ty)) {
      return false;
    }
  }
  if (!found) {
    return false;
  }
  // Not a `when`'s branches: `when {`, `when (x) {`.
  const b = sub32(o, 1);
  const bt = w.ty(b);
  if (bt === T_WHEN_KEYWORD) {
    return false;
  }
  if (bt === T_RPAR) {
    let e = 0;
    for (let j = b; j >= 0; j--) {
      const ty = w.ty(j);
      if (ty === T_RPAR) {
        e = add32(e, 1);
      } else if (ty === T_LPAR) {
        e = sub32(e, 1);
        if (e === 0) {
          return w.ty(sub32(j, 1)) !== T_WHEN_KEYWORD;
        }
      }
    }
    return false;
  }
  return true;
};

/**
 * Whether the name at code token `i` is no reference expression for
 * RedundantImportDetector, by the declarations kscNameUsed does not track:
 * a label (`l@`, and `return@l`, whose label reference holds the `@`), a
 * parameter or another name before `:` (but a `where` constraint's
 * subject), a type parameter, a `for` loop's variable, a destructuring
 * declaration's entry, a lambda's parameter.
 */
const kscDeclared = (w: KscWalk, i: i32): boolean => {
  const p = sub32(i, 1);
  const nx = add32(i, 1);
  const pt = w.ty(p);
  const nt = w.ty(nx);
  if (nt === T_AT && kscTouch(w, i)) {
    return true;
  }
  if (pt === T_AT && kscTouch(w, p)) {
    const qt = w.ty(sub32(p, 1));
    if (
      (qt === T_RETURN_KEYWORD ||
        qt === T_BREAK_KEYWORD ||
        qt === T_CONTINUE_KEYWORD ||
        qt === T_THIS_KEYWORD ||
        qt === T_SUPER_KEYWORD) &&
      kscTouch(w, sub32(p, 1))
    ) {
      return true;
    }
  }
  if (nt === T_COLON) {
    return !kscInWhere(w, i);
  }
  if (
    (pt === T_LT || pt === T_COMMA || pt === T_IN_KEYWORD || w.isWord(p, "out") || w.isWord(p, "reified")) &&
    kscTypeParam(w, i)
  ) {
    return true;
  }
  if (pt === T_LPAR && w.ty(sub32(p, 1)) === T_FOR_KEYWORD) {
    return true;
  }
  if ((pt === T_LPAR || pt === T_COMMA) && kscDestructured(w, i)) {
    return true;
  }
  if ((pt === T_LBRACE || pt === T_COMMA || pt === T_LPAR) && kscLambdaParam(w, i)) {
    return true;
  }
  return false;
};

/**
 * Whether a reference of the code of the lexed file `lx` hashes to `name`
 * (backticks aside): RedundantImportDetector keeps an import whose name a
 * reference expression has (a name after `.`, a named argument's and a
 * file annotation's included). The package directive's and the imports'
 * names are none, nor is a declaration's name: the one after `class`,
 * `object`, `interface` or `typealias`, a property's (after `val` or `var`
 * and its receiver type, the first name outside `<>` that no `.`, `?.` or
 * `<` follows), the one before a `fun`'s parameters, an enum entry's (in an
 * `enum class` body, before its `;`, outside parentheses: a name after no
 * `@` or `.`, before `,`, `;`, `}`, `(` or `{`), or one kscDeclared reads.
 */
const kscNameUsed = (lx: KLexemes, name: u64): boolean => {
  const src = lx.src;
  const type = lx.type;
  const start = lx.start;
  const end = lx.end;
  let header = true;
  let inLine = false; // in a header line: a file annotation, the package directive or an import
  let prev = -1; // the last code lexeme's type
  let fun = false; // between `fun` and its parameters
  let prop = false; // between `val` or `var` and the property's name
  let angles = 0; // the `<`s open there
  let prevA = 0; // the last code lexeme's bytes
  let prevE = 0;
  let braces = 0; // the `{`s open
  let parens = 0; // the `(`s and `[`s open
  let enumAt = -1; // braces at an `enum class` waiting for its body, or -1
  let entries = -1; // braces in an enum body while its entries run, or -1
  let entriesParens = 0; // parens there
  const w = new KscWalk(lx, kscCode(lx));
  let next = 0; // the index among the code tokens of the next one
  let annAt = -1; // a file annotation's `file`, and the code token after it
  let annEnd = -1;
  for (let t = 0; t < lx.count && t < type.length && t < start.length && t < end.length; t++) {
    const ci = next;
    if (kscIsCode(lx, t)) {
      next = add32(next, 1);
    }
    const ty = kscType(type[t]);
    if (ty === T_WHITE_SPACE || kscIsComment(ty)) {
      if (inLine && ty === T_WHITE_SPACE) {
        // A header line ends at a line break.
        for (let j = start[t]; j >= 0 && j < end[t] && j < src.length; j++) {
          if (toI32(src[j]) === 10) {
            inLine = false;
          }
        }
      }
      continue;
    }
    let a = start[t];
    let e = end[t];
    if (header) {
      if (ci < annEnd) {
        // A file annotation's names are references (the package
        // directive's and the imports' are not).
        if (ty === T_IDENTIFIER && ci > annAt && w.hashName(gscOffset(), ci) === name) {
          return true;
        }
        continue;
      }
      if (ty === T_AT && w.isWord(add32(ci, 1), "file") && w.ty(add32(ci, 2)) === T_COLON) {
        annAt = add32(ci, 1);
        let k = add32(ci, 3);
        if (w.ty(k) === T_LBRACKET) {
          k = w.skipGroup(k, T_LBRACKET, T_RBRACKET);
        } else {
          k = w.skipName(k);
          if (w.ty(k) === T_LPAR) {
            k = w.skipGroup(k, T_LPAR, T_RPAR);
          }
        }
        annEnd = k;
        continue;
      }
      if (ty === T_PACKAGE_KEYWORD || (ty === T_IDENTIFIER && kscBytesAre(src, a, e, "import"))) {
        inLine = true;
        continue;
      }
      if (inLine || ty === T_SEMICOLON) {
        continue;
      }
      header = false;
    }
    const before = prev;
    const beforeEnum = before === T_IDENTIFIER && kscBytesAre(src, prevA, prevE, "enum");
    prev = ty;
    prevA = a;
    prevE = e;
    if (ty === T_LBRACE) {
      if (enumAt === braces) {
        entries = add32(braces, 1);
        entriesParens = parens;
        enumAt = -1;
      }
      braces = add32(braces, 1);
    } else if (ty === T_RBRACE) {
      if (entries === braces) {
        entries = -1;
      }
      if (braces > 0) {
        braces = sub32(braces, 1);
      }
    } else if (ty === T_LPAR || ty === T_LBRACKET) {
      parens = add32(parens, 1);
    } else if ((ty === T_RPAR || ty === T_RBRACKET) && parens > 0) {
      parens = sub32(parens, 1);
    } else if (ty === T_SEMICOLON && entries === braces && parens === entriesParens) {
      entries = -1;
    } else if (ty === T_CLASS_KEYWORD && beforeEnum) {
      enumAt = braces;
    }
    if (ty === T_FUN_KEYWORD) {
      fun = true;
      angles = 0;
      continue;
    }
    if (ty === T_VAL_KEYWORD || ty === T_VAR_KEYWORD) {
      prop = true;
      angles = 0;
      continue;
    }
    if (prop) {
      if (ty === T_LT) {
        angles = add32(angles, 1);
      } else if (ty === T_GT && angles > 0) {
        angles = sub32(angles, 1);
      } else if (angles === 0 && ty === T_IDENTIFIER) {
        const nx = kscNextCode(lx, t);
        const nt = nx >= 0 && nx < type.length ? type[nx] : -1;
        if (nt !== T_DOT && nt !== T_SAFE_ACCESS && nt !== T_QUEST && nt !== T_LT) {
          // The property's name.
          prop = false;
          continue;
        }
      } else if (angles === 0 && ty !== T_DOT && ty !== T_SAFE_ACCESS && ty !== T_QUEST) {
        // A destructuring declaration, or no name.
        prop = false;
      }
    }
    if (fun) {
      if (ty === T_LT) {
        angles = add32(angles, 1);
      } else if (ty === T_GT && angles > 0) {
        angles = sub32(angles, 1);
      } else if (angles === 0 && (ty === T_LPAR || ty === T_LBRACE || ty === T_EQ)) {
        fun = false;
      }
    }
    if (ty !== T_IDENTIFIER) {
      continue;
    }
    if (
      before === T_CLASS_KEYWORD ||
      before === T_OBJECT_KEYWORD ||
      before === T_INTERFACE_KEYWORD ||
      before === T_TYPE_ALIAS_KEYWORD
    ) {
      continue;
    }
    if (entries === braces && parens === entriesParens && before !== T_AT && before !== T_DOT) {
      const nx = kscNextCode(lx, t);
      const nt = nx >= 0 && nx < type.length ? type[nx] : -1;
      if (nt === T_COMMA || nt === T_SEMICOLON || nt === T_RBRACE || nt === T_LPAR || nt === T_LBRACE || nt === -1) {
        continue;
      }
    }
    if (fun && angles === 0) {
      const nx = kscNextCode(lx, t);
      if (nx >= 0 && nx < type.length && type[nx] === T_LPAR) {
        continue;
      }
    }
    if (
      sub32(e, a) >= 2 &&
      a >= 0 &&
      a < src.length &&
      e <= src.length &&
      e > 0 &&
      toI32(src[a]) === 96 &&
      toI32(src[e - 1]) === 96
    ) {
      a = add32(a, 1);
      e = sub32(e, 1);
    }
    if (gscRange(gscOffset(), src, a, e) === name && !kscDeclared(w, ci)) {
      return true;
    }
  }
  return false;
};

/**
 * The words of the comments among the imports of `a` (the input's print)
 * that the output keeps, given its imports `bi`, into `a.left`: all but
 * those of a directive that went, unused (dropRedundantElements deletes its
 * text) or a repeat (sortedAndDistinctImports keeps the first of equal
 * imports), with the comments the directive holds.
 */
const kscKeptWords = (a: KscPrint, bi: u64[]): boolean => {
  const ai = a.imps;
  const own = a.own;
  const left = a.left;
  left.copy(a.words);
  if (own.length !== ai.length) {
    fault();
    return false;
  }
  for (let j = 0; j < ai.length && j < own.length; j++) {
    const u = ai[j];
    const oj = own[j];
    if (bi.indexOf(u) < 0 || ai.indexOf(u) !== j) {
      left.take(oj);
    }
  }
  return true;
};

/**
 * Whether `b` (the output's print, `outLx` its lexemes) keeps the code of
 * `a` (the input's): 0 when it does, else what differs, for FFDEBUG: 1 the
 * code tokens, 2 the comments, 3 the comments among the imports, 4 an
 * import the input has not, 5 an import that went while in use.
 */
export const kscSame = (a: KscPrint, b: KscPrint, outLx: KLexemes): i32 => {
  if (a.seq !== b.seq || a.nTok !== b.nTok) {
    return 1;
  }
  if (a.com !== b.com) {
    return 2;
  }
  const ai = a.imps;
  const bi = b.imps;
  if (!kscKeptWords(a, bi) || !a.left.same(b.words)) {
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
    if (name === toU64(0) || kscNameUsed(outLx, name)) {
      return 5;
    }
  }
  return 0;
};
