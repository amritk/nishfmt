interface Ifc {
  int  i = 10,   j;
  {
    f( );
  }
}
record R1(int x) {
  final  private int y = 0;
}
record R2(int x) {
  {   f(); }
}
public class P1 permits Q,   S {}
interface Ifc2 permits Q {}
non-sealed  class P3 permits Q {}
class Locals {
  void m() {
    final sealed class L1 {}
    non-sealed class L2 {  }
    sealed   class L3 extends L1 {}
  }

  void v(String... first, String secondParameterWithALongName, String thirdParameterWithALongName) {}
}
record R3(int... values, int secondComponentWithALongName, int thirdComponentWithALongName) {}
