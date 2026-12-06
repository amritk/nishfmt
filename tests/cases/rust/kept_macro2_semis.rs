// rustfmt writes a macro 2.0's branches with no separator and drops a `;`
// after one (rustc rejects it); nishfmt keeps each `;` after its branch.
macro m { (a) => { 1 }; (b) => { 2 } (c) => { 3 }; }
