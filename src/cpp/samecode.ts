// Whether a C++ formatting run kept the code and the comments. clang-format
// changes only whitespace and comments' layout, splits a long string literal
// into adjacent ones, and sorts #include lines and plain using-declarations;
// a run that changed anything else (dropped a directive's line continuation,
// say, which takes the lines after it out of the macro, or a comment's words)
// is a nishfmt bug, and its output is not used. formatCpp prints each run's
// input and output with cppCodePrint and compares the prints.
//
// What a run may change, all of it allowed here and nowhere else:
// - whitespace, line splices and the layout of comments: comments are
//   compared as a multiset of words, without the prefix a line comment
//   repeats on each line (`//`, `///`, `//!`, ...), a block comment's `/*`,
//   `*/` and the `*` that may start each of its lines, so reflow, which
//   re-wraps a comment and joins or splits line comments, keeps them, and so
//   does sorting, which moves an #include's or a using-declaration's trailing
//   comment with it (cppFoldComment);
// - the order of #include lines and of using-declarations, and a line that
//   repeats one before it, which clang-format drops: both are sets
//   (cppCodePrint). A repeated using-declaration goes with the comments on
//   its line, before the `using` and after the `;`, and the line comments
//   under it that continue that line's last, as
//   UsingDeclarationsSorter's endUsingDeclarationBlock deletes the whole
//   line ("This using declaration has been deduplicated, delete it"): those
//   count with the declaration, once for each distinct one (CppUse). An
//   #include goes when its whole line, comments included, repeats one
//   before it (sortCppIncludes: "Deduplicate #includes"): the comments on
//   an #include's line count once for each distinct line (cppCmpLine);
// - adjacent string literals, which are joined;
// - a namespace end marker right after a `}` (or `};`), which clang-format
//   adds, renames or replaces: one of its own shape (`// namespace a`,
//   cppIsEndComment), or the author's that says nothing but the names
//   (`// cv::dnn`, cppNamesOnly), after any `}`; and any comment right after
//   a namespace's `}` (or `};`) on its line, which NamespaceEndCommentsFixer
//   replaces with its own end comment when validEndComment does not read it
//   as one (updateEndComment: FixNamespaceComments "fixes invalid existing
//   ones"); which `}` closes a namespace is read through #if branches as
//   clang-format's first pass reads them (CppBraces).

import { Doc } from "./doc";
import { splicedToPrevious } from "./lexer";
import {
  CW_OVERRIDE,
  K_CHAR,
  K_COMMENT,
  K_EOF,
  K_IDENT,
  K_STRING,
  KW_NAMESPACE,
  P_HASH,
  P_HASHHASH,
  P_LBRACE,
  P_LPAREN,
  P_COLONCOLON,
  P_COMMA,
  P_LSQUARE,
  P_RBRACE,
  P_RPAREN,
  P_RSQUARE,
  P_SEMI,
  PP_ELIF,
  PP_ELSE,
  PP_ENDIF,
  PP_IF,
  PP_INCLUDE,
} from "./tok";
import { add32, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { stableSort } from "../core/sort";

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const cppFnvOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const cppFnvPrime = (): u64 => 1099511628211;

/** splitmix64's first multiplier, 0xbf58476d1ce4e5b9. */
const cppMixMul = (): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  return (hi << toU64(32)) | lo;
};

/**
 * A fingerprint of a lexed document's code. `seq` hashes the tokens in order
 * but for comments, each marked as code, directive or a directive's `#`, with
 * adjacent string literals joined. #include directives are left out of it and
 * counted as a set, since clang-format sorts them and drops one that repeats
 * another; the using-declarations it sorts, as a set too, since it drops
 * one that repeats another (UsingDeclarationsSorter's `std::unique`).
 */
export class CppCodePrint {
  seq: u64 = 0;
  // The tokens without their directive marks, and whether a `#` stood in
  // code: clang-format may start a line with one, which makes it a
  // directive, and a file with one is not C++ to begin with.
  flat: u64 = 0;
  stray: boolean = false;
  incSum: u64 = 0;
  incMix: u64 = 0;
  nInc: i32 = 0;
  useSum: u64 = 0;
  useMix: u64 = 0;
  nUse: i32 = 0;
  nTok: i32 = 0;
  // The comments' words, as a multiset (cppFoldComment): reflow keeps a
  // comment's words in order, but sorting moves an #include's or a
  // using-declaration's trailing comment with it.
  cmtSum: u64 = 0;
  cmtMix: u64 = 0;
  nCmt: i32 = 0;
}

