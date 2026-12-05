// @dart=3.6
// The short style, over errors the analyzer reports and keeps as they are.
class A extends B implements void {
  int get y() => 1;
  f() { g(super); super?.x; x++ = 1; }
}
void f(int x) { switch (x) { default: break; case 1: continue; } }
h(a, b, c) => a == b == c;
void p(required int a) { late x = 1; break; }
var m = '$for' + #class.toString();
