// Paths as RuboCop's configuration reads them: Ruby's File.expand_path,
// File.dirname, File.basename and Pathname#relative_path_from on absolute
// paths (all lexical, none reads the file system, but for expand_path on
// Windows), PathUtil's relative_path, match_path?, hidden_file? and
// hidden_dir?, and File.fnmatch? with FNM_PATHNAME, FNM_EXTGLOB and
// FNM_DOTMATCH (dir.c's fnmatch, fnmatch_helper, bracket and
// ruby_brace_expand).
//
// On Windows a path's root is `X:/` or `//server/share`, File.expand_path
// takes `\\` as `/` and gives a short last component the case it has on disk,
// and fnmatch still tells case (tools/ruby/NOTES.md, "Windows").
//
// Ported from RuboCop 1.92.3 (MIT License, Copyright (c) 2012-24 Bozhidar
// Batsov) and Ruby 3.3.6's dir.c, file.c, win32/file.c and pathname.rb (Ruby
// License, BSD-2-Clause, Copyright (C) 1993-2007 Yukihiro Matsumoto).

import { add32 } from "../core/arr";

/** File::FNM_DOTMATCH. */
export const RBC_FNM_DOTMATCH: i32 = 4;
/** File::FNM_PATHNAME. */
export const RBC_FNM_PATHNAME: i32 = 2;
/** File::FNM_EXTGLOB. */
export const RBC_FNM_EXTGLOB: i32 = 16;

/** The byte at `i`, or 0 past either end (C's terminating NUL). */
const rbcB = (s: string, i: i32): i32 => (i >= 0 && i < toI32(s.length) ? s.charCodeAt(i) : 0);

/** The length of the UTF-8 character that starts with byte `c` (1 for a stray byte). */
const rbcCharLen = (c: i32): i32 => {
  if (c >= 0xf0 && c < 0xf8) {
    return 4;
  }
  if (c >= 0xe0) {
    return c < 0xf0 ? 3 : 1;
  }
  if (c >= 0xc0) {
    return 2;
  }
  return 1;
};

/** `i` moved past the character at `i` (Inc), never past the end. */
const rbcInc = (s: string, i: i32): i32 => {
  const n = toI32(s.length);
  if (i < 0 || i >= n) {
    return n;
  }
  const k = rbcCharLen(s.charCodeAt(i));
  return n - i < k ? n : add32(i, k);
};

/** The code point of the UTF-8 character at `i` (its first byte for a stray one). */
const rbcCodePoint = (s: string, i: i32): i32 => {
  const c = rbcB(s, i);
  const k = rbcCharLen(c);
  if (k === 1) {
    return c;
  }
  let v = k === 2 ? c & 0x1f : k === 3 ? c & 0x0f : c & 0x07;
  for (let j = 1; j < k; j++) {
    const p = add32(i, j);
    if (p < 0 || p >= toI32(s.length)) {
      return c;
    }
    v = (v << 6) | (s.charCodeAt(p) & 0x3f);
  }
  return v;
};

/** Whether `a[ai, ai + n)` and `b[bi, bi + n)` are the same bytes. */
const rbcSameBytes = (a: string, ai: i32, b: string, bi: i32, n: i32): boolean => {
  for (let j = 0; j < n; j++) {
    const x = rbcB(a, add32(ai, j));
    if (x === 0 || x !== rbcB(b, add32(bi, j))) {
      return false;
    }
  }
  return true;
};

/** Where one `fnmatch_helper` stopped, in the pattern and in the string. */
class RbcFnPos {
  p: i32 = 0;
  s: i32 = 0;
  constructor() {}
}

