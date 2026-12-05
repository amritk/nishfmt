class A {
  int f(Object o) {
    return switch (o) {
      case X<Integer>.S<Integer>  e -> 1;
      default -> 0;
    };
  }
}
