import a.Annotated;
import a.Anno;
import a.Arr;
import a.Elem;
import a.Gen;
import a.Gone;
import a.Name;
import a.Param;
import a.Prim;
import a.Type;
import a.TypeAnno;

class A {
  /**
   * {@link #q(Type t, Param
   * p)} and {@link #r(Name
   * )}
   */
  int  a;

  /**
   * @see Annotated@Anno
   */
  int  b;

  /**
   * @see Arr[].length the length
   */
  int  c;

  /**
   * @see #m(int.x Prim)
   */
  int  d;

  /** {@link Gen<@TypeAnno Elem>} */
  int  e;
}
