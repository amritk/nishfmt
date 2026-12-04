class A {
  A() {
    super( );
  }

  A(int x) {
    outer.super( );
  }

  void f() {
    B.super.foo( );
    Runnable r = B.super::foo;
    super.foo( );
    Runnable s = super::foo;
    Object t = X.this;
    Object u = X.this.y;
    Object v = X.class;
    Object w = a.b.C.class;
    Object x = int.class;
    Object y = void.class;
    Object z = String[].class;
    Object q = a.b.C[].class;
    Object p = this.x.y;
  }
}
