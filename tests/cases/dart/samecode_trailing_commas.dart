enum E { a, b; }
enum F { a, b,; final int x = 1; }
var r = (1,);
var n = (name: 1, );
var s = f(1,);
var l = [1,2,];
var m = {'a': 1,};
void g() {
  testWidgets("a description that is long enough to split the closure", (tester) async {
    await tester.pump();
  });
}
