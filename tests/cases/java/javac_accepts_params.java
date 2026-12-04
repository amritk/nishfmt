class A {
  void f(int a,  String... b) {}

  void g(A  this, int x) {}

  class I {
    I(A  A.this) {}
  }

  void h(final int @B []...  c) {}
}
