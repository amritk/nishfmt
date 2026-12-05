class MisplacedNames {
  Object   this;
  public int  _;
  int[]  _[] = new int[][] {{1}};

  void f(int  _, Object o) {
    int  _;
    Object ref = _[]::new;
    Object qualified = a._[]::new;
    switch (o) {
      case  _ -> {}
      default -> {}
    }
    someVeryLongMethodName(argumentNumberOne, argumentNumberTwo, _, argumentNumberFour, argumentNumberFive, argumentNumberSix);
  }

  void g(int x, A this) {}
}
