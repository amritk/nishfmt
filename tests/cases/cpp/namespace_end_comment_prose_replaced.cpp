namespace b {} // empty, prose
namespace a { int x; } // one line, prose
namespace c {
namespace d {
int y;
int z;
}  // inner done here
}  // outer done here
namespace e {
int y;
int z;
};  // with a semi, prose
namespace f {
int y;
int z;
} /* block prose */ int after_it;
namespace g {
int y;
int z;
}  // first part of a long remark
   // that continues on this line
int w;
#if X
namespace h {
int y;
int z;
}  // in a branch, prose
#else
namespace h {
int y;
}  // other branch, prose
#endif
namespace i {
  void f() {
  }
}  // done with i, see 12
namespace j {
int y;
int z;
}; // spliced remark \
   // on two lines
int v;
