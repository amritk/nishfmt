class C
{
    void M()
    {
        var s = """
    a     b
    c       d    e
    """;
        var t = $$"""
  {{x}} a   b {{y}} 
  c
  """;
        M("""
a bc
""");
    }
}
