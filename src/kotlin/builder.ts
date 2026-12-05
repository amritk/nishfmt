// IntelliJ's PsiBuilder, as the Kotlin parser drives it: markers in a
// production list over the lexemes, whitespace and comments skipped while
// parsing and bound to nodes afterwards by edge binders, then a tree where
// every lexeme is a leaf (the CST the Kotlin PSI is). Together with the
// Kotlin compiler's SemanticWhitespaceAwarePsiBuilderImpl, which joins `?.`,
// `?:` and `!!` and answers whether a newline precedes the current token.
//
// Ported from the IntelliJ platform's PsiBuilderImpl (SDK 251.27812.49, the
// one the Kotlin compiler 2.4.10 builds with) and the Kotlin compiler
// 2.4.10's parser support (Apache License 2.0, Copyright JetBrains s.r.o.).

import { bytesText, growI32 } from "../core/arr";
import { fault } from "../core/fault";
import { Out } from "../core/out";
import { KLexemes } from "./lexer";
import {
  T_BLOCK_COMMENT,
  T_COLON,
  T_DOC_COMMENT,
  T_DOT,
  T_ELVIS,
  T_EOL_COMMENT,
  T_ERROR_ELEMENT,
  T_EXCL,
  T_EXCLEXCL,
  T_QUEST,
  T_SAFE_ACCESS,
  T_SHEBANG_COMMENT,
  T_WHITE_SPACE,
  N_CONSTRUCTOR_DELEGATION_CALL,
  N_CONSTRUCTOR_DELEGATION_REFERENCE,
  T_ABSTRACT_KEYWORD,
  T_ACTUAL_KEYWORD,
  T_ALL_KEYWORD,
  T_ANNOTATION_KEYWORD,
  T_BY_KEYWORD,
  T_CATCH_KEYWORD,
  T_COMPANION_KEYWORD,
  T_CONSTRUCTOR_KEYWORD,
  T_CONST_KEYWORD,
  T_CONTEXT_KEYWORD,
  T_CONTRACT_KEYWORD,
  T_CROSSINLINE_KEYWORD,
  T_DATA_KEYWORD,
  T_DELEGATE_KEYWORD,
  T_DYNAMIC_KEYWORD,
  T_ENUM_KEYWORD,
  T_EXPECT_KEYWORD,
  T_EXTERNAL_KEYWORD,
  T_FIELD_KEYWORD,
  T_FILE_KEYWORD,
  T_FINALLY_KEYWORD,
  T_FINAL_KEYWORD,
  T_GET_KEYWORD,
  T_IMPORT_KEYWORD,
  T_INFIX_KEYWORD,
  T_INIT_KEYWORD,
  T_INLINE_KEYWORD,
  T_INNER_KEYWORD,
  T_INTERNAL_KEYWORD,
  T_LATEINIT_KEYWORD,
  T_NOINLINE_KEYWORD,
  T_OPEN_KEYWORD,
  T_OPERATOR_KEYWORD,
  T_OUT_KEYWORD,
  T_OVERRIDE_KEYWORD,
  T_PARAM_KEYWORD,
  T_PRIVATE_KEYWORD,
  T_PROPERTY_KEYWORD,
  T_PROTECTED_KEYWORD,
  T_PUBLIC_KEYWORD,
  T_RECEIVER_KEYWORD,
  T_REIFIED_KEYWORD,
  T_SEALED_KEYWORD,
  T_SETPARAM_KEYWORD,
  T_SET_KEYWORD,
  T_SUSPEND_KEYWORD,
  T_TAILREC_KEYWORD,
  T_VALUE_KEYWORD,
  T_VARARG_KEYWORD,
  T_WHERE_KEYWORD,
} from "./types";

// Edge binders.
export const B_DEFAULT: i32 = 0;
export const B_PRECEDING_COMMENTS: i32 = 1;
export const B_PRECEDING_DOC_COMMENTS: i32 = 2;
export const B_TRAILING_COMMENTS: i32 = 3;
export const B_PRECEDING_ALL: i32 = 4; // BindAll(false): 0
export const B_TRAILING_ALL: i32 = 5; // BindAll(true): all
export const B_DO_NOT_BIND: i32 = 6;
export const B_PRECEDING_ALL_COMMENTS: i32 = 7; // AllCommentsBinder(false)
export const B_TRAILING_ALL_COMMENTS: i32 = 8; // AllCommentsBinder(true)
export const B_SHEBANG: i32 = 9;

// Production kinds.
const P_START: i32 = 1;
const P_DONE: i32 = 2;

// Kinds of KBuilder's log: a newline scan (a: 1 when it found a newline), a
// raw lookup (a: the steps, b: the type it answered), a remap (a: the type
// before, b: after), a raw test (a: the steps, b: the type, d: 1 when the
// lexeme is of it), whether whitespace or a comment is right before (a: 1
// when it is).
const LOG_NEWLINE: i32 = 1;
const LOG_LOOKUP: i32 = 2;
const LOG_REMAP: i32 = 3;
const LOG_IS: i32 = 4;
const LOG_TRIVIA: i32 = 5;

export const isWsOrComment = (t: i32): boolean =>
  t === T_WHITE_SPACE || t === T_EOL_COMMENT || t === T_BLOCK_COMMENT || t === T_DOC_COMMENT || t === T_SHEBANG_COMMENT;

/** The concrete tree: one node per PSI element; leaves are lexemes. */
export class KTree {
  n: i32 = 0;
  type: i32[];
  start: i32[]; // byte offsets
  end: i32[];
  parent: i32[];
  first: i32[];
  last: i32[];
  next: i32[];
  prev: i32[];
  leaf: i32[]; // 1 for a leaf

  constructor() {
    this.type = new Array<i32>(512);
    this.start = new Array<i32>(512);
    this.end = new Array<i32>(512);
    this.parent = new Array<i32>(512);
    this.first = new Array<i32>(512);
    this.last = new Array<i32>(512);
    this.next = new Array<i32>(512);
    this.prev = new Array<i32>(512);
    this.leaf = new Array<i32>(512);
  }

  reset(): void {
    this.n = 0;
  }

