class C<T, U> where T : struct? where U : class
{
    const int Limit;
    public int Count { get; set; };
    public string Name { get { return name; } set { name = value; } };

    void M( )
    {
        const int local;
        System.Console.WriteLine( local );
    }

    System.Collections.Generic.IEnumerable<int> Items( )
    {
        yield return;
        yield return 1;
    }
}

unsafe struct Buffer
{
    fixed int[] data;
}
