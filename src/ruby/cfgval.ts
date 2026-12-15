// Configuration values as RuboCop holds them after loading a YAML file:
// Ruby hashes (insertion-ordered), arrays and scalars, read through Psych's
// safe load (YAML 1.1 scalars, Symbol and Regexp allowed), and the hash
// operations ConfigLoaderResolver needs (merge, Array(), `|`).
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov) and Psych 5.1.2's ScalarScanner (MIT License, Copyright (c) 2009
// Aaron Patterson, et al.).

import { add32 } from "../core/arr";
import {
  YAML_ALIAS,
  YAML_MAP,
  YAML_PLAIN,
  YAML_SCALAR,
  YAML_ERR_DUPLICATE_KEY,
  YAML_SEQ,
  YamlStream,
  parseYaml,
} from "nish/yaml";

export const CV_NIL: i32 = 0;
export const CV_BOOL: i32 = 1;
export const CV_INT: i32 = 2;
export const CV_FLOAT: i32 = 3;
export const CV_STR: i32 = 4;
export const CV_SYM: i32 = 5;
export const CV_REGEXP: i32 = 6;
export const CV_SEQ: i32 = 7;
export const CV_MAP: i32 = 8;

/**
 * One value. A scalar's text is `s` (`true`/`false` for a boolean, the
 * decimal digits of an integer, Float#to_s of a float, a Regexp's
 * inspect); a sequence's elements and a hash's values are `items`, a
 * hash's keys `keys`, in insertion order.
 */
export class RbCv {
  kind: i32;
  s: string;
  items: RbCv[];
  keys: string[];
  constructor(kind: i32, s: string) {
    this.kind = kind;
    this.s = s;
    this.items = [];
    this.keys = [];
  }
}

export const cvNil = (): RbCv => new RbCv(CV_NIL, "");
export const cvStr = (s: string): RbCv => new RbCv(CV_STR, s);
export const cvBool = (b: boolean): RbCv => new RbCv(CV_BOOL, b ? "true" : "false");
export const cvMap = (): RbCv => new RbCv(CV_MAP, "");
export const cvSeq = (): RbCv => new RbCv(CV_SEQ, "");

/** Whether `v` is the boolean `b`. */
export const cvIs = (v: RbCv | null, b: boolean): boolean =>
  v !== null && v.kind === CV_BOOL && v.s === (b ? "true" : "false");

/** Ruby truthiness: anything but nil and false (an absent value is nil). */
export const cvTruthy = (v: RbCv | null): boolean => v !== null && v.kind !== CV_NIL && !cvIs(v, false);

/** Whether `v` is the string `s`. */
export const cvIsStr = (v: RbCv | null, s: string): boolean => v !== null && v.kind === CV_STR && v.s === s;

/** The index of key `k` in hash `m`, or -1. */
export const cvIndex = (m: RbCv, k: string): i32 => {
  const keys = m.keys;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === k) {
      return i;
    }
  }
  return -1;
};

/** `m[k]` of a hash, or null when `m` is no hash or has no key `k`. */
export const cvGet = (m: RbCv | null, k: string): RbCv | null => {
  if (m === null || m.kind !== CV_MAP) {
    return null;
  }
  const i = cvIndex(m, k);
  const items = m.items;
  if (i >= 0 && i < items.length) {
    return items[i];
  }
  return null;
};

/** `m.dig(a, b)` over hashes. */
export const cvDig = (m: RbCv | null, a: string, b: string): RbCv | null => cvGet(cvGet(m, a), b);

/** `m[k] = v`: in place when `k` is a key, else appended (Ruby keeps a key's first position). */
export const cvSet = (m: RbCv, k: string, v: RbCv): void => {
  const i = cvIndex(m, k);
  const items = m.items;
  if (i >= 0 && i < items.length) {
    items[i] = v;
    return;
  }
  m.keys.push(k);
  items.push(v);
};

