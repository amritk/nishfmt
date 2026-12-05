// Outside `with`, fasta takes `void` as a supertype only bare: type arguments
// on it make synthetic tokens.
class A  extends void<int> {}
