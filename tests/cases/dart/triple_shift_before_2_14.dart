// @dart=2.12
// Before 2.14 the scanner has no `>>>`: `#>>>(2)` is the symbol `#>>`
// compared with `(2)`.
extension on Symbol {
  String operator >(_) => "Greater Than used";
  String call(_) => "Called";
}

void main() {
  print(#>>>(2));
  print( #>>>  (2) );
  print(#>>>=(2));
  var y = #>>>>(2);
}

abstract class Foo extends List<List<List<String>>> {}
Map<String,List<List<int>>>   m = {};
