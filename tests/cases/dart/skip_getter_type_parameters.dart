// fasta reads no type parameters on a getter: it recovers with synthetic
// tokens around the `<`.
int  get x<T> => 1;