/** bracket: the pattern index past the `]` when `[` at `p0 - 1` matches the character at `s0`, else -1. */
const rbcBracket = (pat: string, p0: i32, str: string, s0: i32): i32 => {
  const pend = toI32(pat.length);
  let p = p0;
  let ok = false;
  let not = false;
  if (p >= pend) {
    return -1;
  }
  if (rbcB(pat, p) === 33 || rbcB(pat, p) === 94) {
    not = true;
    p++;
  }
  const slen = s0 >= 0 && s0 <= toI32(str.length) ? toI32(str.length) - s0 : 0;
  while (p >= 0 && p < pend && rbcB(pat, p) !== 93) {
    let t1 = p;
    if (rbcB(pat, t1) === 92) {
      t1++;
    }
    if (rbcB(pat, t1) === 0) {
      return -1;
    }
    const r = rbcCharLen(rbcB(pat, t1));
    p = add32(t1, r);
    if (p >= pend) {
      return -1;
    }
    if (rbcB(pat, p) === 45 && rbcB(pat, p + 1) !== 93) {
      let t2 = p + 1;
      if (rbcB(pat, t2) === 92) {
        t2 = add32(t2, 1);
      }
      if (rbcB(pat, t2) === 0) {
        return -1;
      }
      const r2 = rbcCharLen(rbcB(pat, t2));
      p = add32(t2, r2);
      if (ok) {
        continue;
      }
      if ((r <= slen && rbcSameBytes(pat, t1, str, s0, r)) || (r2 <= slen && rbcSameBytes(pat, t2, str, s0, r2))) {
        ok = true;
        continue;
      }
      const c1 = rbcCodePoint(str, s0);
      if (c1 < rbcCodePoint(pat, t1)) {
        continue;
      }
      if (c1 > rbcCodePoint(pat, t2)) {
        continue;
      }
      ok = true;
    } else {
      if (ok) {
        continue;
      }
      if (r <= slen && rbcSameBytes(pat, t1, str, s0, r)) {
        ok = true;
      }
    }
  }
  if (rbcB(pat, p) !== 93) {
    return -1;
  }
  return ok === not ? -1 : add32(p, 1);
};

/** dir.c's UNESCAPE: past a `\\`. */
const rbcUnesc = (pat: string, q: i32): i32 => (rbcB(pat, q) === 92 ? add32(q, 1) : q);

/** fnmatch_helper from `pos`: 0 on a match, 1 on none; `pos` is left where it stopped. */
const rbcFnHelper = (pat: string, str: string, flags: i32, pos: RbcFnPos): i32 => {
  const period = (flags & RBC_FNM_DOTMATCH) === 0;
  const pathname = (flags & RBC_FNM_PATHNAME) !== 0;
  let p = pos.p;
  let s = pos.s;
  let ptmp = -1;
  let stmp = -1;
  if (period && rbcB(str, s) === 46 && rbcB(pat, rbcUnesc(pat, p)) !== 46) {
    pos.p = p;
    pos.s = s;
    return 1;
  }
  let guard = 0;
  while (guard >= 0 && guard < 1000000) {
    guard++;
    const pc = rbcB(pat, p);
    const sEnd = rbcB(str, s) === 0 || (pathname && rbcB(str, s) === 47);
    let failed = false;
    if (pc === 42) {
      while (rbcB(pat, p) === 42) {
        p = add32(p, 1);
      }
      const u = rbcUnesc(pat, p);
      if (rbcB(pat, u) === 0 || (pathname && rbcB(pat, u) === 47)) {
        pos.p = u;
        pos.s = s;
        return 0;
      }
      if (sEnd) {
        pos.p = p;
        pos.s = s;
        return 1;
      }
      ptmp = p;
      stmp = s;
      continue;
    }
    if (pc === 63) {
      if (sEnd) {
        pos.p = p;
        pos.s = s;
        return 1;
      }
      p = add32(p, 1);
      s = rbcInc(str, s);
      continue;
    }
    if (pc === 91) {
      if (sEnd) {
        pos.p = p;
        pos.s = s;
        return 1;
      }
      const t = rbcBracket(pat, add32(p, 1), str, s);
      if (t >= 0) {
        p = t;
        s = rbcInc(str, s);
        continue;
      }
      failed = true;
    }
    if (!failed) {
      p = rbcUnesc(pat, p);
      const pEnd = rbcB(pat, p) === 0 || (pathname && rbcB(pat, p) === 47);
      if (sEnd) {
        pos.p = p;
        pos.s = s;
        return pEnd ? 0 : 1;
      }
      if (!pEnd) {
        const r = rbcCharLen(rbcB(pat, p));
        if (s >= 0 && s <= toI32(str.length) && r <= toI32(str.length) - s && rbcSameBytes(pat, p, str, s, r)) {
          p = add32(p, r);
          s = add32(s, r);
          continue;
        }
      }
    }
    // failed: try the next position for the last `*`.
    if (ptmp >= 0 && stmp >= 0) {
      p = ptmp;
      stmp = rbcInc(str, stmp);
      s = stmp;
      continue;
    }
    pos.p = p;
    pos.s = s;
    return 1;
  }
  pos.p = p;
  pos.s = s;
  return 1;
};