/** Whether two prints are of the same code. */
export const cppSameCode = (a: CppCodePrint, b: CppCodePrint): boolean =>
  (a.stray || b.stray ? a.flat === b.flat : a.seq === b.seq) &&
  a.nTok === b.nTok &&
  a.nCmt === b.nCmt &&
  a.cmtSum === b.cmtSum &&
  a.cmtMix === b.cmtMix &&
  a.nInc === b.nInc &&
  a.incSum === b.incSum &&
  a.incMix === b.incMix &&
  a.nUse === b.nUse &&
  a.useSum === b.useSum &&
  a.useMix === b.useMix;

/**
 * A using-declaration clang-format sorts, and the comments on its line: of
 * a declaration that repeats one before it, which UsingDeclarationsSorter
 * deletes with its line, the comments go too.
 */
class CppUse {
  h: u64;
  c: CppCodePrint; // its comments' words
  constructor(h: u64, c: CppCodePrint) {
    this.h = h;
    this.c = c;
  }
}

/** Adds the comments' words counted in `c` to those of `p`. */
const cppAddComments = (p: CppCodePrint, c: CppCodePrint): void => {
  p.cmtSum = p.cmtSum + c.cmtSum;
  p.cmtMix = p.cmtMix + c.cmtMix;
  // (Each count is below the file's length.)
  p.nCmt = add32(p.nCmt, c.nCmt);
};

/** Comments that start a line, and those after them on it, not yet counted. */
class CppLead {
  a: i32[] = [];
  e: i32[] = [];

  /** Adds the comments' words to `p`, and forgets them. */
  fold(p: CppCodePrint, src: u8[]): void {
    const a = this.a;
    const e = this.e;
    for (let i = 0; i < a.length && i < e.length; i++) {
      cppFoldComment(p, src, a[i], e[i]);
    }
    this.a = [];
    this.e = [];
  }
}

/** A copy of `xs`. */
const cppCopyBools = (xs: boolean[]): boolean[] => {
  const r: boolean[] = [];
  for (let i = 0; i < xs.length; i++) {
    r.push(xs[i]);
  }
  return r;
};

/**
 * The open braces, each with whether it opens a namespace, read through
 * #if branches as one: each branch from the braces open at its #if, and on
 * from those open at the end of the first, as clang-format's first pass
 * reads it, so that a `{` written once in each branch (`void f() {`,
 * `#else`, `void f(int) {`) is one brace.
 */
class CppBraces {
  open: boolean[] = [];
  atIf: boolean[][] = []; // per open #if, the braces open at it
  afterFirst: boolean[][] = []; // and those open at the end of its first branch
  hasFirst: boolean[] = []; // (whether that branch has ended)

  ppIf(): void {
    this.atIf.push(cppCopyBools(this.open));
    const none: boolean[] = [];
    this.afterFirst.push(none);
    this.hasFirst.push(false);
  }

  ppElse(): void {
    const atIf = this.atIf;
    const after = this.afterFirst;
    const has = this.hasFirst;
    const i = atIf.length - 1;
    if (i < 0 || i >= atIf.length || i >= after.length || i >= has.length) {
      // (An #else without its #if.)
      return;
    }
    const back = atIf[i];
    if (!has[i]) {
      const end = cppCopyBools(this.open);
      if (i < after.length && i < has.length) {
        after[i] = end;
        has[i] = true;
      }
    }
    this.open = cppCopyBools(back);
  }

  ppEndif(): void {
    const atIf = this.atIf;
    const after = this.afterFirst;
    const has = this.hasFirst;
    const i = atIf.length - 1;
    if (i < 0 || i >= atIf.length || i >= after.length || i >= has.length) {
      // (An #endif without its #if.)
      return;
    }
    if (has[i]) {
      this.open = after[i];
    }
    if (atIf.length > 0) {
      atIf.pop();
    }
    if (after.length > 0) {
      after.pop();
    }
    if (has.length > 0) {
      has.pop();
    }
  }

  /** Closes the innermost brace: whether it opened a namespace. */
  close(): boolean {
    const o = this.open;
    if (o.length > 0) {
      return o.pop() === true;
    }
    return false;
  }
}

/** Whether comment `src[a, e)` is a line comment. */
const cppLineComment = (src: u8[], a: i32, e: i32): boolean => {
  if (a < 0 || a >= e || e > src.length || a >= src.length) {
    return false;
  }
  const b = a + 1;
  return b < e && b < src.length && src[a] === 47 && src[b] === 47;
};

const cppCmpUse = (a: CppUse, b: CppUse): i32 => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0);

/** Orders lines by their code, then by their comments' words. */
const cppCmpLine = (a: CppUse, b: CppUse): i32 => {
  const c = cppCmpUse(a, b);
  if (c !== 0) {
    return c;
  }
  const x = a.c;
  const y = b.c;
  if (x.cmtSum !== y.cmtSum) {
    return x.cmtSum < y.cmtSum ? -1 : 1;
  }
  if (x.cmtMix !== y.cmtMix) {
    return x.cmtMix < y.cmtMix ? -1 : 1;
  }
  return x.nCmt < y.nCmt ? -1 : x.nCmt > y.nCmt ? 1 : 0;
};

