// The Rust lexer: rustc_lexer's tokens, glued into rustc_ast's compound
// punctuation the way rustc_parse's lexer does, kept as parallel arrays of
// kinds and byte spans. Whitespace and ordinary comments are dropped (rustfmt
// reads them back from the source text); doc comments are kept as tokens,
// since rustc turns them into attributes.
//
// Ported from rustc_lexer and rustc_parse (MIT OR Apache-2.0, Copyright The
// Rust Project Developers), for rustfmt 1.10.0 (MIT OR Apache-2.0, Copyright
// The Rust Project Developers).

import { add32, growI32, newI32s, newU8s, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { LM_BSTR, LM_BYTE, LM_CHAR, LM_CSTR, LM_RBSTR, LM_RCSTR, LM_RSTR, LM_STR, rsLitContentOk } from "./litcheck";
import { RS_UIDENT_NRUNS, RS_UIDENT_RUNS } from "./uident_table";

export const T_EOF: i32 = 0;
export const T_IDENT: i32 = 1;
export const T_LIFETIME: i32 = 2;
export const T_INT: i32 = 3;
export const T_FLOAT: i32 = 4;
export const T_CHAR: i32 = 5;
export const T_BYTE: i32 = 6;
export const T_STR: i32 = 7;
export const T_BSTR: i32 = 8;
export const T_CSTR: i32 = 9;
export const T_RSTR: i32 = 10;
export const T_RBSTR: i32 = 11;
export const T_RCSTR: i32 = 12;
export const T_DOC_LINE_OUTER: i32 = 13;
export const T_DOC_LINE_INNER: i32 = 14;
export const T_DOC_BLOCK_OUTER: i32 = 15;
export const T_DOC_BLOCK_INNER: i32 = 16;
export const T_SEMI: i32 = 20;
export const T_COMMA: i32 = 21;
export const T_DOT: i32 = 22;
export const T_DOTDOT: i32 = 23;
export const T_DOTDOTDOT: i32 = 24;
export const T_DOTDOTEQ: i32 = 25;
export const T_LPAREN: i32 = 26;
export const T_RPAREN: i32 = 27;
export const T_LBRACE: i32 = 28;
export const T_RBRACE: i32 = 29;
export const T_LBRACKET: i32 = 30;
export const T_RBRACKET: i32 = 31;
export const T_AT: i32 = 32;
export const T_POUND: i32 = 33;
export const T_TILDE: i32 = 34;
export const T_QUESTION: i32 = 35;
export const T_COLON: i32 = 36;
export const T_COLONCOLON: i32 = 37;
export const T_DOLLAR: i32 = 38;
export const T_EQ: i32 = 39;
export const T_EQEQ: i32 = 40;
export const T_NE: i32 = 41;
export const T_NOT: i32 = 42;
export const T_LT: i32 = 43;
export const T_LE: i32 = 44;
export const T_SHL: i32 = 45;
export const T_SHLEQ: i32 = 46;
export const T_GT: i32 = 47;
export const T_GE: i32 = 48;
export const T_SHR: i32 = 49;
export const T_SHREQ: i32 = 50;
export const T_MINUS: i32 = 51;
export const T_MINUSEQ: i32 = 52;
export const T_RARROW: i32 = 53;
export const T_FATARROW: i32 = 54;
export const T_AND: i32 = 55;
export const T_ANDAND: i32 = 56;
export const T_ANDEQ: i32 = 57;
export const T_OR: i32 = 58;
export const T_OROR: i32 = 59;
export const T_OREQ: i32 = 60;
export const T_PLUS: i32 = 61;
export const T_PLUSEQ: i32 = 62;
export const T_STAR: i32 = 63;
export const T_STAREQ: i32 = 64;
export const T_SLASH: i32 = 65;
export const T_SLASHEQ: i32 = 66;
export const T_CARET: i32 = 67;
export const T_CARETEQ: i32 = 68;
export const T_PERCENT: i32 = 69;
export const T_PERCENTEQ: i32 = 70;
export const T_UNKNOWN: i32 = 71;

// Keyword ids of identifier tokens (0: not a keyword, or a raw identifier).
export const KW_AS: i32 = 1;
export const KW_ASYNC: i32 = 2;
export const KW_AWAIT: i32 = 3;
export const KW_BREAK: i32 = 4;
export const KW_CONST: i32 = 5;
export const KW_CONTINUE: i32 = 6;
export const KW_CRATE: i32 = 7;
export const KW_DYN: i32 = 8;
export const KW_ELSE: i32 = 9;
export const KW_ENUM: i32 = 10;
export const KW_EXTERN: i32 = 11;
export const KW_FALSE: i32 = 12;
export const KW_FN: i32 = 13;
export const KW_FOR: i32 = 14;
export const KW_IF: i32 = 15;
export const KW_IMPL: i32 = 16;
export const KW_IN: i32 = 17;
export const KW_LET: i32 = 18;
export const KW_LOOP: i32 = 19;
export const KW_MATCH: i32 = 20;
export const KW_MOD: i32 = 21;
export const KW_MOVE: i32 = 22;
export const KW_MUT: i32 = 23;
export const KW_PUB: i32 = 24;
export const KW_REF: i32 = 25;
export const KW_RETURN: i32 = 26;
export const KW_SELF: i32 = 27;
export const KW_SELF_TY: i32 = 28;
export const KW_STATIC: i32 = 29;
export const KW_STRUCT: i32 = 30;
export const KW_SUPER: i32 = 31;
export const KW_TRAIT: i32 = 32;
export const KW_TRUE: i32 = 33;
export const KW_TYPE: i32 = 34;
export const KW_UNSAFE: i32 = 35;
export const KW_USE: i32 = 36;
export const KW_WHERE: i32 = 37;
export const KW_WHILE: i32 = 38;
export const KW_YIELD: i32 = 39;
export const KW_UNDERSCORE: i32 = 40;
// Reserved words: never identifiers.
export const KW_ABSTRACT: i32 = 41;
export const KW_BECOME: i32 = 42;
export const KW_BOX: i32 = 43;
export const KW_DO: i32 = 44;
export const KW_FINAL: i32 = 45;
export const KW_MACRO: i32 = 46;
export const KW_OVERRIDE: i32 = 47;
export const KW_PRIV: i32 = 48;
export const KW_TYPEOF: i32 = 49;
export const KW_UNSIZED: i32 = 50;
export const KW_VIRTUAL: i32 = 51;
export const KW_TRY: i32 = 52;
// `gen`, reserved from edition 2024 (KW_GEN before it).
export const KW_GEN_2024: i32 = 53;
// Weak keywords: identifiers that some positions read as keywords.
export const KW_UNION: i32 = 60;
export const KW_DEFAULT: i32 = 61;
export const KW_MACRO_RULES: i32 = 62;
export const KW_AUTO: i32 = 63;
export const KW_RAW: i32 = 64;
export const KW_SAFE: i32 = 65;
export const KW_STATIC_LT: i32 = 66; // the lifetime 'static
export const KW_UNDERSCORE_LT: i32 = 67; // the lifetime '_
export const KW_GEN: i32 = 68;
// A lifetime named by a reserved word other than `_` and `static` ('fn):
// expect_lifetime rejects it, and eat_label rejects it and the two others.
export const KW_RESERVED_LT: i32 = 69;
// `reuse`, a contextual keyword (fn delegation).
export const KW_REUSE: i32 = 70;
// `yeet` (in `do yeet`) and `bikeshed` (in `try bikeshed Ty {}`), contextual.
export const KW_YEET: i32 = 71;
export const KW_BIKESHED: i32 = 72;
// `pin` before `mut` or `const` (parse_pin_and_mut), contextual.
export const KW_PIN: i32 = 73;
// `contract_requires` and `contract_ensures` after a fn's decl (parse_contract).
export const KW_CONTRACT_REQUIRES: i32 = 74;
export const KW_CONTRACT_ENSURES: i32 = 75;

/** Whether keyword id `k` is a strict or reserved keyword (never a plain identifier). */
export const rsIsReserved = (k: i32): boolean => k > 0 && k < 60;

// The identifier runs decoded on first use (uident_table.ts).
const rsIdStarts = new Int32Array(RS_UIDENT_NRUNS);
const rsIdBits = new Int32Array(RS_UIDENT_NRUNS);
const rsIdDecoded = new Int32Array(1);

/** The classes of code point `cp`: 1 XID_Start, 2 XID_Continue, 4 emoji (`is_emoji_char`), 8 a confusable of UNICODE_ARRAY. */
const rsXidBitsIn = (starts: Int32Array, bits: Int32Array, decoded: Int32Array, cp: i32): i32 => {
  if (decoded.length > 0 && decoded[0] === 0) {
    // Seven hex digits a run: six of its start, one of its classes.
    const runs = RS_UIDENT_RUNS;
    let m = 0;
    for (let k = 0; k < starts.length && k < bits.length; k++) {
      let v = 0;
      for (let j = 0; j < 6 && m < runs.length; j++) {
        const c = runs.charCodeAt(m) & 0xff;
        v = (v << 4) | (c <= 57 ? c - 48 : c - 87);
        m++;
      }
      // The table holds seven digits for each run.
      if (m >= runs.length) {
        fault();
        return 0;
      }
      starts[k] = v;
      const c = runs.charCodeAt(m) & 0xff;
      bits[k] = c <= 57 ? c - 48 : c - 87;
      m++;
    }
    decoded[0] = 1;
  }
  let lo = 0;
  let hi = starts.length - 1;
  while (lo >= 0 && lo < hi && hi < starts.length) {
    // Both ends are below the table's length, so the sum is exact in u32.
    const mid = toI32((toU32(lo) + toU32(hi) + 1) >> 1);
    if (mid < 0 || mid >= starts.length) {
      fault();
      return 0;
    }
    if (starts[mid] <= cp) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo >= 0 && lo < bits.length) {
    return bits[lo];
  }
  fault();
  return 0;
};

const rsXidBits = (cp: i32): i32 => rsXidBitsIn(rsIdStarts, rsIdBits, rsIdDecoded, cp);

/** The byte length of the UTF-8 char at `src[i]` (1 for a stray byte). */
const rsCharLenAt = (src: u8[], n: i32, i: i32): i32 => {
  // Every caller has `i < n`, and the source is `src[0, n)`.
  if (i < 0 || i >= n || i >= src.length) {
    fault();
    return 1;
  }
  const b = toI32(src[i]);
  // The bytes left from `i`: at least 1, since `i < n`.
  const rest = n - i;
  if (b >= 0xf0) {
    return rest >= 4 ? 4 : 1;
  }
  if (b >= 0xe0) {
    return rest >= 3 ? 3 : 1;
  }
  if (b >= 0xc0) {
    return rest >= 2 ? 2 : 1;
  }
  return 1;
};

/** The classes (rsXidBits) of the non-ASCII char at `src[i]`, 0 for a stray byte. */
const rsCharBitsAt = (src: u8[], n: i32, i: i32): i32 => {
  const k = rsCharLenAt(src, n, i);
  if (k === 1) {
    return 0;
  }
  // k > 1 means `i + k <= n`, a char's length is below 5, and the source is `src[0, n)`.
  if (i < 0 || i >= n || k > 4 || n > src.length) {
    fault();
    return 0;
  }
  const c = toI32(src[i]);
  let cp = c & (k === 4 ? 7 : k === 3 ? 15 : 31);
  const e = i + k;
  for (let p = i + 1; p < e && p < n; p++) {
    cp = (cp << 6) | (toI32(src[p]) & 63);
  }
  return rsXidBits(cp);
};

/**
 * The byte length of the char at `src[i]` if it is an identifier char
 * (rustc_lexer is_id_start, XID_Start or `_`; with `start` false,
 * is_id_continue, XID_Continue), else 0.
 */
const rsIdCharLen = (src: u8[], n: i32, i: i32, start: boolean): i32 => {
  if (i >= n) {
    return 0;
  }
  if (i < 0 || i >= src.length) {
    fault();
    return 0;
  }
  const c = toI32(src[i]);
  if (c < 128) {
    const ok = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || (!start && c >= 48 && c <= 57);
    return ok ? 1 : 0;
  }
  return (rsCharBitsAt(src, n, i) & (start ? 1 : 2)) !== 0 ? rsCharLenAt(src, n, i) : 0;
};

/** Whether `src[i]` starts a non-ASCII emoji char (`!c.is_ascii() && c.is_emoji_char()`). */
const rsIsEmojiAt = (src: u8[], n: i32, i: i32): boolean => {
  if (i >= n) {
    return false;
  }
  if (i < 0 || i >= src.length) {
    fault();
    return false;
  }
  return toI32(src[i]) >= 128 && (rsCharBitsAt(src, n, i) & 4) !== 0;
};

/**
 * rustc_lexer's invalid_ident from `i`: eats identifier chars, emoji and
 * zero width joiners. rustc_parse takes the result as an identifier (the
 * emoji are reported after parsing, which rustfmt does not run).
 */
const eatInvalidIdent = (src: u8[], n: i32, i0: i32): i32 => {
  let i = i0;
  // The source is `src[0, n)`, and lengths stay below 2^30.
  if (n > src.length || n > 1073741823) {
    fault();
    return i0;
  }
  for (;;) {
    let k = rsIdCharLen(src, n, i, false);
    if (k === 0 && rsIsEmojiAt(src, n, i)) {
      k = rsCharLenAt(src, n, i);
    }
    if (k === 0 && i >= 0 && i < n && i + 2 < n && i + 2 < src.length) {
      if (toI32(src[i]) === 0xe2 && toI32(src[i + 1]) === 0x80 && toI32(src[i + 2]) === 0x8d) {
        k = 3; // U+200D
      }
    }
    if (k === 0) {
      return i;
    }
    // A char's length is below 5, and it ends by `n`.
    if (k < 0 || k > 4 || i >= n) {
      fault();
      return i;
    }
    i += k;
  }
};

export const rsIsIdStartAt = (src: u8[], n: i32, i: i32): boolean => rsIdCharLen(src, n, i, true) > 0;

/** The byte length of a non-ASCII Pattern_White_Space char at `src[i]` (U+0085, U+200E, U+200F, U+2028, U+2029), else 0. */
const rsUnicodeWsLen = (src: u8[], n: i32, i: i32): i32 => {
  // The caller has `i < n`, and the source is `src[0, n)`.
  if (i < 0 || i >= n || n > src.length) {
    fault();
    return 0;
  }
  const c = toI32(src[i]);
  if (c === 0xc2 && i + 1 < n && toI32(src[i + 1]) === 0x85) {
    return 2;
  }
  if (c === 0xe2 && i + 2 < n && toI32(src[i + 1]) === 0x80) {
    const e = toI32(src[i + 2]);
    if (e === 0x8e || e === 0x8f || e === 0xa8 || e === 0xa9) {
      return 3;
    }
  }
  return 0;
};

export const rsIsWs = (c: i32): boolean => c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12;

/** The keyword id of the identifier `src[a, b)`. */
export const rsKeywordOf = (src: u8[], a: i32, b: i32): i32 => {
  // `src[a, b)` is a token's span.
  if (a < 0 || b < a || b > src.length) {
    fault();
    return 0;
  }
  if (a >= src.length) {
    return 0; // empty, at the end
  }
  const n = toI32(toU32(b) - toU32(a)); // exact: b >= a >= 0
  if (n < 2 || n > 17) {
    if (n === 1 && toI32(src[a]) === 95) {
      return KW_UNDERSCORE;
    }
    return 0;
  }
  const c0 = toI32(src[a]);
  const c1 = a + 1 < b ? toI32(src[a + 1]) : 0;
  if (n === 2) {
    if (c0 === 97 && c1 === 115) return KW_AS;
    if (c0 === 100 && c1 === 111) return KW_DO;
    if (c0 === 102 && c1 === 110) return KW_FN;
    if (c0 === 105 && c1 === 102) return KW_IF;
    if (c0 === 105 && c1 === 110) return KW_IN;
    return 0;
  }
  if (c0 === 97) {
    if (rsEq(src, a, b, "async")) return KW_ASYNC;
    if (rsEq(src, a, b, "await")) return KW_AWAIT;
    if (rsEq(src, a, b, "abstract")) return KW_ABSTRACT;
    if (rsEq(src, a, b, "auto")) return KW_AUTO;
    return 0;
  }
  if (c0 === 98) {
    if (rsEq(src, a, b, "break")) return KW_BREAK;
    if (rsEq(src, a, b, "become")) return KW_BECOME;
    if (rsEq(src, a, b, "box")) return KW_BOX;
    if (rsEq(src, a, b, "bikeshed")) return KW_BIKESHED;
    return 0;
  }
  if (c0 === 99) {
    if (rsEq(src, a, b, "const")) return KW_CONST;
    if (rsEq(src, a, b, "continue")) return KW_CONTINUE;
    if (rsEq(src, a, b, "contract_requires")) return KW_CONTRACT_REQUIRES;
    if (rsEq(src, a, b, "contract_ensures")) return KW_CONTRACT_ENSURES;
    if (rsEq(src, a, b, "crate")) return KW_CRATE;
    return 0;
  }
  if (c0 === 100) {
    if (rsEq(src, a, b, "dyn")) return KW_DYN;
    if (rsEq(src, a, b, "default")) return KW_DEFAULT;
    return 0;
  }
  if (c0 === 101) {
    if (rsEq(src, a, b, "else")) return KW_ELSE;
    if (rsEq(src, a, b, "enum")) return KW_ENUM;
    if (rsEq(src, a, b, "extern")) return KW_EXTERN;
    return 0;
  }
  if (c0 === 102) {
    if (rsEq(src, a, b, "false")) return KW_FALSE;
    if (rsEq(src, a, b, "for")) return KW_FOR;
    if (rsEq(src, a, b, "final")) return KW_FINAL;
    return 0;
  }
  if (c0 === 105) {
    if (rsEq(src, a, b, "impl")) return KW_IMPL;
    return 0;
  }
  if (c0 === 108) {
    if (rsEq(src, a, b, "let")) return KW_LET;
    if (rsEq(src, a, b, "loop")) return KW_LOOP;
    return 0;
  }
  if (c0 === 109) {
    if (rsEq(src, a, b, "match")) return KW_MATCH;
    if (rsEq(src, a, b, "mod")) return KW_MOD;
    if (rsEq(src, a, b, "move")) return KW_MOVE;
    if (rsEq(src, a, b, "mut")) return KW_MUT;
    if (rsEq(src, a, b, "macro")) return KW_MACRO;
    if (rsEq(src, a, b, "macro_rules")) return KW_MACRO_RULES;
    return 0;
  }
  if (c0 === 112) {
    if (rsEq(src, a, b, "pub")) return KW_PUB;
    if (rsEq(src, a, b, "priv")) return KW_PRIV;
    if (rsEq(src, a, b, "pin")) return KW_PIN;
    return 0;
  }
  if (c0 === 114) {
    if (rsEq(src, a, b, "ref")) return KW_REF;
    if (rsEq(src, a, b, "return")) return KW_RETURN;
    if (rsEq(src, a, b, "raw")) return KW_RAW;
    if (rsEq(src, a, b, "reuse")) return KW_REUSE;
    return 0;
  }
  if (c0 === 115) {
    if (rsEq(src, a, b, "self")) return KW_SELF;
    if (rsEq(src, a, b, "static")) return KW_STATIC;
    if (rsEq(src, a, b, "struct")) return KW_STRUCT;
    if (rsEq(src, a, b, "super")) return KW_SUPER;
    if (rsEq(src, a, b, "safe")) return KW_SAFE;
    return 0;
  }
  if (c0 === 83) {
    if (rsEq(src, a, b, "Self")) return KW_SELF_TY;
    return 0;
  }
  if (c0 === 116) {
    if (rsEq(src, a, b, "trait")) return KW_TRAIT;
    if (rsEq(src, a, b, "true")) return KW_TRUE;
    if (rsEq(src, a, b, "type")) return KW_TYPE;
    if (rsEq(src, a, b, "typeof")) return KW_TYPEOF;
    if (rsEq(src, a, b, "try")) return KW_TRY;
    return 0;
  }
  if (c0 === 117) {
    if (rsEq(src, a, b, "unsafe")) return KW_UNSAFE;
    if (rsEq(src, a, b, "use")) return KW_USE;
    if (rsEq(src, a, b, "unsized")) return KW_UNSIZED;
    if (rsEq(src, a, b, "union")) return KW_UNION;
    return 0;
  }
  if (c0 === 119) {
    if (rsEq(src, a, b, "where")) return KW_WHERE;
    if (rsEq(src, a, b, "while")) return KW_WHILE;
    return 0;
  }
  if (c0 === 121) {
    if (rsEq(src, a, b, "yield")) return KW_YIELD;
    if (rsEq(src, a, b, "yeet")) return KW_YEET;
    return 0;
  }
  if (c0 === 111) {
    if (rsEq(src, a, b, "override")) return KW_OVERRIDE;
    return 0;
  }
  if (c0 === 118) {
    if (rsEq(src, a, b, "virtual")) return KW_VIRTUAL;
    return 0;
  }
  if (c0 === 103) {
    if (rsEq(src, a, b, "gen")) return KW_GEN;
    return 0;
  }
  return 0;
};

/** Whether `src[a, b)` is the string `s`. */
export const rsEq = (src: u8[], a: i32, b: i32, s: string): boolean => {
  const n = toI32(s.length);
  // `src[a, b)` is a token's span.
  if (a < 0 || b < a || b > src.length) {
    fault();
    return false;
  }
  if (toI32(toU32(b) - toU32(a)) !== n) {
    return false;
  }
  let i = 0;
  for (let j = a; j < b && i < n; j++) {
    if (toI32(src[j]) !== s.charCodeAt(i)) {
      return false;
    }
    i++;
  }
  return true;
};

/** `n` zeroes: one allocation below 2^16 (a `u16` length is proven), else newI32s. */
export const rsZeroI32s = (n: i32): i32[] => {
  if (n >= 0 && n <= 65535) {
    return new Array<i32>(toU16(n));
  }
  return newI32s(n);
};

/** `n` zero bytes, as rsZeroI32s. */
export const rsZeroU8s = (n: i32): u8[] => {
  if (n >= 0 && n <= 65535) {
    return new Array<u8>(toU16(n));
  }
  return newU8s(n);
};

export class RsTokens {
  src: u8[];
  n: i32 = 0; // source length
  nt: i32 = 0;
  kind: i32[];
  lo: i32[];
  hi: i32[];
  kw: i32[];
  // Index of the matching delimiter for ( [ { and ) ] }, else -1.
  match: i32[];
  // Byte offset where a literal's suffix starts (hi when it has none).
  suf: i32[];
  failed: boolean = false;
  // The end of a shebang line (0 when there is none).
  shebang: i32 = 0;
  // The edition the source is lexed and parsed at.
  edition: i32;

  constructor(src: u8[], n: i32, edition: i32) {
    this.src = src;
    this.n = n;
    this.edition = edition;
    const c = n / 3 + 16;
    this.kind = rsZeroI32s(c);
    this.lo = rsZeroI32s(c);
    this.hi = rsZeroI32s(c);
    this.kw = rsZeroI32s(c);
    this.match = rsZeroI32s(c);
    this.suf = rsZeroI32s(c);
  }

  add(k: i32, a: i32, b: i32, kw: i32, suf: i32): void {
    const i = this.nt;
    if (i >= toI32(this.kind.length)) {
      // A token is at least a byte: a source this long is out of reach.
      if (i < 0 || i > 1073741800) {
        fault();
        return;
      }
      const c = i * 2 + 16;
      this.kind = growI32(this.kind, c);
      this.lo = growI32(this.lo, c);
      this.hi = growI32(this.hi, c);
      this.kw = growI32(this.kw, c);
      this.match = growI32(this.match, c);
      this.suf = growI32(this.suf, c);
    }
    const kind = this.kind;
    const lo = this.lo;
    const hi = this.hi;
    const kws = this.kw;
    const match = this.match;
    const sufs = this.suf;
    // The six arrays grow together, so all hold `i` or none does.
    if (
      i >= 0 &&
      i < kind.length &&
      i < lo.length &&
      i < hi.length &&
      i < kws.length &&
      i < match.length &&
      i < sufs.length
    ) {
      kind[i] = k;
      lo[i] = a;
      hi[i] = b;
      kws[i] = kw;
      match[i] = -1;
      sufs[i] = suf;
      this.nt = i + 1;
    } else {
      fault();
    }
  }
}

const at = (src: u8[], n: i32, i: i32): i32 => {
  if (i >= n) {
    return 0;
  }
  // The source is `src[0, n)`, and offsets are never negative.
  if (i < 0 || i >= src.length) {
    fault();
    return 0;
  }
  return toI32(src[i]);
};

const eatDigits = (src: u8[], n: i32, i0: i32, hex: boolean): i32 => {
  // The source is `src[0, n)`, and offsets are never negative.
  if (i0 < 0 || n > src.length) {
    fault();
    return i0;
  }
  let i = i0;
  while (i < n) {
    const c = toI32(src[i]);
    if (c === 95 || (c >= 48 && c <= 57) || (hex && ((c >= 97 && c <= 102) || (c >= 65 && c <= 70)))) {
      i++;
    } else {
      break;
    }
  }
  return i;
};

const eatIdent = (src: u8[], n: i32, i0: i32): i32 => {
  let i = i0;
  // Lengths stay below 2^30.
  if (n > 1073741823) {
    fault();
    return i0;
  }
  for (;;) {
    const k = rsIdCharLen(src, n, i, false);
    if (k === 0) {
      return i;
    }
    // A char's length is below 5, and it ends by `n`.
    if (k < 0 || k > 4 || i >= n) {
      fault();
      return i;
    }
    i += k;
  }
};

// Eats a double-quoted string body after its opening quote; answers the offset after the closing quote, or -1.
const eatDq = (src: u8[], n: i32, i0: i32): i32 => {
  // The source is `src[0, n)`, and offsets are never negative.
  if (i0 < 0 || n > src.length) {
    fault();
    return -1;
  }
  let i = i0;
  while (i < n) {
    const c = toI32(src[i]);
    i++;
    if (c === 34) {
      return i;
    }
    if (c === 92 && i < n) {
      const d = toI32(src[i]);
      if (d === 92 || d === 34) {
        i++;
      }
    }
  }
  return -1;
};

// Eats a raw string starting at the first `#` or `"` after the prefix; answers the end or -1.
const eatRaw = (src: u8[], n: i32, i0: i32): i32 => {
  // The source is `src[0, n)`, and offsets are never negative.
  if (i0 < 0 || n > src.length) {
    fault();
    return -1;
  }
  let i = i0;
  while (i < n && toI32(src[i]) === 35) {
    i++;
  }
  const h = i - i0;
  if (i >= n || toI32(src[i]) !== 34) {
    return -1;
  }
  i++;
  while (i < n) {
    if (toI32(src[i]) === 34) {
      i++;
      let e = 0;
      while (e < h && i < n && toI32(src[i]) === 35) {
        e++;
        i++;
      }
      if (e === h) {
        return i;
      }
    } else {
      i++;
    }
  }
  return -1;
};

// Eats a single-quoted literal body after its opening quote; answers the end or -1.
const eatSq = (src: u8[], n: i32, i0: i32): i32 => {
  // The source is `src[0, n)`, and offsets are never negative.
  if (i0 < 0 || n > src.length) {
    fault();
    return -1;
  }
  if (i0 >= n) {
    return -1;
  }
  let i = i0;
  const c0 = toI32(src[i]);
  if (i + 1 < n && toI32(src[i + 1]) === 39 && c0 !== 92) {
    return i + 2;
  }
  while (i < n) {
    const c = toI32(src[i]);
    if (c === 39) {
      return i + 1;
    }
    if (c === 47) {
      return -1;
    }
    if (c === 10 && !(i + 1 < n && toI32(src[i + 1]) === 39)) {
      return -1;
    }
    if (c === 92) {
      i += 2;
    } else {
      i++;
    }
  }
  return -1;
};

/** The number of `#` from `i`. */
const hashesAt = (src: u8[], n: i32, i: i32): i32 => {
  let j = i;
  while (at(src, n, j) === 35 && j < n) {
    j++;
  }
  return sub32(j, i);
};

/**
 * cook_lexer_literal's checks of a quoted literal [a, b) (`b` before the
 * suffix) of token kind `k`, and the lexer's rejection of a `_` suffix that
 * ends at `s`: whether rustc reports no error for it.
 */
const quotedLitOk = (src: u8[], n: i32, k: i32, a: i32, b: i32, s: i32): boolean => {
  if (sub32(s, b) === 1 && at(src, n, b) === 95) {
    return false; // UnderscoreLiteralSuffix
  }
  const close = sub32(b, 1);
  if (k === T_CHAR) {
    return rsLitContentOk(src, add32(a, 1), close, LM_CHAR);
  }
  if (k === T_BYTE) {
    return rsLitContentOk(src, add32(a, 2), close, LM_BYTE);
  }
  if (k === T_STR) {
    return rsLitContentOk(src, add32(a, 1), close, LM_STR);
  }
  if (k === T_BSTR || k === T_CSTR) {
    return rsLitContentOk(src, add32(a, 2), close, k === T_BSTR ? LM_BSTR : LM_CSTR);
  }
  // Raw strings: r#"..."#, br#"..."#, cr#"..."#.
  const pre = k === T_RSTR ? 1 : 2;
  const h = hashesAt(src, n, add32(a, pre));
  const mode = k === T_RSTR ? LM_RSTR : k === T_RBSTR ? LM_RBSTR : LM_RCSTR;
  return rsLitContentOk(src, add32(add32(add32(a, pre), h), 1), sub32(close, h), mode);
};

/** Whether [a, b) holds a decimal digit (eat_decimal_digits' answer). */
const hasDecDigit = (src: u8[], n: i32, a: i32, b: i32): boolean => {
  for (let i = a; i < b; i++) {
    const c = at(src, n, i);
    if (c >= 48 && c <= 57) {
      return true;
    }
  }
  return false;
};

const suffixEnd = (src: u8[], n: i32, i: i32): i32 => {
  const k = rsIdCharLen(src, n, i, true);
  if (k > 0) {
    // A char's length is below 5, it ends by `n`, and lengths stay below 2^30.
    if (k > 4 || i >= n || n > 1073741823) {
      fault();
      return i;
    }
    return eatIdent(src, n, i + k);
  }
  return i;
};

const isHorizontalWs = (c: i32): boolean => c === 32 || c === 9;

/**
 * A frontmatter (`---` fenced block) at the start of the file, after the
 * shebang and whitespace: skipped like whitespace. One rustc would report an
 * error for (bad opening, infostring or closing) fails the lex.
 */
const skipFrontmatter = (t: RsTokens, src: u8[], n: i32, i0: i32): i32 => {
  // The source is `src[0, n)` (below 2^30 bytes), and offsets are never negative.
  if (i0 < 0 || n > src.length || n > 1073741823) {
    fault();
    return i0;
  }
  let j = i0;
  while (j < n && rsIsWs(toI32(src[j]))) {
    j++;
  }
  if (!(j < n && j + 2 < n && toI32(src[j]) === 45 && toI32(src[j + 1]) === 45 && toI32(src[j + 2]) === 45)) {
    return i0;
  }
  if (j > i0 && j > 0 && toI32(src[j - 1]) !== 10) {
    t.failed = true; // whitespace before the opening that is not a newline
    return i0;
  }
  let k = j;
  while (k < n && toI32(src[k]) === 45) {
    k++;
  }
  const len = k - j;
  if (len > 255) {
    t.failed = true;
    return i0;
  }
  while (k < n && isHorizontalWs(toI32(src[k]))) {
    k++;
  }
  const sk = rsIdCharLen(src, n, k, true);
  if (sk > 0) {
    // A char's length is below 5, and it ends by `n`.
    if (sk > 4 || k >= n) {
      fault();
      return i0;
    }
    k += sk;
    for (;;) {
      const ck = rsIdCharLen(src, n, k, false);
      if (ck > 0) {
        if (ck > 4 || k >= n) {
          fault();
          return i0;
        }
        k += ck;
      } else if (k < n && (at(src, n, k) === 45 || at(src, n, k) === 46)) {
        k++;
      } else {
        break;
      }
    }
  }
  // The source is `src[0, n)`.
  if (k < 0 || n > src.length) {
    fault();
    return i0;
  }
  while (k < n && isHorizontalWs(toI32(src[k]))) {
    k++;
  }
  if (k >= n || toI32(src[k]) !== 10) {
    t.failed = true; // an invalid infostring
    return i0;
  }
  // The closing fence: a line starting with `len` dashes.
  let p = k;
  for (;;) {
    while (p < n && toI32(src[p]) !== 10) {
      p++;
    }
    if (p >= n) {
      t.failed = true; // unclosed
      return i0;
    }
    let q = p + 1;
    while (q < n && toI32(src[q]) === 45) {
      q++;
    }
    if (q - p - 1 >= len) {
      break;
    }
    p++;
  }
  for (let q = k; q >= 0 && q < p && q < n; q++) {
    if (toI32(src[q]) === 13) {
      t.failed = true; // a bare CR in the content
      return i0;
    }
  }
  // The loop above leaves with `p < n`.
  if (p < 0 || p >= n) {
    fault();
    return i0;
  }
  let e = p + 1;
  while (e < n && toI32(src[e]) === 45) {
    e++;
  }
  if (e !== p + 1 + len) {
    t.failed = true; // the closing fence's length differs
    return i0;
  }
  while (e < n && toI32(src[e]) !== 10) {
    if (!isHorizontalWs(toI32(src[e]))) {
      t.failed = true; // characters after the closing fence
      return i0;
    }
    e++;
  }
  return e;
};

/** Lexes `src[0, n)`; a lexing error sets `failed`. */
export const rsLex = (t: RsTokens): void => {
  const src = t.src;
  const n = t.n;
  // The source is `src[0, n)`. One of 2^30 bytes or more is out of reach:
  // its token arrays alone would take 8 GB.
  if (n < 0 || n > src.length || n > 1073741823) {
    fault();
    return;
  }
  let i = 0;
  // A byte order mark.
  if (n >= 3 && src.length >= 3 && toI32(src[0]) === 0xef && toI32(src[1]) === 0xbb && toI32(src[2]) === 0xbf) {
    i = 3;
  }
  // Shebang: `#!` not followed (after whitespace and comments) by `[`.
  if (at(src, n, i) === 35 && at(src, n, i + 1) === 33) {
    let j = i + 2;
    let isAttr = false;
    while (j < n) {
      const c = at(src, n, j);
      if (rsIsWs(c)) {
        j++;
      } else if (c === 47 && at(src, n, j + 1) === 47) {
        while (j >= 0 && j < n && j < src.length && toI32(src[j]) !== 10) {
          j++;
        }
      } else if (c === 47 && at(src, n, j + 1) === 42) {
        j = skipBlockComment(src, n, j);
        if (j < 0) {
          break;
        }
      } else {
        isAttr = c === 91;
        break;
      }
    }
    if (!isAttr) {
      while (i < n && toI32(src[i]) !== 10) {
        i++;
      }
      t.shebang = i;
    }
  }
  i = skipFrontmatter(t, src, n, i);
  if (t.failed) {
    return;
  }
  let stack = new Array<i32>(64);
  let sp = 0;
  while (i < n) {
    // Every eat* answers an offset at or after its start, and the source is `src[0, n)`.
    if (i < 0 || i >= src.length) {
      fault();
      return;
    }
    const c = toI32(src[i]);
    const a = i;
    if (rsIsWs(c)) {
      i++;
      continue;
    }
    if (c === 47) {
      const d = at(src, n, i + 1);
      if (d === 47) {
        // Line comment.
        const e = at(src, n, i + 2);
        let k = 0;
        if (e === 33) {
          k = T_DOC_LINE_INNER;
        } else if (e === 47 && at(src, n, i + 3) !== 47) {
          k = T_DOC_LINE_OUTER;
        }
        while (i < n && i < src.length && toI32(src[i]) !== 10) {
          i++;
        }
        if (k !== 0) {
          // A doc comment's span excludes a trailing \r.
          let b = i;
          if (b > a && b > 0 && b <= src.length && toI32(src[b - 1]) === 13) {
            b--;
          }
          t.add(k, a, b, 0, b);
        }
        continue;
      }
      if (d === 42) {
        const e = at(src, n, i + 2);
        let k = 0;
        if (e === 33) {
          k = T_DOC_BLOCK_INNER;
        } else if (e === 42) {
          const f = at(src, n, i + 3);
          if (f !== 42 && f !== 47) {
            k = T_DOC_BLOCK_OUTER;
          }
        }
        const b = skipBlockComment(src, n, i);
        if (b < 0) {
          t.failed = true;
          return;
        }
        i = b;
        if (k !== 0) {
          t.add(k, a, b, 0, b);
        }
        continue;
      }
      if (d === 61) {
        t.add(T_SLASHEQ, a, a + 2, 0, a + 2);
        i += 2;
        continue;
      }
      t.add(T_SLASH, a, a + 1, 0, a + 1);
      i++;
      continue;
    }
    if (c >= 128) {
      // Outside literals and comments a non-ASCII char is whitespace or
      // starts an identifier; anything else is rustc's Unknown or
      // InvalidIdent token, an error.
      const w = rsUnicodeWsLen(src, n, i);
      if (w > 0) {
        // A char's length is below 5.
        if (w > 4) {
          fault();
          return;
        }
        i += w;
        continue;
      }
      if (!rsIsIdStartAt(src, n, i)) {
        // An emoji starts an invalid identifier, unless it stands alone and
        // is a confusable rustc substitutes (`➖`), which is an error.
        const k = rsCharLenAt(src, n, i);
        // A char's length is 1 to 4.
        if (k < 1 || k > 4) {
          fault();
          return;
        }
        if (!rsIsEmojiAt(src, n, i)) {
          t.failed = true;
          return;
        }
        const b = eatInvalidIdent(src, n, i + k);
        if (b === i + k && (rsCharBitsAt(src, n, i) & 8) !== 0) {
          t.failed = true;
          return;
        }
        t.add(T_IDENT, a, b, 0, b);
        i = b;
        continue;
      }
    }
    const idLen = rsIdCharLen(src, n, i, true);
    // A char's length is below 5.
    if (idLen > 4) {
      fault();
      return;
    }
    if (idLen > 0) {
      const d = at(src, n, i + 1);
      // Raw identifiers and string prefixes.
      if (c === 114 && d === 35 && rsIsIdStartAt(src, n, i + 2)) {
        const b = eatIdent(src, n, i + 2);
        t.add(T_IDENT, a, b, 0, b);
        i = b;
        continue;
      }
      if (c === 114 && (d === 35 || d === 34)) {
        const b = eatRaw(src, n, i + 1);
        if (b < 0) {
          t.failed = true;
          return;
        }
        const s = suffixEnd(src, n, b);
        if (!quotedLitOk(src, n, T_RSTR, a, b, s)) {
          t.failed = true;
          return;
        }
        t.add(T_RSTR, a, s, 0, b);
        i = s;
        continue;
      }
      if (c === 98 || c === 99) {
        if (c === 98 && d === 39) {
          const b = eatSq(src, n, i + 2);
          if (b < 0) {
            t.failed = true;
            return;
          }
          const s = suffixEnd(src, n, b);
          if (!quotedLitOk(src, n, T_BYTE, a, b, s)) {
            t.failed = true;
            return;
          }
          t.add(T_BYTE, a, s, 0, b);
          i = s;
          continue;
        }
        if (d === 34) {
          const b = eatDq(src, n, i + 2);
          if (b < 0) {
            t.failed = true;
            return;
          }
          const s = suffixEnd(src, n, b);
          if (!quotedLitOk(src, n, c === 98 ? T_BSTR : T_CSTR, a, b, s)) {
            t.failed = true;
            return;
          }
          t.add(c === 98 ? T_BSTR : T_CSTR, a, s, 0, b);
          i = s;
          continue;
        }
        if (d === 114) {
          const e = at(src, n, i + 2);
          if (e === 34 || e === 35) {
            const b = eatRaw(src, n, i + 2);
            if (b < 0) {
              t.failed = true;
              return;
            }
            const s = suffixEnd(src, n, b);
            if (!quotedLitOk(src, n, c === 98 ? T_RBSTR : T_RCSTR, a, b, s)) {
              t.failed = true;
              return;
            }
            t.add(c === 98 ? T_RBSTR : T_RCSTR, a, s, 0, b);
            i = s;
            continue;
          }
        }
      }
      const b = eatIdent(src, n, i + idLen);
      const e = at(src, n, b);
      if (e === 35 || e === 34 || e === 39) {
        // An unknown prefix: reserved syntax in edition 2021.
        t.failed = true;
        return;
      }
      if (rsIsEmojiAt(src, n, b)) {
        // An identifier running into an emoji: an invalid identifier.
        const bi = eatInvalidIdent(src, n, b);
        t.add(T_IDENT, a, bi, 0, bi);
        i = bi;
        continue;
      }
      let kw = rsKeywordOf(src, a, b);
      // Symbol::is_unused_keyword_conditional: `gen` is reserved from edition 2024.
      if (kw === KW_GEN && t.edition >= 2024) {
        kw = KW_GEN_2024;
      }
      t.add(T_IDENT, a, b, kw, b);
      i = b;
      continue;
    }
    if (c >= 48 && c <= 57) {
      // rustc_lexer's number, with cook_lexer_literal's errors: no digits
      // after a base prefix, a digit outside the base, a float in another
      // base, an exponent with no digits.
      let j = i + 1;
      let isFloat = false;
      let base = 10;
      let bad = false;
      const d = at(src, n, j);
      if (c === 48 && (d === 98 || d === 111 || d === 120)) {
        base = d === 120 ? 16 : d === 111 ? 8 : 2;
        const st = j + 1;
        j = eatDigits(src, n, st, base === 16);
        if (j < 0 || j > n) {
          fault();
          return;
        }
        let any = false;
        for (let q = st; q < j; q++) {
          const ch = at(src, n, q);
          if (ch === 95) {
            continue;
          }
          any = true;
          // eatDigits took only `_` and 0-9 here: past `1` or `7` is outside the base.
          if (base !== 16 && ch > (base === 8 ? 55 : 49)) {
            bad = true; // InvalidDigitLiteral
          }
        }
        if (!any) {
          t.failed = true; // NoDigitsLiteral
          return;
        }
      } else {
        j = eatDigits(src, n, j, false);
      }
      // eatDigits answers an offset at most `n`.
      if (j < 0 || j > n) {
        fault();
        return;
      }
      const e = at(src, n, j);
      if (e === 46 && at(src, n, j + 1) !== 46 && !rsIsIdStartAt(src, n, j + 1)) {
        isFloat = true;
        j++;
        const f = at(src, n, j);
        if (f >= 48 && f <= 57) {
          j = eatDigits(src, n, j, false);
          if (j < 0 || j > n) {
            fault();
            return;
          }
          const g = at(src, n, j);
          if (g === 101 || g === 69) {
            const x = j + 1;
            j = eatExponent(src, n, x);
            if (!hasDecDigit(src, n, x, j)) {
              bad = true; // EmptyExponentFloat
            }
          }
        }
      } else if (base !== 16 && (e === 101 || e === 69)) {
        // Any `e` after the digits starts an exponent: `1e` alone is a float
        // whose exponent is empty.
        isFloat = true;
        const x = j + 1;
        j = eatExponent(src, n, x);
        if (!hasDecDigit(src, n, x, j)) {
          bad = true;
        }
      }
      if (isFloat && base !== 10) {
        bad = true; // FloatLiteralUnsupportedBase
      }
      if (bad) {
        t.failed = true;
        return;
      }
      const s = suffixEnd(src, n, j);
      t.add(isFloat ? T_FLOAT : T_INT, a, s, 0, j);
      i = s;
      continue;
    }
    if (c === 39) {
      // Lifetime or character literal.
      const d = at(src, n, i + 1);
      // The char after the first one (rustc_lexer looks at chars, not bytes).
      let second = -1;
      if (i + 1 < n) {
        const k1 = rsCharLenAt(src, n, i + 1);
        // A char's length is 1 to 4.
        if (k1 < 1 || k1 > 4) {
          fault();
          return;
        }
        second = at(src, n, i + 1 + k1);
      }
      const canBeLifetime = second !== 39 && (rsIsIdStartAt(src, n, i + 1) || (d >= 48 && d <= 57));
      if (!canBeLifetime) {
        const b = eatSq(src, n, i + 1);
        if (b < 0) {
          t.failed = true;
          return;
        }
        const s = suffixEnd(src, n, b);
        if (!quotedLitOk(src, n, T_CHAR, a, b, s)) {
          t.failed = true;
          return;
        }
        t.add(T_CHAR, a, s, 0, b);
        i = s;
        continue;
      }
      if (d === 114 && at(src, n, i + 2) === 35 && rsIsIdStartAt(src, n, i + 3)) {
        const b = eatIdent(src, n, i + 3);
        // A raw lifetime followed by `'` is a char literal of more than one
        // char; `_`, `self`, `Self`, `super` and `crate` cannot be raw.
        const rk = rsKeywordOf(src, i + 3, b);
        if (
          at(src, n, b) === 39 ||
          rk === KW_UNDERSCORE ||
          rk === KW_SELF ||
          rk === KW_SELF_TY ||
          rk === KW_SUPER ||
          rk === KW_CRATE
        ) {
          t.failed = true;
          return;
        }
        t.add(T_LIFETIME, a, b, 0, b);
        i = b;
        continue;
      }
      const b = eatIdent(src, n, i + 1);
      if (b >= 0 && b < n && at(src, n, b) === 39) {
        const s = suffixEnd(src, n, b + 1);
        if (!quotedLitOk(src, n, T_CHAR, a, b + 1, s)) {
          t.failed = true;
          return;
        }
        t.add(T_CHAR, a, s, 0, b + 1);
        i = s;
        continue;
      }
      if (d >= 48 && d <= 57) {
        t.failed = true; // lifetimes cannot start with a number
        return;
      }
      let k = 0;
      if (rsEq(src, a, b, "'static")) {
        k = KW_STATIC_LT;
      } else if (rsEq(src, a, b, "'_")) {
        k = KW_UNDERSCORE_LT;
      } else {
        let lk = rsKeywordOf(src, i + 1, b);
        if (lk === KW_GEN && t.edition >= 2024) {
          lk = KW_GEN_2024;
        }
        if (rsIsReserved(lk)) {
          k = KW_RESERVED_LT;
        }
      }
      t.add(T_LIFETIME, a, b, k, b);
      i = b;
      continue;
    }
    if (c === 34) {
      const b = eatDq(src, n, i + 1);
      if (b < 0) {
        t.failed = true;
        return;
      }
      const s = suffixEnd(src, n, b);
      if (!quotedLitOk(src, n, T_STR, a, b, s)) {
        t.failed = true;
        return;
      }
      t.add(T_STR, a, s, 0, b);
      i = s;
      continue;
    }
    // Punctuation, glued as rustc_ast's tokens are.
    const d = at(src, n, i + 1);
    const e = at(src, n, i + 2);
    let k = T_UNKNOWN;
    let len = 1;
    if (c === 59) {
      k = T_SEMI;
    } else if (c === 44) {
      k = T_COMMA;
    } else if (c === 46) {
      if (d === 46) {
        if (e === 46) {
          k = T_DOTDOTDOT;
          len = 3;
        } else if (e === 61) {
          k = T_DOTDOTEQ;
          len = 3;
        } else {
          k = T_DOTDOT;
          len = 2;
        }
      } else {
        k = T_DOT;
      }
    } else if (c === 40) {
      k = T_LPAREN;
    } else if (c === 41) {
      k = T_RPAREN;
    } else if (c === 123) {
      k = T_LBRACE;
    } else if (c === 125) {
      k = T_RBRACE;
    } else if (c === 91) {
      k = T_LBRACKET;
    } else if (c === 93) {
      k = T_RBRACKET;
    } else if (c === 64) {
      k = T_AT;
    } else if (c === 35) {
      // rustc_lexer's GuardedStrPrefix, `#"` or `##`: reserved syntax from
      // edition 2024 (maybe_report_guarded_str), separate tokens before it.
      if (t.edition >= 2024 && (d === 34 || d === 35)) {
        t.failed = true;
        return;
      }
      k = T_POUND;
    } else if (c === 126) {
      k = T_TILDE;
    } else if (c === 63) {
      k = T_QUESTION;
    } else if (c === 58) {
      if (d === 58) {
        k = T_COLONCOLON;
        len = 2;
      } else {
        k = T_COLON;
      }
    } else if (c === 36) {
      k = T_DOLLAR;
    } else if (c === 61) {
      if (d === 61) {
        k = T_EQEQ;
        len = 2;
      } else if (d === 62) {
        k = T_FATARROW;
        len = 2;
      } else {
        k = T_EQ;
      }
    } else if (c === 33) {
      if (d === 61) {
        k = T_NE;
        len = 2;
      } else {
        k = T_NOT;
      }
    } else if (c === 60) {
      if (d === 61) {
        k = T_LE;
        len = 2;
      } else if (d === 60) {
        if (e === 61) {
          k = T_SHLEQ;
          len = 3;
        } else {
          k = T_SHL;
          len = 2;
        }
      } else {
        k = T_LT;
      }
    } else if (c === 62) {
      if (d === 61) {
        k = T_GE;
        len = 2;
      } else if (d === 62) {
        if (e === 61) {
          k = T_SHREQ;
          len = 3;
        } else {
          k = T_SHR;
          len = 2;
        }
      } else {
        k = T_GT;
      }
    } else if (c === 45) {
      if (d === 61) {
        k = T_MINUSEQ;
        len = 2;
      } else if (d === 62) {
        k = T_RARROW;
        len = 2;
      } else {
        k = T_MINUS;
      }
    } else if (c === 38) {
      if (d === 38) {
        k = T_ANDAND;
        len = 2;
      } else if (d === 61) {
        k = T_ANDEQ;
        len = 2;
      } else {
        k = T_AND;
      }
    } else if (c === 124) {
      if (d === 124) {
        k = T_OROR;
        len = 2;
      } else if (d === 61) {
        k = T_OREQ;
        len = 2;
      } else {
        k = T_OR;
      }
    } else if (c === 43) {
      if (d === 61) {
        k = T_PLUSEQ;
        len = 2;
      } else {
        k = T_PLUS;
      }
    } else if (c === 42) {
      if (d === 61) {
        k = T_STAREQ;
        len = 2;
      } else {
        k = T_STAR;
      }
    } else if (c === 94) {
      if (d === 61) {
        k = T_CARETEQ;
        len = 2;
      } else {
        k = T_CARET;
      }
    } else if (c === 37) {
      if (d === 61) {
        k = T_PERCENTEQ;
        len = 2;
      } else {
        k = T_PERCENT;
      }
    }
    if (k === T_UNKNOWN) {
      t.failed = true;
      return;
    }
    const ti = t.nt;
    t.add(k, a, a + len, 0, a + len);
    i = a + len;
    // Delimiter matching.
    if (k === T_LPAREN || k === T_LBRACE || k === T_LBRACKET) {
      // Each open delimiter is a byte of the source.
      if (sp < 0 || sp >= n) {
        fault();
        return;
      }
      stack = growI32(stack, sp + 1);
      if (sp >= 0 && sp < stack.length) {
        stack[sp] = ti;
        sp++;
      } else {
        fault();
        return;
      }
    } else if (k === T_RPAREN || k === T_RBRACE || k === T_RBRACKET) {
      if (sp <= 0) {
        t.failed = true;
        return;
      }
      sp--;
      const kind = t.kind;
      const match = t.match;
      if (sp < 0 || sp >= stack.length) {
        fault();
        return;
      }
      const o = stack[sp];
      // `o` and `ti` are tokens added above.
      if (o < 0 || o >= kind.length || o >= match.length || ti < 0 || ti >= match.length) {
        fault();
        return;
      }
      const ok = kind[o];
      if (
        (k === T_RPAREN && ok !== T_LPAREN) ||
        (k === T_RBRACE && ok !== T_LBRACE) ||
        (k === T_RBRACKET && ok !== T_LBRACKET)
      ) {
        t.failed = true;
        return;
      }
      match[o] = ti;
      match[ti] = o;
    }
  }
  if (sp !== 0) {
    t.failed = true;
    return;
  }
  t.add(T_EOF, n, n, 0, n);
};

const eatExponent = (src: u8[], n: i32, i0: i32): i32 => {
  // The source is `src[0, n)`, and offsets are never negative.
  if (i0 < 0 || n > src.length) {
    fault();
    return i0;
  }
  let i = i0;
  if (i < n) {
    const c = toI32(src[i]);
    if (c === 43 || c === 45) {
      i++;
    }
  }
  return eatDigits(src, n, i, false);
};

/** The end of the (nested) block comment that starts at `i`, or -1 when it is not closed. */
export const skipBlockComment = (src: u8[], n: i32, i0: i32): i32 => {
  // The comment's `/*` is in `src[0, n)`.
  if (i0 < 0 || i0 >= n || n > src.length) {
    fault();
    return -1;
  }
  let i = i0 + 2;
  let depth = 1;
  while (i < n) {
    const c = toI32(src[i]);
    const d = i + 1 < n ? toI32(src[i + 1]) : 0;
    if (c === 47 && d === 42) {
      // Each level opened takes two bytes.
      if (depth >= n) {
        fault();
        return -1;
      }
      depth++;
      i += 2;
    } else if (c === 42 && d === 47) {
      i += 2;
      if (depth <= 1) {
        return i;
      }
      depth--;
    } else {
      i++;
    }
  }
  return -1;
};
