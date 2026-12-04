module;
export module foo:bar;
module foo : bar;
import :baz;
export import :inter;
import : impl;
import foo.bar;
export module A.B:C.D;
module A:B:C;
import :1;
module 1:2;
int a = b ? c:d;
module foo : bar.baz;
void f() {
  module foo:bar;
}
export module averyveryveryveryveryveryveryveryveryveryveryveryveryverylongname.averyveryveryveryveryveryveryveryverylongname:part;
export module foo // c
:bar;
module x.y:z ;
import a.b ;
@import Foo.Bar;
void g() {
  import(x);
  import :x;
}
struct S { module m; import :p; };