const cppFnvByte = (h: u64, b: i32): u64 => (h ^ toU64(b & 255)) * cppFnvPrime();

const cppFnvRange = (h0: u64, src: u8[], a: i32, e: i32): u64 => {
  let h = h0;
  let i = a;
  if (i < 0) {
    i = 0;
  }
  while (i >= 0 && i < e && i < src.length) {
    h = (h ^ toU64(src[i])) * cppFnvPrime();
    i++;
  }
  return h;
};

/** A second hash of a unit's hash, so that a multiset is two sums. */
const cppMix = (h: u64): u64 => {
  let x = h ^ (h >> toU64(29));
  x = x * cppMixMul();
  return x ^ (x >> toU64(32));
};

/** The byte at `i` of `src`, ASCII letters lowered, or -1 outside it. */
const cppLowerAt = (src: u8[], i: i32): i32 => {
  if (i < 0 || i >= src.length) {
    return -1;
  }
  const c = toI32(src[i]);
  return c >= 65 && c <= 90 ? c + 32 : c;
};

/** Whether bytes [i, e) of `src` start with `w` (lower case), ASCII case ignored. */
const cppWordAt = (src: u8[], i: i32, e: i32, w: string): boolean => {
  const n = toI32(w.length);
  if (i < 0 || toI64(i) + toI64(n) > toI64(e)) {
    return false;
  }
  let p = i;
  for (let k = 0; k < n; k++) {
    if (cppLowerAt(src, p) !== toI32(w.charCodeAt(k))) {
      return false;
    }
    p = add32(p, 1);
  }
  return true;
};

/** `i` past the spaces of `src` from `i`, at most to `e`. */
const cppSkipSpaces = (src: u8[], i0: i32, e: i32): i32 => {
  let i = i0;
  while (i >= 0 && i < e && i < src.length && toI32(src[i]) === 32) {
    i++;
  }
  return i;
};

/**
 * Whether comment `src[a, e)` reads as a namespace end comment, by
 * clang-format's NamespaceCommentPattern (case ignored):
 * `^/[/*] *(end (of )?)? *(anonymous|unnamed)? *namespace( +([a-zA-Z0-9:_ ]+))?\.? *(\*\/)?$`.
 * Its NamespaceEndCommentsFixer replaces a comment after a namespace's `}`
 * with one naming the namespace: one of this shape is a marker it owns,
 * renamed at will, and any other is the author's text, which it would drop.
 */
export const cppIsEndComment = (src: u8[], a: i32, e: i32): boolean => {
  if (a < 0 || e > src.length || a >= e) {
    return false;
  }
  let i = cppSkipSpaces(src, add32(a, 2), e);
  if (cppWordAt(src, i, e, "end ")) {
    i = add32(i, 4);
    if (cppWordAt(src, i, e, "of ")) {
      i = add32(i, 3);
    }
  }
  i = cppSkipSpaces(src, i, e);
  if (cppWordAt(src, i, e, "anonymous")) {
    i = add32(i, 9);
  } else if (cppWordAt(src, i, e, "unnamed")) {
    i = add32(i, 7);
  }
  i = cppSkipSpaces(src, i, e);
  if (!cppWordAt(src, i, e, "namespace")) {
    return false;
  }
  i = add32(i, 9);
  if (i < e && cppLowerAt(src, i) === 32) {
    const j = cppSkipSpaces(src, i, e);
    let k = j;
    while (k >= 0 && k < e) {
      const c = cppLowerAt(src, k);
      if (!((c >= 48 && c <= 58) || (c >= 97 && c <= 122) || c === 95 || c === 32)) {
        break;
      }
      k++;
    }
    if (k > j) {
      i = k;
    }
  }
  if (i < e && cppLowerAt(src, i) === 46) {
    i = add32(i, 1);
  }
  i = cppSkipSpaces(src, i, e);
  if (i >= 0 && i < e && cppLowerAt(src, i) === 42 && cppLowerAt(src, add32(i, 1)) === 47) {
    i = add32(i, 2);
  }
  return i === e;
};

/** Whether `c` is whitespace in a comment: space, tab, line feed, VT, FF, CR. */
const cppBlank = (c: i32): boolean => c === 32 || (c >= 9 && c <= 13);

/**
 * Where the text of line comment `src[a, e)` starts: past its slashes and
 * the rest of the prefix clang-format repeats on each line it splits the
 * comment into (getLineCommentIndentPrefix: `///<`, `//!<`, `////`, `///`,
 * `//!`, `//:`, `//`).
 */
