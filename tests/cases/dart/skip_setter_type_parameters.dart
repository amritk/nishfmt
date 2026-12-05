// fasta reads no type parameters on a setter: it recovers with synthetic
// tokens around the `<`.
class A {  set x<T>(T v) {} }
