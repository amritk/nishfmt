class A {
  Object f(int i) {
    return switch (i) {
      default -> {
        if (i == 0) yield  (x);
        if (i == 1) yield  (a + b) * 2;
        if (i == 2) yield  -1;
        if (i == 3) yield  ++x;
        if (i == 4) yield  !b;
        if (i == 5) yield  ~x;
        if (i == 6) yield  new X();
        if (i == 7) yield  this;
        if (i == 8) yield  int.class;
        if (i == 9) yield  (a, b) -> a;
        if (i == 10) yield  "s";
        yield  switch (i) {
          default -> 1;
        };
      }
    };
  }
}