const cppLineText = (src: u8[], a: i32, e: i32): i32 => {
  let i = a;
  while (i >= 0 && i < e && cppLowerAt(src, i) === 47) {
    i++;
  }
  const c = cppLowerAt(src, i);
  if (i < e && (c === 33 || c === 58)) {
    i++;
  }
  if (i < e && cppLowerAt(src, i) === 60) {
    i++;
  }
  return i;
};

/**
 * Whether block comment `src[a, z)` (without its `*\/`) is decorated, as
 * clang-format's BreakableBlockComment reads it: each line after the first
 * starts with a `*` (past its blanks), but for an empty last line. A line
 * it splits off a decorated comment is given a `*`, and a line it joins to
 * the one before loses it.
 */
const cppDecorated = (src: u8[], a: i32, z: i32): boolean => {
  let i = a;
  let lines = false;
  while (i >= 0 && i < z && i < src.length) {
    if (toI32(src[i]) !== 10) {
      i++;
      continue;
    }
    i++;
    while (i < z && (cppLowerAt(src, i) === 32 || cppLowerAt(src, i) === 9 || cppLowerAt(src, i) === 13)) {
      i++;
    }
    lines = true;
    // (An empty line ends the decoration, but for the last.)
    if (i < z && cppLowerAt(src, i) !== 42) {
      return false;
    }
  }
  return lines;
};

/** Adds word hash `h` to the comments of `p`. */
const cppAddWord = (p: CppCodePrint, h: u64): void => {
  p.cmtSum = p.cmtSum + h;
  p.cmtMix = p.cmtMix + cppMix(h);
  const n = p.nCmt;
  if (n < 2147483647) {
    p.nCmt = n + 1;
  }
};

/**
 * Adds the words of comment `src[a, e)` to `p`: its runs of bytes between
 * whitespace, without slashes, a line comment without the prefix it repeats
 * on each line, and a block comment without its `*\/`, its line splices and,
 * when it is decorated, the `*` that starts each line after the first (the
 * decoration reflow writes on a line it splits off and drops from one it
 * joins). Reflow breaks and joins lines only at whitespace, so it keeps the
 * words. Slashes go since a comment's prefix cannot be told from the
 * slashes of a banner after it (`//////// a ////`), which reflow splits into
 * lines of their own.
 */
const cppFoldComment = (p: CppCodePrint, src: u8[], a: i32, e: i32): void => {
  if (a < 0 || e > src.length || toI64(e) - toI64(a) < toI64(2)) {
    return;
  }
  const block = cppLowerAt(src, add32(a, 1)) === 42;
  let i = block ? add32(a, 2) : cppLineText(src, a, e);
  let z = e;
  if (
    block &&
    toI64(z) - toI64(i) >= toI64(2) &&
    cppLowerAt(src, sub32(z, 2)) === 42 &&
    cppLowerAt(src, sub32(z, 1)) === 47
  ) {
    z = sub32(z, 2);
  }
  const decorated = block && cppDecorated(src, i, z);
  let lineStart = false;
  let h = cppFnvOffset();
  let any = false;
  while (i >= 0 && i < z && i < src.length) {
    const c = toI32(src[i]);
    if (cppBlank(c)) {
      if (c === 10) {
        lineStart = decorated;
      }
      if (any) {
        cppAddWord(p, h);
        h = cppFnvOffset();
        any = false;
      }
      i++;
      continue;
    }
    if (c === 47) {
      i++;
      continue;
    }
    if (c === 92 && block) {
      // A splice, which a run may add or drop where it breaks a block
      // comment in a directive: `\` with only blanks before the line's end.
      // (A line comment's splice is text: reflow joins the line it
      // continues onto, and keeps the `\` as written.)
      let j = i + 1;
      while (j < z && (cppLowerAt(src, j) === 32 || cppLowerAt(src, j) === 9 || cppLowerAt(src, j) === 13)) {
        j++;
      }
      if (j >= z || cppLowerAt(src, j) === 10) {
        i = j;
        continue;
      }
    }
    if (lineStart && c === 42) {
      lineStart = false;
      i++;
      continue;
    }
    lineStart = false;
    h = (h ^ toU64(c)) * cppFnvPrime();
    any = true;
    i++;
  }
  if (any) {
    cppAddWord(p, h);
  }
};

/** Whether `c` is a byte of an identifier (or a byte past ASCII, as in one). */
const cppWordByte = (c: i32): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c >= 128;

/**
 * The names the namespaces of `d`, already lexed, are declared with: the
 * FNV hash of each word between a `namespace` and its `{` (or `;`), those of
 * its attributes among them, which clang-format's end comment repeats.
 */
