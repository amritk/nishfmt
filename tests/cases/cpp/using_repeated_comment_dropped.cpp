using B; // x
using A; // y
using A; // z
         // that goes on here
         // and here
int q;
  // not this one

namespace N {
using A::b;
using A::b; // expected-error{{redeclaration of using declaration}}
}

struct S {
  using A::b; /* one */ // two
  /* lead */ using A::b; /* three */ // four
};