/** dir.c's fnmatch of one brace-free pattern. */
const rbcFnmatchOne = (pat: string, str: string, flags: i32): boolean => {
  const period = (flags & RBC_FNM_DOTMATCH) === 0;
  const pos = new RbcFnPos();
  if ((flags & RBC_FNM_PATHNAME) === 0) {
    return rbcFnHelper(pat, str, flags, pos) === 0;
  }
  let ptmp = -1;
  let stmp = -1;
  let guard = 0;
  while (guard >= 0 && guard < 1000000) {
    guard++;
    if (rbcB(pat, pos.p) === 42 && rbcB(pat, add32(pos.p, 1)) === 42 && rbcB(pat, add32(pos.p, 2)) === 47) {
      while (rbcB(pat, pos.p) === 42 && rbcB(pat, add32(pos.p, 1)) === 42 && rbcB(pat, add32(pos.p, 2)) === 47) {
        pos.p = add32(pos.p, 3);
      }
      ptmp = pos.p;
      stmp = pos.s;
    }
    if (rbcFnHelper(pat, str, flags, pos) === 0) {
      while (rbcB(str, pos.s) !== 0 && rbcB(str, pos.s) !== 47) {
        pos.s = rbcInc(str, pos.s);
      }
      if (rbcB(pat, pos.p) !== 0 && rbcB(str, pos.s) !== 0) {
        pos.p = add32(pos.p, 1);
        pos.s = add32(pos.s, 1);
        continue;
      }
      if (rbcB(pat, pos.p) === 0 && rbcB(str, pos.s) === 0) {
        return true;
      }
    }
    // failed: try the next directory for the last `**/`.
    if (ptmp >= 0 && stmp >= 0 && !(period && rbcB(str, stmp) === 46)) {
      while (rbcB(str, stmp) !== 0 && rbcB(str, stmp) !== 47) {
        stmp = rbcInc(str, stmp);
      }
      if (rbcB(str, stmp) !== 0) {
        pos.p = ptmp;
        stmp = add32(stmp, 1);
        pos.s = stmp;
        continue;
      }
    }
    return false;
  }
  return false;
};

