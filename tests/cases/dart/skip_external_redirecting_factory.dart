class A {
  factory A()  = B;
  external factory A.x() = B;
}

class B implements A {}
