// Formats Kotlin files in one process with one engine, as a nishfmt worker
// does, for profiling:
//   nish tools/kotlin/bench.ts -g --allow-panics --link /tmp/ktbench
//   valgrind --tool=callgrind /tmp/ktbench [-r N] files...
// prints how many formatted and how many were refused.

import { faultReset, faulted } from "../../src/core/fault";
import { Out } from "../../src/core/out";
import { KotlinEngine, formatKotlin } from "../../src/kotlin/run";

export const main = (): i32 => {
  let ok = 0;
  let refused = 0;
  let rounds = 1;
  let first = 1;
  if (toI32(process.argv.length) > 2 && process.argv[1] === "-r") {
    rounds = parseInt(process.argv[2]);
    first = 3;
  }
  const e = new KotlinEngine();
  for (let r = 0; r < rounds; r++) {
    for (let i = first; i < toI32(process.argv.length); i++) {
      const path = process.argv[i];
      const read = readFileBytesSync(path);
      if (read === null) {
        continue;
      }
      const n = toI32(read.length);
      const src = new Array<u8>(n);
      src.set(read);
      const out = new Out(n + 1024);
      faultReset();
      if (formatKotlin(e, path, src, n, out) && !faulted()) {
        ok++;
      } else {
        refused++;
      }
    }
  }
  console.log(`formatted ${ok} refused ${refused}`);
  return 0;
};
