class A {
  factory   late(int x) = B;
  factory static(int x)   = B;
  factory abstract(int x) =   B;
  factory covariant( int x) = B;
  factory external(int x) = B;
  const factory   late.named(int x) = B;
  factory A.late(int x)=B;
  external factory A.static(int x);
}

class B implements A {
  B(int x);
}
