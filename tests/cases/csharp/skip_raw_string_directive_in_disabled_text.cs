#if NET
class TempPathTests
{
    private const string Host = """
        #:include TempPathUtilities.cs

        Console.WriteLine("x");
        """;
}
#endif
