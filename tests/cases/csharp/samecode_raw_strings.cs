class C
{
    void M()
    {
    var a = """
        x
          y
        """;
            var b = $$"""
                {{a}} z
                  w {{a}}
                """;
    var c = $"""
    {a}
    """;
        Call(a, """
    in an argument
    """);
    }
}
