//--- a.h
#define FOO

//--- module.modulemap
module a {
  header "a.h"
}

//--- test.cpp
#include "a.h"

#ifndef FOO
#error foo
#endif
