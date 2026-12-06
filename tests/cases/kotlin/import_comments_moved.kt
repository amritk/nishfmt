// header
package a

import b.Zed // keep me
import b.Bar
import b./* c1 */Bar
import b.Bar /* c2 */
import b.Unused /* c3 */ as U
// between
import b.Foo

fun f(): Bar = Bar(Foo(), Zed)
