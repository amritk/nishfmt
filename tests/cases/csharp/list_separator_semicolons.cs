enum Color { Red; Green; Blue }
enum Size { Small = 1; Large = 2; }

class C
{
    void M( )
    {
        var p = new Point { X = 1; Y = 2 };
        var q = new Point { X = 1; Y = 2; };
        var list = new List<int> { 1; 2, 3 };
        var long1 = new Settings { FirstOption = SomeFactory.Create(1); SecondOption = SomeFactory.Create(2); ThirdOption = 3 };
        var long2 = new Settings { FirstOption = SomeFactory.Create(1), SecondOption = SomeFactory.Create(2); ThirdOption = 3; };
        var nested = new Outer { Inner = { A = 1; B = 2 }; Other = 3 };
    }
}
