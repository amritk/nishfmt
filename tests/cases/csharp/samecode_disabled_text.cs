class C
{
#if DEBUG
    void M()
    {
        var  x = Call(firstArgumentOfTheCall, secondArgumentOfTheCall, thirdArgumentOfTheCall, fourth);
        var y = new List<string> { "a", "b" };
    }
#endif
}
