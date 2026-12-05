public class C
{
   public int F = 42;
}

string metainfo = @"
the statement after the type";
record R( int A );
System.Console.WriteLine(  metainfo  );
enum E { A, B }
var x=1;   System.Console.WriteLine( x );
