// A top-level local function with an accessibility modifier, and locals with member modifiers.
private static void AssertSame( int a, int b ){ System.Console.WriteLine( a==b ); }
internal int Helper( )=>1;

class C
{
    async void M( )
    {
        static int x=1;
        readonly int y=2;
        volatile int z=3;
        extern int w=4;
        unsafe int u=5;
        using static var r=Open( );
        await using readonly var s=Open( );
        static readonly string Name( )=>"n";
    }
}
