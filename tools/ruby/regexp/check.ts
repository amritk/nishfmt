// Checks src/ruby/cfgregexp.ts against Ruby 3.3's Regexp#match?, as
// tools/ruby/regexp/gen.rb recorded it in cases.txt:
//
//   .nish/bin/nish tools/ruby/regexp/check.ts --link /tmp/rxcheck
//   /tmp/rxcheck tools/ruby/regexp/cases.txt
//
// (gen.rb describes the lines.) For each `A` pattern rbxCompile must accept it
// and rbxMatch answer each subject as Ruby did: 1, 0, or -1 where Ruby raised
// ArgumentError. For each `R` pattern rbxCompile must answer null. Neither may
// fault (src/core/fault.ts): its guards are on states ruled out. Prints each
// mismatch and exits 1 when there is one.

import { bytesText } from "../../../src/core/arr";
import { faulted, faultReset } from "../../../src/core/fault";
import { rbxCompile, rbxMatch } from "../../../src/ruby/cfgregexp";

const rxHex = (c: i32): i32 => {
  if (c >= 48 && c <= 57) {
    return c - 48;
  }
  if (c >= 97 && c <= 102) {
    return c - 87;
  }
  return -1;
};

/** The bytes the hex digits `t[a, e)` spell (`-` for none) as a string; null when malformed. */
const rxUnhex = (t: string, a: i32, e: i32): string | null => {
  const bytes: u8[] = [];
  if (e - a === 1 && t.charCodeAt(a) === 45) {
    return "";
  }
  let i = a;
  while (i + 1 < e) {
    const h = rxHex(t.charCodeAt(i));
    const l = rxHex(t.charCodeAt(i + 1));
    if (h < 0 || l < 0) {
      return null;
    }
    bytes.push(toU8(h * 16 + l));
    i += 2;
  }
  if (i !== e) {
    return null;
  }
  return bytesText(bytes, 0, bytes.length);
};

export const main = (): i32 => {
  if (process.argv.length < 2) {
    console.log("usage: check <cases.txt>");
    return 2;
  }
  const read = readFileSync(process.argv[1]);
  if (read.isErr()) {
    console.log(`cannot read ${process.argv[1]}`);
    return 2;
  }
  const text = read.unwrapOr("");
  const n = toI32(text.length);
  const subjects: string[] = [];
  let bad = 0;
  let total = 0;
  let lineNo = 0;
  let i = 0;
  while (i < n) {
    let eol = text.indexOf("\n", i);
    if (eol < 0) {
      eol = n;
    }
    lineNo++;
    const tab = text.indexOf("\t", i);
    const line = text.substring(i, tab >= 0 && tab < eol ? tab : eol);
    const shown = text.substring(i, eol);
    i = eol + 1;
    if (line.length === 0 || line.charCodeAt(0) === 35) {
      continue;
    }
    const parts: string[] = [];
    let f = 0;
    while (f <= toI32(line.length)) {
      let sp = line.indexOf(" ", f);
      if (sp < 0) {
        sp = toI32(line.length);
      }
      parts.push(line.substring(f, sp));
      f = sp + 1;
    }
    const kind = parts[0];
    const want = kind === "A" ? 3 : 2;
    const bytes: string | null = parts.length === want ? rxUnhex(parts[1], 0, toI32(parts[1].length)) : null;
    if (bytes === null || (kind !== "S" && kind !== "A" && kind !== "R")) {
      console.log(`line ${lineNo}: malformed`);
      bad++;
      continue;
    }
    if (kind === "S") {
      subjects.push(bytes);
      continue;
    }
    faultReset();
    const re = rbxCompile(bytes);
    if (faulted()) {
      console.log(`line ${lineNo}: compiling faulted: ${shown}`);
      bad++;
      continue;
    }
    if (kind === "R") {
      total++;
      if (re !== null) {
        console.log(`line ${lineNo}: accepted a pattern outside the subset: ${shown}`);
        bad++;
      }
      continue;
    }
    const answers = parts[2];
    if (answers.length !== subjects.length) {
      console.log(`line ${lineNo}: ${answers.length} answers for ${subjects.length} subjects`);
      bad++;
      continue;
    }
    if (re === null) {
      total++;
      console.log(`line ${lineNo}: refused a pattern in the subset: ${shown}`);
      bad++;
      continue;
    }
    for (let k = 0; k < subjects.length; k++) {
      total++;
      const a = answers.charCodeAt(k);
      const ruby = a === 49 ? 1 : a === 48 ? 0 : -1;
      faultReset();
      const got = rbxMatch(re, subjects[k]);
      if (faulted()) {
        console.log(`line ${lineNo}: match? faulted on subject ${k + 1}: ${shown}`);
        bad++;
      } else if (got !== ruby) {
        console.log(`line ${lineNo}: match? ${got} on subject ${k + 1}, Ruby ${ruby}: ${shown}`);
        bad++;
      }
    }
  }
  console.log(`${total} cases, ${bad} mismatches`);
  return bad === 0 && total > 0 ? 0 : 1;
};