/** `m.delete(k)`: the value, or null. */
export const cvDelete = (m: RbCv, k: string): RbCv | null => {
  const i = cvIndex(m, k);
  if (i < 0) {
    return null;
  }
  const keys: string[] = [];
  const items: RbCv[] = [];
  let old: RbCv | null = null;
  const mk = m.keys;
  const mi = m.items;
  for (let j = 0; j < mk.length && j < mi.length; j++) {
    if (j === i) {
      old = mi[j];
    } else {
      const v = mi[j];
      keys.push(mk[j]);
      items.push(v);
    }
  }
  m.keys = keys;
  m.items = items;
  return old;
};

/** A shallow copy of a hash (Hash#dup, Hash#merge's receiver). */
export const cvDup = (m: RbCv): RbCv => {
  const r = cvMap();
  const mk = m.keys;
  const mi = m.items;
  for (let j = 0; j < mk.length && j < mi.length; j++) {
    const v = mi[j];
    r.keys.push(mk[j]);
    r.items.push(v);
  }
  return r;
};

/** Ruby `==`: hashes compare by keys and values in any order, floats and integers by value. */
export const cvEq = (a: RbCv, b: RbCv): boolean => {
  if (a.kind === CV_MAP || b.kind === CV_MAP) {
    if (a.kind !== b.kind || a.keys.length !== b.keys.length) {
      return false;
    }
    const ak = a.keys;
    const ai = a.items;
    for (let j = 0; j < ak.length && j < ai.length; j++) {
      const w = cvGet(b, ak[j]);
      if (w === null || !cvEq(ai[j], w)) {
        return false;
      }
    }
    return true;
  }
  if (a.kind === CV_SEQ || b.kind === CV_SEQ) {
    if (a.kind !== b.kind || a.items.length !== b.items.length) {
      return false;
    }
    const ai = a.items;
    const bi = b.items;
    for (let j = 0; j < ai.length && j < bi.length; j++) {
      if (!cvEq(ai[j], bi[j])) {
        return false;
      }
    }
    return true;
  }
  if ((a.kind === CV_INT && b.kind === CV_FLOAT) || (a.kind === CV_FLOAT && b.kind === CV_INT)) {
    const f = a.kind === CV_FLOAT ? a.s : b.s;
    const i = a.kind === CV_INT ? a.s : b.s;
    return f === `${i}.0`;
  }
  return a.kind === b.kind && a.s === b.s;
};

/** Kernel#Array: nil is [], an array itself, anything else one element (a hash: null, refused). */
export const cvArray = (v: RbCv | null): RbCv[] | null => {
  if (v === null || v.kind === CV_NIL) {
    const none: RbCv[] = [];
    return none;
  }
  if (v.kind === CV_SEQ) {
    return v.items;
  }
  if (v.kind === CV_MAP) {
    return null;
  }
  return [v];
};

/** `Array(a) | Array(b)`: a's elements, then b's not already there; null for a hash. */
export const cvUnion = (a: RbCv | null, b: RbCv | null): RbCv | null => {
  const xs = cvArray(a);
  const ys = cvArray(b);
  if (xs === null || ys === null) {
    return null;
  }
  const r = cvSeq();
  for (const x of xs) {
    cvAddNew(r, x);
  }
  for (const y of ys) {
    cvAddNew(r, y);
  }
  return r;
};

/** Appends `x` to array `r` unless it holds an equal element. */
const cvAddNew = (r: RbCv, x: RbCv): void => {
  for (const y of r.items) {
    if (cvEq(x, y)) {
      return;
    }
  }
  r.items.push(x);
};

/** What cvI32 answers for a value that is no Integer that fits i32. */
export const CV_NO_I32: i64 = toI64(1) << toI64(40);

