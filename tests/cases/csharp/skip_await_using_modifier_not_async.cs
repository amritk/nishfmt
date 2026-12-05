class C
{
    void M( )
    {
        await using readonly var s = Open( );
    }
}
