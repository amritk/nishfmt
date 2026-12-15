// Checks that docs/ruby-config.md's tables of followed parameters (under
// "## Followed parameters") name exactly the cops, keys, kinds and types the
// code follows, in both directions: the rows of kind `none` and `unsafe`
// those of src/ruby/cfg_accept.ts, the rows of kind `safe` those of
// rbcFollowedParam in src/ruby/config.ts; and that each cop's file in src/ruby/cops/ reads each of its
// accepted keys with the reader of its type (`this.c.int("Max"`) in a
// `configure(): void`, which the team calls (tools/ruby/genteam.py). Run by
// tests/run.sh; exits 1 and lists each difference.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const docPath = "docs/ruby-config.md";
const tablePath = "src/ruby/cfg_accept.ts";

let bad = 0;

/**
 * `cop key kind type` for each key cfg_accept.ts lists: the lines of
 * RB_CFG_ACCEPT's value (every string literal up to its `;`, joined), as
 * rbAcceptLine reads them, however the literals are laid out.
 */
const fromTable = () => {
  const out = new Set();
  const text = readFileSync(join(root, tablePath), "utf8");
  const at = text.indexOf("const RB_CFG_ACCEPT: string =");
  const end = at < 0 ? -1 : text.indexOf(";", at);
  if (end < 0) {
    console.error(`${tablePath}: no RB_CFG_ACCEPT`);
    process.exit(1);
  }
  const value = [...text.slice(at, end).matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map((m) => m[1].replaceAll("\\n", "\n"))
    .join("");
  for (const line of value.split("\n")) {
    if (line.length === 0) {
      continue;
    }
    const m = line.match(/^(\S+) (none|unsafe) (\S+:\S+)$/);
    if (!m) {
      console.error(`${tablePath}: a line this check cannot read: ${JSON.stringify(line)}`);
      bad++;
      continue;
    }
    const [, cop, kind, keys] = m;
    for (const kt of keys.split(",")) {
      const [key, type] = kt.split(":");
      out.add(`${cop} ${key} ${kind} ${type}`);
    }
  }
  return out;
};

/** `cop key safe str` for each cop and key rbcFollowedParam (config.ts) names. */
const fromFollowed = () => {
  const out = new Set();
  const text = readFileSync(join(root, "src/ruby/config.ts"), "utf8");
  const at = text.indexOf("const rbcFollowedParam = ");
  const end = at < 0 ? -1 : text.indexOf(";\n", at);
  if (end < 0) {
    console.error("src/ruby/config.ts: no rbcFollowedParam");
    process.exit(1);
  }
  const body = text.slice(at, end);
  const cops = [...body.matchAll(/name === "([^"]+)"/g)].map((m) => m[1]);
  const keys = [...body.matchAll(/k === "([^"]+)"/g)].map((m) => m[1]);
  for (const cop of cops) {
    for (const key of keys) {
      out.add(`${cop} ${key} safe str`);
    }
  }
  return out;
};

/** `cop key kind type` for each row of the doc's Followed parameters tables. */
const fromDoc = () => {
  const out = new Set();
  const text = readFileSync(join(root, docPath), "utf8");
  const start = text.indexOf("\n## Followed parameters\n");
  if (start < 0) {
    console.error(`${docPath}: no "## Followed parameters" section`);
    process.exit(1);
  }
  const end = text.indexOf("\n## ", start + 1);
  const section = text.slice(start, end < 0 ? text.length : end);
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    // | Cop | Key | Kind | Type | Why |
    if (cells.length < 7 || cells[1] === "Cop" || cells[1].startsWith("---")) {
      continue;
    }
    const [, cop, key, kind, type] = cells;
    out.add(`${cop} ${key} ${kind} ${type}`);
  }
  return out;
};

const table = fromTable();
const followed = fromFollowed();
const code = new Set([...table, ...followed]);
const doc = fromDoc();
// (The safe rows are rbcFollowedParam's, in config.ts; the others cfg_accept.ts's.)
for (const r of code) {
  if (!doc.has(r)) {
    console.error(`${docPath}: no row for ${r}, which the code follows`);
    bad++;
  }
}
for (const r of doc) {
  if (!code.has(r)) {
    console.error(`${docPath}: a row for ${r}, which the code does not follow`);
    bad++;
  }
}
// The source of each cop class, by the name its constructor gives its RbCop.
const copsDir = join(root, "src/ruby/cops");
const copSrc = new Map();
for (const f of readdirSync(copsDir)) {
  if (!f.endsWith(".ts")) {
    continue;
  }
  const text = readFileSync(join(copsDir, f), "utf8");
  for (const part of text.split("\nexport class ").slice(1)) {
    const m = part.match(/this\.c = new RbCop\("([\w/]+)"\)/);
    if (m) {
      copSrc.set(m[1], { file: f, text: part });
    }
  }
}
for (const r of table) {
  const [cop, key, , type] = r.split(" ");
  const c = copSrc.get(cop);
  if (c === undefined) {
    console.error(`${tablePath}: no cop class for ${cop}`);
    bad++;
  } else if (!c.text.includes("\n  configure(): void {") || !c.text.includes(`this.c.${type}("${key}"`)) {
    console.error(
      `src/ruby/cops/${c.file}: ${cop} accepts ${key} but reads no this.c.${type}("${key}") in configure()`,
    );
    bad++;
  }
}
if (table.size === 0) {
  console.error(`${tablePath}: no accepted keys read`);
  bad++;
}
process.exit(bad === 0 ? 0 : 1);
