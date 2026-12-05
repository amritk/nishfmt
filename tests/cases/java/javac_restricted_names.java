class var {}
class   yield { }
class Generic<var>   {}
enum record { A, B }
interface sealed {}
@interface permits {}
record record(int x) {}
record R<sealed>(int x) {
    yield() {}
}
class A {
  <T> A(int x) {}
  <var>   A() {}
  var() {}
  <yield> void f() {}
  var field = 1;
  yield y;
  var someLongField = someVeryLongMethodName(argumentNumberOne, argumentNumberTwo, argumentNumberThree);
  permits p;
  java.util.List<var> list;
  java.util.List<? extends var> bounded;
  var method(var x) { return x; }
  var longMethodName(var firstParameter, yield secondParameter, yield thirdParameter, permits fourthParameter) { return firstParameter; }
  Object cast = (var)   null;
  void g() {
    java.util.List<var>   l = null;
    class yield {}
    Object o = (var x[]) ->   1;
    int x = yield(1);
    permits[] ps = null;
    Object q = (var) someVeryLongMethodName(argumentNumberOne, argumentNumberTwo, argumentNumberThree);
  }
  int yield(int a) { return a; }
}
class B extends var implements yield, permits { int x; }
