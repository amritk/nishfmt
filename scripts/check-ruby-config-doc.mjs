// Checks that docs/ruby-config.md's tables of followed parameters (the rows
// of kind `none` and `unsafe` under "## Followed parameters") name exactly
// the cops, keys, kinds and types src/ruby/cfg_accept.ts accepts, in both
// directions. Run by tests/run.sh; exits 1 and lists each difference.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const docPath = "docs/ruby-config.md";
const tablePath = "src/ruby/cfg_accept.ts";

/** `cop key kind type` for each key cfg_accept.ts lists. */
const fromTable = () => {
  const out = new Set();
  const text = readFileSync(join(root, tablePath), "utf8");
  for (const m of text.matchAll(/^\s*"(\S+) (\S+) (\S+)\\n" \+$/gm)) {
    const [, cop, kind, keys] = m;
    for (const kt of keys.split(",")) {
      const [key, type] = kt.split(":");
      out.add(`${cop} ${key} ${kind} ${type}`);
    }
  }
  return out;
};

/** `cop key kind type` for each none or unsafe row of the doc's Followed parameters tables. */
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
    if (kind === "none" || kind === "unsafe") {
      out.add(`${cop} ${key} ${kind} ${type}`);
    }
  }
  return out;
};

const table = fromTable();
const doc = fromDoc();
let bad = 0;
for (const r of table) {
  if (!doc.has(r)) {
    console.error(`${docPath}: no row for ${r} (${tablePath} accepts it)`);
    bad++;
  }
}
for (const r of doc) {
  if (!table.has(r)) {
    console.error(`${docPath}: a row for ${r}, which ${tablePath} does not accept`);
    bad++;
  }
}
if (table.size === 0) {
  console.error(`${tablePath}: no accepted keys read`);
  bad++;
}
process.exit(bad === 0 ? 0 : 1);