/** ruby_brace_expand of `pat` with fnmatch_brace: whether any expansion matches. */
const rbcBraceMatch = (pat: string, str: string, flags: i32, depth: i32): boolean => {
  const n = toI32(pat.length);
  let p = 0;
  let lbrace = -1;
  let rbrace = -1;
  let nest = 0;
  while (p >= 0 && p < n) {
    const c = pat.charCodeAt(p);
    if (c === 123) {
      if (nest === 0) {
        lbrace = p;
      }
      nest = add32(nest, 1);
    }
    if (c === 125 && lbrace >= 0) {
      nest = add32(nest, -1);
      if (nest === 0) {
        rbrace = p;
        break;
      }
    }
    if (c === 92) {
      p++;
      if (p >= n) {
        break;
      }
    }
    p = rbcInc(pat, p);
  }
  if (lbrace >= 0 && rbrace >= 0) {
    if (depth > 64) {
      return false;
    }
    const head = pat.substring(0, lbrace);
    const tail = pat.substring(add32(rbrace, 1), n);
    p = lbrace;
    while (p < rbrace) {
      p++;
      const t = p;
      let nst = 0;
      while (p < rbrace && !(rbcB(pat, p) === 44 && nst === 0)) {
        const c = rbcB(pat, p);
        if (c === 123) {
          nst = add32(nst, 1);
        }
        if (c === 125) {
          nst = add32(nst, -1);
        }
        if (c === 92) {
          p++;
          if (p === rbrace) {
            break;
          }
        }
        p = rbcInc(pat, p);
      }
      if (rbcBraceMatch(`${head}${pat.substring(t, p)}${tail}`, str, flags, depth + 1)) {
        return true;
      }
    }
    return false;
  }
  if (lbrace < 0 && rbrace < 0) {
    return rbcFnmatchOne(pat, str, flags);
  }
  return false;
};

/** File.fnmatch?(pattern, path, flags). */
export const rbcFnmatch = (pat: string, str: string, flags: i32): boolean => {
  if ((flags & RBC_FNM_EXTGLOB) !== 0) {
    return rbcBraceMatch(pat, str, flags, 0);
  }
  return rbcFnmatchOne(pat, str, flags);
};

/** PathUtil.absolute?: `/` or a drive letter and `/` first. */
export const rbcAbsolute = (path: string): boolean => {
  if (rbcB(path, 0) === 47) {
    return true;
  }
  const c = rbcB(path, 0) | 32;
  return c >= 97 && c <= 122 && rbcB(path, 1) === 58 && rbcB(path, 2) === 47;
};

/** PathUtil.glob?: any of `*{[?`. */
export const rbcGlob = (path: string): boolean => {
  for (let i = 0; i < toI32(path.length); i++) {
    const c = path.charCodeAt(i);
    if (c === 42 || c === 123 || c === 91 || c === 63) {
      return true;
    }
  }
  return false;
};

/** Whether the paths are Windows' (RuboCop's Platform.windows?). */
export const rbcWindows = (): boolean => process.platform === "win32";

/** Whether `c` is an ASCII letter. */
const rbcLetter = (c: i32): boolean => (c | 32) >= 97 && (c | 32) <= 122;

/** `s` with each ASCII capital in lower case (what String#casecmp compares). */
export const rbcFold = (s: string): string => {
  let out = "";
  let a = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      out = `${out}${s.substring(a, i)}${String.fromCharCode(c | 32)}`;
      a = i + 1;
    }
  }
  return a === 0 ? s : `${out}${s.substring(a, toI32(s.length))}`;
};

/** `s` with each `\\` as `/`. */
export const rbcSlashes = (s: string): string => {
  let out = "";
  let a = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 92) {
      out = `${out}${s.substring(a, i)}/`;
      a = i + 1;
    }
  }
  return a === 0 ? s : `${out}${s.substring(a, toI32(s.length))}`;
};

/**
 * Where the root of a path written with `/` ends: 1 for `/`, and on Windows
 * 3 for `X:/` and the end of `//server/share`. 0 for a relative path.
 */
export const rbcRootEnd = (path: string): i32 => {
  const lead = rbcB(path, 0) === 47;
  if (!rbcWindows()) {
    return lead ? 1 : 0;
  }
  if (!lead) {
    return rbcLetter(rbcB(path, 0)) && rbcB(path, 1) === 58 && rbcB(path, 2) === 47 ? 3 : 0;
  }
  if (rbcB(path, 1) !== 47) {
    return 1;
  }
  const n = toI32(path.length);
  const share = path.indexOf("/", 2);
  if (share < 0) {
    return n;
  }
  const end = path.indexOf("/", add32(share, 1));
  return end < 0 ? n : end;
};

