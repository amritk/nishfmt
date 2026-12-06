// rustfmt writes a macro 2.0's branches with no separator and drops a `;`
// after one (rustc wants a `,` there, before and after); nishfmt keeps each
// `;` after its branch, and so a single branch followed by one braced.
macro m { (a) => { 1 }; (b) => { 2 } (c) => { 3 }; }
macro n { (a) => { 1 }; }
