class A {
  int  a = 0xFFFF_FFFF, b = 037777777777, c = 0b1111_1111_1111_1111_1111_1111_1111_1111;
  long  d = 0xFFFFFFFFFFFFFFFFL, e = -9223372036854775808L;
  int  f = 2147483647, g = -2147483648, h = - 2147483648, i = 0_7, j = 1__2;
  double  k = 08.5, l = 09e1, m = 1_0.0_1e1_0, n = .5e1, o = 0x1.8p1, p = 0x.8p1d;
  double  q = 4.9e-324, r = 0.0e-999, s = 1.7976931348623157e308;
  float  t = 09f, u = 3.4028235e38f, v = 1.4e-45f, w = 0x1p-149f, x = 0x1.fffffep127f;
  char  y = '\377', z = '\'', aa = '\s', bb = '\u0041';
  String  cc = """  	
      a \
      b\s\0\12\377
      """;
}
