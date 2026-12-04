class A {
  void f() {
    Object a = x.new  Inner<>();
    Object b = x.new <T>Inner();
    Object c = x.new @A Inner();
    Object d = x.new  Inner<String>() {};
    Object e = new  A<String>.B();
    Object g = new  A.B<>();
    int[] h = new  int[] {1}, i = new  int[2], j[] = new int[2][];
  }
}
