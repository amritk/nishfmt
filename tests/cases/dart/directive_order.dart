// fasta reports an import after a part and a library directive after an
// import, and keeps each where it is.
import 'a.dart';   part 'b.dart';
import 'c.dart';
library x;
import 'd.dart';