  add(type: i32, start: i32, end: i32, parent: i32, isLeaf: boolean): i32 {
    const i = this.n;
    if (i >= toI32(this.type.length)) {
      if (i < 0 || i > 1073741815) {
        fault();
        return -1;
      }
      const c = i * 2 + 16;
      this.type = growI32(this.type, c);
      this.start = growI32(this.start, c);
      this.end = growI32(this.end, c);
      this.parent = growI32(this.parent, c);
      this.first = growI32(this.first, c);
      this.last = growI32(this.last, c);
      this.next = growI32(this.next, c);
      this.prev = growI32(this.prev, c);
      this.leaf = growI32(this.leaf, c);
    }
    const ty = this.type;
    const st = this.start;
    const en = this.end;
    const pa = this.parent;
    const fi = this.first;
    const la = this.last;
    const nx = this.next;
    const pr = this.prev;
    const lf = this.leaf;
    if (
      i < 0 ||
      i >= ty.length ||
      i >= st.length ||
      i >= en.length ||
      i >= pa.length ||
      i >= fi.length ||
      i >= la.length ||
      i >= nx.length ||
      i >= pr.length ||
      i >= lf.length
    ) {
      fault();
      return -1;
    }
    ty[i] = type;
    st[i] = start;
    en[i] = end;
    pa[i] = parent;
    fi[i] = -1;
    la[i] = -1;
    nx[i] = -1;
    pr[i] = -1;
    lf[i] = isLeaf ? 1 : 0;
    if (parent >= 0) {
      if (parent >= la.length || parent >= fi.length) {
        fault();
        return -1;
      }
      const l = la[parent];
      if (l < 0) {
        fi[parent] = i;
      } else if (l < nx.length) {
        nx[l] = i;
        pr[i] = l;
      } else {
        fault();
        return -1;
      }
      la[parent] = i;
    }
    this.n = i + 1;
    return i;
  }

  // Guarded reads of a node's fields. A node index out of range is a broken
  // tree (the old indexing panicked there): the file faults, and the read
  // answers a value that ends any walk over the tree.