/** The value of Integer `v` when it fits i32, else CV_NO_I32 (not an Integer, or too large). */
export const cvI32 = (v: RbCv | null): i64 => {
  if (v === null || v.kind !== CV_INT) {
    return CV_NO_I32;
  }
  const s = v.s;
  const n = toI32(s.length);
  const neg = n > 0 && s.charCodeAt(0) === 45;
  const from = neg ? 1 : 0;
  // At most ten digits, so the value stays far inside i64.
  if (from >= n || n - from > 10) {
    return CV_NO_I32;
  }
  let r: i64 = 0;
  for (let i = from; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57 || r > toI64(1000000000) * toI64(10)) {
      return CV_NO_I32;
    }
    r = r * toI64(10) + toI64(c - 48);
  }
  if (neg) {
    r = -r;
  }
  return r >= toI64(-2147483648) && r <= toI64(2147483647) ? r : CV_NO_I32;
};

/**
 * Whether `v` has the type a cop reads a parameter as (cfg_accept.ts):
 * `int` an Integer that fits i32, `bool` true or false, `str` a String,
 * `strs` and `pats` a list of Strings.
 */
export const cvHasType = (v: RbCv | null, type: string): boolean => {
  if (v === null) {
    return false;
  }
  if (type === "int") {
    return cvI32(v) !== CV_NO_I32;
  }
  if (type === "bool") {
    return v.kind === CV_BOOL;
  }
  if (type === "str") {
    return v.kind === CV_STR;
  }
  if (type === "strs" || type === "pats") {
    if (v.kind !== CV_SEQ) {
      return false;
    }
    for (const x of v.items) {
      if (x.kind !== CV_STR) {
        return false;
      }
    }
    return true;
  }
  return false;
};

/** Whether array `v` holds the string `s` (`Array#include?`). */
export const cvIncludesStr = (v: RbCv | null, s: string): boolean => {
  if (v === null || v.kind !== CV_SEQ) {
    return false;
  }
  for (const x of v.items) {
    if (x.kind === CV_STR && x.s === s) {
      return true;
    }
  }
  return false;
};

// ---- Psych's plain scalars -------------------------------------------------

const cvB = (s: string, i: i32): i32 => (i >= 0 && i < toI32(s.length) ? s.charCodeAt(i) : -1);

const cvDigit = (c: i32): boolean => c >= 48 && c <= 57;

/** `[[:alpha:]_\s!@#$%^&*(){}<>|/\\~;=]` of the first ScalarScanner test (any byte past ASCII counts as alpha). */
const cvStringish = (c: i32): boolean => {
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) {
    return true;
  }
  return (
    c === 95 ||
    c === 32 ||
    c === 9 ||
    c === 10 ||
    c === 11 ||
    c === 12 ||
    c === 13 ||
    c === 33 ||
    c === 64 ||
    c === 35 ||
    c === 36 ||
    c === 37 ||
    c === 94 ||
    c === 38 ||
    c === 42 ||
    c === 40 ||
    c === 41 ||
    c === 123 ||
    c === 125 ||
    c === 60 ||
    c === 62 ||
    c === 124 ||
    c === 47 ||
    c === 92 ||
    c === 126 ||
    c === 59 ||
    c === 61
  );
};

/** ASCII lower case. */
const cvLower = (s: string): string => {
  let r = "";
  for (let i = 0; i < toI32(s.length); i++) {
    const c = s.charCodeAt(i);
    r = `${r}${String.fromCharCode(c >= 65 && c <= 90 ? c + 32 : c)}`;
  }
  return r;
};

/** Whether `s` is `[-+]?(0|[1-9][0-9]*)`, the decimal integers read here. */
const cvSimpleInt = (s: string): boolean => {
  const n = toI32(s.length);
  let i = 0;
  if (cvB(s, 0) === 45 || cvB(s, 0) === 43) {
    i = 1;
  }
  if (i >= n) {
    return false;
  }
  if (cvB(s, i) === 48) {
    return i + 1 === n;
  }
  for (let j = i; j < n; j++) {
    if (!cvDigit(cvB(s, j))) {
      return false;
    }
  }
  return true;
};

/** Whether `s` is `[-+]?[0-9]+\.[0-9]+`, the floats read here. */
const cvSimpleFloat = (s: string): boolean => {
  const n = toI32(s.length);
  let i = 0;
  if (cvB(s, 0) === 45 || cvB(s, 0) === 43) {
    i = 1;
  }
  const a = i;
  while (i < n && cvDigit(cvB(s, i))) {
    i++;
  }
  if (i === a || i >= n || cvB(s, i) !== 46) {
    return false;
  }
  i++;
  const b = i;
  while (i < n && cvDigit(cvB(s, i))) {
    i++;
  }
  return i === n && i > b;
};