/** Whether `path`, expanded, is a root: Pathname#ascend goes no further. */
export const rbcIsRoot = (path: string): boolean => {
  const e = rbcRootEnd(path);
  return e > 0 && e === toI32(path.length);
};

/** An absolute path's components, `.` and `..` resolved as File.expand_path resolves them. */
const rbcParts = (path: string): string[] => {
  const out: string[] = [];
  const n = toI32(path.length);
  let a = rbcWindows() ? rbcRootEnd(path) : 0;
  for (let i = a; i >= 0 && i <= n; i = add32(i, 1)) {
    if (i === n || (i < path.length && path.charCodeAt(i) === 47)) {
      const part = path.substring(a, i);
      a = add32(i, 1);
      if (part.length === 0 || part === ".") {
        continue;
      }
      if (part === "..") {
        if (out.length > 0) {
          out.pop();
        }
        continue;
      }
      out.push(part);
    }
  }
  return out;
};

/** The root `root` and the components `parts` as one path. */
const rbcJoinParts = (root: string, parts: string[]): string => {
  if (parts.length === 0) {
    return root;
  }
  return root.endsWith("/") ? `${root}${parts.join("/")}` : `${root}/${parts.join("/")}`;
};

/**
 * The name the entry `name` of the directory `dir` has on disk: the entry
 * itself, whatever its case or for its 8.3 name, or `name` when there is none.
 */
export const rbcDiskName = (dir: string, name: string): string => {
  const real = realpathSync(rbcJoin(dir, name));
  if (real.isErr()) {
    return name;
  }
  const realDir = realpathSync(dir);
  if (realDir.isOk() && real.value === rbcJoin(realDir.value, name)) {
    return name;
  }
  // The real path names a link's target, so the directory says the entry's name.
  const listed = readdirSync(dir);
  if (listed.isOk()) {
    const fold = rbcFold(name);
    let other = "";
    for (const x of listed.value) {
      if (x === name) {
        return name;
      }
      if (rbcFold(x) === fold) {
        other = x;
      }
    }
    if (other.length > 0) {
      return other;
    }
  }
  return rbcBasename(real.value);
};

/**
 * Whether replace_to_long_name (win32/file.c) looks a last component up on
 * disk: one that may be an 8.3 name, of at most 12 UTF-16 units with at most
 * 3 after its last `.`, in a path with no wildcard.
 */
const rbcMayBeShort = (path: string, name: string): boolean => {
  if (path.indexOf("*") >= 0 || path.indexOf("?") >= 0) {
    return false;
  }
  let units = 0;
  let ext = 0;
  let dot = false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c >= 0x80 && c < 0xc0) {
      continue;
    }
    const k = c >= 0xf0 ? 2 : 1;
    units = add32(units, k);
    if (c === 46) {
      dot = true;
      ext = 0;
    } else {
      ext = add32(ext, k);
    }
  }
  return units <= 12 && (!dot || ext <= 3);
};

/**
 * `path` as GetFullPathName leaves its components' ends: a last one loses its
 * dots and spaces, and any other the single dot it ends in.
 */
const rbcTrimEnds = (path: string): string => {
  let e = toI32(path.length);
  const root = rbcRootEnd(path);
  // (`x/..` is the directory above.)
  while (!path.endsWith("/..") && e > root && e > 0 && (rbcB(path, e - 1) === 46 || rbcB(path, e - 1) === 32)) {
    e--;
  }
  let out = "";
  let a = 0;
  for (let i = 1; i < e; i++) {
    const at = rbcB(path, i);
    if (at === 47 && rbcB(path, i - 1) === 46) {
      const before = i < 2 ? 47 : rbcB(path, i - 2);
      if (before !== 47 && before !== 46) {
        out = `${out}${path.substring(a, i - 1)}`;
        a = i;
      }
    }
  }
  return `${out}${path.substring(a, e)}`;
};

