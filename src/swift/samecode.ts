// Whether a SwiftFormat rule kept what it may not change.
//
// SwiftFormat's rules rewrite code by design: redundantSelf drops `self.`,
// unusedArguments renames a parameter `_`, sortImports and modifierOrder
// reorder, and so on, each a meaning-preserving rewrite that is its
// formatting. So the input's and the output's tokens cannot be compared
// whole, as C++'s and Dart's are. What can be checked is what each rule is
// allowed to touch. The formatter keeps a ledger of the tokens every edit
// removes and inserts (SwFormatter.lgAdd), by class:
//
// - code: every token but whitespace, linebreaks, commas, comments and
//   string bodies;
// - commas;
// - string bodies: the text of a string literal outside its interpolations;
// - comments: their delimiters and bodies, without whitespace (a rule may
//   re-indent a comment or put a space after `//`);
// - dropped comments: the comments an edit removes or inserts while the
//   rule removes a construct SwiftFormat deletes on purpose with its own
//   comments (SwFormatter.dropTokens), kept apart from the others.
//
// A class's ledger is a multiset (a count and two sums of hashes), so a
// token moved from one place to another leaves it unchanged. After each
// rule runs, swNetHeld checks the classes the rule may not change are as
// they were: a layout rule (indent, braces, sortImports' neighbours that
// only move whitespace or tokens) changes none of them, but wrapArguments
// removes a trailing comma as it unwraps; a rule that rewrites code changes
// no string or comment, but where it is named below. A rule that removes a
// redundant or duplicate construct (a `==` or an init the compiler
// synthesizes, a duplicate import, a redundant type, `.init`, `get {`,
// `= nil`, `-> Void` or `let error`) drops the construct's own comments
// with it as SwiftFormat does, through dropTokens, and only those: its other
// edits still may not change a comment. Where SwiftFormat deletes the
// comments of code it rewrites into another form or next to what it removes
// (unusedArguments, redundantVariable, sortImports,
// simplifyGenericConstraints, the property's comments around a removed
// `get {`, those before `= nil` or after `let error`, after a redundant
// pattern's `let`, around a redundant SwiftUI `Group`'s body:
// SwFormatter.removeCode; in what preferForLoop, nestedIf and
// trailingClosures rewrite: SwFormatter.commentsIn) or
// writes other code than it means to (redundantPattern's type before the case,
// repeatedGuard's `guard a,, b`, modifierOrder dropping a repeated
// modifier), the port keeps the comment or the code (tools/swift/NOTES.md,
// Code check). A rule that breaks its class is a nishfmt bug: the file is
// left untouched, reported as a formatter fault.
//
// swNetAllows is the one place the allowances are made. It cannot see a
// code rule writing the wrong code (unusedArguments' `$ _:` once deleted a
// `_`).

import { SW_COMMENT, SW_DELIM, SW_END, SW_LINEBREAK, SW_SPACE, SW_START, SW_STRBODY } from "./token";

/** The ledger's classes, and its length: three u64s per class. */
export const SW_NET_CODE: i32 = 0;
export const SW_NET_STRING: i32 = 1;
export const SW_NET_COMMENT: i32 = 2;
export const SW_NET_COMMA: i32 = 3;
export const SW_NET_DROPPED: i32 = 4;
export const SW_NET_LEN: i32 = 15;

/** Where class `c`'s three u64s start in the ledger. */
export const swNetBase = (c: i32): i32 =>
  c === SW_NET_CODE ? 0 : c === SW_NET_STRING ? 3 : c === SW_NET_COMMENT ? 6 : c === SW_NET_COMMA ? 9 : 12;

// What a rule may change, swNetAllows' bits.
const SW_MAY_CODE: i32 = 1;
const SW_MAY_STRINGS: i32 = 2;
const SW_MAY_COMMENTS: i32 = 4;
const SW_MAY_COMMAS: i32 = 8;
const SW_MAY_DROP: i32 = 16;

/**
 * The ledger class of token (k, s), or -1 for whitespace and linebreaks, and
 * for an empty string body, which holds nothing (trailingSpace removes one
 * with the indentation of a blank line in a multiline string).
 */
export const swNetClass = (k: i32, s: string): i32 => {
  if (k === SW_SPACE || k === SW_LINEBREAK) {
    return -1;
  }
  if (k === SW_STRBODY) {
    return s.length === 0 ? -1 : SW_NET_STRING;
  }
  if (k === SW_COMMENT || (k === SW_START && (s === "//" || s === "/*")) || (k === SW_END && s === "*/")) {
    return SW_NET_COMMENT;
  }
  if (k === SW_DELIM && s === ",") {
    return SW_NET_COMMA;
  }
  return SW_NET_CODE;
};

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
const swFnvOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const swFnvPrime = (): u64 => 1099511628211;

/** splitmix64's first multiplier, 0xbf58476d1ce4e5b9. */
const swMixMul = (): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  return (hi << toU64(32)) | lo;
};

/** The hash of `s`, without its whitespace when `dropWs`. */
export const swNetHash = (s: string, dropWs: boolean): u64 => {
  let h = swFnvOffset();
  const n = toI32(s.length);
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i) & 255;
    if (dropWs && ((c >= 9 && c <= 13) || c === 32)) {
      continue;
    }
    h = (h ^ toU64(c)) * swFnvPrime();
  }
  return h;
};

/** A second hash of a hash, so that a multiset is two sums. */
export const swNetMix = (h: u64): u64 => {
  let x = h ^ (h >> toU64(29));
  x = x * swMixMul();
  return x ^ (x >> toU64(32));
};

