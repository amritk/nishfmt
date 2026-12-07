class C
{
#if DEBUG
    int[] a = new[] { FirstElementOfTheArrayIsLong, SecondElementOfTheArrayIsLong, ThirdElementOfTheArray /* c */ };
    enum E { FirstMemberOfTheEnumeration, SecondMemberOfTheEnumeration, ThirdMemberOfTheEnumeration /* c */ }
    int[] b = [FirstElementOfTheCollectionIsLong, SecondElementOfTheCollectionIsLong, Third /* c */ /* d */];
    void M()
    {
        var x = new List<string> { "a", "b"
            /* e */
        };
        var y = new { A = 1, B = 2 /* f
            g */ };
    }
#endif
}