/**
 * Whether File.expand_path of `path` against `base` depends on what nishfmt
 * does not follow: on Windows, another drive's own working directory
 * (`D:x`), or a device path (`//?/`, `//./`).
 */
export const rbcOddPath = (path: string, base: string): boolean => {
  if (!rbcWindows()) {
    return false;
  }
  const p = rbcSlashes(path);
  if (p.startsWith("//?/") || p.startsWith("//./")) {
    return true;
  }
  return (
    rbcLetter(rbcB(p, 0)) &&
    rbcB(p, 1) === 58 &&
    rbcB(p, 2) !== 47 &&
    ((rbcB(p, 0) | 32) !== (rbcB(base, 0) | 32) || rbcB(base, 1) !== 58)
  );
};

/** rbcExpand on Windows, for a path rbcOddPath takes for no odd one. */
const rbcExpandWindows = (path: string, base: string): string => {
  let p = rbcSlashes(path);
  const root = rbcRootEnd(p);
  if (root === 0) {
    // `X:y` is below the working directory of drive X, which is `base`'s.
    const drive = rbcLetter(rbcB(p, 0)) && rbcB(p, 1) === 58;
    p = `${base}/${drive ? p.substring(2, toI32(p.length)) : p}`;
  } else if (root === 1) {
    // `/x` is on the drive, or the share, of `base`.
    p = `${base.substring(0, rbcRootEnd(base))}${p}`;
  }
  p = rbcTrimEnds(p);
  const top = p.substring(0, rbcRootEnd(p));
  const parts = rbcParts(p);
  const above: string[] = [];
  let last = "";
  for (const part of parts) {
    if (last.length > 0) {
      above.push(last);
    }
    last = part;
  }
  if (last.length === 0) {
    return top;
  }
  above.push(rbcMayBeShort(p, last) ? rbcDiskName(rbcJoinParts(top, above), last) : last);
  return rbcJoinParts(top, above);
};

/**
 * File.expand_path(path, base) for a `base` that is absolute; a `path` that
 * starts with `~` is left as it is (the caller refuses it: it names a home),
 * and so is one rbcOddPath names.
 */
export const rbcExpand = (path: string, base: string): string => {
  if (rbcB(path, 0) === 126 || rbcOddPath(path, base)) {
    return path;
  }
  if (rbcWindows()) {
    return rbcExpandWindows(path, base);
  }
  if (rbcB(path, 0) === 47) {
    return rbcJoinParts("/", rbcParts(path));
  }
  return rbcJoinParts("/", rbcParts(`${base}/${path}`));
};

/**
 * An absolute, expanded path in the case each of its components has on disk
 * but its root's, which Dir.glob gives the path before a pattern on Windows;
 * the path itself elsewhere.
 */
export const rbcDiskPath = (path: string): string => {
  if (!rbcWindows()) {
    return path;
  }
  let at = path.substring(0, rbcRootEnd(path));
  for (const part of rbcParts(path)) {
    at = rbcJoin(at, rbcDiskName(at, part));
  }
  return at;
};

/** File.dirname of an absolute, expanded path. */
export const rbcDirname = (path: string): string => {
  const root = rbcWindows() ? rbcRootEnd(path) : 0;
  let i = toI32(path.length) - 1;
  while (i > 0 && path.charCodeAt(i) === 47) {
    i--;
  }
  while (i > 0 && path.charCodeAt(i) !== 47) {
    i--;
  }
  if (i < root) {
    return path.substring(0, root);
  }
  if (i <= 0) {
    return rbcB(path, 0) === 47 ? "/" : ".";
  }
  return path.substring(0, i);
};

/** File.basename. */
export const rbcBasename = (path: string): string => {
  let e = toI32(path.length);
  while (e > 1 && path.charCodeAt(e - 1) === 47) {
    e--;
  }
  let i = e;
  while (i > 0 && path.charCodeAt(i - 1) !== 47) {
    i--;
  }
  return path.substring(i, e);
};

