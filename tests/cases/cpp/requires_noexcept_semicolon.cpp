template <class T>
concept Swappable = requires(T& a, T& b) {
  {   swap(a, b) }   noexcept  ;
  { a.f() }   -> same_as<int>;
  { a.g() } noexcept   -> same_as<int>;
  { a.h() };
  a.i();
};
