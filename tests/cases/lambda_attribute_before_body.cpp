void f() {
  auto Test = []() __attribute__((no_thread_safety_analysis)) {};
  auto f = [](int b) __attribute__((m68k_rtd)){};
  auto g = [](int b) __attribute__((m68k_rtd)) { return b; };
  auto h = []() [[nodiscard]] {};
  auto k = []() noexcept __attribute__((x)) -> int { return 0; };
}
