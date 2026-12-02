// A fn pointer type's `self` param (rustc parses it, then rejects it in
// AST validation) has no type of its own in the port's AST.
type X1 = fn(  self);
type X2 = fn(mut   self);
type X3 = fn(&self);
type X5 = for<'a> fn(&'a   mut self);
type X7 = fn(self:   u8);
