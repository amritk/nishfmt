// A CSharp-only driver for quick builds while porting:
//   nish tools/dev/csharp.ts --allow-panics --link /tmp/csharpdev && /tmp/csharpdev <file>
// prints the formatted file, or exits 1 when it cannot be formatted.

import { faultReset, faulted } from "../../src/core/fault";
import { Out } from "../../src/core/out";
import { CSharpEngine, formatCSharp } from "../../src/csharp/run";

export const main = (): i32 => {
  const path = process.argv[1];
  const readR = readBytesSync(path);
  if (readR.isErr()) {
    return 2;
  }
  const read = readR.value;
  const n = toI32(read.length);
  const src = new Array<u8>(n);
  src.set(read);
  const out = new Out(n + 1024);
  const e = new CSharpEngine();
  e.debug = getenv("FFDEBUG") !== null;
  faultReset();
  if (!formatCSharp(e, path, src, n, out) || faulted()) {
    return 1;
  }
  writeBytes(out.buf, 0, out.n);
  return 0;
};
