// fasta never takes `await` for the first label of a statement, even in a
// plain sync function: `await:` starts an expression, with synthetic tokens
// after it.
void f() {  await: while (true) { break await; } }
