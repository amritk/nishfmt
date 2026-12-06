class C
{
#if HAVE_ASYNC
    int x;

    public new static Task<C> LoadAsync(JsonReader reader) { return null; }
#endif
}