  ty(i: i32): i32 {
    const a = this.type;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  st(i: i32): i32 {
    const a = this.start;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return 0;
  }

  en(i: i32): i32 {
    const a = this.end;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return 0;
  }

  par(i: i32): i32 {
    const a = this.parent;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  fst(i: i32): i32 {
    const a = this.first;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  lst(i: i32): i32 {
    const a = this.last;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  nxt(i: i32): i32 {
    const a = this.next;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  prv(i: i32): i32 {
    const a = this.prev;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  /** leaf[i]: 1 for a leaf (and after a fault, so no walk descends). */
  lf(i: i32): i32 {
    const a = this.leaf;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return 1;
  }

  setEnd(i: i32, v: i32): void {
    const a = this.end;
    if (i >= 0 && i < a.length) {
      a[i] = v;
    } else {
      fault();
    }
  }
}

/** xs[i] for a marker or lexeme index; one out of range faults and answers `none`. */
const kbAt = (xs: i32[], i: i32, none: i32): i32 => {
  if (i >= 0 && i < xs.length) {
    return xs[i];
  }
  fault();
  return none;
};

/** xs[i] = v for a marker index; one out of range faults. */
const kbPut = (xs: i32[], i: i32, v: i32): void => {
  if (i >= 0 && i < xs.length) {
    xs[i] = v;
  } else {
    fault();
  }
};

/** KParser.checkUnclosedBlockComment's test: whether the comment src[a, e) is closed (ends in star, slash). */
const kbClosedComment = (src: u8[], a: i32, e: i32): boolean => {
  if (a < 0 || e < 2 || e > src.length) {
    fault();
    return false;
  }
  return toI64(e) - toI64(a) > toI64(2) && toI32(src[e - 2]) === 42 && toI32(src[e - 1]) === 47;
};

export class KBuilder {
  lx: KLexemes;
  cur: i32 = 0; // the current lexeme (never whitespace or a comment)
  // lx.type[cur], or -1 at the end: kept with every write of `cur` and of the
  // current lexeme's type, so tt() reads one field.
  curType: i32 = -1;
  failed: boolean = false;

  // Productions: a doubly linked list of markers.
  nP: i32 = 0;
  pKind: i32[];
  pLex: i32[];
  pType: i32[];
  pBinder: i32[]; // start: left binder; done: right binder
  pOther: i32[]; // start: its done marker; done: its start marker
  pCollapse: i32[];
  pNext: i32[];
  pPrev: i32[];
  head: i32 = -1;
  tail: i32 = -1;

  // SemanticWhitespaceAwarePsiBuilderImpl's stacks.
  newlines: i32[];
  nNewlines: i32 = 0;
  joinComplex: i32[];
  nJoin: i32 = 0;

  tree: KTree;

  // What the parse read of the text that whitespace can change, in order,
  // so that its markers can serve a text that differs from it only in
  // whitespace and comments (reuse): an entry is five numbers of lg, a kind
  // (LOG_*), the current lexeme and three values. Beside it, the markers'
  // lexemes before balance moved them.
  lg: i32[];
  nLg: i32 = 0; // numbers of lg in use, five an entry
  preLex: i32[];
  built: boolean = false; // whether the markers are a finished parse of lx
  // snapshot(): the parsed text and its lexemes (types after the remaps).
  sTy: i32[];
  sSt: i32[];
  sEn: i32[];
  nS: i32 = 0;
  sSrc: Out;
  snapped: boolean = false;

  constructor(lx: KLexemes) {
    this.lx = lx;
    this.pKind = new Array<i32>(512);
    this.pLex = new Array<i32>(512);
    this.pType = new Array<i32>(512);
    this.pBinder = new Array<i32>(512);
    this.pOther = new Array<i32>(512);
    this.pCollapse = new Array<i32>(512);
    this.pNext = new Array<i32>(512);
    this.pPrev = new Array<i32>(512);
    this.newlines = new Array<i32>(64);
    this.joinComplex = new Array<i32>(64);
    this.tree = new KTree();
    this.lg = new Array<i32>(1280);
    this.preLex = new Array<i32>(512);
    this.sTy = new Array<i32>(512);
    this.sSt = new Array<i32>(512);
    this.sEn = new Array<i32>(512);
    this.sSrc = new Out(1 << 12);
  }

  reset(): void {
    this.setCur(0);
    this.failed = false;
    this.nLg = 0;
    this.built = false;
    this.snapped = false;
    this.nP = 0;
    this.head = -1;
    this.tail = -1;
    this.nNewlines = 0;
    this.nJoin = 0;
    this.pushNewlines(1);
    this.pushJoin(1);
    // The root marker is made before whitespace is skipped (PsiBuilderImpl.mark
    // skips only once the production list is not empty).
  }

  // ---- Lexer access ----------------------------------------------------------

  // The lexer's arrays hold at least `lx.count` lexemes, so a lexeme index
  // below the count is in range; one that is not faults.

  /** lx.type[i] for a lexeme index; -1 after a fault. */
  private lt(i: i32): i32 {
    const a = this.lx.type;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return -1;
  }

  /** lx.start[i] for a lexeme index. */
  private ls(i: i32): i32 {
    const a = this.lx.start;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return 0;
  }

  /** lx.end[i] for a lexeme index. */
  private le(i: i32): i32 {
    const a = this.lx.end;
    if (i >= 0 && i < a.length) {
      return a[i];
    }
    fault();
    return 0;
  }

  private skipWs(): void {
    if (!isWsOrComment(this.curType)) {
      return; // cur is a token, or past the end (-1)
    }
    const lx = this.lx;
    const ty = lx.type;
    const cnt = lx.count;
    let c = this.cur;
    while (c < cnt) {
      if (c < 0 || c >= ty.length) {
        fault();
        break;
      }
      if (!isWsOrComment(ty[c])) {
        break;
      }
      c++;
    }
    this.setCur(c);
  }

  /** Moves to lexeme c and caches its type. */
  private setCur(c: i32): void {
    this.cur = c;
    if (c < 0) {
      fault();
    }
    // Past the last lexeme is the end, -1; lt faults on an index the
    // lexer's arrays do not hold.
    this.curType = c < this.lx.count ? this.lt(c) : -1;
  }

  /** A truncated builder's end (TruncatedSemanticWhitespaceAwarePsiBuilder), -1 for none. */
  eofLimit: i32 = -1;

  eof(): boolean {
    const c = this.cur;
    if (c >= this.lx.count) {
      return true;
    }
    return this.eofLimit >= 0 && this.ls(c) >= this.eofLimit;
  }

  /** The raw type at the current lexeme (PsiBuilderImpl.getTokenType), or -1 at EOF. */
  rawTokenType(): i32 {
    const c = this.cur;
    return c < this.lx.count ? this.lt(c) : -1;
  }

  /** The raw lexeme type `steps` from the current one (whitespace included), or -1. */
  rawLookup(steps: i32): i32 {
    const r = this.rawAt(this.cur, steps);
    this.log(LOG_LOOKUP, this.cur, steps, r, 0);
    return r;
  }

  /**
   * rawLookup(steps) === t, logged as the test rather than the type, so a
   * text with other whitespace there passes reuse when the test answers the same.
   */
  rawIs(steps: i32, t: i32): boolean {
    const r = this.rawAt(this.cur, steps) === t;
    this.log(LOG_IS, this.cur, steps, t, r ? 1 : 0);
    return r;
  }

  /** isWsOrComment(rawLookup(-1)), logged as the test. */
  rawTriviaBefore(): boolean {
    const r = isWsOrComment(this.rawAt(this.cur, -1));
    this.log(LOG_TRIVIA, this.cur, r ? 1 : 0, 0, 0);
    return r;
  }

  /**
   * AbstractKotlinParsing.getLastToken: the type of the last lexeme before
   * the current one that is neither whitespace nor a comment, or -1. Which
   * whitespace lies between does not change it, so the log does not keep it.
   */
  lastTokenType(): i32 {
    const c = this.cur;
    if (c <= 0) {
      return -1;
    }
    for (let i = c - 1; i >= 0; i--) {
      const t = this.lt(i);
      if (!isWsOrComment(t)) {
        return t;
      }
    }
    return -1;
  }

  /** The type of lexeme c + steps, whitespace included, or -1 past either end. */
  private rawAt(c: i32, steps: i32): i32 {
    const i = toI64(c) + toI64(steps);
    if (i >= toI64(0) && i < toI64(this.lx.count)) {
      return this.lt(toI32(i));
    }
    return -1;
  }

  /** The start offset of the lexeme `steps` from the current one. */
  rawTokenTypeStart(steps: i32): i32 {
    const i = toI64(this.cur) + toI64(steps);
    if (i < toI64(0)) {
      return 0;
    }
    if (i >= toI64(this.lx.count)) {
      return this.lx.n;
    }
    return this.ls(toI32(i));
  }

  /**
   * The lexeme `steps` non-whitespace tokens ahead (PsiBuilderImpl.lookAhead);
   * one at or past `lx.count` is past the end, however far.
   */
  private aheadIndex(steps: i32): i32 {
    const lx = this.lx;
    const ty = lx.type;
    const cnt = lx.count;
    let i = this.cur;
    let k = steps;
    while (k > 0) {
      if (i >= cnt) {
        break;
      }
      i++;
      while (i < cnt) {
        if (i < 0 || i >= ty.length) {
          fault();
          return cnt;
        }
        if (!isWsOrComment(ty[i])) {
          break;
        }
        i++;
      }
      k--;
    }
    return i;
  }

  /** The type `steps` non-whitespace tokens ahead (PsiBuilderImpl.lookAhead), or -1. */
  private rawLookAhead(steps: i32): i32 {
    const i = this.aheadIndex(steps);
    return i < this.lx.count ? this.lt(i) : -1;
  }

  private joining(): boolean {
    const j = this.joinComplex;
    const k = this.nJoin;
    if (k > 0 && k <= j.length) {
      return j[k - 1] === 1;
    }
    fault();
    return false;
  }

  /** SemanticWhitespaceAwarePsiBuilderImpl.getTokenType: `?.`, `?:` and `!!` joined. */
  tt(): i32 {
    const t = this.curType;
    if (t !== T_QUEST && t !== T_EXCL && this.eofLimit < 0) {
      return t;
    }
    const c = this.cur;
    const lx = this.lx;
    if (c >= lx.count) {
      return -1;
    }
    if (this.eofLimit >= 0 && this.ls(c) >= this.eofLimit) {
      return -1;
    }
    const raw = this.lt(c);
    if ((raw !== T_QUEST && raw !== T_EXCL) || !this.joining()) {
      return raw;
    }
    return this.joined(raw, 1);
  }

  private joined(raw: i32, steps: i32): i32 {
    if (raw === T_QUEST) {
      if (this.rawIs(steps, T_DOT)) {
        return T_SAFE_ACCESS;
      }
      if (this.rawIs(steps, T_COLON)) {
        return T_ELVIS;
      }
    } else if (raw === T_EXCL) {
      if (this.rawIs(steps, T_EXCL)) {
        return T_EXCLEXCL;
      }
    }
    return raw;
  }

  /** lookAhead(steps) with joined complex tokens. */
  lookAhead(steps: i32): i32 {
    if (this.eofLimit >= 0) {
      // TruncatedSemanticWhitespaceAwarePsiBuilder.lookAhead: raw, and null past the end.
      if (this.eof()) {
        return -1;
      }
      const lx = this.lx;
      const i = this.aheadIndex(steps);
      const st = i < lx.count ? this.ls(i) : lx.n;
      if (st >= this.eofLimit) {
        return -1;
      }
      return i < lx.count ? this.lt(i) : -1;
    }
    if (!this.joining()) {
      return this.rawLookAhead(steps);
    }
    const t = this.tt();
    if (t === T_SAFE_ACCESS || t === T_ELVIS || t === T_EXCLEXCL) {
      if (steps >= 2147483647) {
        fault();
        return -1;
      }
      return this.rawLookAhead(steps + 1);
    }
    // getJoinedTokenType(super.lookAhead(steps), 2): the raw lookup is relative to the current token.
    const la = this.rawLookAhead(steps);
    if (la === T_QUEST || la === T_EXCL) {
      return this.joined(la, 2);
    }
    return la;
  }

  advanceLexer(): void {
    if (this.eof()) {
      return;
    }
    if (this.joining()) {
      const t = this.tt();
      if (t === T_SAFE_ACCESS || t === T_ELVIS || t === T_EXCLEXCL) {
        const m = this.mark();
        this.rawAdvance();
        this.rawAdvance();
        this.collapse(m, t);
        return;
      }
    }
    this.rawAdvance();
  }

  private rawAdvance(): void {
    const c = this.cur;
    if (c < this.lx.count) {
      this.setCur(c + 1);
    }
    this.skipWs();
  }

  remapCurrentToken(t: i32): void {
    const c = this.cur;
    if (c < this.lx.count) {
      this.log(LOG_REMAP, c, this.lt(c), t, 0);
      kbPut(this.lx.type, c, t);
      this.curType = t;
    }
  }

  tokenStart(): i32 {
    const c = this.cur;
    return c < this.lx.count ? this.ls(c) : this.lx.n;
  }

  tokenEnd(): i32 {
    const c = this.cur;
    return c < this.lx.count ? this.le(c) : this.lx.n;
  }

  /**
   * `ktSoftKeyword` of the current token's text, compared byte by byte so
   * no string is made: the soft keyword token, or -1.
   */
  softKeyword(): i32 {
    const c = this.cur;
    if (c >= this.lx.count) {
      return -1;
    }
    const len = toI64(this.le(c)) - toI64(this.ls(c));
    if (len === toI64(2)) {
      if (this.tokenIs("by")) {
        return T_BY_KEYWORD;
      }
    } else if (len === toI64(3)) {
      if (this.tokenIs("get")) {
        return T_GET_KEYWORD;
      }
      if (this.tokenIs("set")) {
        return T_SET_KEYWORD;
      }
      if (this.tokenIs("out")) {
        return T_OUT_KEYWORD;
      }
      if (this.tokenIs("all")) {
        return T_ALL_KEYWORD;
      }
    } else if (len === toI64(4)) {
      if (this.tokenIs("file")) {
        return T_FILE_KEYWORD;
      }
      if (this.tokenIs("init")) {
        return T_INIT_KEYWORD;
      }
      if (this.tokenIs("enum")) {
        return T_ENUM_KEYWORD;
      }
      if (this.tokenIs("open")) {
        return T_OPEN_KEYWORD;
      }
      if (this.tokenIs("data")) {
        return T_DATA_KEYWORD;
      }
    } else if (len === toI64(5)) {
      if (this.tokenIs("field")) {
        return T_FIELD_KEYWORD;
      }
      if (this.tokenIs("param")) {
        return T_PARAM_KEYWORD;
      }
      if (this.tokenIs("where")) {
        return T_WHERE_KEYWORD;
      }
      if (this.tokenIs("inner")) {
        return T_INNER_KEYWORD;
      }
      if (this.tokenIs("catch")) {
        return T_CATCH_KEYWORD;
      }
      if (this.tokenIs("final")) {
        return T_FINAL_KEYWORD;
      }
      if (this.tokenIs("value")) {
        return T_VALUE_KEYWORD;
      }
      if (this.tokenIs("infix")) {
        return T_INFIX_KEYWORD;
      }
      if (this.tokenIs("const")) {
        return T_CONST_KEYWORD;
      }
    } else if (len === toI64(6)) {
      if (this.tokenIs("import")) {
        return T_IMPORT_KEYWORD;
      }
      if (this.tokenIs("public")) {
        return T_PUBLIC_KEYWORD;
      }
      if (this.tokenIs("vararg")) {
        return T_VARARG_KEYWORD;
      }
      if (this.tokenIs("sealed")) {
        return T_SEALED_KEYWORD;
      }
      if (this.tokenIs("inline")) {
        return T_INLINE_KEYWORD;
      }
      if (this.tokenIs("expect")) {
        return T_EXPECT_KEYWORD;
      }
      if (this.tokenIs("actual")) {
        return T_ACTUAL_KEYWORD;
      }
    } else if (len === toI64(7)) {
      if (this.tokenIs("context")) {
        return T_CONTEXT_KEYWORD;
      }
      if (this.tokenIs("private")) {
        return T_PRIVATE_KEYWORD;
      }
      if (this.tokenIs("reified")) {
        return T_REIFIED_KEYWORD;
      }
      if (this.tokenIs("dynamic")) {
        return T_DYNAMIC_KEYWORD;
      }
      if (this.tokenIs("finally")) {
        return T_FINALLY_KEYWORD;
      }
      if (this.tokenIs("tailrec")) {
        return T_TAILREC_KEYWORD;
      }
      if (this.tokenIs("suspend")) {
        return T_SUSPEND_KEYWORD;
      }
    } else if (len === toI64(8)) {
      if (this.tokenIs("property")) {
        return T_PROPERTY_KEYWORD;
      }
      if (this.tokenIs("receiver")) {
        return T_RECEIVER_KEYWORD;
      }
      if (this.tokenIs("setparam")) {
        return T_SETPARAM_KEYWORD;
      }
      if (this.tokenIs("delegate")) {
        return T_DELEGATE_KEYWORD;
      }
      if (this.tokenIs("abstract")) {
        return T_ABSTRACT_KEYWORD;
      }
      if (this.tokenIs("contract")) {
        return T_CONTRACT_KEYWORD;
      }
      if (this.tokenIs("override")) {
        return T_OVERRIDE_KEYWORD;
      }
      if (this.tokenIs("internal")) {
        return T_INTERNAL_KEYWORD;
      }
      if (this.tokenIs("lateinit")) {
        return T_LATEINIT_KEYWORD;
      }
      if (this.tokenIs("noinline")) {
        return T_NOINLINE_KEYWORD;
      }
      if (this.tokenIs("external")) {
        return T_EXTERNAL_KEYWORD;
      }
      if (this.tokenIs("operator")) {
        return T_OPERATOR_KEYWORD;
      }
    } else if (len === toI64(9)) {
      if (this.tokenIs("protected")) {
        return T_PROTECTED_KEYWORD;
      }
      if (this.tokenIs("companion")) {
        return T_COMPANION_KEYWORD;
      }
    } else if (len === toI64(10)) {
      if (this.tokenIs("annotation")) {
        return T_ANNOTATION_KEYWORD;
      }
    } else if (len === toI64(11)) {
      if (this.tokenIs("constructor")) {
        return T_CONSTRUCTOR_KEYWORD;
      }
      if (this.tokenIs("crossinline")) {
        return T_CROSSINLINE_KEYWORD;
      }
    }
    return -1;
  }

  /** Whether the current token's text is `s`. */
  tokenIs(s: string): boolean {
    const c = this.cur;
    if (c >= this.lx.count) {
      return false;
    }
    const a = this.ls(c);
    const e = this.le(c);
    const k = toI32(s.length);
    if (toI64(e) - toI64(a) !== toI64(k)) {
      return false;
    }
    const src = this.lx.src;
    let j = a;
    for (let i = 0; i < k; i++) {
      if (j < 0 || j >= src.length) {
        fault();
        return false;
      }
      if (toI32(src[j]) !== s.charCodeAt(i)) {
        return false;
      }
      j++;
    }
    return true;
  }

  tokenText(): string {
    const c = this.cur;
    if (c >= this.lx.count) {
      return "";
    }
    return bytesText(this.lx.src, this.ls(c), this.le(c));
  }

  /** The current offset (getCurrentOffset). */
  currentOffset(): i32 {
    return this.tokenStart();
  }

  /** newlineBeforeCurrentToken. */
  newlineBefore(): boolean {
    const nl = this.newlines;
    const k = this.nNewlines;
    if (k <= 0 || k > nl.length) {
      fault();
      return false;
    }
    if (nl[k - 1] === 0) {
      return false;
    }
    if (this.eof()) {
      return true;
    }
    const c = this.cur;
    const r = this.newlineScan(c);
    this.log(LOG_NEWLINE, c, r ? 1 : 0, 0, 0);
    return r;
  }

  /** Appends an entry to the parse's log. */
  private log(kind: i32, c: i32, a: i32, b: i32, d: i32): void {
    const k = this.nLg;
    if (k < 0 || k > 1073741700) {
      fault();
      return;
    }
    if (k + 5 > toI32(this.lg.length)) {
      this.lg = growI32(this.lg, k * 2 + 80);
    }
    const lg = this.lg;
    const k1 = k + 1;
    const k2 = k + 2;
    const k3 = k + 3;
    const k4 = k + 4;
    if (k4 >= lg.length || k3 >= lg.length || k2 >= lg.length || k1 >= lg.length || k >= lg.length) {
      fault();
      return;
    }
    lg[k] = kind;
    lg[k1] = c;
    lg[k2] = a;
    lg[k3] = b;
    lg[k4] = d;
    this.nLg = k + 5;
  }

  /** Whether the whitespace and comments right before lexeme c hold a newline. */
  private newlineScan(c: i32): boolean {
    const src = this.lx.src;
    let i = c;
    while (i > 0) {
      i--;
      const t = this.lt(i);
      if (t === T_BLOCK_COMMENT || t === T_DOC_COMMENT || t === T_EOL_COMMENT || t === T_SHEBANG_COMMENT) {
        continue;
      }
      if (t !== T_WHITE_SPACE) {
        break;
      }
      const e = this.le(i);
      for (let j = this.ls(i); j < e; j++) {
        if (j < 0 || j >= src.length) {
          fault();
          return false;
        }
        if (toI32(src[j]) === 10) {
          return true;
        }
      }
    }
    return false;
  }

  private pushNewlines(v: i32): void {
    const k = this.nNewlines;
    if (k >= toI32(this.newlines.length)) {
      if (k < 0 || k > 1073741819) {
        fault();
        return;
      }
      this.newlines = growI32(this.newlines, k * 2 + 8);
    }
    const a = this.newlines;
    if (k < 0 || k >= a.length) {
      fault();
      return;
    }
    a[k] = v;
    this.nNewlines = k + 1;
  }

  disableNewlines(): void {
    this.pushNewlines(0);
  }

  enableNewlines(): void {
    this.pushNewlines(1);
  }

  restoreNewlinesState(): void {
    const k = this.nNewlines;
    if (k > 1) {
      this.nNewlines = k - 1;
    }
  }

  private pushJoin(v: i32): void {
    const k = this.nJoin;
    if (k >= toI32(this.joinComplex.length)) {
      if (k < 0 || k > 1073741819) {
        fault();
        return;
      }
      this.joinComplex = growI32(this.joinComplex, k * 2 + 8);
    }
    const a = this.joinComplex;
    if (k < 0 || k >= a.length) {
      fault();
      return;
    }
    a[k] = v;
    this.nJoin = k + 1;
  }

  enableJoiningComplexTokens(): void {
    this.pushJoin(1);
  }

  disableJoiningComplexTokens(): void {
    this.pushJoin(0);
  }

  restoreJoiningComplexTokensState(): void {
    const k = this.nJoin;
    if (k > 1) {
      this.nJoin = k - 1;
    }
  }

  // ---- Markers ---------------------------------------------------------------

  private newP(kind: i32, lex: i32): i32 {
    const i = this.nP;
    if (i >= toI32(this.pKind.length)) {
      if (i < 0 || i > 1073741815) {
        fault();
        return -1;
      }
      const c = i * 2 + 16;
      this.pKind = growI32(this.pKind, c);
      this.pLex = growI32(this.pLex, c);
      this.pType = growI32(this.pType, c);
      this.pBinder = growI32(this.pBinder, c);
      this.pOther = growI32(this.pOther, c);
      this.pCollapse = growI32(this.pCollapse, c);
      this.pNext = growI32(this.pNext, c);
      this.pPrev = growI32(this.pPrev, c);
    }
    const pk = this.pKind;
    const pl = this.pLex;
    const pt = this.pType;
    const pb = this.pBinder;
    const po = this.pOther;
    const pc = this.pCollapse;
    const pn = this.pNext;
    const pp = this.pPrev;
    if (
      i < 0 ||
      i >= pk.length ||
      i >= pl.length ||
      i >= pt.length ||
      i >= pb.length ||
      i >= po.length ||
      i >= pc.length ||
      i >= pn.length ||
      i >= pp.length
    ) {
      fault();
      return -1;
    }
    pk[i] = kind;
    pl[i] = lex;
    pt[i] = 0;
    pb[i] = B_DEFAULT;
    po[i] = -1;
    pc[i] = 0;
    pn[i] = -1;
    pp[i] = -1;
    this.nP = i + 1;
    return i;
  }

  /** Appends p, a marker newP just made (its next is -1), to the list. */
  private append(p: i32): void {
    kbPut(this.pPrev, p, this.tail);
    if (this.tail >= 0) {
      kbPut(this.pNext, this.tail, p);
    } else {
      this.head = p;
    }
    this.tail = p;
  }

  private insertBefore(p: i32, before: i32): void {
    const pr = kbAt(this.pPrev, before, -1);
    kbPut(this.pPrev, p, pr);
    kbPut(this.pNext, p, before);
    kbPut(this.pPrev, before, p);
    if (pr >= 0) {
      kbPut(this.pNext, pr, p);
    } else {
      this.head = p;
    }
  }

  private unlink(p: i32): void {
    const pr = kbAt(this.pPrev, p, -1);
    const nx = kbAt(this.pNext, p, -1);
    if (pr >= 0) {
      kbPut(this.pNext, pr, nx);
    } else {
      this.head = nx;
    }
    if (nx >= 0) {
      kbPut(this.pPrev, nx, pr);
    } else {
      this.tail = pr;
    }
  }

  mark(): i32 {
    if (this.head >= 0) {
      this.skipWs();
    }
    const m = this.newP(P_START, this.cur);
    this.append(m);
    if (this.head === m) {
      this.skipWs();
    }
    return m;
  }

  done(m: i32, type: i32): void {
    // processDone: an empty element of a left-bound type sticks to what precedes it.
    if (
      (type === N_CONSTRUCTOR_DELEGATION_CALL || type === N_CONSTRUCTOR_DELEGATION_REFERENCE) &&
      this.isEmptyRange(kbAt(this.pLex, m, 0), this.cur)
    ) {
      kbPut(this.pBinder, m, B_DO_NOT_BIND);
    }
    const d = this.newP(P_DONE, this.cur);
    kbPut(this.pType, m, type);
    kbPut(this.pType, d, type);
    kbPut(this.pOther, m, d);
    kbPut(this.pOther, d, m);
    this.append(d);
  }

  private isEmptyRange(a: i32, b: i32): boolean {
    for (let i = a; i < b; i++) {
      if (!isWsOrComment(this.lt(i))) {
        return false;
      }
    }
    return true;
  }

  collapse(m: i32, type: i32): void {
    this.done(m, type);
    kbPut(this.pCollapse, m, 1);
  }

  /** marker.error(message): an error element; the file does not parse. */
  errorMarker(m: i32): void {
    this.done(m, T_ERROR_ELEMENT);
  }

  /** builder.error(message): an empty error element here. */
  error(): void {
    const m = this.mark();
    this.done(m, T_ERROR_ELEMENT);
  }

  drop(m: i32): void {
    this.unlink(m);
  }

  rollbackTo(m: i32): void {
    this.setCur(kbAt(this.pLex, m, 0));
    // Remove m and everything after it.
    const pr = kbAt(this.pPrev, m, -1);
    if (pr >= 0) {
      kbPut(this.pNext, pr, -1);
    } else {
      this.head = -1;
    }
    this.tail = pr;
  }

  precede(m: i32): i32 {
    const p = this.newP(P_START, kbAt(this.pLex, m, 0));
    this.insertBefore(p, m);
    return p;
  }

  doneBefore(m: i32, type: i32, before: i32): void {
    const d = this.newP(P_DONE, kbAt(this.pLex, before, 0));
    kbPut(this.pType, m, type);
    kbPut(this.pType, d, type);
    kbPut(this.pOther, m, d);
    kbPut(this.pOther, d, m);
    this.insertBefore(d, before);
  }

  setBinders(m: i32, left: i32, right: i32): void {
    kbPut(this.pBinder, m, left);
    const d = kbAt(this.pOther, m, -1);
    if (d >= 0) {
      kbPut(this.pBinder, d, right);
    }
  }

  /** The lexeme index of a marker (for "has anything been parsed since"). */
  lexOf(m: i32): i32 {
    return kbAt(this.pLex, m, 0);
  }

  // ---- Whitespace balancing and the tree --------------------------------------

  /** WhitespacesAndCommentsBinder.getEdgePosition over lexemes [a, b). */
  private edge(binder: i32, a: i32, b: i32, isStart: boolean): i32 {
    if (a < 0 || b < 0) {
      // Lexeme indexes are never negative.
      fault();
      return 0;
    }
    const size = b - a;
    if (binder === B_DEFAULT) {
      return isStart ? size : 0;
    }
    if (size === 0) {
      return 0;
    }
    // The last offset into [a, b), for the scans from the back.
    let back = -1;
    if (size > 0) {
      back = size - 1;
    }
    if (binder === B_PRECEDING_DOC_COMMENTS || binder === B_PRECEDING_COMMENTS) {
      // a + i < b for every i below size, so the u32 sums are exact.
      for (let i = back; i >= 0; i--) {
        if (this.lt(toI32(toU32(a) + toU32(i))) === T_DOC_COMMENT) {
          return i;
        }
      }
      if (binder === B_PRECEDING_DOC_COMMENTS) {
        return size;
      }
      let result = size;
      for (let i = back; i >= 0; i--) {
        const j = toI32(toU32(a) + toU32(i));
        const t = this.lt(j);
        if (t === T_WHITE_SPACE) {
          if (this.lineBreaks(j) > 1) {
            break;
          }
        } else if (t === T_EOL_COMMENT || t === T_BLOCK_COMMENT || t === T_DOC_COMMENT || t === T_SHEBANG_COMMENT) {
          if (i === 0) {
            result = i;
          } else {
            const j1 = toI32(toU32(a) + toU32(i - 1));
            if (this.lt(j1) === T_WHITE_SPACE && this.lineBreaks(j1) > 0) {
              result = i;
            }
          }
        } else {
          break;
        }
      }
      return result;
    }
    if (binder === B_TRAILING_COMMENTS) {
      let result = 0;
      for (let i = 0; i < size; i++) {
        const j = toI32(toU32(a) + toU32(i));
        const t = this.lt(j);
        if (t === T_WHITE_SPACE) {
          if (this.lineBreaks(j) > 0) {
            break;
          }
        } else if (t === T_EOL_COMMENT || t === T_BLOCK_COMMENT) {
          result = i + 1;
        } else {
          break;
        }
      }
      return result;
    }
    if (binder === B_PRECEDING_ALL) {
      return 0;
    }
    if (binder === B_TRAILING_ALL) {
      return size;
    }
    if (binder === B_DO_NOT_BIND) {
      return 0;
    }
    if (binder === B_PRECEDING_ALL_COMMENTS) {
      return this.lt(a) === T_WHITE_SPACE ? 1 : 0;
    }
    if (binder === B_TRAILING_ALL_COMMENTS) {
      if (this.lt(b - 1) === T_WHITE_SPACE) {
        // b - a - 1, which with a and b non-negative fits.
        return toI32(toI64(size) - toI64(1));
      }
      return size;
    }
    if (binder === B_SHEBANG) {
      if (this.lt(a) === T_SHEBANG_COMMENT) {
        // a + 1 < b, so the u32 sum is exact.
        return size > 1 && this.lt(toI32(toU32(a) + toU32(1))) === T_WHITE_SPACE ? 2 : 1;
      }
      return 0;
    }
    return isStart ? size : 0;
  }

  private lineBreaks(i: i32): i32 {
    const src = this.lx.src;
    const e = this.le(i);
    let n = 0;
    for (let j = this.ls(i); j < e; j++) {
      if (j < 0 || j >= src.length) {
        fault();
        return 0;
      }
      if (toI32(src[j]) === 10) {
        // n counts bytes of src, so it is below its length.
        if (n >= src.length) {
          fault();
          return 0;
        }
        n++;
      }
    }
    return n;
  }

  /** PsiBuilderImpl.balanceWhiteSpaces. */
  private balance(): void {
    const lx = this.lx;
    let lastIndex = 0;
    let p = this.head;
    if (p < 0) {
      return;
    }
    let prev = p;
    p = kbAt(this.pNext, p, -1);
    while (p >= 0 && p !== this.tail) {
      const prevLex = kbAt(this.pLex, prev, 0);
      const lexP = kbAt(this.pLex, p, 0);
      let wsStart = lexP > lastIndex ? lexP : lastIndex;
      while (wsStart > prevLex && wsStart > 0 && isWsOrComment(this.lt(wsStart - 1))) {
        wsStart--;
      }
      let wsEnd = lexP;
      while (wsEnd < lx.count && isWsOrComment(this.lt(wsEnd))) {
        wsEnd++;
      }
      if (wsStart !== wsEnd) {
        const r = this.edge(kbAt(this.pBinder, p, 0), wsStart, wsEnd, kbAt(this.pKind, p, 0) === P_START);
        const at = toI64(wsStart) + toI64(r);
        if (at < toI64(-2147483648) || at > toI64(2147483647)) {
          fault();
          return;
        }
        kbPut(this.pLex, p, toI32(at));
      } else if (lexP < wsStart) {
        kbPut(this.pLex, p, wsStart);
      }
      lastIndex = kbAt(this.pLex, p, 0);
      prev = p;
      p = kbAt(this.pNext, p, -1);
    }
  }

  /** Builds the tree from the productions; answers the root. */
  build(): i32 {
    // Any error element left means the file does not parse.
    for (let q = this.head; q >= 0; q = kbAt(this.pNext, q, -1)) {
      if (kbAt(this.pType, q, 0) === T_ERROR_ELEMENT) {
        this.failed = true;
        return 0;
      }
    }
    this.savePreLex();
    this.balance();
    const tr = this.tree;
    const lx = this.lx;
    tr.reset();
    let lexI = 0;
    const stack: i32[] = [];
    let p = this.head;
    while (p >= 0) {
      const lex = kbAt(this.pLex, p, 0);
      let top = -1;
      const ns = stack.length;
      if (ns > 0) {
        top = stack[ns - 1];
      }
      // Leaves up to this marker.
      while (lexI < lex && top >= 0) {
        tr.add(this.lt(lexI), this.ls(lexI), this.le(lexI), top, true);
        lexI++;
      }
      if (kbAt(this.pKind, p, 0) === P_START) {
        if (kbAt(this.pCollapse, p, 0) === 1) {
          const d = kbAt(this.pOther, p, -1);
          const e = kbAt(this.pLex, d, 0);
          const a = lexI < lx.count ? this.ls(lexI) : lx.n;
          let b = a;
          if (e > lexI && e > 0) {
            b = this.le(e - 1);
          }
          tr.add(kbAt(this.pType, p, 0), a, b, top, true);
          lexI = e;
          // Skip to after the collapsed marker's done.
          p = kbAt(this.pNext, d, -1);
          continue;
        }
        const a = lexI < lx.count ? this.ls(lexI) : lx.n;
        const node = tr.add(kbAt(this.pType, p, 0), a, a, top, false);
        stack.push(node);
      } else {
        let node = -1;
        if (stack.length > 0) {
          node = stack.pop();
        } else {
          // A done marker with no start open: the old pop panicked here.
          fault();
          return 0;
        }
        let end = 0;
        if (lexI > 0) {
          end = this.le(lexI - 1);
        }
        const st = tr.st(node);
        tr.setEnd(node, end < st ? st : end);
        if (stack.length === 0) {
          // The root: take every remaining lexeme.
          while (lexI < lx.count) {
            tr.add(this.lt(lexI), this.ls(lexI), this.le(lexI), node, true);
            lexI++;
          }
          tr.setEnd(node, lx.n);
        }
      }
      p = kbAt(this.pNext, p, -1);
    }
    this.built = !this.failed;
    return 0;
  }

  /** Copies the markers' lexemes, before balance moves them, to preLex. */
  private savePreLex(): void {
    const n = this.nP;
    if (n > toI32(this.preLex.length)) {
      this.preLex = growI32(this.preLex, n);
    }
    const pl = this.pLex;
    const sv = this.preLex;
    for (let i = 0; i < n && i < pl.length && i < sv.length; i++) {
      sv[i] = pl[i];
    }
  }

  /**
   * Keeps the parsed text src[0, n) and its lexemes, for reuse() to compare
   * the next text with. Only a finished parse of lx is kept.
   */
  snapshot(src: u8[], n: i32): void {
    this.snapped = false;
    if (!this.built) {
      return;
    }
    const lx = this.lx;
    const cnt = lx.count;
    if (cnt > toI32(this.sTy.length)) {
      this.sTy = growI32(this.sTy, cnt);
      this.sSt = growI32(this.sSt, cnt);
      this.sEn = growI32(this.sEn, cnt);
    }
    const ty = lx.type;
    const st = lx.start;
    const en = lx.end;
    const a = this.sTy;
    const b = this.sSt;
    const c = this.sEn;
    for (let i = 0; i < cnt; i++) {
      if (i >= ty.length || i >= st.length || i >= en.length || i >= a.length || i >= b.length || i >= c.length) {
        fault();
        return;
      }
      a[i] = ty[i];
      b[i] = st[i];
      c[i] = en[i];
    }
    this.nS = cnt;
    this.sSrc.n = 0;
    this.sSrc.range(src, 0, n);
    this.snapped = true;
  }

  /**
   * Whether the parse of the snapshot text holds for the text lx now holds,
   * so build() can make its tree without parsing it. The parser reads the
   * text through the types of the lexemes that are not whitespace (lookAhead
   * skips whitespace), their text (tokenIs, softKeyword) but for comments,
   * of which only whether the last is closed counts, offsets it only
   * compares (which keep their order when whitespace changes, no lexeme
   * being empty), and the raw lookups and newline scans of the log. So when
   * the texts' other lexemes match one for one and every logged read
   * answers as it did at the matching lexeme, the parser makes the same
   * decisions and the same markers. Then lx gets the parse's remaps, and the
   * markers their matching lexemes from before balance, which build() binds
   * again over this text.
   */
  reuse(): boolean {
    if (!this.snapped) {
      return false;
    }
    this.snapped = false;
    const lx = this.lx;
    const cnt = lx.count;
    const ns = this.nS;
    if (ns < 0 || ns > 1073741823) {
      fault();
      return false;
    }
    const ty = lx.type;
    const st = lx.start;
    const en = lx.end;
    const src = lx.src;
    const sTy = this.sTy;
    const sSt = this.sSt;
    const sEn = this.sEn;
    const sSrc = this.sSrc.buf;
    // The snapshot's types are after the remaps: undo them, last first.
    const lg = this.lg;
    const nLg = this.nLg;
    for (let q = nLg; q >= 5; q -= 5) {
      const q1 = q - 5;
      if (kbAt(lg, q1, 0) === LOG_REMAP) {
        kbPut(sTy, kbAt(lg, q1 + 1, -1), kbAt(lg, q1 + 2, 0));
      }
    }
    // map[k]: the lexeme of this text that lexeme k of the snapshot's
    // matches; -1 for whitespace, but at 0, where the root marker starts.
    if (ns + 1 > toI32(this.map.length)) {
      this.map = growI32(this.map, ns + 1);
    }
    const map = this.map;
    // The root marker, and the empty ones made before the first token, sit
    // at lexeme 0 of either text: only where both texts start alike (with
    // whitespace or without, nothing or something) is that the same place.
    const ws0 = cnt > 0 && kbAt(ty, 0, -1) === T_WHITE_SPACE;
    const sWs0 = ns > 0 && kbAt(sTy, 0, -1) === T_WHITE_SPACE;
    if (ws0 !== sWs0 || (cnt === 0) !== (ns === 0)) {
      return false;
    }
    let j = 0;
    for (let k = 0; k < ns; k++) {
      if (k >= sTy.length || k >= sSt.length || k >= sEn.length || k >= map.length) {
        fault();
        return false;
      }
      const t = sTy[k];
      if (t === T_WHITE_SPACE) {
        map[k] = k === 0 ? 0 : -1;
        continue;
      }
      while (j < cnt && j < ty.length && ty[j] === T_WHITE_SPACE) {
        j++;
      }
      if (j >= cnt || j >= ty.length || j >= st.length || j >= en.length || ty[j] !== t) {
        return false;
      }
      const a = st[j];
      const e = en[j];
      const sa = sSt[k];
      const se = sEn[k];
      if (a < 0 || sa < 0 || e <= a || se <= sa) {
        // An empty lexeme: offsets might not keep their order.
        return false;
      }
      if (t === T_EOL_COMMENT) {
        // Its text is not read.
      } else if (t === T_BLOCK_COMMENT || t === T_DOC_COMMENT) {
        if (kbClosedComment(src, a, e) !== kbClosedComment(sSrc, sa, se)) {
          return false;
        }
      } else {
        if (toI64(e) - toI64(a) !== toI64(se) - toI64(sa)) {
          return false;
        }
        let i = a;
        let i2 = sa;
        while (i < e) {
          if (i >= src.length || i2 < 0 || i2 >= sSrc.length) {
            fault();
            return false;
          }
          if (src[i] !== sSrc[i2]) {
            return false;
          }
          i++;
          i2++;
        }
      }
      map[k] = j;
      j++;
    }
    while (j < cnt && j < ty.length && ty[j] === T_WHITE_SPACE) {
      j++;
    }
    if (j !== cnt || ns >= map.length) {
      return false;
    }
    map[ns] = cnt;
    // Replay the log at the matching lexemes, remaps included, in order.
    for (let q = 0; q < nLg && q < 1073741800; q += 5) {
      const c = this.mapped(kbAt(lg, q + 1, -1));
      if (c < 0) {
        return false;
      }
      const kind = kbAt(lg, q, 0);
      const a = kbAt(lg, q + 2, 0);
      const b = kbAt(lg, q + 3, 0);
      if (kind === LOG_NEWLINE) {
        if (this.newlineScan(c) !== (a === 1)) {
          return false;
        }
      } else if (kind === LOG_LOOKUP) {
        if (this.rawAt(c, a) !== b) {
          return false;
        }
      } else if (kind === LOG_IS) {
        if ((this.rawAt(c, a) === b) !== (kbAt(lg, q + 4, 0) === 1)) {
          return false;
        }
      } else if (kind === LOG_TRIVIA) {
        if (isWsOrComment(this.rawAt(c, -1)) !== (a === 1)) {
          return false;
        }
      } else if (kind === LOG_REMAP) {
        if (c >= cnt || this.lt(c) !== a) {
          return false;
        }
        kbPut(ty, c, b);
      } else {
        fault();
        return false;
      }
    }
    const n = this.nP;
    const pl = this.pLex;
    const sv = this.preLex;
    for (let i = 0; i < n; i++) {
      if (i >= pl.length || i >= sv.length) {
        fault();
        return false;
      }
      const m = this.mapped(sv[i]);
      if (m < 0) {
        return false;
      }
      pl[i] = m;
    }
    // The log now speaks of this text's lexemes, for the next snapshot.
    for (let q = 0; q < nLg && q < 1073741800; q += 5) {
      kbPut(lg, q + 1, this.mapped(kbAt(lg, q + 1, -1)));
    }
    return true;
  }

  map: i32[] = [];

  /** map[k] for a snapshot lexeme k (or its count), -1 when out of range. */
  private mapped(k: i32): i32 {
    const map = this.map;
    if (k >= 0 && k <= this.nS && k < map.length) {
      return map[k];
    }
    return -1;
  }
}
