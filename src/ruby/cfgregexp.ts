// A subset of Ruby's Regexp, enough for the pattern parameters RuboCop reads
// from .rubocop.yml (AllowedPatterns, IgnoredPatterns, Naming/FileName's
// Regex): `Regexp.new(source).match?(subject)` under Ruby 3.3, for a source
// string with no options, over a UTF-8 subject.
//
// Written for nishfmt, not ported: the semantics are Ruby 3.3's (Onigmo, Ruby
// syntax), and tools/ruby/regexp/ checks them against Regexp#match? itself.
//
// The subset: literals (UTF-8 too), the escapes \t \n \v \f \r \a \e, \0 and
// its octal forms, \xH and \xHH below 0x80, \uHHHH and \u{H ...}, an escaped
// ASCII punctuation or space character; `.`; \d \D \w \W \s \S \h \H (ASCII,
// as Ruby reads them); bracket classes with ranges, negation and those
// escapes; ^ $ \A \z \Z; (...) and (?:...); alternation; * + ? {n} {n,}
// {n,m} {,m} and their lazy forms. Everything else is refused, so a caller
// never answers for a pattern Ruby reads another way: lookaround, atomic
// groups and absence operators, backreferences and subexpression calls,
// named groups, inline options and comments, \b \B \G \K, Unicode properties
// and POSIX brackets, nested classes and `&&`, possessive and nested
// quantifiers, control and meta escapes, and every form Ruby rejects.
//
// match? reports only whether a match exists, so neither captures nor which
// of a greedy or lazy quantifier's matches is found matter: the pattern
// compiles to a Thompson NFA, run as a Pike VM over the subject's code
// points, linear in subject and pattern.
//
// Time is O(subject length x program size), and a program may reach
// RBX_MAX_PROG instructions: fine for the method names, constant names and
// paths RuboCop matches, but `((a|b){50}){50}c` over 200,000 characters takes
// seconds.
//
// Every guard on a state the code's invariants rule out (an index past a
// list built in lockstep with it, a target past the program) calls fault(),
// so the file being formatted is skipped rather than answered.

import { add32, newI32s } from "../core/arr";
import { fault } from "../core/fault";

// Instructions.
const RBX_OP_SET: i32 = 1; // x: the set the code point must be in
const RBX_OP_ANY: i32 = 2; // any code point but \n
const RBX_OP_ASSERT: i32 = 3; // x: one of RBX_AT_*
const RBX_OP_SPLIT: i32 = 4; // continue at x and at y
const RBX_OP_JMP: i32 = 5; // continue at x
const RBX_OP_MATCH: i32 = 6;

// Zero-width assertions.
const RBX_AT_BOL: i32 = 1; // ^: the start, or after a \n that is not the last character
const RBX_AT_EOL: i32 = 2; // $: the end, or before a \n
const RBX_AT_BOS: i32 = 3; // \A
const RBX_AT_EOS: i32 = 4; // \z
const RBX_AT_EOS_NL: i32 = 5; // \Z: the end, or before a final \n

// Syntax tree nodes.
const RBX_N_SET: i32 = 1; // a: set index
const RBX_N_ANY: i32 = 2;
const RBX_N_ASSERT: i32 = 3; // a: RBX_AT_*
const RBX_N_CAT: i32 = 4; // kids in order
const RBX_N_ALT: i32 = 5; // kids, one of
const RBX_N_REP: i32 = 6; // kids[0], a to b times (b -1: no limit)

/** The most nested groups a pattern may have. */
const RBX_MAX_DEPTH: i32 = 64;
/** The largest repeat count accepted (Ruby's limit is 100000). */
const RBX_MAX_COUNT: i32 = 1000;
/** The most instructions a compiled pattern may have. */
const RBX_MAX_PROG: i32 = 20000;
/** The largest code point. */
const RBX_MAX_CP: i32 = 1114111;

/** A set of code points: ranges [lo, hi], or their complement when `neg`. */
export class RbxSet {
  neg: boolean = false;
  lo: i32[];
  hi: i32[];
  constructor() {
    this.lo = [];
    this.hi = [];
  }
}

class RbxNode {
  kind: i32;
  a: i32;
  b: i32;
  kids: RbxNode[];
  constructor(kind: i32, a: i32, b: i32) {
    this.kind = kind;
    this.a = a;
    this.b = b;
    this.kids = [];
  }
}

