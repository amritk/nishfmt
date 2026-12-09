// rustfmt 1.11.0 lays out a const item's generics, and writes the item
// without them when they do not fit (a bound past max_width), which drops
// them: nishfmt keeps such an item as written and formats the rest.
const   X<T: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA>: u32 = 1;
const   Y<T: Copy> :u32=2;