// The layout rules: they change whitespace and linebreaks, and move tokens.
const SW_NET_LAYOUT_RULES: string =
  " blankLineAfterImports blankLinesAroundMark blankLinesAtEndOfScope blankLinesAtStartOfScope " +
  " blankLinesBetweenChainedFunctions blankLinesBetweenImports blankLinesBetweenScopes braces " +
  " consecutiveBlankLines consecutiveSpaces consistentSwitchCaseSpacing " +
  " docCommentsBeforeModifiers elseOnSameLine emptyBraces indent leadingDelimiters " +
  " linebreakAtEndOfFile linebreaks modifierOrder modifiersOnSameLine sortImports " +
  " spaceAroundBraces spaceAroundBrackets spaceAroundComments spaceAroundGenerics " +
  " spaceAroundOperators spaceAroundParens spaceInsideBraces spaceInsideBrackets " +
  " spaceInsideComments spaceInsideGenerics spaceInsideParens trailingSpace " +
  " wrapFunctionBodies wrapIfStatementBodies wrapLoopBodies wrapMultilineStatementBraces " +
  " wrapPropertyBodies ";

// The rules that rewrite comments: `//` to `///` and back, the file name in the header, `TODO:`.
const SW_NET_COMMENT_RULES: string = " docComments headerFileName todos ";

// The rules that delete strings: `case a = "a"` loses its raw value; extensionAttributes
// and repeatedGuard keep one of two copies of an attribute or a guard's body.
const SW_NET_STRING_RULES: string = " extensionAttributes redundantRawValues repeatedGuard ";

// The layout rules that also remove a trailing comma: wrapArguments, as it unwraps.
const SW_NET_COMMA_RULES: string = " wrapArguments ";

// The rules that remove a construct with its own comments (SwFormatter.dropTokens), as
// SwiftFormat does by design: duplicateImports removes an ImportRange, the comments on the
// import's lines with it (parseImports extends the range over the comment lines above the
// import too, which nishfmt keeps: they are not provably the duplicate's); redundantEquatable
// and redundantMemberwiseInit remove a Declaration's range, which takes in its leading
// comments (RedundantMemberwiseInit.swift: "the declaration's range which includes leading
// comments"; it keeps an init with a doc comment or a comment in its body); redundantType
// removes the type annotation or the type before `.init` / a literal, redundantInit `.init`,
// and redundantGet `get` up to its `{` and its `}` with the rest of that line;
// redundantNilInit `= nil` (the comments between `=` and `nil`), redundantVoidReturnType
// `-> Void` (between `->` and the end of the type), redundantLetError `let error` (between the
// two), redundantEmptyView `else { EmptyView() }` (in the expression), redundantThrows a test's
// `throws` (in `throws(...)` and before its `(`), and sortTypealiases a repeated type of a
// composition (its element, which takes in the comment lines above it and the comment after it
// on its line: SwFormatter.lgDropComments). The comments next to such a construct but outside
// it stay (SwFormatter.removeCode).
const SW_NET_DROP_RULES: string =
  " duplicateImports redundantEmptyView redundantEquatable redundantGet redundantInit redundantLetError " +
  " redundantMemberwiseInit redundantNilInit redundantThrows redundantType redundantVoidReturnType " +
  " sortTypealiases ";

/**
 * What the rule `name` may change: SW_MAY_CODE (with commas), SW_MAY_COMMAS,
 * SW_MAY_STRINGS, SW_MAY_COMMENTS and SW_MAY_DROP. A layout rule changes none
 * of them, the comma rules only commas; a comment rule only comments; any
 * other rule rewrites code, the string rules strings too, and the drop rules
 * drop the comments of what they remove.
 */
const swNetAllows = (name: string): i32 => {
  const key = ` ${name} `;
  const drop = SW_NET_DROP_RULES;
  if (drop.indexOf(key) >= 0) {
    return SW_MAY_CODE | SW_MAY_COMMAS | SW_MAY_DROP;
  }
  const layout = SW_NET_LAYOUT_RULES;
  const commas = SW_NET_COMMA_RULES;
  const comments = SW_NET_COMMENT_RULES;
  const strings = SW_NET_STRING_RULES;
  if (layout.indexOf(key) >= 0) {
    return 0;
  }
  if (commas.indexOf(key) >= 0) {
    return SW_MAY_COMMAS;
  }
  if (comments.indexOf(key) >= 0) {
    return SW_MAY_COMMENTS;
  }
  if (strings.indexOf(key) >= 0) {
    return SW_MAY_CODE | SW_MAY_COMMAS | SW_MAY_STRINGS;
  }
  return SW_MAY_CODE | SW_MAY_COMMAS;
};

/** Whether ledger class `c` of `lg` is as it was, all three sums zero. */
const swNetClassHeld = (lg: u64[], c: i32): boolean => {
  const b = swNetBase(c);
  const zero: u64 = 0;
  if (lg.length < SW_NET_LEN || b < 0 || b > 12) {
    return false;
  }
  return lg[b] === zero && lg[b + 1] === zero && lg[b + 2] === zero;
};

/** Whether the ledger `lg` of one run of the rule `name` changed only what the rule may change. */
export const swNetHeld = (lg: u64[], name: string): boolean => {
  const may = swNetAllows(name);
  return (
    ((may & SW_MAY_CODE) !== 0 || swNetClassHeld(lg, SW_NET_CODE)) &&
    ((may & SW_MAY_COMMAS) !== 0 || swNetClassHeld(lg, SW_NET_COMMA)) &&
    ((may & SW_MAY_STRINGS) !== 0 || swNetClassHeld(lg, SW_NET_STRING)) &&
    ((may & SW_MAY_COMMENTS) !== 0 || swNetClassHeld(lg, SW_NET_COMMENT)) &&
    ((may & SW_MAY_DROP) !== 0 || swNetClassHeld(lg, SW_NET_DROPPED))
  );
};
