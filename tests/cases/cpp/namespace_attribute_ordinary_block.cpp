namespace attr __attribute__((visibility("hidden"))) {
int x;

namespace inner {
int y;
int z;
}

}
namespace __attribute__((visibility("default"))) first {
int a;
int b;
}
inline namespace al alignas(8) {
int c;
int d;
}
namespace kept [[deprecated("x")]] {
int e;
int f;
}
namespace attr2 __attribute__((visibility("hidden"))) {
#pragma GCC visibility push(protected) // pushed here
// and popped later
}
namespace std // NOLINT(cert-dcl58-cpp)
{
template <class T> void swap(T &a, T &b);
template <class T> void swap2(T &a, T &b);
}
namespace // unnamed
{
int g;
int h;
}