/** A compiled pattern. */
export class RbxRegexp {
  op: i32[];
  x: i32[];
  y: i32[];
  sets: RbxSet[];
  constructor(sets: RbxSet[]) {
    this.op = [];
    this.x = [];
    this.y = [];
    this.sets = sets;
  }
}

/** The byte at `i` of `s`, or -1 past either end. */
const rbxByte = (s: string, i: i32): i32 => (i >= 0 && i < toI32(s.length) ? s.charCodeAt(i) & 255 : -1);

/** Where one decoded UTF-8 character ends, and its code point. */
class RbxChar {
  cp: i32 = 0;
  end: i32 = 0;
  constructor() {}
}

/**
 * Decodes the UTF-8 character at `i` of `s` into `out`; false for a byte
 * sequence that is not valid UTF-8 (overlong, a surrogate, past U+10FFFF,
 * truncated), as Ruby's String#valid_encoding? reads it.
 */
const rbxDecode = (s: string, i: i32, out: RbxChar): boolean => {
  const c = rbxByte(s, i);
  if (c < 0) {
    return false;
  }
  if (c < 128) {
    out.cp = c;
    out.end = add32(i, 1);
    return true;
  }
  let k = 0;
  let v = 0;
  let min = 0;
  if (c >= 194 && c <= 223) {
    k = 1;
    v = c & 31;
    min = 128;
  } else if (c >= 224 && c <= 239) {
    k = 2;
    v = c & 15;
    min = 2048;
  } else if (c >= 240 && c <= 244) {
    k = 3;
    v = c & 7;
    min = 65536;
  } else {
    return false;
  }
  for (let j = 1; j <= k; j++) {
    const d = rbxByte(s, add32(i, j));
    if (d < 128 || d > 191) {
      return false;
    }
    v = ((v & 65535) << 6) | (d & 63);
  }
  if (v < min || v > RBX_MAX_CP || (v >= 55296 && v <= 57343)) {
    return false;
  }
  out.cp = v;
  out.end = add32(i, add32(k, 1));
  return true;
};