export const cppNamespaceNames = (d: Doc): u64[] => {
  const names: u64[] = [];
  const src = d.src;
  const kind = d.kind;
  const start = d.start;
  const end = d.end;
  let inName = false;
  for (let t = 0; t < d.ntok && t < kind.length && t < start.length && t < end.length; t++) {
    const k = kind[t];
    if (k === KW_NAMESPACE) {
      inName = true;
    } else if (k === P_LBRACE || k === P_SEMI) {
      inName = false;
    } else if (inName && k !== K_COMMENT) {
      const e = end[t];
      let i = start[t];
      while (i >= 0 && i < e && i < src.length) {
        if (!cppWordByte(toI32(src[i]))) {
          i++;
          continue;
        }
        const w = i;
        while (i < e && i < src.length && cppWordByte(toI32(src[i]))) {
          i++;
        }
        names.push(cppFnvRange(cppFnvOffset(), src, w, i));
      }
    }
  }
  return names;
};

/** Whether `h` is one of `names`. */
const cppHasName = (names: u64[], h: u64): boolean => {
  for (let i = 0; i < names.length; i++) {
    if (names[i] === h) {
      return true;
    }
  }
  return false;
};

/**
 * Whether comment `src[a, e)` is the author's own namespace end marker,
 * which says nothing but names (`// cv`, `// cv::dnn`, `/* anonymous *\/`,
 * `// namespace a, namespace b`): a word or more, each one of `names` or `namespace`,
 * `namespaces`, `end`, `of`, `anonymous` or `unnamed`, between blanks and
 * the punctuation of a qualified name, a list or an attribute
 * (`: , < > { } ( ) [ ] . / * ; - " =`).
 * clang-format replaces it with its own end comment, which loses nothing.
 */
const cppNamesOnly = (src: u8[], a: i32, e: i32, names: u64[]): boolean => {
  if (a < 0 || e > src.length || toI64(e) - toI64(a) < toI64(2)) {
    return false;
  }
  let i = add32(a, 2);
  let words = false;
  while (i >= 0 && i < e && i < src.length) {
    const c = toI32(src[i]);
    if (cppWordByte(c)) {
      const w = i;
      while (i < e && i < src.length && cppWordByte(toI32(src[i]))) {
        i++;
      }
      if (
        !(cppWordAt(src, w, i, "namespace") && i - w === 9) &&
        !(cppWordAt(src, w, i, "namespaces") && i - w === 10) &&
        !(cppWordAt(src, w, i, "end") && i - w === 3) &&
        !(cppWordAt(src, w, i, "of") && i - w === 2) &&
        !(cppWordAt(src, w, i, "anonymous") && i - w === 9) &&
        !(cppWordAt(src, w, i, "unnamed") && i - w === 7) &&
        !cppHasName(names, cppFnvRange(cppFnvOffset(), src, w, i))
      ) {
        return false;
      }
      words = true;
      continue;
    }
    if (
      !cppBlank(c) &&
      c !== 58 &&
      c !== 44 &&
      c !== 60 &&
      c !== 62 &&
      c !== 123 &&
      c !== 125 &&
      c !== 40 &&
      c !== 41 &&
      c !== 46 &&
      c !== 47 &&
      c !== 42 &&
      c !== 59 &&
      c !== 45 &&
      c !== 91 &&
      c !== 93 &&
      c !== 34 &&
      c !== 61
    ) {
      return false;
    }
    i++;
  }
  return words;
};

/**
 * Whether comment `src[a, e)`, after a `}`, is a namespace end marker that
 * clang-format's NamespaceEndCommentsFixer may add, rename or replace: one of
 * its own shape (cppIsEndComment), or the author's, made of names
 * (cppNamesOnly). `names` is cppNamespaceNames of the document.
 */
export const cppEndMarker = (src: u8[], a: i32, e: i32, names: u64[]): boolean =>
  cppIsEndComment(src, a, e) || cppNamesOnly(src, a, e, names);

const cppCmpU64 = (a: u64, b: u64): i32 => (a < b ? -1 : a > b ? 1 : 0);

/** Whether bytes [a, e) of `src` are `w`. */
const cppBytesAre = (src: u8[], a: i32, e: i32, w: string): boolean => {
  const n = toI32(w.length);
  let c = 0;
  for (let j = a; j >= 0 && j < e && j < src.length; j++) {
    if (c >= n || toI32(src[j]) !== toI32(w.charCodeAt(c))) {
      return false;
    }
    c++;
  }
  // (Every byte of [a, e) was read, and matched all of `w`.)
  return c === n && a >= 0 && e <= src.length;
};

