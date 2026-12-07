// A comment before a cascade section whose selectors pass a `!` or a call:
// the analyzer's beginToken for the section starts after the `..`, so the
// comment stays inside the section's chain and splits it.
void f() {
  c
    ..a()
    // c1
    .._e!.f()
    // c2
    ..e()!.f()
    // c3
    ..e()().f()
    // c4
    ..[0]!.f()
    // c5
    ..[0].f()
    // c6
    ..e![0] = 1
    // c7
    ..e!.x = 1
    // c8
    ..e.x = 1
    // c9
    ..e!.f().g()
    // c10
    ..e?.f()!.g()
    // c11
    ..e!
    // c12
    ..e!.f(aaaaaaaaaaaaaaaaaaa, bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb, ccccccccccccccc, ddddddddd)
    ..b();
  c
    // d1
    ?..e!.f()
    ..b();
  c // d2
    ..e!.f();
  ((c.d)
        // e1
        .._e.expectStaticType<Exactly<E?>>()
        // e2
        .._e!.f()
        .._e.expectStaticType<Exactly<E>>())
      ._e
      .expectStaticType<Exactly<E>>();
}