/** The value of hex digit `c`, or -1. */
const rbxHex = (c: i32): i32 => {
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

/** Whether `c` is an ASCII letter or digit. */
const rbxAlnum = (c: i32): boolean => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

const rbxAddRange = (set: RbxSet, lo: i32, hi: i32): void => {
  set.lo.push(lo);
  set.hi.push(hi);
};

/**
 * Adds the class \d \w \s \h (or its complement, for the capital letter) to
 * `set`; false when `c` names none. Ruby reads all four as ASCII.
 */
const rbxAddClassEscape = (set: RbxSet, c: i32): boolean => {
  const lo: i32[] = [];
  const hi: i32[] = [];
  if (c === 100 || c === 68) {
    lo.push(48);
    hi.push(57);
  } else if (c === 119 || c === 87) {
    lo.push(48);
    hi.push(57);
    lo.push(65);
    hi.push(90);
    lo.push(95);
    hi.push(95);
    lo.push(97);
    hi.push(122);
  } else if (c === 115 || c === 83) {
    lo.push(9);
    hi.push(13);
    lo.push(32);
    hi.push(32);
  } else if (c === 104 || c === 72) {
    lo.push(48);
    hi.push(57);
    lo.push(65);
    hi.push(70);
    lo.push(97);
    hi.push(102);
  } else {
    return false;
  }
  if (lo.length !== hi.length) {
    fault();
    return false;
  }
  if (c >= 97) {
    for (let i = 0; i < lo.length && i < hi.length; i++) {
      rbxAddRange(set, lo[i], hi[i]);
    }
    return true;
  }
  // The complement of the ascending, disjoint ranges, all below 128.
  let next = 0;
  for (let i = 0; i < lo.length && i < hi.length; i++) {
    const a = lo[i];
    const b = hi[i];
    if (a > next && a >= 1) {
      rbxAddRange(set, next, a - 1);
    }
    if (b < 0 || b >= 1114111) {
      // Every range above is ASCII.
      fault();
      break;
    }
    next = b + 1;
  }
  rbxAddRange(set, next, RBX_MAX_CP);
  return true;
};

/** One escape's meaning, as rbxEscape reads it. */
class RbxEsc {
  // 0: refused; 1: the code points in `cps`; 2: the class escape `c`; 3: the assertion `c`.
  kind: i32 = 0;
  c: i32 = 0;
  cps: i32[];
  end: i32 = 0;
  constructor() {
    this.cps = [];
  }
}

/** The pattern parser: one pass, building the tree and the sets. */
class RbxParser {
  p: string;
  i: i32 = 0;
  ok: boolean = true;
  sets: RbxSet[];
  ch: RbxChar;
  constructor(p: string) {
    this.p = p;
    this.sets = [];
    this.ch = new RbxChar();
  }

  peek(k: i32): i32 {
    return rbxByte(this.p, add32(this.i, k));
  }

  fail(): RbxNode {
    this.ok = false;
    return new RbxNode(RBX_N_CAT, 0, 0);
  }

  /** A node for the one code point `cp`. */
  single(cp: i32): RbxNode {
    const set = new RbxSet();
    rbxAddRange(set, cp, cp);
    this.sets.push(set);
    return new RbxNode(RBX_N_SET, this.sets.length - 1, 0);
  }

  /**
   * Reads the escape whose backslash is at `at` (inside a bracket class when
   * `inClass`) into `e`, with `e.end` past it.
   */
  escape(at: i32, inClass: boolean, e: RbxEsc): void {
    e.kind = 0;
    e.cps = [];
    const p = this.p;
    const c = rbxByte(p, add32(at, 1));
    e.end = add32(at, 2);
    if (c < 0) {
      return;
    }
    if (c === 100 || c === 68 || c === 119 || c === 87 || c === 115 || c === 83 || c === 104 || c === 72) {
      e.kind = 2;
      e.c = c;
      return;
    }
    if (!inClass && (c === 65 || c === 122 || c === 90)) {
      e.kind = 3;
      e.c = c === 65 ? RBX_AT_BOS : c === 122 ? RBX_AT_EOS : RBX_AT_EOS_NL;
      return;
    }
    let v = -1;
    if (c === 116) {
      v = 9;
    } else if (c === 110) {
      v = 10;
    } else if (c === 118) {
      v = 11;
    } else if (c === 102) {
      v = 12;
    } else if (c === 114) {
      v = 13;
    } else if (c === 97) {
      v = 7;
    } else if (c === 101) {
      v = 27;
    } else if (c === 98 && inClass) {
      v = 8;
    } else if (c === 48) {
      // \0, then up to two more octal digits.
      v = 0;
      for (let j = 0; j < 2; j++) {
        const d = rbxByte(p, e.end);
        if (d < 48 || d > 55) {
          break;
        }
        v = (v & 63) * 8 + (d - 48);
        e.end = add32(e.end, 1);
      }
    } else if (c === 120) {
      // \xH or \xHH; Ruby rejects a lone byte past 0x7f in a UTF-8 pattern.
      v = 0;
      let k = 0;
      while (k < 2) {
        const h = rbxHex(rbxByte(p, e.end));
        if (h < 0) {
          break;
        }
        v = (v & 15) * 16 + (h & 15);
        e.end = add32(e.end, 1);
        k++;
      }
      if (k === 0 || v >= 128) {
        return;
      }
    } else if (c === 117) {
      this.unicode(e);
      return;
    } else if (c < 128 && !rbxAlnum(c) && c >= 32 && c !== 127) {
      // An escaped punctuation character or space is itself.
      v = c;
    } else {
      // A backreference, \b \B \G \K \p \k \g \c \C \M \R \X ..., an
      // escaped control or non-ASCII character: refused.
      return;
    }
    e.kind = 1;
    e.cps.push(v);
  }

  /** \uHHHH or \u{H ...}, its `u` before e.end. */
  unicode(e: RbxEsc): void {
    const p = this.p;
    if (rbxByte(p, e.end) !== 123) {
      let v = 0;
      for (let k = 0; k < 4; k++) {
        const h = rbxHex(rbxByte(p, e.end));
        if (h < 0) {
          return;
        }
        v = (v & 4095) * 16 + (h & 15);
        e.end = add32(e.end, 1);
      }
      if (v >= 55296 && v <= 57343) {
        return;
      }
      e.kind = 1;
      e.cps.push(v);
      return;
    }
    e.end = add32(e.end, 1);
    for (;;) {
      while (rbxByte(p, e.end) === 32) {
        e.end = add32(e.end, 1);
      }
      const b = rbxByte(p, e.end);
      if (b === 125) {
        e.end = add32(e.end, 1);
        break;
      }
      let v = 0;
      let k = 0;
      for (;;) {
        const h = rbxHex(rbxByte(p, e.end));
        if (h < 0) {
          break;
        }
        if (k >= 6) {
          return;
        }
        v = (v & 1048575) * 16 + (h & 15);
        e.end = add32(e.end, 1);
        k++;
      }
      if (k === 0) {
        return;
      }
      const after = rbxByte(p, e.end);
      if (after !== 32 && after !== 125) {
        return;
      }
      if (v > RBX_MAX_CP || (v >= 55296 && v <= 57343)) {
        return;
      }
      e.cps.push(v);
    }
    if (e.cps.length === 0) {
      return;
    }
    e.kind = 1;
  }

  /** alt := cat ('|' cat)* */
  alt(depth: i32): RbxNode {
    const first = this.cat(depth);
    if (this.peek(0) !== 124) {
      return first;
    }
    const node = new RbxNode(RBX_N_ALT, 0, 0);
    node.kids.push(first);
    while (this.ok && this.peek(0) === 124) {
      this.i = add32(this.i, 1);
      node.kids.push(this.cat(depth));
    }
    return node;
  }

  /** cat := (atom quantifier?)*, up to `|`, `)` or the end. */
  cat(depth: i32): RbxNode {
    const node = new RbxNode(RBX_N_CAT, 0, 0);
    while (this.ok) {
      const c = this.peek(0);
      if (c < 0 || c === 124 || c === 41) {
        break;
      }
      const startCount = node.kids.length;
      const quantifiable = this.atom(depth, node);
      if (!this.ok) {
        break;
      }
      const q = this.peek(0);
      if (q === 42 || q === 43 || q === 63 || q === 123) {
        const n = node.kids.length;
        if (!quantifiable) {
          return this.fail();
        }
        if (n !== add32(startCount, 1) || n === 0) {
          // A quantifiable atom appends exactly one node.
          fault();
          return this.fail();
        }
        const kid = node.kids[n - 1];
        const rep = this.quantifier(kid);
        const kids = node.kids;
        if (!this.ok) {
          break;
        }
        if (n > kids.length) {
          fault();
          return this.fail();
        }
        kids[n - 1] = rep;
      }
    }
    return node;
  }

  /**
   * Reads one atom at `i` and appends its nodes to `cat`; whether a
   * quantifier may follow it.
   */
  atom(depth: i32, cat: RbxNode): boolean {
    const p = this.p;
    const c = this.peek(0);
    if (c === 40) {
      if (depth >= RBX_MAX_DEPTH) {
        this.fail();
        return false;
      }
      if (this.peek(1) === 63) {
        // Only (?:...): every other (? form is refused.
        if (this.peek(2) !== 58) {
          this.fail();
          return false;
        }
        this.i = add32(this.i, 3);
      } else {
        this.i = add32(this.i, 1);
      }
      const inner = this.alt(depth + 1);
      if (!this.ok || this.peek(0) !== 41) {
        this.fail();
        return false;
      }
      this.i = add32(this.i, 1);
      cat.kids.push(inner);
      return true;
    }
    if (c === 91) {
      const set = this.bracket();
      if (!this.ok) {
        return false;
      }
      this.sets.push(set);
      cat.kids.push(new RbxNode(RBX_N_SET, this.sets.length - 1, 0));
      return true;
    }
    if (c === 46) {
      this.i = add32(this.i, 1);
      cat.kids.push(new RbxNode(RBX_N_ANY, 0, 0));
      return true;
    }
    if (c === 94 || c === 36) {
      this.i = add32(this.i, 1);
      cat.kids.push(new RbxNode(RBX_N_ASSERT, c === 94 ? RBX_AT_BOL : RBX_AT_EOL, 0));
      return false;
    }
    if (c === 42 || c === 43 || c === 63 || c === 123) {
      // A quantifier with nothing to repeat; and a `{` that is no
      // quantifier, which Ruby reads as a literal: refused.
      this.fail();
      return false;
    }
    if (c === 92) {
      const e = new RbxEsc();
      this.escape(this.i, false, e);
      if (e.kind === 0) {
        this.fail();
        return false;
      }
      this.i = e.end;
      if (e.kind === 2) {
        const set = new RbxSet();
        rbxAddClassEscape(set, e.c);
        this.sets.push(set);
        cat.kids.push(new RbxNode(RBX_N_SET, this.sets.length - 1, 0));
        return true;
      }
      if (e.kind === 3) {
        cat.kids.push(new RbxNode(RBX_N_ASSERT, e.c, 0));
        return false;
      }
      for (const v of e.cps) {
        cat.kids.push(this.single(v));
      }
      // \u{41 42}* : which code point the quantifier takes is not this port's to guess.
      return e.cps.length === 1;
    }
    if (!rbxDecode(p, this.i, this.ch)) {
      this.fail();
      return false;
    }
    this.i = this.ch.end;
    cat.kids.push(this.single(this.ch.cp));
    return true;
  }

  /** A decimal count at `i`, or -1 when there is none (or it is too large). */
  count(): i32 {
    let v = -1;
    for (;;) {
      const d = this.peek(0);
      if (d < 48 || d > 57) {
        break;
      }
      v = v < 0 ? d & 15 : (v & 1023) * 10 + (d & 15);
      if (v > RBX_MAX_COUNT) {
        this.ok = false;
        return -1;
      }
      this.i = add32(this.i, 1);
    }
    return v;
  }

  /** The quantifier at `i`, applied to `kid`. */
  quantifier(kid: RbxNode): RbxNode {
    const q = this.peek(0);
    let min = 0;
    let max = -1;
    let interval = false;
    let exact = false;
    if (q === 42) {
      this.i = add32(this.i, 1);
    } else if (q === 43) {
      min = 1;
      this.i = add32(this.i, 1);
    } else if (q === 63) {
      max = 1;
      this.i = add32(this.i, 1);
    } else {
      // {n} {n,} {n,m} {,m}: anything else after `{` is refused.
      interval = true;
      this.i = add32(this.i, 1);
      const a = this.count();
      if (!this.ok) {
        return this.fail();
      }
      if (this.peek(0) === 125) {
        if (a < 0) {
          return this.fail();
        }
        min = a;
        max = a;
        exact = true;
      } else if (this.peek(0) === 44) {
        this.i = add32(this.i, 1);
        const b = this.count();
        if (!this.ok || this.peek(0) !== 125 || (a < 0 && b < 0)) {
          return this.fail();
        }
        min = a < 0 ? 0 : a;
        max = b;
        if (b >= 0 && b < min) {
          return this.fail();
        }
      } else {
        return this.fail();
      }
      this.i = add32(this.i, 1);
    }
    if (this.peek(0) === 63) {
      // Lazy: the same answer for match?. Ruby reads {n}? as ({n})?.
      if (exact) {
        return this.fail();
      }
      this.i = add32(this.i, 1);
    } else if (this.peek(0) === 43 && !interval) {
      // Possessive.
      return this.fail();
    }
    const n = this.peek(0);
    if (n === 42 || n === 43 || n === 63 || n === 123) {
      // A nested quantifier.
      return this.fail();
    }
    const rep = new RbxNode(RBX_N_REP, min, max);
    rep.kids.push(kid);
    return rep;
  }

  /** One code point inside a bracket class (not a class escape), at `i`; -1 when refused. */
  classChar(e: RbxEsc): i32 {
    const c = this.peek(0);
    if (c === 92) {
      this.escape(this.i, true, e);
      if (e.kind !== 1 || e.cps.length !== 1) {
        return -1;
      }
      this.i = e.end;
      if (e.cps.length !== 1) {
        fault();
        return -1;
      }
      return e.cps[0];
    }
    if (c < 0 || c === 91 || c === 93 || c === 45) {
      return -1;
    }
    if (!rbxDecode(this.p, this.i, this.ch)) {
      return -1;
    }
    this.i = this.ch.end;
    return this.ch.cp;
  }

  /** A bracket class, `[` at `i`. */
  bracket(): RbxSet {
    const set = new RbxSet();
    this.i = add32(this.i, 1);
    if (this.peek(0) === 94) {
      set.neg = true;
      this.i = add32(this.i, 1);
    }
    let any = false;
    const e = new RbxEsc();
    for (;;) {
      const c = this.peek(0);
      if (c < 0 || c === 91) {
        // Unterminated, or a nested class or POSIX bracket.
        this.ok = false;
        return set;
      }
      if (c === 93) {
        if (!any) {
          // []: Ruby reads []a] as a class holding `]`, and [] as an error.
          this.ok = false;
          return set;
        }
        this.i = add32(this.i, 1);
        return set;
      }
      if (c === 38 && this.peek(1) === 38) {
        this.ok = false;
        return set;
      }
      if (c === 45) {
        // A literal `-` first or last; anywhere else Ruby either reads it
        // literally or rejects the class, and this port refuses.
        if (any && this.peek(1) !== 93) {
          this.ok = false;
          return set;
        }
        this.i = add32(this.i, 1);
        rbxAddRange(set, 45, 45);
        any = true;
        continue;
      }
      if (c === 92) {
        this.escape(this.i, true, e);
        if (e.kind === 2) {
          this.i = e.end;
          rbxAddClassEscape(set, e.c);
          any = true;
          if (this.peek(0) === 45 && this.peek(1) !== 93) {
            // [\w-z]: Ruby rejects it.
            this.ok = false;
            return set;
          }
          continue;
        }
        if (e.kind === 1 && e.cps.length > 1) {
          this.i = e.end;
          for (const v of e.cps) {
            rbxAddRange(set, v, v);
          }
          any = true;
          if (this.peek(0) === 45 && this.peek(1) !== 93) {
            this.ok = false;
            return set;
          }
          continue;
        }
      }
      const lo = this.classChar(e);
      if (lo < 0) {
        this.ok = false;
        return set;
      }
      any = true;
      if (this.peek(0) === 45 && this.peek(1) !== 93) {
        this.i = add32(this.i, 1);
        const hi = this.classChar(e);
        if (hi < 0 || hi < lo) {
          this.ok = false;
          return set;
        }
        rbxAddRange(set, lo, hi);
        if (this.peek(0) === 45 && this.peek(1) !== 93) {
          // [a-z-9]: Ruby reads the `-` literally, with a warning.
          this.ok = false;
          return set;
        }
        continue;
      }
      rbxAddRange(set, lo, lo);
    }
  }
}

/** Appends one instruction; its index. */
const rbxEmit = (re: RbxRegexp, op: i32, x: i32, y: i32): i32 => {
  re.op.push(op);
  re.x.push(x);
  re.y.push(y);
  return re.op.length - 1;
};

/** Points instruction `at`'s targets at `x` and `y`. */
const rbxPatch = (re: RbxRegexp, at: i32, x: i32, y: i32): void => {
  const xs = re.x;
  const ys = re.y;
  if (at >= 0 && at < xs.length && at < ys.length) {
    xs[at] = x;
    ys[at] = y;
  } else {
    // `at` is an instruction rbxEmit appended.
    fault();
  }
};

/**
 * Whether `node` emits no instruction: it matches the empty string alone,
 * with no assertion, so repeating it changes nothing.
 */
const rbxEmpty = (node: RbxNode): boolean => {
  const k = node.kind;
  if (k === RBX_N_CAT || k === RBX_N_REP) {
    for (const kid of node.kids) {
      if (!rbxEmpty(kid)) {
        return false;
      }
    }
    return true;
  }
  return false;
};

/** Emits `node`'s instructions; false when the program grows past RBX_MAX_PROG. */
const rbxGen = (re: RbxRegexp, node: RbxNode): boolean => {
  if (re.op.length > RBX_MAX_PROG) {
    return false;
  }
  const k = node.kind;
  if (k === RBX_N_SET) {
    rbxEmit(re, RBX_OP_SET, node.a, 0);
    return true;
  }
  if (k === RBX_N_ANY) {
    rbxEmit(re, RBX_OP_ANY, 0, 0);
    return true;
  }
  if (k === RBX_N_ASSERT) {
    rbxEmit(re, RBX_OP_ASSERT, node.a, 0);
    return true;
  }
  if (k === RBX_N_CAT) {
    for (const kid of node.kids) {
      if (!rbxGen(re, kid)) {
        return false;
      }
    }
    return true;
  }
  if (k === RBX_N_ALT) {
    // split L1, next; L1: a; jmp end; next: split L2, next2; ... last
    const jumps: i32[] = [];
    const kids = node.kids;
    const n = kids.length;
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i];
      if (i + 1 < n) {
        const split = rbxEmit(re, RBX_OP_SPLIT, 0, 0);
        if (!rbxGen(re, kid)) {
          return false;
        }
        jumps.push(rbxEmit(re, RBX_OP_JMP, 0, 0));
        rbxPatch(re, split, add32(split, 1), re.op.length);
      } else if (!rbxGen(re, kid)) {
        return false;
      }
    }
    const end = re.op.length;
    for (const j of jumps) {
      rbxPatch(re, j, end, 0);
    }
    return true;
  }
  if (node.kids.length !== 1) {
    // quantifier() gives a repeat exactly one kid.
    fault();
    return false;
  }
  const kid = node.kids[0];
  const min = node.a;
  const max = node.b;
  if (rbxEmpty(kid)) {
    // ((){1000}){1000}: nothing to copy, and copying nothing a million times
    // would never reach RBX_MAX_PROG.
    return true;
  }
  for (let i = 0; i < min; i++) {
    if (!rbxGen(re, kid)) {
      return false;
    }
  }
  if (max < 0) {
    // L: split body, end; body; jmp L
    const split = rbxEmit(re, RBX_OP_SPLIT, 0, 0);
    if (!rbxGen(re, kid)) {
      return false;
    }
    rbxEmit(re, RBX_OP_JMP, split, 0);
    rbxPatch(re, split, add32(split, 1), re.op.length);
    return true;
  }
  // Each optional copy: split body, end; body.
  const splits: i32[] = [];
  for (let i = min; i < max; i++) {
    splits.push(rbxEmit(re, RBX_OP_SPLIT, 0, 0));
    if (!rbxGen(re, kid)) {
      return false;
    }
  }
  const end = re.op.length;
  for (const s of splits) {
    rbxPatch(re, s, add32(s, 1), end);
  }
  return true;
};

