// Declarations the analyzer reports and keeps as they are: a getter with
// parameters, a member named as its class, an operator with type parameters,
// an external constructor with initializers or field formals, an external
// redirecting factory, an external late field, a missing function body,
// `required`, `covariant`, `var` or `final` where a parameter may not have
// it, a default value in a function type, `late` with no type, a final mixin
// class, `void` as a supertype and a typedef named `dynamic`.
class A implements void { int x;
    int get y() => 1;
  int get A =>
  x;
      int operator +<T>(Object o) => 1;
  external A.z() : x = 1;
  external A.w(this.x);   external factory A.v() = A.z;
  external late int u;
  static int t();
}
int get s(int a) => a;
int r();
void q(required int a, covariant int b, final int c, var d) {

}
class B(covariant final int x);
typedef L = Function({int x = 3});    void p() { late x = 1; }
final mixin class M {}
typedef dynamic = int;
