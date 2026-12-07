class C
{
#if DEBUG
    void M()
    {
        var x = new List<string> { "a", // c
            "b" // d
        };
    }
#endif
}
