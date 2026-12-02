// A bare `where` makes the where clause non-empty (WhereClause::is_empty),
// so rewrite_static keeps the const as written.
const _: () = () where;
const  X: u32 = 1;
static  Y: u32 = 2;
