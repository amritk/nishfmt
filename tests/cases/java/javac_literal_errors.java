class LiteralErrors {
  int  binary = 0b;
    long hex=0xL ;
  int underscore = 1_,   octalLike = 7;
  char  empty = '';
  char unclosed='\400';
  char  quote = '\u٠٠٢٧';
  String escape =   "\!";
  String surrogate = "\ud800\\u1234";
  // C:\users
  /* a \uXYZ in a comment */
  String block = """
      text \!
        more
      """;
  float big = 0x1p128f;
  double tiny =   1e-325;
  int min = -(2147483648);
  long wide = 0x1_0000_0000_0000_0000L;

  void call() {
    someVeryLongMethodName(0b, 0xL, 1_, '', '\400', "\!", 0x1p128f, 1e-325, anotherArgument);
    String s = "a long string literal that goes on and on \! and on past the column limit of one hundred";
    String t = "a much longer string literal \! with an escape that goes on and on and on, well past the column limit, \q so that the string wrapper splits it into pieces";
  }
}