/**
 * Regexp.new(source) for a source in the subset (see the top of this file);
 * null for any other source, including one Ruby rejects.
 */
export const rbxCompile = (source: string): RbxRegexp | null => {
  const ps = new RbxParser(source);
  const tree = ps.alt(0);
  if (!ps.ok || ps.i !== toI32(source.length)) {
    // A `)` with no `(`, or a form refused above.
    return null;
  }
  const re = new RbxRegexp(ps.sets);
  if (!rbxGen(re, tree) || re.op.length > RBX_MAX_PROG) {
    return null;
  }
  rbxEmit(re, RBX_OP_MATCH, 0, 0);
  return re;
};

/** Whether code point `c` is in `set`. */
const rbxInSet = (set: RbxSet, c: i32): boolean => {
  const lo = set.lo;
  const hi = set.hi;
  if (lo.length !== hi.length) {
    fault();
    return false;
  }
  let hit = false;
  for (let i = 0; i < lo.length && i < hi.length; i++) {
    if (c >= lo[i] && c <= hi[i]) {
      hit = true;
      break;
    }
  }
  return hit !== set.neg;
};

/** Whether assertion `at` holds at position `pos` of the `n` code points `cps`. */
const rbxAssert = (at: i32, cps: i32[], pos: i32): boolean => {
  const n = cps.length;
  if (pos < 0 || pos > n) {
    fault();
    return false;
  }
  if (at === RBX_AT_BOS) {
    return pos === 0;
  }
  if (at === RBX_AT_EOS) {
    return pos === n;
  }
  if (at === RBX_AT_BOL) {
    // Onigmo: not after the subject's last character, even a \n.
    return pos === 0 || (pos < n && pos >= 1 && cps[pos - 1] === 10);
  }
  if (at === RBX_AT_EOL) {
    return pos === n || (pos < n && cps[pos] === 10);
  }
  // \Z
  return pos === n || (pos < n && n - pos === 1 && cps[pos] === 10);
};