/** Where a string literal's opening quote is, or -1 for a raw string (or none). */
const cppOpenQuote = (src: u8[], a: i32, e: i32): i32 => {
  for (let i = a; i >= 0 && i < e && i < src.length; i++) {
    const c = toI32(src[i]);
    if (c === 34) {
      return i;
    }
    if (c === 82) {
      // `R"(...)"`: not joined.
      return -1;
    }
  }
  return -1;
};

/** The first token after `t` that is not a comment, or -1. */
const cppNextCode = (d: Doc, t: i32): i32 => {
  const kind = d.kind;
  for (let i = add32(t, 1); i >= 0 && i < d.ntok && i < kind.length; i++) {
    if (kind[i] !== K_COMMENT) {
      return i;
    }
  }
  return -1;
};

/**
 * Whether the `using` at `t` opens a declaration clang-format sorts:
 * `using [typename] [::]a::b;` or with a `,`, as UsingDeclarationsSorter's
 * computeUsingDeclarationLabel reads it. `using namespace`, an alias and
 * `using enum` stay where they are.
 */
const cppSortedUsing = (d: Doc, t: i32): boolean => {
  const kind = d.kind;
  const start = d.start;
  const end = d.end;
  let q = cppNextCode(d, t);
  if (q >= 0 && q < start.length && q < end.length && cppBytesAre(d.src, start[q], end[q], "typename")) {
    q = cppNextCode(d, q);
  }
  if (q >= 0 && q < kind.length && kind[q] === P_COLONCOLON) {
    q = cppNextCode(d, q);
  }
  let named = false;
  // (Identifiers, contextual words among them, as clang-format lexes them.)
  while (q >= 0 && q < kind.length && (kind[q] === K_IDENT || kind[q] >= CW_OVERRIDE)) {
    named = true;
    q = cppNextCode(d, q);
    if (q < 0 || q >= kind.length || kind[q] !== P_COLONCOLON) {
      break;
    }
    q = cppNextCode(d, q);
  }
  return named && q >= 0 && q < kind.length && (kind[q] === P_SEMI || kind[q] === P_COMMA);
};

/** Whether the code token `last`, `last2` before it, ends a block: `}` or `};`. */
const cppAfterBrace = (kind: i32[], last: i32, last2: i32): boolean => {
  if (last < 0 || last >= kind.length) {
    return false;
  }
  const k = kind[last];
  return k === P_RBRACE || (k === P_SEMI && last2 >= 0 && last2 < kind.length && kind[last2] === P_RBRACE);
};