/** Float#to_s of a simple float: leading zeros and trailing fraction zeros dropped, one digit kept. */
const cvFloatText = (s: string): string => {
  const n = toI32(s.length);
  let sign = "";
  let i = 0;
  if (cvB(s, 0) === 45) {
    sign = "-";
    i = 1;
  } else if (cvB(s, 0) === 43) {
    i = 1;
  }
  const dot = s.indexOf(".");
  if (dot < i) {
    return s;
  }
  // i <= dot < n: the bounds below cannot overflow.
  if (dot < 0 || dot >= n) {
    return s;
  }
  const first = dot - 1;
  const last = add32(dot, 2);
  let a = i;
  while (a < first && cvB(s, a) === 48) {
    a++;
  }
  let e = n;
  while (e > last && e > 0 && cvB(s, e - 1) === 48) {
    e--;
  }
  return `${sign}${s.substring(a, e)}`;
};

/** The integer text Integer() gives for a simple integer: no `+`, no leading zeros. */
const cvIntText = (s: string): string => {
  if (cvB(s, 0) === 43) {
    return s.substring(1, toI32(s.length));
  }
  return s;
};

/**
 * ScalarScanner#tokenize of a plain scalar, for the forms a configuration
 * uses: nil, booleans, decimal integers and floats, symbols and strings.
 * A form it reads otherwise (a time, a date, a sexagesimal, octal, hex or
 * binary integer, `.inf`, a float with an exponent) is null: refused.
 */
const cvPlain = (s: string): RbCv | null => {
  const n = toI32(s.length);
  if (n === 0) {
    return cvNil();
  }
  const c0 = cvB(s, 0);
  const c1 = cvB(s, 1);
  const lead = cvStringish(c0) || (!(cvDigit(c0) || c0 === 46 || c0 === 58 || c0 === 45) && cvStringish(c1));
  if (lead || s.indexOf("\n") >= 0) {
    if (n > 5) {
      return cvStr(s);
    }
    const l = cvLower(s);
    if (
      !(
        l.startsWith("y") ||
        l.startsWith("t") ||
        l.startsWith("o") ||
        l.startsWith("n") ||
        l.startsWith("f") ||
        l.startsWith("~")
      )
    ) {
      return cvStr(s);
    }
    if (s === "~" || l === "null") {
      return cvNil();
    }
    if (l === "yes" || l === "true" || l === "on") {
      return cvBool(true);
    }
    if (l === "no" || l === "false" || l === "off") {
      return cvBool(false);
    }
    return cvStr(s);
  }
  if (c0 === 58 && n > 1) {
    const q = cvB(s, 1);
    if (q === 34 || q === 39) {
      return null;
    }
    return new RbCv(CV_SYM, s.substring(1, n));
  }
  if (cvSimpleInt(s)) {
    return new RbCv(CV_INT, cvIntText(s));
  }
  if (cvSimpleFloat(s)) {
    return new RbCv(CV_FLOAT, cvFloatText(s));
  }
  // What is left is a time, a date, an infinity or NaN, a sexagesimal, a
  // float or a legacy integer to Psych, or else a string. Each of those
  // forms matches the whole scalar and is written only with digits, `+ - .
  // : _ ,`, whitespace and the letters of hexadecimal digits, `x`, `inf`,
  // `nan`, `T` and `Z` in either case; a scalar with any other byte is a
  // string. One without is left to the tests this reader does not make.
  for (let i = 0; i < n; i++) {
    const c = cvB(s, i);
    if (cvDigit(c) || c === 46 || c === 58 || c === 95 || c === 44 || c === 43 || c === 45) {
      continue;
    }
    if (c === 32 || c === 9 || c === 13 || c === 12 || c === 11) {
      continue;
    }
    const l = c >= 65 && c <= 90 ? c + 32 : c;
    if ((l >= 97 && l <= 102) || l === 120 || l === 105 || l === 110 || l === 116 || l === 122) {
      continue;
    }
    return cvStr(s);
  }
  return null;
};

