// The analyzer keeps a directive after a declaration where it is, but
// dart_style writes the directives first, and its check of the output throws.
class A {}
import  'b.dart';
