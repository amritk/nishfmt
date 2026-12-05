// Expressions and patterns the analyzer reports and keeps as they are: a
// bare `super`, `super?.`, an assignment to what cannot be assigned (also
// through a dot shorthand), chained comparisons, a unary pattern on a unary
// pattern, `var` in a declaration's pattern, `await` naming a variable in an
// async function, and a reserved word after `$` or `#`.
class A extends B {
  f() { g(super, x: super);
  super?.x;   return super; }
}

void f(int x) {   x++ = 1;  ++f(); }

enum E { red; int x = 0; }
void g() {
.red.x = 1; }

// `<b>` after `!` followed by an identifier is not type arguments, and
// `a! < b > c` chains relational operators; `!` does not follow method type
// arguments either, so `a!<int>!(1)` chains them too.
h(a, b, c) =>
  a! < b > c;
i(a) =>   a! < int > !(1);
j(a, b, c) =>   a == b == c;

void k(Object x, (int, int) y) {
  if (x case var a as int as num)   print(a);
    var (var b, c) = y;
}

Future<void> l() async {   int await = 1; }

var m =   'a$for ${1} $class';
var n = [#class,
  #a.if];