/** The Pike VM's state: the thread lists and marks for one run. */
class RbxRun {
  cur: i32[];
  curN: i32 = 0;
  nxt: i32[];
  nxtN: i32 = 0;
  mark: i32[];
  stack: i32[];
  gen: i32 = 0;
  matched: boolean = false;
  constructor(n: i32) {
    this.cur = newI32s(n);
    this.nxt = newI32s(n);
    this.mark = newI32s(n);
    this.stack = newI32s(n);
  }
}

/**
 * Adds the thread at `pc`, and every thread it reaches without reading a code
 * point at `pos`, to `run.nxt`; sets `run.matched` when one reaches MATCH.
 */
const rbxAdd = (re: RbxRegexp, run: RbxRun, pc0: i32, cps: i32[], pos: i32): void => {
  const op = re.op;
  const xs = re.x;
  const ys = re.y;
  const mark = run.mark;
  const stack = run.stack;
  const list = run.nxt;
  const gen = run.gen;
  let ln = run.nxtN;
  if (pc0 < 0 || pc0 >= mark.length || stack.length < 1) {
    // pc0 is 0 or the instruction after a SET or ANY, which MATCH ends.
    fault();
    return;
  }
  if (mark[pc0] === gen) {
    return;
  }
  mark[pc0] = gen;
  stack[0] = pc0;
  // Each instruction is marked once per position before it is pushed, so the
  // stack never holds more entries than there are instructions.
  let sp = 1;
  while (sp > 0) {
    const top = sp - 1;
    if (top >= stack.length) {
      fault();
      break;
    }
    const pc = stack[top];
    sp = top;
    if (pc < 0 || pc >= op.length || pc >= xs.length || pc >= ys.length) {
      fault();
      break;
    }
    const o = op[pc];
    let a = -1;
    let b = -1;
    if (o === RBX_OP_JMP) {
      a = xs[pc];
    } else if (o === RBX_OP_SPLIT) {
      a = xs[pc];
      b = ys[pc];
    } else if (o === RBX_OP_ASSERT) {
      if (rbxAssert(xs[pc], cps, pos)) {
        a = add32(pc, 1);
      }
    } else if (o === RBX_OP_MATCH) {
      run.matched = true;
    } else if (ln >= 0 && ln < list.length) {
      list[ln] = pc;
      ln = ln + 1;
    } else {
      fault();
      break;
    }
    // -1: no target. Every target is an instruction, and the stack holds
    // each instruction at most once.
    if (b >= 0) {
      if (b >= mark.length || sp < 0 || sp >= stack.length) {
        fault();
        break;
      }
      if (mark[b] !== gen) {
        mark[b] = gen;
        stack[sp] = b;
        sp = sp + 1;
      }
    }
    if (a >= 0) {
      if (a >= mark.length || sp < 0 || sp >= stack.length) {
        fault();
        break;
      }
      if (mark[a] !== gen) {
        mark[a] = gen;
        stack[sp] = a;
        sp = sp + 1;
      }
    }
  }
  run.nxtN = ln;
};

