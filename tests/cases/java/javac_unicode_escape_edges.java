class A {
  // \u0041 \\u12
  /* a\u000a b \\users \uuuu0041 \u002a */
  char  a = '\u005c\u005c';
  String  b = "\u005c\u005c", c = "\\u12", d = "\ud83d\ude00\\u1234", e = "\u005c\u0022";
}
