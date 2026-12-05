class A {
  F a = (x,  y) -> x;
  F b = (int x,  int y) -> x;
  F c = (var x,  var y) -> x;
  F d = (final int x,  @A int y) -> x;
  F e = x ->  x;
  F f = () ->  1;
}
