constexpr int f(int x) {
  if consteval { return x; } else { return -x; }
  if !consteval { x++; }
  if not consteval { x--; }
  if consteval
    ({ (void)1; });
  if constexpr (sizeof(int) == 4) { return 4; }
  return x;
}