/** Prints the code of `d`, already lexed, into `p`. */
export const cppCodePrint = (d: Doc, p: CppCodePrint): void => {
  const src = d.src;
  const kind = d.kind;
  const start = d.start;
  const end = d.end;
  const inPP = d.inPP;
  const ppId = d.ppId;
  const ppKind = d.ppKind;
  const nl = d.nl;
  const ntok = d.ntok;
  if (
    ntok > kind.length ||
    ntok > nl.length ||
    ntok > start.length ||
    ntok > end.length ||
    ntok > inPP.length ||
    ntok > ppId.length ||
    ntok > ppKind.length
  ) {
    fault();
    return;
  }
  const names = cppNamespaceNames(d);
  let seq = cppFnvOffset();
  let flat = cppFnvOffset();
  let stray = false;
  let unit = cppFnvOffset();
  const incs: u64[] = [];
  const incLines: CppUse[] = []; // each #include, with the comments on its line
  let incCmt = new CppCodePrint();
  const uses: CppUse[] = [];
  // The comments that start a line, and those after them on it, while no
  // code has followed: a using-declaration's own when it follows on the line.
  const lead = new CppLead();
  let useCmt = new CppCodePrint(); // the comments of the using-declaration being read
  let leadTok = -1; // the first of `lead`
  let useCol = 0; // the column the using-declaration's line starts at
  let trail: CppUse | null = null; // the using-declaration whose line this is, after its `;`
  let trailMin = 0; // the least column of a line comment that continues its line
  // Outside directives: whether a `namespace` head is being read, the open
  // braces, and the `}` that last closed a namespace.
  let nsHead = false;
  const braces = new CppBraces();
  let nsClosed = -1;
  let prevTok = -1; // the token before, comments included
  let incSum = toU64(0);
  let incMix = toU64(0);
  let useSum = toU64(0);
  let useMix = toU64(0);
  let nInc = 0;
  let nUse = 0;
  let nTok = 0;
  p.cmtSum = 0;
  p.cmtMix = 0;
  p.nCmt = 0;
  let inInclude = false;
  let inUsing = false;
  let depth = 0;
  // A string literal written without its closing quote, which the next
  // one may continue; `pendPP` is whether it was in a directive.
  let pend = false;
  let pendPP = false;
  let last = -1; // the last token that is not a comment
  let last2 = -1; // and the one before it
  for (let t = 0; t < ntok && t < kind.length && t < start.length && t < end.length; t++) {
    const k = kind[t];
    if (k === K_EOF) {
      break;
    }
    const pp = t < inPP.length && inPP[t] === 1;
    const sameLine = t < nl.length && nl[t] === 0 && prevTok >= 0;
    const before = prevTok;
    prevTok = t;
    if (k === K_COMMENT) {
      const ca = start[t];
      const ce = end[t];
      if (sameLine && cppAfterBrace(kind, last, last2)) {
        // An end comment clang-format may write in its place.
        if (cppEndMarker(src, ca, ce, names)) {
          continue;
        }
        const rb = last >= 0 && last < kind.length && kind[last] === P_RBRACE ? last : last2;
        if (before === last && rb === nsClosed) {
          continue;
        }
      }
      if (inInclude && sameLine) {
        cppFoldComment(incCmt, src, ca, ce);
      } else if (trail !== null && sameLine) {
        cppFoldComment(trail.c, src, ca, ce);
      } else if (
        trail !== null &&
        t < nl.length &&
        nl[t] === 1 &&
        cppLineComment(src, ca, ce) &&
        before >= 0 &&
        before < kind.length &&
        before < start.length &&
        before < end.length &&
        kind[before] === K_COMMENT &&
        cppLineComment(src, start[before], end[before]) &&
        d.origCol(t) >= trailMin
      ) {
        // A line comment under the line's last, which continues it
        // (UnwrappedLineParser's continuesLineCommentSection), is of the
        // line, and goes with it.
        cppFoldComment(trail.c, src, ca, ce);
        trailMin = d.origCol(t);
      } else if (sameLine && lead.a.length > 0) {
        lead.a.push(ca);
        lead.e.push(ce);
      } else if (sameLine) {
        cppFoldComment(p, src, ca, ce);
      } else {
        lead.fold(p, src);
        trail = null;
        leadTok = t;
        lead.a.push(ca);
        lead.e.push(ce);
      }
      continue;
    }
    trail = null;
    const opens = pp && t < ppId.length && ppId[t] === t;
    const a = start[t];
    const e = end[t];
    const isStr = k === K_STRING;
    const q = isStr ? cppOpenQuote(src, a, e) : -1;
    const joins = pend && isStr && q >= 0 && pendPP === pp && !opens;
    if (pend && !joins) {
      if (inInclude || inUsing) {
        unit = cppFnvByte(unit, 34);
      } else {
        seq = cppFnvByte(seq, 34);
        flat = cppFnvByte(flat, 34);
      }
      pend = false;
    }
    // An #include ends where its directive does.
    if (inInclude && (!pp || opens)) {
      incs.push(unit);
      incLines.push(new CppUse(unit, incCmt));
      inInclude = false;
    }
    if (opens && t < ppKind.length && ppKind[t] === PP_INCLUDE) {
      inInclude = true;
      incCmt = new CppCodePrint();
      unit = cppFnvOffset();
    }
    // A using-declaration, which clang-format may move among its neighbours.
    if (!inInclude && !inUsing && !pp && cppBytesAre(src, a, e, "using")) {
      let starts = last < 0;
      if (last >= 0 && last < kind.length && last < inPP.length) {
        const lk = kind[last];
        // (`using` only starts a declaration, but in `[[using ns: a]]` and
        // a `for (using T = U; ...)` init-statement, which stay in place.)
        starts = inPP[last] === 1 || !(lk === P_LSQUARE || lk === P_LPAREN);
      }
      if (starts && cppSortedUsing(d, t)) {
        inUsing = true;
        depth = 0;
        unit = cppFnvOffset();
        useCmt = new CppCodePrint();
        useCol = d.origCol(t);
        // (The comments before it on its line are its own.)
        if (sameLine && lead.a.length > 0) {
          lead.fold(useCmt, src);
          useCol = d.origCol(leadTok);
        }
      }
    }
    lead.fold(p, src);
    if (opens && t < ppKind.length) {
      const pk = ppKind[t];
      if (pk === PP_IF) {
        braces.ppIf();
      } else if (pk === PP_ELIF || pk === PP_ELSE) {
        braces.ppElse();
      } else if (pk === PP_ENDIF) {
        braces.ppEndif();
      }
    }
    if (!pp) {
      if (k === KW_NAMESPACE) {
        nsHead = true;
      } else if (k === P_LBRACE) {
        braces.open.push(nsHead);
        nsHead = false;
      } else if (k === P_RBRACE) {
        nsHead = false;
        if (braces.close()) {
          nsClosed = t;
        }
      } else if (k === P_SEMI) {
        nsHead = false;
      }
    }
    // (A string's pieces count once, and the includes and using-declarations
    // count in their sets.)
    if (!joins && !inInclude && !inUsing && nTok < 2147483647) {
      nTok++;
    }
    if (!pp && (k === P_HASH || k === P_HASHHASH)) {
      stray = true;
    }
    let h = inInclude || inUsing ? unit : seq;
    let hf = flat;
    let from = a;
    if (joins) {
      // The continuation of the string before: from after its opening quote.
      from = add32(q, 1);
    } else {
      h = cppFnvByte(h, opens ? 3 : pp ? 2 : 1);
      hf = cppFnvByte(hf, 1);
      // A token clang reads as one with the one before, over a line splice,
      // stays one only while the splice still joins them.
      if (splicedToPrevious(d, t)) {
        h = cppFnvByte(h, 5);
        hf = cppFnvByte(hf, 5);
      }
    }
    let to = e;
    // A literal that ends in its closing quote leaves it for the next to
    // continue (a suffix, `"s"_sv`, ends it here).
    let closes = false;
    if (isStr && q >= 0 && e > 0 && e <= src.length) {
      const z = e - 1;
      closes = z > q && z < src.length && toI32(src[z]) === 34;
      if (closes) {
        to = z;
      }
    }
    if (closes) {
      pend = true;
      pendPP = pp;
    } else if (k === K_CHAR || isStr) {
      pend = false;
    }
    h = cppFnvRange(h, src, from, to);
    if (inInclude || inUsing) {
      unit = h;
    } else {
      seq = h;
      flat = cppFnvRange(hf, src, from, to);
    }
    if (inUsing) {
      if (k === P_LPAREN || k === P_LBRACE || k === P_LSQUARE) {
        if (depth < 2147483647) {
          depth++;
        }
      } else if ((k === P_RPAREN || k === P_RBRACE || k === P_RSQUARE) && depth > 0) {
        depth--;
      } else if (k === P_SEMI && depth === 0) {
        if (pend) {
          unit = cppFnvByte(unit, 34);
          pend = false;
        }
        const u = new CppUse(unit, useCmt);
        uses.push(u);
        trail = u;
        // (Past the line's first column, as continuesLineComment wants.)
        trailMin = add32(useCol, 1);
        inUsing = false;
      }
    }
    last2 = last;
    last = t;
  }
  if (pend) {
    if (inInclude || inUsing) {
      unit = cppFnvByte(unit, 34);
    } else {
      seq = cppFnvByte(seq, 34);
      flat = cppFnvByte(flat, 34);
    }
  }
  if (inInclude) {
    incs.push(unit);
    incLines.push(new CppUse(unit, incCmt));
  }
  // The #include lines' comments, once for each distinct line:
  // sortCppIncludes drops an #include whose line, its comments included,
  // repeats one before it ("Deduplicate #includes").
  stableSort(incLines, cppCmpLine);
  let prevLine: CppUse | null = null;
  for (let i = 0; i < incLines.length; i++) {
    const u = incLines[i];
    if (prevLine === null || cppCmpLine(prevLine, u) !== 0) {
      cppAddComments(p, u.c);
    }
    prevLine = u;
  }
  if (inUsing) {
    // (The comments of a statement the file ends inside count as any do.)
    cppAddComments(p, useCmt);
  }
  // The includes as a set: sorted, each distinct one once.
  stableSort(incs, cppCmpU64);
  let prevInc = cppFnvOffset();
  for (let i = 0; i < incs.length; i++) {
    const x = incs[i];
    if (i === 0 || x !== prevInc) {
      incSum = incSum + x;
      incMix = incMix + cppMix(x);
      if (nInc < 2147483647) {
        nInc++;
      }
    }
    prevInc = x;
  }
  lead.fold(p, src);
  // The using-declarations as a set, the same way, each with the comments
  // of its first instance: clang-format keeps the first of a run's repeats
  // (a stable sort, then `std::unique`), and those after it go with theirs.
  stableSort(uses, cppCmpUse);
  let prevUse = cppFnvOffset();
  for (let i = 0; i < uses.length; i++) {
    const u = uses[i];
    const x = u.h;
    if (i === 0 || x !== prevUse) {
      useSum = useSum + x;
      useMix = useMix + cppMix(x);
      if (nUse < 2147483647) {
        nUse++;
      }
      cppAddComments(p, u.c);
    }
    prevUse = x;
  }
  if (inUsing) {
    // (A statement the file ends inside: in the order it came.)
    seq = cppFnvByte(seq ^ unit, 4);
    flat = cppFnvByte(flat ^ unit, 4);
  }
  p.seq = seq;
  p.flat = flat;
  p.stray = stray;
  p.incSum = incSum;
  p.incMix = incMix;
  p.nInc = nInc;
  p.useSum = useSum;
  p.useMix = useMix;
  p.nUse = nUse;
  p.nTok = nTok;
};