/**
 * Regexp#match?(subject): 1 when `re` matches somewhere in `subject`, 0 when
 * it does not, and -1 when `subject` is not valid UTF-8, where Ruby raises
 * ArgumentError instead of answering.
 */
export const rbxMatch = (re: RbxRegexp, subject: string): i32 => {
  const cps: i32[] = [];
  const ch = new RbxChar();
  let i = 0;
  while (i < toI32(subject.length)) {
    if (!rbxDecode(subject, i, ch)) {
      return -1;
    }
    if (ch.end <= i) {
      fault();
      return 0;
    }
    cps.push(ch.cp);
    i = ch.end;
  }
  const n = re.op.length;
  const run = new RbxRun(n);
  const sets = re.sets;
  const op = re.op;
  const xs = re.x;
  if (xs.length !== n) {
    fault();
    return 0;
  }
  // gen counts positions from 1, so a fresh mark (0) never equals it.
  run.gen = 1;
  rbxAdd(re, run, 0, cps, 0);
  const m = cps.length;
  for (let pos = 0; pos < m; pos++) {
    if (run.matched) {
      return 1;
    }
    // The threads at pos become `cur`; those after reading cps[pos], `nxt`.
    const cur = run.nxt;
    const curN = run.nxtN;
    run.nxt = run.cur;
    run.cur = cur;
    run.nxtN = 0;
    run.gen = add32(run.gen, 1);
    const c = cps[pos];
    if (curN > cur.length) {
      fault();
      return 0;
    }
    for (let t = 0; t < curN && t < cur.length; t++) {
      const pc = cur[t];
      if (pc < 0 || pc >= op.length || pc >= xs.length) {
        fault();
        return 0;
      }
      const o = op[pc];
      let ok = false;
      if (o === RBX_OP_ANY) {
        ok = c !== 10;
      } else if (o === RBX_OP_SET) {
        const s = xs[pc];
        if (s < 0 || s >= sets.length) {
          fault();
          return 0;
        }
        ok = rbxInSet(sets[s], c);
      }
      if (ok) {
        rbxAdd(re, run, pc + 1, cps, pos + 1);
      }
    }
    // A match may start at any position.
    rbxAdd(re, run, 0, cps, pos + 1);
  }
  return run.matched ? 1 : 0;
};
