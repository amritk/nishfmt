// @dart=3.6
// The short style keeps a comment before the first cascade section on the
// target's line only when the section begins at its `..`.
void h() {
  c // d1
    ..e!.f()
    ..b()
    // d2
    ..e!.f();
  c // d3
    ..e.f()
    ..b()
    // d4
    ..e.f();
  c // d5
    ..[0]!.f()
    ..b();
}
