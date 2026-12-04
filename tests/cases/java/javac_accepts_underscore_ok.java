class A {
  void f() {
    int  _ = 1;
    for (var  _ : xs) {}
    for (int i = 0, _ = 1; i < 1; i++) {}
    try { g(); } catch (Exception  _) {}
    F f = (_,  _) -> 1;
    G g = (int  _, int y) -> y;
    if (o instanceof R(_, var y)) {}
    switch (o) {
      case R(int  _, var y) -> {}
      case S(_) -> {}
      default -> {}
    }
  }
}
