class A {
  void f() {
    if (true) {
      class  X {}
    }
    switch (i) {
      case 0 ->  f();
      case 1 ->  {}
      case 2 ->  throw new E();
      default ->  i++;
    }
    lbl:
    for (;;) {
      break  lbl;
    }
  }
}
