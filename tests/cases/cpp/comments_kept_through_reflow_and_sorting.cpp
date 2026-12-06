#include "zeta.h"   // for Zeta, which the parser needs
#include "alpha.h" // for Alpha
#include <vector>  // std::vector

using std::vector; // the one container
using std::map;    // and the other

/////////////////////// Section one ///////////////////////////////////////////////////////////////////////////////////////////

/// A doc comment long enough that reflow has to split it onto a second line, keeping every word it holds in the same order.
int a;

//! Another style of doc comment, also long enough for reflow to break it at the column limit of one hundred and twenty columns.
int b;

/*
 * A decorated block comment whose line is long enough that reflow has to split it and decorate the new line it adds below it.
 */
int c;

/* An undecorated block comment, long enough that reflow has to split it too, with a * 0.5f that starts no line at all. */
int d;

int e; // A trailing comment that runs on and on past the column limit, so that reflow has to move its tail onto a new line.
