class A {
  int f(Object o) {
    return switch (o) {
      case List<?>  l -> 1;
      case Map<String, List<Integer>>  m -> 2;
      case Foo  f when f.x() > 0 -> 3;
      case R(var x, var y) ->  4;
      case int[]  a -> 5;
      case A.B  c -> 6;
      case X<Integer>  e -> 7;
      case @A Foo  g -> 8;
      case final Foo  h -> 9;
      default -> 0;
    };
  }

  int g(int i) {
    return switch (i) {
      case A, B ->  1;
      case X.Y ->  2;
      case 1 + 2 ->  3;
      case (4) ->  4;
      default -> 0;
    };
  }
}
