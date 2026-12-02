// A statement that starts with `final` is an item (parse_defaultness);
// `const` before `use` or `static` is a closure (check_const_closure).
fn  f() {
    final  fn g() {}
    final  const X: u8 = 1;
    const use ||  x;
    const static ||  x;
    let b = const static ||  x;
}
