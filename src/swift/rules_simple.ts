// Small SwiftFormat rules: redundantBreak, strongOutlets, redundantLet,
// redundantLetError, redundantGet.
//
// Ported from SwiftFormat 0.64.7 (MIT License, Copyright (c) 2016 Nick
// Lockwood).

import { swCharacterIsUppercase } from "./unicode";
import { SwFormatter, swIndexBeforeWhere } from "./formatter";
import {
  swCurrentScope,
  swIsAccessorKeyword,
  swIsAttribute,
  swIsTypeKeywordStr,
  swLastSignificantKeyword,
  SW_EX_WHERE,
} from "./parsing";
import {
  SW_DELIM,
  SW_END,
  SW_IDENT,
  SW_KEYWORD,
  SW_LINEBREAK,
  SW_OP,
  SW_OP_INFIX,
  SW_OP_PREFIX,
  SW_SPACE,
  SW_START,
  SW_T_IDENTIFIER,
  SW_T_COMMENT,
  SW_T_NON_SPACE,
  SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK,
  SW_T_START_OF_SCOPE,
  SW_T_NON_SPACE_OR_LINEBREAK,
} from "./token";

// Token indices, token counts and line numbers stay below the token count, far from the
// i32 limits, so a sum or difference of them the prover cannot bound is written
// `toI32(toU32(a) + b)`: wrapping u32 arithmetic, exact for such values.

/** redundantBreak. */
export const swRuleRedundantBreak = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.kw(i, "break")) {
      continue;
    }
    const p = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (p >= 0 && f.tok(p, SW_START, ":")) {
      continue;
    }
    const n = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (n < 0 || f.k(n) !== SW_END) {
      continue;
    }
    let startIndex = f.indexBefore(SW_T_NON_SPACE, i);
    const endIndex = f.indexAfter(SW_T_NON_SPACE, i);
    if (startIndex < 0 || endIndex < 0) {
      continue;
    }
    const cs = swCurrentScope(f, i);
    if (cs < 0 || !f.tok(cs, SW_START, ":")) {
      continue;
    }
    if (f.k(startIndex) !== SW_LINEBREAK || f.k(endIndex) !== SW_LINEBREAK) {
      startIndex = toI32(toU32(startIndex) + 1);
    }
    f.removeTokens(startIndex, endIndex);
  }
};

/** strongOutlets. */
export const swRuleStrongOutlets = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.kw(i, "@IBOutlet")) {
      continue;
    }
    const varIndex = f.indexOfAfter(SW_KEYWORD, "var", 0, i);
    if (varIndex < 0) {
      continue;
    }
    let weakIndex = -1;
    for (let j = i; j < varIndex; j++) {
      if (f.tok(j, SW_IDENT, "weak")) {
        weakIndex = j;
        break;
      }
    }
    if (weakIndex < 0) {
      continue;
    }
    const ni = f.indexAfter(SW_T_IDENTIFIER, varIndex);
    if (ni < 0 || f.k(ni) !== SW_IDENT) {
      continue;
    }
    const lower = swLowercased(f.s(ni));
    if (lower.endsWith("delegate") || lower.endsWith("datasource")) {
      continue;
    }
    if (f.k(toI32(toU32(weakIndex) + 1)) === SW_SPACE) {
      f.removeToken(toI32(toU32(weakIndex) + 1));
    } else if (f.k(weakIndex - 1) === SW_SPACE) {
      f.removeToken(weakIndex - 1);
    }
    f.removeToken(weakIndex);
  }
};

/** String.lowercased() for ASCII letters (other bytes kept). Exact for the prefix and suffix
 *  tests it is used for (`sourcery:`, `delegate`, `todo:` ...): no other code point lowercases to
 *  ASCII except U+212A KELVIN SIGN (to `k`, which todos checks for) and U+0130 (to `i` + U+0307,
 *  which can match no ASCII key). */
export const swLowercased = (s: string): string => {
  const n = toI32(s.length);
  const parts: string[] = [];
  let from = 0;
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      parts.push(s.substring(from, i));
      parts.push(String.fromCharCode(c + 32));
      from = i + 1;
    }
  }
  if (from === 0) {
    return s;
  }
  parts.push(s.substring(from));
  return parts.join("");
};

/** index(before: i, where: one of `{`, `:`, `#if`): the (cached) current scope when it is one of
 *  those; the same backward scan otherwise answers -1, except past a `//` comment start. */