// ---- YAML to values ----------------------------------------------------------

/** Why a YAML text could not be read as RuboCop reads it, when it could not. */
export class RbcYamlRead {
  why: string = "";
  constructor() {}
}

const cvFromNode = (st: YamlStream, node: i32, rd: RbcYamlRead, depth: i32): RbCv => {
  if (depth > 100) {
    rd.why = "configuration nested too deeply";
    return cvNil();
  }
  if (node < 0) {
    return cvNil();
  }
  const kind = st.kind(node);
  if (kind === YAML_ALIAS) {
    return cvFromNode(st, st.target(node), rd, depth + 1);
  }
  const tag = st.tag(node);
  if (kind === YAML_SCALAR) {
    const text = st.text(node);
    if (tag === "!ruby/regexp") {
      return new RbCv(CV_REGEXP, text);
    }
    if (tag.length !== 0 && tag !== "!") {
      rd.why = `YAML tag ${tag}`;
      return cvNil();
    }
    if (st.style(node) === YAML_PLAIN && tag.length === 0) {
      const v = cvPlain(text);
      if (v === null) {
        rd.why = `YAML scalar \`${text}\``;
        return cvNil();
      }
      return v;
    }
    return cvStr(text);
  }
  if (tag.length !== 0) {
    rd.why = `YAML tag ${tag}`;
    return cvNil();
  }
  if (kind === YAML_SEQ) {
    const r = cvSeq();
    const k = st.count(node);
    for (let i = 0; i < k; i++) {
      r.items.push(cvFromNode(st, st.child(node, i), rd, depth + 1));
    }
    return r;
  }
  if (kind === YAML_MAP) {
    const r = cvMap();
    const k = st.count(node);
    for (let i = 0; i < k; i++) {
      const pair = st.child(node, i);
      const kn = st.key(pair);
      let key = "";
      if (kn >= 0) {
        if (st.kind(kn) !== YAML_SCALAR || st.tag(kn).length !== 0) {
          rd.why = "a configuration key that is not a string";
          return r;
        }
        key = st.text(kn);
        if (st.style(kn) === YAML_PLAIN) {
          const kv = cvPlain(key);
          if (kv === null || kv.kind !== CV_STR) {
            rd.why = `the configuration key \`${key}\`, which YAML reads as no string`;
            return r;
          }
          if (key === "<<") {
            rd.why = "a YAML merge key";
            return r;
          }
        }
      } else {
        rd.why = "a configuration key that is not a string";
        return r;
      }
      cvSet(r, key, cvFromNode(st, st.value(pair), rd, depth + 1));
    }
    return r;
  }
  rd.why = "a YAML node this reader does not take";
  return cvNil();
};

/**
 * The first document of `text` as Psych.safe_load reads it (duplicate keys
 * allowed, the last winning), or null when `text` is no YAML (rd.why says
 * why) or reads as anything this port does not take.
 */
export const cvParseYaml = (text: string, rd: RbcYamlRead): RbCv | null => {
  // parseYaml's defaults (parseYamlWith may panic): a repeated key is an
  // error there and not to Psych, so that one is let through; a `<<` key,
  // which the defaults read as a merge key, is refused below.
  const st = parseYaml(text);
  for (let i = 0; i < st.diagnosticCount(); i++) {
    if (!st.diagnosticIsWarning(i) && st.diagnosticCode(i) !== YAML_ERR_DUPLICATE_KEY) {
      rd.why = "the configuration is no valid YAML";
      return null;
    }
  }
  if (st.documentCount() === 0) {
    return cvNil();
  }
  if (st.documentCount() > 1) {
    rd.why = "a configuration of more than one YAML document";
    return null;
  }
  const v = cvFromNode(st, st.documentRoot(0), rd, 0);
  return rd.why.length === 0 ? v : null;
};
