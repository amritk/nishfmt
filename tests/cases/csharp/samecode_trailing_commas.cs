enum Short { A, B, C, }

enum Long { FirstMemberOfTheEnumeration, SecondMemberOfTheEnumeration, ThirdMemberOfTheEnumeration }

class C
{
    void M()
    {
        var a = new[] { 1, 2, 3, };
        var b = new Settings { FirstOption = SomeFactory.Create(1), SecondOption = SomeFactory.Create(2), ThirdOption = 3 };
        var c = x switch { 1 => "one", 2 => "two", _ => "many", };
        var d = x switch { 1 => "the first of the numbers", 2 => "the second of the numbers", _ => "many numbers" };
        int[] e = [1, 2, 3,];
        var f = new { A = 1, B = 2, };
        if (x is [TableExpression tableExpression, ColumnExpression columnExpression, ..] && someOtherConditionHere) { }
    }
}
