import a.Code;
import a.Empty;
import a.Field;
import a.Local;
import a.Member;
import a.Param;
import a.Quoted;
import a.Serial;
import a.Spec;
import a.TypeParam;

class A {
  /**
   * Text.
   * @code x
   * @see Code
   */
  int code;

  /** {@link Empty} */ /**/
  int empty;

  /** @serialField name Field the field */
  int field;

  /** @throws Member#x if */
  int member;

  /** @see "x" more {@link Quoted} */
  int quoted;

  /** @spec http://x {@link Spec} */
  int spec;

  /** @param <T {@link TypeParam} */
  void typeParam() {}

  void f(/** {@link Param} */ int x) {
    /** {@link Local} */
    int y = 1;
  }
}
