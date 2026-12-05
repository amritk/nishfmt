// After `default:` fasta looks for the next member at the first token, not
// past labels, so `m:` labels a statement and `case` starts none.
void f(int x) { switch (x) { default:  m: case 1: print(1); } }