const swScopeStartBraceColonIf = (f: SwFormatter, i: i32): i32 => {
  const cs = f.indexBefore(SW_T_START_OF_SCOPE, i);
  if (cs < 0) {
    return -1;
  }
  if (f.tok(cs, SW_START, "{") || f.tok(cs, SW_START, ":") || f.tok(cs, SW_START, "#if")) {
    return cs;
  }
  if (f.tok(cs, SW_START, "//")) {
    return swIndexBeforeWhere(
      f,
      i,
      (g, j) => g.tok(j, SW_START, "{") || g.tok(j, SW_START, ":") || g.tok(j, SW_START, "#if"),
    );
  }
  return -1;
};

/** isInResultBuilder(at:). */
export const swIsInResultBuilder = (f: SwFormatter, i0: i32): boolean => {
  let i = i0;
  while (true) {
    const startIndex = swScopeStartBraceColonIf(f, i);
    if (startIndex < 0) {
      return false;
    }
    const prevIndex = swIndexBeforeWhere(f, startIndex, (g, j) => {
      const k = g.k(j);
      return !(k === SW_SPACE || k === SW_LINEBREAK || g.isComment(j)) && k !== SW_END;
    });
    if (prevIndex < 0) {
      return false;
    }
    if (f.tok(startIndex, SW_START, "{")) {
      const kw = swLastSignificantKeyword(f, startIndex, SW_EX_WHERE);
      if (kw.length !== 0 && swIsTypeKeywordStr(kw)) {
        if (f.k(prevIndex) === SW_START && i !== startIndex) {
          i = startIndex;
        } else {
          i = prevIndex;
        }
        continue;
      }
    }
    if (f.k(prevIndex) === SW_IDENT && swFirstIsUppercase(f.s(prevIndex))) {
      const l = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, prevIndex);
      if (
        l < 0 ||
        f.tok(l, SW_IDENT, "some") ||
        f.k(l) === SW_DELIM ||
        f.k(l) === SW_START ||
        f.k(l) === SW_END ||
        (f.k(l) === SW_OP && (f.a(l) === SW_OP_INFIX || f.a(l) === SW_OP_PREFIX))
      ) {
        return true;
      }
    }
    if (f.s(prevIndex) === "#Preview") {
      return true;
    }
    if (f.k(prevIndex) === SW_START && i !== startIndex) {
      i = startIndex;
    } else {
      i = prevIndex;
    }
  }
};

/** name.first?.isUppercase. */
export const swFirstIsUppercase = (s: string): boolean => s.length !== 0 && swCharacterIsUppercase(s, 0);

/** redundantLet. */
export const swRuleRedundantLet = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.tok(i, SW_IDENT, "_")) {
      continue;
    }
    const n = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (n >= 0 && f.tok(n, SW_DELIM, ":")) {
      continue;
    }
    const prevIndex = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (prevIndex < 0 || !(f.kw(prevIndex, "let") || f.kw(prevIndex, "var"))) {
      continue;
    }
    const nextNonSpace = f.indexAfter(SW_T_NON_SPACE_OR_LINEBREAK, prevIndex);
    if (nextNonSpace < 0) {
      continue;
    }
    const pt = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, prevIndex);
    if (pt >= 0) {
      if (
        f.kw(pt, "if") ||
        f.kw(pt, "guard") ||
        f.kw(pt, "while") ||
        f.tok(pt, SW_IDENT, "async") ||
        swIsAttribute(f, pt)
      ) {
        continue;
      }
      if (f.tok(pt, SW_DELIM, ",")) {
        const cs = swCurrentScope(f, i);
        if (!(cs >= 0 && f.tok(cs, SW_START, "("))) {
          continue;
        }
      }
    }
    if (swIsInResultBuilder(f, i)) {
      continue;
    }
    f.removeTokens(prevIndex, nextNonSpace);
  }
};

