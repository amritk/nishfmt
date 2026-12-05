namespace [[deprecated("foo")]] namespace_with_attr {
int a;
int xa;
}
namespace foo::inline std {
int b;
int xb;
}
namespace [[nodiscard]] N {
int c;
int xc;
}
inline namespace [[]] {
int f;
int xf;
}
namespace X::Y [[deprecated]] {
int g;
int xg;
}
namespace {
int h;
int xh;
}
namespace [[maybe_unused]] M {
int m;
int xm;
} // namespace M
