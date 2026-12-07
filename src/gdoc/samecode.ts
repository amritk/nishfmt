// The pieces of a code check that Java and Kotlin share: FNV-1a hashing of
// bytes, a multiset of hashes, and the comment text that google-java-format's
// and ktfmt's comment rewriting (src/gdoc/comments.ts) keeps. That rewriting
// moves only whitespace, wraps a long `//` comment into more `//` lines, and
// puts a `*` before the lines of a `/**` comment that have none; so a comment
// is compared by its bytes that are not whitespace, a line comment without
// its leading slashes, and a `/**` comment without each later line's
// leading `*`. src/java/samecode.ts and src/kotlin/samecode.ts build on it.
//
// This is nishfmt's own code, not a port.

import { add32, atU8, sub32 } from "../core/arr";
import { fault } from "../core/fault";
import { Out } from "../core/out";

/** FNV-1a's 64-bit offset basis, 0xcbf29ce484222325. */
export const gscOffset = (): u64 => {
  const hi: u64 = 3421674724;
  const lo: u64 = 2216829733;
  return (hi << toU64(32)) | lo;
};

/** FNV-1a's 64-bit prime. */
const gscPrime = (): u64 => 1099511628211;

/** splitmix64's first multiplier, 0xbf58476d1ce4e5b9. */
const gscMixMul = (): u64 => {
  const hi: u64 = 3210233709;
  const lo: u64 = 484763065;
  return (hi << toU64(32)) | lo;
};

/** `h` with byte `b` hashed in. */
export const gscByte = (h: u64, b: i32): u64 => (h ^ toU64(b & 255)) * gscPrime();

/** `h` with bytes [a, e) of `src` hashed in. */
export const gscRange = (h0: u64, src: u8[], a: i32, e: i32): u64 => {
  let h = h0;
  for (let i = a < 0 ? 0 : a; i >= 0 && i < e && i < src.length; i++) {
    h = (h ^ toU64(src[i])) * gscPrime();
  }
  return h;
};

/** `h` with the eight bytes of `v` hashed in. */
export const gscU64 = (h0: u64, v: u64): u64 => {
  let h = h0;
  let x = v;
  for (let i = 0; i < 8; i++) {
    h = (h ^ (x & toU64(255))) * gscPrime();
    x = x >> toU64(8);
  }
  return h;
};

/** `h` with the bytes of `s` hashed in. */
export const gscStr = (h0: u64, s: string): u64 => {
  let h = h0;
  for (let i = 0; i < toI32(s.length); i++) {
    h = (h ^ toU64(s.charCodeAt(i) & 255)) * gscPrime();
  }
  return h;
};

/** A second hash of a hash, so that a multiset is two sums. */
export const gscMix = (h: u64): u64 => {
  let x = h ^ (h >> toU64(29));
  x = x * gscMixMul();
  return x ^ (x >> toU64(32));
};

/** Whitespace as the comment helpers and the lexers read it: space, tab, line breaks, form feed, vertical tab. */
export const gscIsWs = (c: i32): boolean => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;

/** A multiset of hashes, kept as a count and two sums. */
export class GscBag {
  sum: u64 = 0;
  mix: u64 = 0;
  n: i32 = 0;

  add(h: u64): void {
    this.sum = this.sum + h;
    this.mix = this.mix + gscMix(h);
    const n = this.n;
    if (n < 2147483647) {
      this.n = n + 1;
    }
  }

  same(o: GscBag): boolean {
    return this.n === o.n && this.sum === o.sum && this.mix === o.mix;
  }

  /** Makes this bag `o`'s copy. */
  copy(o: GscBag): void {
    this.sum = o.sum;
    this.mix = o.mix;
    this.n = o.n;
  }

  /**
   * Takes `o`'s hashes out of this bag (the sums wrap). A bag that did not
   * hold them all stands for no multiset, and is the same as one that does
   * but by chance.
   */
  take(o: GscBag): void {
    this.sum = this.sum - o.sum;
    this.mix = this.mix - o.mix;
    this.n = sub32(this.n, o.n);
  }

  clear(): void {
    this.sum = 0;
    this.mix = 0;
    this.n = 0;
  }
}

/** Adds each run of bytes of `buf[0, n)` that is not whitespace to `bag`. */
export const gscWords = (bag: GscBag, buf: u8[], n: i32): void => {
  let h = gscOffset();
  let inWord = false;
  for (let i = 0; i < n && i < buf.length; i++) {
    const c = toI32(buf[i]);
    if (gscIsWs(c)) {
      if (inWord) {
        bag.add(h);
        inWord = false;
      }
      continue;
    }
    if (!inWord) {
      h = gscOffset();
      inWord = true;
    }
    h = gscByte(h, c);
  }
  if (inWord) {
    bag.add(h);
  }
};

/**
 * Writes the text of the comment `src[a, e)` that its rewriting keeps into
 * `out`: for a line comment, its text with every slash read as a space (a
 * long one is wrapped into more lines that start with `//` again, and
 * `///x` comes out as `// /x`); for a block comment that starts with `/**`,
 * each line after the first without its leading whitespace and one `*`
 * (JavaCommentsHelper's indentJavadoc adds one where a line has none, and
 * the javadoc and KDoc formatters strip and write them again), and with
 * `trimStars`, without the stars (and spaces) before its closing `*\/` too; any other
 * block comment as it is. Whitespace is written as one space between words.
 */
export const gscCommentText = (src: u8[], a: i32, e: i32, trimStars: boolean, out: Out): void => {
  out.n = 0;
  if (a < 0 || e > src.length) {
    fault();
    return;
  }
  const len = sub32(e, a);
  if (len < 2) {
    return;
  }
  let i = a;
  let end = e;
  const line = atU8(src, add32(a, 1)) === 47;
  const starred = !line && len >= 5 && atU8(src, add32(a, 2)) === 42;
  if (starred && trimStars) {
    // From after `/**` to before the stars and spaces that end in `*/`
    // (ktfmt writes a closing `**/` as `* */`).
    i = add32(a, 3);
    end = sub32(e, 2);
    while (end > i && (atU8(src, sub32(end, 1)) === 42 || gscIsWs(atU8(src, sub32(end, 1))))) {
      end = sub32(end, 1);
    }
  }
  // Whether a line just began, and the lines after the first may lose a `*`.
  let lineStart = false;
  let space = false;
  for (; i >= 0 && i < end && i < src.length; i++) {
    const c = toI32(src[i]);
    if (c === 10 || c === 13) {
      lineStart = starred;
      space = true;
      continue;
    }
    if (gscIsWs(c) || (line && c === 47)) {
      space = true;
      continue;
    }
    if (lineStart) {
      lineStart = false;
      if (c === 42) {
        space = true;
        continue;
      }
    }
    if (space && out.n > 0) {
      out.byte(32);
    }
    space = false;
    out.byte(c);
  }
};

/** `h` with the bytes of `buf[0, n)` that are not whitespace hashed in. */
export const gscNonWs = (h0: u64, buf: u8[], n: i32): u64 => {
  let h = h0;
  for (let i = 0; i < n && i < buf.length; i++) {
    const c = toI32(buf[i]);
    if (!gscIsWs(c)) {
      h = (h ^ toU64(c)) * gscPrime();
    }
  }
  return h;
};