/** redundantLetError. */
export const swRuleRedundantLetError = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.kw(i, "catch")) {
      continue;
    }
    const letIndex = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (letIndex < 0 || !f.kw(letIndex, "let")) {
      continue;
    }
    const errorIndex = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, letIndex);
    if (errorIndex < 0 || !f.tok(errorIndex, SW_IDENT, "error")) {
      continue;
    }
    const scopeIndex = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, errorIndex);
    if (scopeIndex < 0 || !f.tok(scopeIndex, SW_START, "{")) {
      continue;
    }
    // SwiftFormat removes from `let` up to `{`. `let error` goes with the comments between the
    // two, as SwiftFormat removes it on purpose; those after `error` are not provably its own,
    // so nishfmt keeps them.
    const afterError = toI32(toU32(errorIndex) + 1);
    f.dropTokens(letIndex, afterError);
    // `{` moved back by the tokens dropped: scopeIndex - (afterError - letIndex).
    f.removeCode(letIndex, toI32(toU32(scopeIndex) - toU32(afterError) + toU32(letIndex)));
  }
};

/** redundantGet. */
export const swRuleRedundantGet = (f: SwFormatter): void => {
  for (let i = f.enumStart(); i >= 0; i = f.enumNext()) {
    if (!f.tok(i, SW_IDENT, "get") || !swIsAccessorKeyword(f, i, false)) {
      continue;
    }
    const prevIndex = f.indexBefore(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (prevIndex < 0 || !f.tok(prevIndex, SW_START, "{")) {
      continue;
    }
    const openIndex = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, i);
    if (openIndex < 0 || !f.tok(openIndex, SW_START, "{")) {
      continue;
    }
    const closeIndex = f.indexOfAfter(SW_END, "}", 0, openIndex);
    if (closeIndex < 0) {
      continue;
    }
    const nextIndex = f.indexAfter(SW_T_NON_SPACE_OR_COMMENT_OR_LINEBREAK, closeIndex);
    if (nextIndex < 0 || !f.tok(nextIndex, SW_END, "}")) {
      continue;
    }
    // SwiftFormat removes `get`'s `}` up to the property's, and the property's `{` up to
    // `get`'s, with the comments there. `get`, its braces and the comments on their lines go as
    // in SwiftFormat; the comments before `get` (on the property's `{` line, or on their own
    // above `get`) and those on their own lines after its `}` belong to the property, whose
    // getter survives as its body: nishfmt keeps them.
    const closeEnd = swLineEndAfter(f, closeIndex, nextIndex);
    if (closeEnd >= 0 && f.indexInType(SW_T_COMMENT, closeEnd, nextIndex) >= 0) {
      // `}` and the rest of its line go, and the linebreak before it when it starts the line.
      let s = closeIndex;
      while (s > openIndex && f.k(toI32(toU32(s) - 1)) === SW_SPACE) {
        s = toI32(toU32(s) - 1);
      }
      s = s > openIndex && f.k(toI32(toU32(s) - 1)) === SW_LINEBREAK ? toI32(toU32(s) - 1) : closeIndex;
      f.dropTokens(s, closeEnd);
    } else {
      f.dropTokens(closeIndex, nextIndex);
    }
    const lo = toI32(toU32(prevIndex) + 1);
    const hi = toI32(toU32(openIndex) + 1);
    if (f.indexInType(SW_T_COMMENT, lo, i) < 0) {
      f.dropTokens(lo, hi);
    } else {
      // Comments before `get`: they stay, and the body follows them. `get` goes up to its `{`,
      // and the linebreak before it when both `get` and the body start a line.
      let s = i;
      while (s > lo && f.k(toI32(toU32(s) - 1)) === SW_SPACE) {
        s = toI32(toU32(s) - 1);
      }
      const after = f.indexAfter(SW_T_NON_SPACE, openIndex);
      if (s > lo && f.k(toI32(toU32(s) - 1)) === SW_LINEBREAK && after >= 0 && f.k(after) === SW_LINEBREAK) {
        s = toI32(toU32(s) - 1);
      }
      f.dropTokens(s, hi);
    }
  }
};

/** The first linebreak after `i` and before `hi` outside a block comment, or -1. */
const swLineEndAfter = (f: SwFormatter, i: i32, hi: i32): i32 => {
  let depth = 0;
  for (let j = toI32(toU32(i) + 1); j < hi && j < f.count(); j++) {
    const k = f.k(j);
    if (k === SW_START && f.s(j) === "/*") {
      depth = toI32(toU32(depth) + 1);
    } else if (k === SW_END && f.s(j) === "*/" && depth > 0) {
      depth = depth - 1;
    } else if (k === SW_LINEBREAK && depth === 0) {
      return j;
    }
  }
  return -1;
};
