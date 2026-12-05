void f() {
  [[clang::always_inline]] for (bar(); bar(); bar()) {
  }
  [[clang::nomerge]] while (x) {
  }
  [[likely]] if (x) {
  }
  /* c */ if (x) {
  }
  [[clang::nomerge]] for (bar(); bar(); bar()) { g(); }
  foreach (x, y) {
  }
  if (x) {
  } else {
  }
  try {
  } catch (...) {
  }
  do {
  } while (0);
}
