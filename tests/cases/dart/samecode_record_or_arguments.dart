var x = Foo.new(someVeryLongArgumentNameThatIsReallyQuiteLongIndeed + anotherVeryLongArgumentName);
var y = () {
  return 1;
}(someVeryLongArgumentNameThatIsReallyQuiteLongIndeed + anotherVeryLongArgumentNameThatIsLong);
abstract class Vector {
  Vector operator +(Vector other,);
  external bool operator ==(SomeVeryLongTypeNameThatGoesOnAndOn<WithGenericArguments> otherObjectName);
}
class A {
  void f() {
    x.yield(someVeryLongArgumentNameThatIsReallyQuiteLongIndeed + anotherVeryLongArgumentNameThat);
    x.await(someVeryLongArgumentNameThatIsReallyQuiteLongIndeed + anotherVeryLongArgumentNameThat);
    x.new(1,);
  }
}
(int,) r = (1,);
(int,)? q = const (2,);
var named = (a: 1,);
void g(Object o) {
  var (v,) = r;
  if (o case (int w,)) {}
  if (o case (x: 1,)) {}
  print(((v,),));
}
