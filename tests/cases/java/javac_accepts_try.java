class A {
  void f() {
    try  {
    } finally {
    }
    try  (R r = open()) {
    }
    try  (r; this.r; final R s = open(); var t = open()) {
    }
  }
}