/** File.join(a, b): one `/` between them. */
export const rbcJoin = (a: string, b: string): string => {
  let e = toI32(a.length);
  while (e > 0 && a.charCodeAt(e - 1) === 47) {
    e--;
  }
  let s = 0;
  while (s < toI32(b.length) && b.charCodeAt(s) === 47) {
    s++;
  }
  return `${a.substring(0, e)}/${b.substring(s, toI32(b.length))}`;
};

/**
 * PathUtil.relative_path(path, base): `path` cut after `base` when it starts
 * with it (as a string, as RuboCop tests it), else Pathname's
 * relative_path_from on the expanded paths, which on Windows compares
 * components whatever their case and answers `path` for another root's.
 */
export const rbcRelative = (path: string, base: string): string => {
  const bl = toI32(base.length);
  if (path.startsWith(base)) {
    const k = toI32(path.length) - bl - 1;
    if (k < 0) {
      return "";
    }
    return path.substring(add32(bl, 1), toI32(path.length));
  }
  const windows = rbcWindows();
  if (windows) {
    const pr = path.substring(0, rbcRootEnd(path));
    if (rbcFold(pr) !== rbcFold(base.substring(0, rbcRootEnd(base)))) {
      return path;
    }
  }
  const p = rbcParts(windows ? rbcExpand(path, base) : path);
  const b = rbcParts(base);
  let i = 0;
  while (i < p.length && i < b.length && (p[i] === b[i] || (windows && rbcFold(p[i]) === rbcFold(b[i])))) {
    i++;
  }
  const out: string[] = [];
  for (let j = i; j < b.length; j++) {
    out.push("..");
  }
  for (let j = i; j < p.length; j++) {
    out.push(p[j]);
  }
  return out.length === 0 ? "." : out.join("/");
};

/** PathUtil.hidden_file?: the base name starts with `.`. */
const rbcHiddenFile = (path: string): boolean => {
  if (path.indexOf("/.") < 0) {
    return false;
  }
  let sep = -1;
  for (let i = 0; i < toI32(path.length); i++) {
    if (path.charCodeAt(i) === 47) {
      sep = i;
    }
  }
  if (sep < 0) {
    return false;
  }
  return rbcB(path, add32(sep, 1)) === 46;
};

/** PathUtil.hidden_dir?: a directory of the path starts with `.`. */
const rbcHiddenDir = (path: string): boolean => {
  const d = rbcDirname(path);
  const n = toI32(d.length);
  let a = 0;
  for (let i = 0; i >= 0 && i <= n; i = add32(i, 1)) {
    if (i === n || (i < d.length && d.charCodeAt(i) === 47)) {
      if (i > a && rbcB(d, a) === 46) {
        return true;
      }
      a = add32(i, 1);
    }
  }
  return false;
};

/** PathUtil.match_path? for a String pattern; `pwd` expands a pattern that starts with `..`. */
export const rbcMatchPath = (pattern: string, path: string, pwd: string): boolean => {
  let matches = false;
  // The glob branch replaces a pattern that starts with `..` by its
  // expansion, for the hidden-file test too.
  let pat = pattern;
  if (pattern === path) {
    matches = true;
  } else if (rbcGlob(pattern)) {
    if (pattern.startsWith("..")) {
      pat = rbcExpand(pattern, pwd);
    }
    matches = rbcFnmatch(pat, path, RBC_FNM_PATHNAME | RBC_FNM_EXTGLOB);
  }
  if (matches) {
    return true;
  }
  // hidden_file_in_not_hidden_dir?
  return (
    rbcHiddenFile(path) &&
    rbcFnmatch(pat, path, RBC_FNM_PATHNAME | RBC_FNM_EXTGLOB | RBC_FNM_DOTMATCH) &&
    !rbcHiddenDir(path)
  );
};
