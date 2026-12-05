class C
{
    void M(int x)
    {
        var s = """
            first


            second
            """;
        var t = $$"""
{{x}} at the line start
""";
        var u = $"""
            {x}
              more {x}
            {x}
            """;
        var v = $$"""
            a {{x}} b {{
                x}}
            c
            """;
    }
}
