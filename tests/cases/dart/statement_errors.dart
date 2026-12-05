// `break` outside a loop, `continue` with no label in a switch, `case` after
// `default` and two `default`s are the analyzer's errors (fasta's LoopState
// and parseSwitchBlock); dart format refuses the file, and its parse is the
// one of the same statements where they are allowed.
void f(int x) { print(1); break; }

void g(int x) {
  switch (x) { case 1: continue; case 2: if (x > 1) continue; else break; }
}

void h(int x) { switch (x) { default: print(0); case 1: print(1); } }

void i(int x) {
  switch (x) {
    l: default: print(0);
    m: default: someVeryLongFunctionName(argumentNumberOne, argumentNumberTwo, three);
  }
}
