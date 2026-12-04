class A {
  late(int x) {}
  static(int x) {}
  static   late(int x) {}
  external(int x);
  external   late(int x);
  abstract() => 1;
  covariant() =>  2;
  static (int, int) pair = (1, 2);
  late (int, int)? record;
}

late(int x) {}
external late(int x);
static() =>   1;

void f() {
  late(1);
  for (late in [])   {}
  late
  .x;
}
